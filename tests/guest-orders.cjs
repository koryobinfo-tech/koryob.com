// Full HTTP checkout/admin flow in an isolated disposable server directory.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { DatabaseSync } = require("node:sqlite");
const { randomBytes } = require("node:crypto");
const { Pool } = require("pg");
const root = path.resolve(__dirname, "..");
const key = () => randomBytes(32).toString("hex");
async function run() {
  await fs.mkdir(path.join(root, "work"), { recursive: true });
  const dir = await fs.mkdtemp(path.join(root, "work", "guest-test-"));
  let child, pool, schema;
  const databaseUrl = process.env.TEST_DATABASE_URL || "";
  if (
    databaseUrl &&
    !["localhost", "127.0.0.1", "::1"].includes(new URL(databaseUrl).hostname)
  )
    throw new Error("Only disposable local PostgreSQL is allowed.");
  let url = databaseUrl;
  if (databaseUrl) {
    pool = new Pool({ connectionString: databaseUrl });
    schema = `guest_test_${key().slice(0, 16)}`;
    await pool.query(`CREATE SCHEMA ${schema}`);
    const parsed = new URL(databaseUrl);
    parsed.searchParams.set("options", `-c search_path=${schema},public`);
    url = parsed.href;
  }
  const base = `http://127.0.0.1:${5700 + Math.floor(Math.random() * 300)}`;
  let log = "";
  async function start() {
    child = spawn(process.execPath, ["server.js"], {
      cwd: dir,
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: new URL(base).port,
        DATABASE_URL: url,
        PG_SSL: "false",
        TRUST_PROXY_HOPS: "0",
        ALLOWED_ORIGIN: base,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (data) => (log += data));
    child.stderr.on("data", (data) => (log += data));
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error(log);
      try {
        if ((await fetch(`${base}/health`)).ok) return;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("Server timeout: " + log);
  }
  async function stop() {
    if (child?.exitCode === null) {
      child.kill("SIGTERM");
      await once(child, "exit");
    }
  }
  async function api(
    route,
    body,
    headers = {},
    method = body ? "POST" : "GET",
  ) {
    const res = await fetch(base + route, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, data: await res.json(), headers: res.headers };
  }
  try {
    for (const file of await fs.readdir(root))
      if (/\.(js|html|css)$/.test(file))
        await fs.copyFile(path.join(root, file), path.join(dir, file));
    await start();
    const adminBefore = await (await fetch(base + "/admin.html")).text();
    assert.equal(
      adminBefore,
      await fs.readFile(path.join(root, "admin.html"), "utf8"),
    );
    const admin = await api("/api/admin/setup", {
      username: "test-admin",
      password: "Test-only-long-pass-1!",
      confirmPassword: "Test-only-long-pass-1!",
    });
    assert.equal(admin.status, 201, JSON.stringify(admin.data));
    const cookie = admin.headers.get("set-cookie").split(";")[0];
    // Test fixture is created through the real admin API in the disposable database.
    assert.equal(
      (
        await api(
          "/api/products",
          {
            name: "Integration fixture",
            image: "https://example.com/test.png",
            price: 12.5,
            category: "burgers",
          },
          { Cookie: cookie },
        )
      ).status,
      201,
    );
    const products = (await api("/api/products")).data;
    const items = [{ id: products[0].id, quantity: 2 }];
    // Phase 3: protected stock toggles and business-hours enforcement on real HTTP API.
    assert.equal((await api('/api/admin/promo-codes')).status,401);
    assert.equal((await api('/api/products/'+encodeURIComponent(products[0].id)+'/availability',
      {available:false}, {}, 'PATCH')).status,401);
    assert.equal((await api('/api/products/'+encodeURIComponent(products[0].id)+'/availability',
      {available:false}, {Cookie:cookie}, 'PATCH')).status,200);
    const unavailableList=(await api('/api/products')).data;
    assert.equal(unavailableList[0].available,false);
    assert.equal((await api('/api/guest/quote',{items})).status,409,
      'Sold out item must not be quoted');
    assert.equal((await api('/api/products/'+encodeURIComponent(products[0].id)+'/availability',
      {available:true}, {Cookie:cookie}, 'PATCH')).status,200);
    assert.equal((await api('/api/products')).data[0].available,true);

    const dayParts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Dushanbe',
      weekday:'short'}).formatToParts(new Date());
    const weekday={Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6}[dayParts.find(p=>p.type==='weekday').value];
    const closedSchedule={enabled:true,open:'00:00',close:'00:00',
      days:[(weekday+1)%7]};
    assert.equal((await api('/api/settings/business-hours',closedSchedule,
      {Cookie:cookie})).status,200);
    assert.equal((await api('/api/settings')).data.business.isOpen,false);
    assert.equal((await api('/api/guest/quote',{items})).status,409,
      'Closed restaurant must refuse checkout before payment');
    assert.equal((await api('/api/settings/business-hours',{
      enabled:false,open:'09:00',close:'22:00',days:[0,1,2,3,4,5,6]
    },{Cookie:cookie})).status,200);
    assert.equal((await api('/api/settings')).data.business.isOpen,true);

    assert.equal((await api('/api/admin/promo-codes',{
      code:'BURGER10',active:true,percent:10,minSubtotal:0,expiresOn:null
    },{Cookie:cookie})).status,200);
    assert.equal((await api('/api/guest/quote',{items,promoCode:'INVALID'})).status,409);
    const promoQuote=await api('/api/guest/quote',{items,promoCode:'BURGER10'});
    assert.equal(promoQuote.status,200);
    assert.ok(promoQuote.data.quote.discountAmount>0);
    assert.equal(promoQuote.data.quote.promoCode,'BURGER10');
    assert.equal((await api('/api/settings')).data.promoCodes,undefined,
      'Private promo registry must not leak in public settings');
    assert.equal((await api('/api/admin/promo-codes/BURGER10',undefined,
      {Cookie:cookie},'DELETE')).status,200);

    const quoted = await api("/api/guest/quote", { items });
    assert.equal(quoted.status, 200);
    assert.equal(
      quoted.data.quote.subtotal,
      (Math.round(Number(products[0].price) * 100) * 2) / 100,
    );
    assert.equal(
      (
        await api("/api/guest/quote", {
          items: [{ id: "missing", quantity: 1 }],
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await api("/api/guest/quote", {
          items: [{ id: products[0].id, quantity: 1.2 }],
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await api("/api/guest/quote", {
          items: [
            { id: products[0].id, quantity: 60 },
            { id: products[0].id, quantity: 60 },
          ],
        })
      ).status,
      400,
    );
    const body = {
      items: [{ ...items[0], price: 0.01 }],
      quoteId: quoted.data.quote.quoteId,
      customer: {
        name: "Тестовый клиент",
        phone: "+992901234567",
        address: "Душанбе, тестовый адрес 12",
      },
      comment: "Позвонить у подъезда",
      paymentMethod: "cash",
      totalPrice: 0.01,
    };
    const headers = { "Idempotency-Key": key(), "X-Order-Token": key() };
    assert.equal(
      (await api("/api/guest/orders", { ...body, customer: {} }, headers))
        .status,
      400,
    );
    assert.equal(
      (await api("/api/guest/orders", { ...body, quoteId: "stale" }, headers))
        .status,
      409,
    );
    const pair = await Promise.all([
      api("/api/guest/orders", body, headers),
      api("/api/guest/orders", body, headers),
    ]);
    assert.deepEqual(pair.map((r) => r.status).sort(), [200, 201]);
    const order = pair[0].data.order;
    assert.equal(order.id, pair[1].data.order.id);
    assert.equal(order.totalPrice, quoted.data.quote.totalPrice);
    assert.ok(order.orderNumber >= 1001);
    assert.equal(order.items[0].price, products[0].price);
    assert.equal(
      (
        await api(
          "/api/guest/orders",
          { ...body, comment: "different" },
          headers,
        )
      ).status,
      409,
    );
    const route = `/api/guest/orders/${order.id}`;
    assert.equal((await api(route)).status, 404);
    assert.equal(
      (await api(route, undefined, { Authorization: `Bearer ${key()}` }))
        .status,
      404,
    );
    const status = await api(route, undefined, {
      Authorization: `Bearer ${headers["X-Order-Token"]}`,
    });
    assert.equal(status.status, 200);
    assert.equal(status.data.order.customer, undefined);
    const all = await api("/api/orders", undefined, { Cookie: cookie });
    assert.equal(all.data.length, 1);
    assert.equal(all.data[0].customer.phone, body.customer.phone);
    assert.equal(all.data[0].customerNote, body.comment);
    assert.ok(
      all.data[0].customer.address.includes(body.comment),
      "Guest comment must be visible in the unchanged admin page",
    );
    assert.equal(
      (
        await api(
          `/api/products/${items[0].id}`,
          { price: Number(products[0].price) + 1 },
          { Cookie: cookie },
          "PATCH",
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await api("/api/guest/orders", body, {
          "Idempotency-Key": key(),
          "X-Order-Token": key(),
        })
      ).status,
      409,
      "Changed server prices require confirmation",
    );
    assert.equal((await api("/api/orders")).status, 401);
    assert.equal((await api("/api/orders", { items })).status, 401); // Existing customer API unchanged.
    const orderStatusPath = `/api/orders/${order.id}/status`;
    assert.equal((await api(orderStatusPath,{status:"Дар роҳ"},{Cookie:cookie},"PATCH")).status,
      409,"Admins cannot bypass courier pickup");
    assert.equal((await api(orderStatusPath,{status:"Расонида шуд"},{Cookie:cookie},"PATCH")).status,
      409,"Admins cannot mark delivered without QR proof");
    assert.equal((await api(orderStatusPath,{status:"Омода барои гирифтан"},{Cookie:cookie},"PATCH")).status,
      409,"Kitchen steps cannot be skipped");
    assert.equal((await api(`/api/orders/${order.id}/accept`,undefined,{Cookie:cookie},"PATCH")).status,
      200,"Admin accepts new order");
    assert.equal((await api(orderStatusPath,{status:"Дар тайёркунӣ"},{Cookie:cookie},"PATCH")).status,200);
    assert.equal((await api(orderStatusPath,{status:"Омода барои гирифтан"},{Cookie:cookie},"PATCH")).status,200);
    assert.equal((await api(`/api/orders/${order.id}/accept`,undefined,{Cookie:cookie},"PATCH")).status,
      409,"Accept route cannot move ready order backwards");
    assert.equal(
      (
        await api(route, undefined, {
          Authorization: `Bearer ${headers["X-Order-Token"]}`,
        })
      ).data.order.status,
      "Омода барои гирифтан",
    );
    await stop();
    await start();
    assert.equal(
      (await api("/api/guest/orders", body, headers)).data.order.id,
      order.id,
    );
    assert.equal(
      (
        await api(route, undefined, {
          Authorization: `Bearer ${headers["X-Order-Token"]}`,
        })
      ).data.order.status,
      "Омода барои гирифтан",
    );
    if (!pool) {
      const db = new DatabaseSync(path.join(dir, "burger.db"));
      assert.equal(db.prepare("SELECT COUNT(*) n FROM orders").get().n, 1);
      assert.equal(db.prepare("SELECT COUNT(*) n FROM customers").get().n, 0);
      const stored = db.prepare("SELECT * FROM guest_checkouts").get();
      assert.notEqual(stored.token_hash, headers["X-Order-Token"]);
      db.close();
    }
    let limited = false;
    for (let i = 0; i < 12; i++) {
      const result = await api(
        "/api/guest/orders",
        { ...body, quoteId: "bad" },
        { "Idempotency-Key": key(), "X-Order-Token": key() },
      );
      if (result.status === 429) {
        limited = true;
        break;
      }
    }
    assert.ok(limited, "Guest order requests must be rate limited");
    for (const file of ["/guest-orders.js", "/mobile/App.js", "/burger.db"])
      assert.equal((await fetch(base + file)).status, 404);
    console.log(
      `Guest checkout ${pool ? "PostgreSQL" : "SQLite"} passed: pricing, validation, concurrent retries, persistence/restart, private status, admin updates, rate limits, protected files.`,
    );
  } finally {
    await stop();
    if (pool) {
      await pool.query(`DROP SCHEMA ${schema} CASCADE`);
      await pool.end();
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
