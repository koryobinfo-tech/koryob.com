// Uses the real existing Express routes and a disposable SQLite database.
// No mocked successful order, profile, QR, review or authentication responses.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { Pool } = require("pg");
const { randomBytes, randomUUID } = require("node:crypto");
const { ORDER_STATUS } = require("../../order-lifecycle");
const { chromium, expect } = require("@playwright/test");
const root = path.resolve(__dirname, "../..");
const appRoot = path.join(root, "capacitor-app");
const courierRoot = path.join(root, "courier-app");
async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  return port;
}
async function main() {
  await fs.mkdir(path.join(root, "work"), { recursive: true });
  const dir = await fs.mkdtemp(path.join(root, "work", "customer-react-"));
  const screenshots = process.env.TFS_SCREENSHOT_DIR
    ? path.resolve(process.env.TFS_SCREENSHOT_DIR)
    : path.join(dir, "screenshots");
  await fs.mkdir(screenshots, { recursive: true });
  const capture = (view, slug) =>
    view.screenshot({
      path: path.join(screenshots, slug + ".png"),
      animations: "disabled",
    });
  const backend = "http://127.0.0.1:" + (await freePort()),
    front = "http://127.0.0.1:" + (await freePort()),
    courierFront = "http://127.0.0.1:" + (await freePort());
  let browser, pool, schema;
  let databaseUrl = process.env.TEST_DATABASE_URL || "";
  const children = [];
  let logs = "";
  function start(cmd, args, cwd, env) {
    const child = spawn(cmd, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (data) => (logs += data));
    child.stderr.on("data", (data) => (logs += data));
    children.push(child);
    return child;
  }
  async function ready(url) {
    for (let i = 0; i < 150; i++) {
      if (children.some((c) => c.exitCode !== null)) throw Error(logs);
      try {
        if ((await fetch(url)).ok) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error("Startup timeout: " + logs);
  }
  const api = async (
    route,
    data,
    headers = {},
    method = data ? "POST" : "GET",
  ) => {
    const response = await fetch(backend + route, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    const body = await response.json();
    assert.ok(response.ok, JSON.stringify(body));
    return { body, response };
  };
  try {
    if (databaseUrl) {
      const url = new URL(databaseUrl);
      if (!["localhost", "127.0.0.1", "::1"].includes(url.hostname))
        throw Error("Use only isolated LOCAL PostgreSQL for UI tests.");
      pool = new Pool({ connectionString: databaseUrl });
      schema = "react_ui_" + randomBytes(8).toString("hex");
      await pool.query(`CREATE SCHEMA ${schema}`);
      url.searchParams.set("options", "-c search_path=" + schema + ",public");
      databaseUrl = url.href;
    }
    for (const file of await fs.readdir(root))
      if (/\.(js|html|css)$/.test(file))
        await fs.copyFile(path.join(root, file), path.join(dir, file));
    await fs.cp(path.join(root, "branding"), path.join(dir, "branding"), {
      recursive: true,
    });
    start(process.execPath, ["server.js"], dir, {
      PORT: new URL(backend).port,
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl,
      PG_SSL: "false",
      ALLOWED_ORIGIN: backend,
      TRUST_PROXY_HOPS: "0",
      RENDER: "false",
      ADVERTISEMENT_MEDIA_DIR: path.join(dir, "uploads"),
    });
    await ready(backend + "/health");
    start(
      process.execPath,
      [
        path.join(appRoot, "node_modules/vite/bin/vite.js"),
        "--port",
        new URL(front).port,
        "--strictPort",
      ],
      appRoot,
      { VITE_API_URL: "", BURGER_DEV_API_URL: backend },
    );
    await ready(front);
    start(
      process.execPath,
      [
        path.join(courierRoot, "node_modules/vite/bin/vite.js"),
        "--port",
        new URL(courierFront).port,
        "--strictPort",
      ],
      courierRoot,
      { VITE_API_URL: "", BURGER_DEV_API_URL: backend },
    );
    await ready(courierFront);
    const admin = await api("/api/admin/setup", {
      username: "react-test-admin",
      password: "Isolated-Test-Password-123!",
      confirmPassword: "Isolated-Test-Password-123!",
    });
    const cookie = admin.response.headers.get("set-cookie").split(";")[0];
    let products = (await api("/api/products")).body;
    // An empty PostgreSQL schema has no seed catalog. Create fixtures through
    // the actual admin API, never through frontend response mocks.
    if (products.length < 2) {
      for (const product of require("../../default-products.js").slice(0, 3))
        await api("/api/products", product, { Cookie: cookie });
      products = (await api("/api/products")).body;
    }
    assert.ok(products.length > 1);
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox"],
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
        : {}),
    });
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      geolocation: { latitude: 38.58, longitude: 68.78, accuracy: 12 },
      permissions: ["geolocation"],
    });
    const page = await context.newPage();
    // В CI внешний провайдер не нужен для проверки маркеров и жестов.
    await page.route("https://tile.openstreetmap.org/**", (route) =>
      route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+NM0sAAAAASUVORK5CYII=",
          "base64",
        ),
      }),
    );
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));
    await page.goto(front);
    await expect(
      page.getByRole("button", { name: "Вход", exact: true }),
    ).toBeVisible();
    await capture(page, "customer-ru-login");
    await page.getByLabel("Язык приложения").selectOption("tg");
    await expect(page.locator("html")).toHaveAttribute("lang", "tg");
    const registerForm = page.getByRole("button", {
      name: "Бақайдгирӣ",
      exact: true,
    });
    try {
      await registerForm.waitFor({ timeout: 10000 });
    } catch (error) {
      throw new Error(
        "Customer boot failed: " +
          JSON.stringify(pageErrors) +
          "\n" +
          (await page.locator("body").innerText()) +
          "\n" +
          logs,
        { cause: error },
      );
    }
    await registerForm.click();
    await capture(page, "customer-tg-register");
    await page
      .getByLabel("Ном ва насаб", { exact: true })
      .fill("Муштарии санҷиш");
    await page
      .getByLabel("Рақами телефон", { exact: true })
      .fill("+992901234567");
    await page
      .getByLabel("Суроғаи расонидан", { exact: true })
      .fill("Душанбе, Рӯдакӣ 10");
    await page
      .getByLabel("Парол", { exact: true })
      .fill("Customer-Test-Password-123!");
    await page
      .getByLabel("Паролро такрор кунед", { exact: true })
      .fill("Customer-Test-Password-123!");
    await page
      .getByRole("button", { name: "Ҳисоб сохтан", exact: true })
      .click();
    await expect(page.locator(".products .product")).toHaveCount(
      products.length,
    );
    await page
      .waitForFunction(
        () => document.querySelector(".hero-food")?.naturalWidth > 0,
        null,
        { timeout: 3000 },
      )
      .catch(() => {});
    await capture(page, "customer-tg-home");
    // Фото баннера и двусторонний чат проходят через настоящую панель и сервер.
    const adminContext = await browser.newContext({
      viewport: { width: 1200, height: 820 },
    });
    const cookieValue = cookie.slice(cookie.indexOf("=") + 1);
    await adminContext.addCookies([
      { name: cookie.split("=")[0], value: cookieValue, url: backend },
    ]);
    const manager = await adminContext.newPage();
    manager.on("pageerror", (error) => pageErrors.push(error.message));
    await manager.goto(backend + "/admin.html", {
      waitUntil: "domcontentloaded",
    });
    const promo = manager.locator('[data-panel="advertisements-section"]');
    await promo.click();
    const image = {
      name: "tfs.webp",
      mimeType: "image/webp",
      buffer: await fs.readFile(
        path.join(root, "branding", "tfs-customer.webp"),
      ),
    };
    async function banner(title, priority, startsAt) {
      await manager.getByPlaceholder("Номи реклама").fill(title);
      await manager
        .locator("#advertisement-form [name=priority]")
        .fill(String(priority));
      if (startsAt)
        await manager
          .locator("#advertisement-form [name=startsAt]")
          .fill(startsAt);
      await manager.locator("#advertisement-media-input").setInputFiles(image);
      await expect
        .poll(() =>
          manager
            .locator("#advertisement-media-preview img")
            .evaluate((el) => el.naturalWidth),
        )
        .toBeGreaterThan(0);
      await manager.locator("#advertisement-submit").click();
      await expect(
        manager
          .locator("#advertisements-list")
          .getByText(title, { exact: true }),
      ).toBeVisible();
    }
    await banner("Пешниҳоди якум", 10);
    await banner("Пешниҳоди дуюм", 10);
    const future = await manager.evaluate(() => {
      const date = new Date(Date.now() + 3600000);
      return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 19);
    });
    await banner("Танҳо дар оянда", 20, future);
    const scheduled = manager
      .locator("#advertisements-list article")
      .filter({ hasText: "Танҳо дар оянда" });
    await expect(scheduled).toContainText("Интизори нашр");
    const first = (await api("/api/advertisements")).body.advertisements;
    const move = manager
      .locator("#advertisements-list article")
      .filter({ hasText: first[1].title });
    await move.getByRole("button", { name: "↑ Боло" }).click();
    await expect
      .poll(
        async () =>
          (await api("/api/advertisements")).body.advertisements[0].id,
      )
      .toBe(first[1].id);
    const published = (await api("/api/advertisements")).body.advertisements;
    assert.deepEqual(published.map((ad) => ad.title).sort(), [
      "Пешниҳоди дуюм",
      "Пешниҳоди якум",
    ]);
    await page.reload();
    await expect(page.locator(".tfs-ad-hero h1")).toHaveText(
      published[0].title,
    );
    await expect
      .poll(() =>
        page.locator(".tfs-ad-image").evaluate((el) => el.naturalWidth),
      )
      .toBeGreaterThan(0);
    // CDP посылает реальный жест Chromium, включая pointer capture.
    const bannerBox = await page.locator(".tfs-ad-visual").boundingBox();
    const touch = await context.newCDPSession(page);
    const y = bannerBox.y + Math.min(80, bannerBox.height / 2);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: bannerBox.x + bannerBox.width - 9, y }],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: bannerBox.x + 70, y }],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(page.locator(".tfs-ad-hero h1")).toHaveText(
      published[1].title,
    );
    await page.getByRole("button", { name: "Рекламаи пешина" }).click();
    await expect(page.locator(".tfs-ad-hero h1")).toHaveText(
      published[0].title,
    );
    await page.getByRole("button", { name: "Рекламаи баъдӣ" }).click();
    await expect(page.locator(".tfs-ad-hero h1")).toHaveText(
      published[1].title,
    );
    await page.getByRole("button", { name: "Рекламаи пешина" }).click();
    await expect(page.locator(".tfs-ad-hero h1")).toHaveText(
      published[0].title,
    );
    await page
      .locator(".tfs-ad-hero")
      .getByRole("button", { name: "Менюро бинед" })
      .click();
    await expect(page.locator("#menu-products")).toBeInViewport();
    assert.equal(
      await page
        .locator(".tfs-ad-hero h1")
        .evaluate((el) => getComputedStyle(el).userSelect),
      "none",
    );
    assert.equal(
      await page
        .getByRole("searchbox")
        .evaluate((el) => getComputedStyle(el).userSelect),
      "text",
    );
    await page.getByRole("button", { name: "Чат", exact: true }).click();
    await page.getByLabel("Паём", { exact: true }).fill("Пурсиши муштарӣ");
    await page.getByLabel("Акс (то 3 МБ)").setInputFiles(image);
    await expect(
      page.getByRole("img", { name: "Пешнамоиши акс" }),
    ).toBeVisible();
    let dropped = false;
    const dropResponse = async (route) => {
      if (route.request().method() === "POST" && !dropped) {
        dropped = true;
        await route.fetch();
        await route.abort("connectionreset");
      } else await route.continue();
    };
    await page.route("**/api/mobile/chat/messages", dropResponse);
    await page.getByRole("button", { name: "Фиристодан", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Дубора фиристодан" }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "Дубора фиристодан" }).click();
    await expect(page.getByRole("img", { name: "Пешнамоиши акс" })).toHaveCount(
      0,
    );
    await page.unroute("**/api/mobile/chat/messages", dropResponse);
    await expect(
      page.getByRole("log").getByText("Пурсиши муштарӣ"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Асосӣ", exact: true }).click();
    await manager.bringToFront();
    const managerTab = manager.locator('[data-panel="chat-section"]');
    await expect(manager.locator("#support-badge")).toHaveText("1", {
      timeout: 12000,
    });
    await expect(manager.locator("#support-notice")).toBeVisible();
    await manager.locator("#support-notice-button").click();
    await expect(managerTab).toHaveClass(/active/);
    await manager
      .locator("#support-threads")
      .getByRole("button", { name: /Муштарии санҷиш/ })
      .click();
    await expect(
      manager
        .locator("#support-history")
        .getByText("Пурсиши муштарӣ", { exact: true }),
    ).toHaveCount(1);
    await manager
      .locator("#support-history")
      .getByRole("button", { name: "Кушодани акс" })
      .click();
    await expect(
      manager
        .locator("#support-history")
        .getByRole("img", { name: "Акси паём" }),
    ).toBeVisible();
    await manager.locator("#support-message").fill("Ҷавоби мудир");
    await manager.locator("#support-photo").setInputFiles(image);
    await expect(manager.locator("#support-preview")).toBeVisible();
    await manager.locator("#support-send").click();
    await expect(manager.locator("#support-history")).toContainText(
      "Ҷавоби мудир",
    );
    await page.bringToFront();
    await expect(
      page.getByRole("button", { name: "Паёми нав аз мудир" }),
    ).toBeVisible({ timeout: 16000 });
    await expect(
      page.getByRole("button", { name: /Чат · 1 паёми нохонда/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Паёми нав аз мудир" }).click();
    await expect(page.getByRole("log").getByText("Ҷавоби мудир")).toBeVisible();
    await page
      .getByRole("log")
      .locator("article")
      .filter({ hasText: "Ҷавоби мудир" })
      .getByRole("button", { name: "Кушодани акс" })
      .click();
    await expect(
      page.getByRole("log").getByRole("img", { name: "Акси паём" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Чат", exact: true }),
    ).toBeVisible({ timeout: 12000 });
    await expect(
      page.getByRole("log").getByText("Хонда шуд", { exact: true }),
    ).toBeVisible({ timeout: 12000 });
    const chatUser = await page.evaluate(
      () =>
        JSON.parse(sessionStorage.getItem("burger.cap.v1.mobileSession"))
          .customer.id,
    );
    const existingMessage = await page
      .getByRole("log")
      .getByText("Ҷавоби мудир")
      .elementHandle();
    const nextRequest = page.waitForRequest((request) =>
      request.url().includes("/api/mobile/chat/messages?after="),
    );
    await api(
      "/api/admin/chat/" + chatUser + "/messages",
      { clientId: randomUUID(), text: "Паёми дуюми мудир" },
      { Cookie: cookie },
    );
    await nextRequest;
    await expect(
      page.getByRole("log").getByText("Паёми дуюми мудир"),
    ).toBeVisible({ timeout: 14000 });
    assert.ok(
      await existingMessage.evaluate((element) => element.isConnected),
      "Delta refresh preserves mounted messages",
    );

    await manager.bringToFront();
    await expect(
      manager
        .locator("#support-history")
        .getByText("Хонда шуд", { exact: true }),
    ).toBeVisible({ timeout: 12000 });
    await page.bringToFront();
    await capture(page, "customer-tg-chat");
    await page.getByRole("button", { name: "Асосӣ", exact: true }).click();
    await adminContext.close();
    await page.screenshot({
      path: path.join(screenshots, "customer-tg-menu.png"),
    });
    const search = page.getByRole("searchbox", { name: "Ҷустуҷӯи хӯрок" });
    await search.fill("nothing-matches-123");
    await expect(
      page.getByText("Ҳеҷ чиз ёфт нашуд", { exact: true }),
    ).toBeVisible();
    await search.fill(products[0].name);
    await expect(page.locator(".product")).toHaveCount(1);
    await search.fill("");
    await expect(page.locator(".product")).toHaveCount(products.length);
    await page.getByRole("button", { name: "Бургерҳо", exact: true }).click();
    await expect(page.locator(".product")).toHaveCount(
      products.filter((p) => p.category === "burgers").length,
    );
    await page.getByRole("button", { name: "Ҳама", exact: true }).click();
    for (const width of [320, 390, 640, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
        "No horizontal overflow at " + width,
      );
      assert.equal(
        await page
          .locator(".products")
          .evaluate(
            (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
          ),
        2,
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole("button", {
        name: "Илова кардани " + products[0].name,
        exact: true,
      })
      .click();
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Сабад", exact: true })
      .click();
    await expect(page.locator(".cart-row")).toHaveCount(1);
    await page.screenshot({
      path: path.join(screenshots, "customer-tg-cart.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Ба расонидан", exact: false })
      .click();
    await expect(page.getByLabel("Суроғаи ин фармоиш")).toHaveValue(
      "Душанбе, Рӯдакӣ 10",
    );
    await page
      .getByLabel("Суроғаи ин фармоиш")
      .fill("Душанбе, Сино 25, хонаи 8");
    await capture(page, "customer-tg-checkout");
    await page.getByRole("button", { name: "Ҳисоб кардани маблағ" }).click();
    await expect(page.locator(".receipt-summary .grand")).toBeVisible();
    // Lose only the response, after the real server commits the order.
    let lost = false;
    await page.route("**/api/guest/orders", async (route) => {
      if (!lost) {
        lost = true;
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    });
    await page.getByRole("button", { name: "Тасдиқ — фармоиш додан" }).click();
    await expect(
      page.getByRole("button", { name: "Такрори бехатар" }),
    ).toBeEnabled();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Такрори бехатар" }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "Такрори бехатар" }).click();
    await expect(
      page.getByRole("heading", { name: "Пайгирии фармоиш", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Душанбе, Сино 25, хонаи 8", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Интизори қабули тарабхона", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".timeline-step.current")).toHaveCount(0);
    const orders = (await api("/api/orders", undefined, { Cookie: cookie }))
      .body;
    assert.equal(orders.length, 1, "Lost response retry creates one order");
    const order = orders[0];
    await page.screenshot({
      path: path.join(screenshots, "customer-tg-tracking.png"),
      fullPage: true,
    });
    await page.getByRole("button", { name: "QR-код", exact: true }).click();
    await expect(page.getByAltText("QR-коди фармоиш")).toBeVisible();
    await expect(page.locator(".qr-code-backup strong")).toHaveText(/^\d{6}$/);
    await expect(page.locator(".qr-customer")).toHaveText("Муштарии санҷиш");
    await page.screenshot({
      path: path.join(screenshots, "customer-tg-qr.png"),
      fullPage: true,
    });
    await page.clock.install();
    await page.clock.setSystemTime(Date.now() + 16 * 60 * 1000);
    await expect(page.getByAltText("QR-коди фармоиш")).toHaveCount(0, {
      timeout: 5000,
    });
    await expect(page.locator(".qr-code-backup")).toHaveCount(0);
    await page.clock.setSystemTime(Date.now());
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Профил", exact: true })
      .click();
    await expect(
      page.getByText("Душанбе, Рӯдакӣ 10", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Таҳрири маълумот", exact: true })
      .click();
    await page.getByLabel("Ном ва насаб", { exact: true }).fill("Муштарии нав");
    await page
      .getByLabel("Суроғаи доимӣ", { exact: true })
      .fill("Душанбе, Рӯдакӣ 99");
    await page.getByRole("button", { name: "Сабт кардани тағйирот" }).click();
    await expect(
      page.getByRole("heading", { name: "Муштарии нав", exact: true }),
    ).toBeVisible();
    await page.reload();
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Профил", exact: true })
      .click();
    await expect(
      page.getByText("Душанбе, Рӯдакӣ 99", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: path.join(screenshots, "customer-tg-profile.png"),
      fullPage: true,
    });
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Фармоишҳо", exact: true })
      .click();
    await page.locator(".history-row").first().click();
    // Phase 1: ONE real order passes through customer, admin and assigned courier.
    // Runs only against disposable SQLite or uniquely isolated LOCAL PostgreSQL.
    for (const status of [
      ORDER_STATUS.ACCEPTED,
      ORDER_STATUS.PREPARING,
      ORDER_STATUS.READY,
    ]) {
      await api(
        "/api/orders/" + order.id + "/status",
        { status },
        { Cookie: cookie },
        "PATCH",
      );
      await page.getByRole("button", { name: "Навсозӣ", exact: true }).click();
      await expect(page.locator(".tracking-card .status-pill")).toHaveText(
        status,
      );
    }

    const createdCourier = await api(
      "/api/admin/couriers",
      {
        name: "Курьери санҷишӣ",
        phone: "+992933445577",
        password: "Courier-Isolated-Password-123!",
      },
      { Cookie: cookie },
    );
    assert.equal(createdCourier.body.courier.ready, true);
    const courierId = createdCourier.body.courier.id;
    const courierLogin = await api("/api/courier/auth/login", {
      phone: "+992933445577",
      password: "Courier-Isolated-Password-123!",
    });
    const courierToken = courierLogin.body.token;
    const courierAuth = { Authorization: "Bearer " + courierToken };

    const dispatch = await api(
      "/api/admin/courier-assignments",
      { orderId: order.id, courierId },
      { Cookie: cookie },
    );
    assert.ok(dispatch.body);
    const courierJobs = (
      await api("/api/courier/orders", undefined, courierAuth)
    ).body.orders;
    assert.equal(
      courierJobs.length,
      1,
      "Only assigned customer order is visible",
    );
    assert.equal(courierJobs[0].id, order.id);
    await api("/api/courier/orders/" + order.id + "/accept", {}, courierAuth);
    await api("/api/courier/orders/" + order.id + "/pickup", {}, courierAuth);
    await page.getByRole("button", { name: "Навсозӣ", exact: true }).click();
    await expect(page.locator(".tracking-card .status-pill")).toHaveText(
      "Дар роҳ",
    );

    await page
      .getByRole("button", {
        name: "Ҷойгиршавии маро ба доставчик фирист",
        exact: false,
      })
      .click();
    await expect(
      page.getByText("Нуқтаи расонидан барои ин фармоиш фиристода шуд."),
    ).toBeVisible();
    const shared = (
      await api("/api/courier/orders/" + order.id, undefined, courierAuth)
    ).body.order;
    assert.equal(
      shared.customerLocation.latitude,
      38.58,
      "Assigned courier reads the agreed point from the database",
    );
    // Курьер работает в отдельном браузерном профиле и с собственной сессией API.
    const courierContext = await browser.newContext({
      viewport: { width: 360, height: 760 },
      isMobile: true,
      hasTouch: true,
      geolocation: { latitude: 38.582, longitude: 68.783, accuracy: 10 },
      permissions: ["geolocation"],
    });
    const courierPage = await courierContext.newPage();
    courierPage.on("pageerror", (error) => pageErrors.push(error.message));
    await courierPage.route("https://tile.openstreetmap.org/**", (route) =>
      route.abort(),
    );
    await courierPage.goto(courierFront);
    await expect(courierPage.getByLabel("Телефон курьера")).toBeVisible();
    await capture(courierPage, "courier-ru-login");
    await courierPage.getByLabel("Телефон курьера").fill("+992933445577");
    await courierPage
      .getByLabel("Пароль")
      .fill("Courier-Isolated-Password-123!");
    await courierPage
      .getByRole("button", { name: "Войти", exact: true })
      .click();
    await expect(courierPage.locator(".active-job .status")).toHaveText(
      "В пути",
    );
    await expect(
      courierPage
        .getByRole("region", { name: "Карта доставки" })
        .locator(".leaflet-marker-icon[title='Точка доставки']"),
    ).toBeVisible();
    await courierPage.getByRole("button", { name: "Включить GPS" }).click();
    await expect(
      courierPage.locator(".leaflet-marker-icon[title='Курьер']"),
    ).toBeVisible();
    await courierPage.evaluate(() => window.scrollTo(0, 0));
    await capture(courierPage, "courier-ru-delivery");
    await courierPage.getByRole("button", { name: "Остановить GPS" }).click();
    await expect(
      courierPage.locator(".leaflet-marker-icon[title='Курьер']"),
    ).toHaveCount(0);
    await courierPage.locator("[data-action=account]").click();
    await courierPage.getByLabel("Язык приложения").selectOption("tg");
    await expect(
      courierPage.getByRole("heading", { name: "Танзимот" }),
    ).toBeVisible();
    await capture(courierPage, "courier-tg-settings");
    await courierPage.reload();
    await expect(courierPage.locator("html")).toHaveAttribute("lang", "tg");
    await expect(courierPage.locator(".active-job .status")).toHaveText(
      "Дар роҳ",
    );
    await capture(courierPage, "courier-tg-delivery");
    await courierPage.locator("[data-action=open-scanner]").click();
    await expect(courierPage.getByLabel("Рамзи эҳтиётӣ")).toBeVisible();
    await capture(courierPage, "courier-tg-scanner");
    await courierContext.close();

    const locationPath = "/api/courier/orders/" + order.id + "/location";
    await api(
      locationPath,
      {
        latitude: 38.582,
        longitude: 68.781,
        accuracy: 11,
        capturedAt: Date.now(),
      },
      courierAuth,
    );
    const map = page.getByRole("region", { name: "Харитаи расонидан" });
    const marker = map.locator(".leaflet-marker-icon[title='Доставчик']");
    await expect(marker).toBeVisible({ timeout: 26000 });
    await expect(
      map.locator(".leaflet-marker-icon[title='Нуқтаи расонидан']"),
    ).toBeVisible();
    await map.getByRole("button", { name: "Наздиктар" }).click();
    await map.getByRole("button", { name: "Ба нуқтаҳо баргаштан" }).click();
    const handle = await marker.elementHandle();
    const initialTransform = await marker.evaluate(
      (element) => element.style.transform,
    );
    await api(
      locationPath,
      {
        latitude: 38.584,
        longitude: 68.783,
        accuracy: 9,
        capturedAt: Date.now(),
      },
      courierAuth,
    );
    await expect
      .poll(() => marker.evaluate((element) => element.style.transform), {
        timeout: 19000,
      })
      .not.toBe(initialTransform);
    assert.ok(
      await handle.evaluate((element) => element.isConnected),
      "GPS update moves the same Leaflet marker",
    );
    await context.setOffline(true);
    await expect(
      page.getByText("Пайвастшавӣ нест. Мавқеъ нав нест."),
    ).toBeVisible();
    await expect(marker).toHaveCount(0);
    await context.setOffline(false);
    await expect(marker).toBeVisible({ timeout: 12000 });
    await capture(page, "customer-tg-live-map");
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Профил" })
      .click();
    await page.getByLabel("Забони барнома").selectOption("ru");
    await expect(
      page.getByRole("heading", { name: "Настройки" }),
    ).toBeVisible();
    await capture(page, "customer-ru-settings");
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Заказы" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Мои заказы" }),
    ).toBeVisible();
    await capture(page, "customer-ru-orders");
    await page.locator(".history-row").first().click();
    await expect(page.locator(".tracking-card .status-pill")).toHaveText(
      "В пути",
    );
    await expect(
      page.locator(".leaflet-marker-icon[title='Курьер']"),
    ).toBeVisible({ timeout: 12000 });
    await capture(page, "customer-ru-live-map");
    await page.getByRole("button", { name: "QR-код", exact: true }).click();
    await expect(page.getByAltText("QR-код заказа")).toBeVisible();
    await capture(page, "customer-ru-qr");
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Чат" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Поддержка TFS" }),
    ).toBeVisible();
    await expect(page.getByRole("log").getByText("Ҷавоби мудир")).toBeVisible();
    await expect(
      page.getByRole("log").getByText("Прочитано", { exact: true }),
    ).toBeVisible();
    await capture(page, "customer-ru-chat");
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Главная" })
      .click();
    await expect(
      page.getByRole("searchbox", { name: "Поиск по меню" }),
    ).toBeVisible();
    await capture(page, "customer-ru-menu");
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Профиль" })
      .click();
    await page.getByLabel("Язык приложения").selectOption("tg");
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Фармоишҳо" })
      .click();
    await page.locator(".history-row").first().click();

    // The customer presents a fresh authenticated QR generated by the real API.
    await page.getByRole("button", { name: "QR-код", exact: true }).click();
    await expect(page.getByAltText("QR-коди фармоиш")).toBeVisible();
    const handoffCode = (
      await page.locator(".qr-code-backup strong").textContent()
    ).trim();
    assert.match(handoffCode, /^\d{6}$/);
    const deliveryBase = "/api/courier/orders/" + order.id;
    const rejected = await fetch(backend + deliveryBase + "/delivered", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...courierAuth },
      body: JSON.stringify({
        backupCode: handoffCode === "000000" ? "000001" : "000000",
      }),
    });
    assert.equal(
      rejected.status,
      403,
      "Wrong handoff code cannot complete order",
    );
    const verified = await api(
      deliveryBase + "/verify-qr",
      { backupCode: handoffCode },
      courierAuth,
    );
    assert.equal(
      verified.body.match,
      true,
      "Courier confirms matching customer QR",
    );
    const delivered = await api(
      deliveryBase + "/delivered",
      { backupCode: handoffCode },
      courierAuth,
    );
    assert.equal(delivered.body.status, "Расонида шуд");
    assert.equal(delivered.body.needsCustomerConfirmation, true);
    const reused = await fetch(backend + deliveryBase + "/verify-qr", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...courierAuth },
      body: JSON.stringify({ backupCode: handoffCode }),
    });
    assert.equal(
      reused.status,
      409,
      "Completed delivery cannot rescan handoff code",
    );
    const courierReadiness = (
      await api("/api/admin/couriers", undefined, { Cookie: cookie })
    ).body.couriers;
    assert.equal(courierReadiness.length, 1);
    assert.equal(courierReadiness[0].busy, true);
    await api("/api/courier/availability", { ready: true }, courierAuth);
    const nowFree = (
      await api("/api/admin/couriers", undefined, { Cookie: cookie })
    ).body.couriers;
    assert.equal(nowFree[0].busy, false, "Courier is available after delivery");

    await page
      .getByRole("button", { name: "Пайгирии фармоиш", exact: true })
      .click();
    await page.getByRole("button", { name: "Навсозӣ", exact: true }).click();
    await expect(page.locator(".tracking-card .status-pill")).toHaveText(
      "Расонида шуд",
    );
    await expect(
      page.getByRole("button", { name: "QR-код", exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Қабул кардам", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Чӣ хел буд?", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "5 ситора", exact: true }).click();
    await page.getByRole("button", { name: "Бале", exact: true }).click();
    await page
      .getByLabel("Фикру мулоҳиза", { exact: true })
      .fill("Бисёр болаззат, ташаккур!");
    // A status update must not destroy the review draft.
    await page.getByRole("button", { name: "Навсозӣ", exact: true }).click();
    await expect(
      page.getByLabel("Фикру мулоҳиза", { exact: true }),
    ).toHaveValue("Бисёр болаззат, ташаккур!");
    await page
      .getByRole("button", { name: "Ирсоли баҳо", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Ташаккур барои баҳо!", exact: true }),
    ).toBeVisible();
    const updated = (await api("/api/orders", undefined, { Cookie: cookie }))
      .body[0];
    assert.equal(updated.received, true);
    assert.equal(updated.review.rating, 5);
    await context.setOffline(true);
    await expect(
      page.getByRole("status").filter({ hasText: "Интернет нест" }),
    ).toBeVisible();
    await context.setOffline(false);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Профил", exact: true })
      .click();
    const quality = page.getByLabel("Сифати интерфейс");
    await quality.selectOption("light");
    await expect(page.locator("html")).toHaveAttribute(
      "data-interface-quality",
      "light",
    );
    await quality.selectOption("standard");
    await expect(page.locator("html")).toHaveAttribute(
      "data-interface-quality",
      "standard",
    );
    await page
      .getByRole("button", { name: "Аз ҳисоб баромадан", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Ворид шудан", exact: true }),
    ).toBeVisible();
    await page
      .getByLabel("Рақами телефон", { exact: true })
      .fill("+992901234567");
    await page
      .getByLabel("Парол", { exact: true })
      .fill("Customer-Test-Password-123!");
    await page
      .getByRole("button", { name: "Ворид шудан", exact: true })
      .click();
    await expect(page.locator(".product")).toHaveCount(products.length);
    const session = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("burger.cap.v1.mobileSession")),
    );
    await api(
      "/api/mobile/auth/logout",
      {},
      { Authorization: "Bearer " + session.token },
    );
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Фармоишҳо", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Нав кардани рӯйхат", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Ворид шудан", exact: true }),
    ).toBeVisible();
    assert.deepEqual(pageErrors, [], "No React/browser errors");
    console.log(
      "BURGER Phase 1 E2E passed: real customer registration + checkout, admin acceptance + assignment, courier pickup + QR handoff, one-time verification, customer receipt + review, free/busy status, offline/logout, published banners, chat with photos and unread notifications, and responsive UI.",
    );
    console.log("Screenshots: " + screenshots);
  } finally {
    if (browser) await browser.close();
    for (const child of children.reverse())
      if (child.exitCode === null) {
        child.kill("SIGTERM");
        await once(child, "exit");
      }
    if (pool) {
      if (schema) await pool.query(`DROP SCHEMA ${schema} CASCADE`);
      await pool.end();
    }
    // Keep screenshots, remove disposable personal data and SQLite database.
    for (const file of await fs.readdir(dir))
      if (file !== "screenshots")
        await fs.rm(path.join(dir, file), { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
