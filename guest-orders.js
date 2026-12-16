// Guest checkout shares the orders/order_items tables and can optionally link an authenticated mobile customer.
const crypto = require("node:crypto");
const { rateLimit } = require("express-rate-limit");
const {serviceStatus, productAvailable} = require("./service-policy");
const {resolvePromo} = require("./promo-codes");
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const fail = (status, message) => Object.assign(new Error(message), { status });
const minor = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000)
    throw fail(503, "Некорректная цена в настройках сервера.");
  return Math.round(n * 100);
};
function quoteOrder(items, products, settings, promoCode = '') {
  if (!serviceStatus(settings?.businessHours).isOpen)
    throw fail(409, "Тарабхона ҳоло баста аст. Лутфан дар вақти корӣ фармоиш диҳед.");
  if (!Array.isArray(items) || items.length < 1 || items.length > 50)
    throw fail(400, "В корзине должно быть от 1 до 50 товаров.");
  const quantities = new Map();
  for (const item of items) {
    if (
      typeof item?.id !== "string" ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 99
    )
      throw fail(400, "Некорректный товар или количество.");
    const count = (quantities.get(item.id) || 0) + item.quantity;
    if (count > 99) throw fail(400, "Не более 99 единиц одного товара.");
    quantities.set(item.id, count);
  }
  const lines = [...quantities]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, quantity]) => {
      const product = products.find((p) => String(p.id) === id);
      if (!product || !productAvailable(settings,id))
        throw fail(409, "Маҳсулот ҳоло дастрас нест. Каталогро нав кунед.");
      return {
        id,
        name: product.name,
        price: minor(product.price) / 100,
        quantity,
      };
    });
  const subtotalMinor = lines.reduce(
    (sum, p) => sum + minor(p.price) * p.quantity,
    0,
  );
  let appliedPromo = null;
  try { appliedPromo = resolvePromo(settings.promoCodes, promoCode, subtotalMinor); }
  catch (error) { throw fail(409, error.message); }
  const percent = appliedPromo ? appliedPromo.percent :
    (settings.sale?.active ? Number(settings.sale.percent) : 0);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100)
    throw fail(503, "Ошибка настроек скидки.");
  const discountMinor = Math.round((subtotalMinor * percent) / 100);
  const threshold = settings.delivery?.freeDeliveryThreshold;
  const deliveryMinor =
    threshold != null && subtotalMinor >= minor(threshold)
      ? 0
      : minor(settings.delivery?.fee ?? 0);
  const result = {
    items: lines,
    subtotal: subtotalMinor / 100,
    discountAmount: discountMinor / 100,
    ...(appliedPromo ? {promoCode:appliedPromo.code,promoPercent:appliedPromo.percent}: {}),
    deliveryFee: deliveryMinor / 100,
    totalPrice: (subtotalMinor - discountMinor + deliveryMinor) / 100,
    currency: "TJS",
  };
  return { ...result, quoteId: hash(JSON.stringify(result)) };
}
function validateCustomer(body) {
  const text = (value, min, max, label) => {
    if (
      typeof value !== "string" ||
      value.trim().length < min ||
      value.trim().length > max ||
      /[\x00-\x1f<>]/.test(value)
    )
      throw fail(400, `Проверьте поле «${label}».`);
    return value.trim();
  };
  const name = text(body.customer?.name, 2, 80, "Имя");
  const phone = text(body.customer?.phone, 9, 25, "Телефон").replace(
    /[\s()-]/g,
    "",
  );
  if (!/^\+?[0-9]{9,15}$/.test(phone))
    throw fail(400, "Введите корректный номер телефона.");
  const address = text(body.customer?.address, 5, 300, "Адрес");
  const customerNote = text(body.comment ?? "", 0, 500, "Комментарий");
  if (body.paymentMethod !== "cash")
    throw fail(400, "Доступна оплата наличными при получении.");
  return { customer: { name, phone, address }, customerNote };
}
async function initializeGuestSchema(db, pool) {
  const sql = `CREATE TABLE IF NOT EXISTS guest_checkouts (
        key_hash TEXT PRIMARY KEY, request_hash TEXT NOT NULL, token_hash TEXT NOT NULL,
        order_id ${pool ? "UUID" : "TEXT"} NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE
    )`;
  if (pool) await pool.query(sql);
  else db.exec(sql);
}
function registerGuestRoutes(app, context) {
  const limiter = (limit, windowMs) =>
    rateLimit({
      limit,
      windowMs,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: { message: "Слишком много запросов. Попробуйте позже." },
    });
  app.use("/api/guest", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.post("/api/guest/quote", limiter(60, 60_000), (req, res, next) => {
    try {
      res.json({
        quote: quoteOrder(
          req.body?.items,
          context.products(),
          context.settings(),
          req.body?.promoCode || '',
        ),
      });
    } catch (error) {
      next(error);
    }
  });
  app.post(
    "/api/guest/orders",
    limiter(10, 10 * 60_000),
    async (req, res, next) => {
      let client;
      let transaction = false;
      try {
        const key = req.get("Idempotency-Key") || "";
        const token = req.get("X-Order-Token") || "";
        if (!/^[a-f0-9]{64}$/.test(key) || !/^[a-f0-9]{64}$/.test(token))
          throw fail(400, "Некорректный ключ заказа.");
        const body = req.body || {};
        const mobileToken = req.get("X-Customer-Token") || "";
        const mobileCustomer = mobileToken
          ? await context.mobileAuth.findByToken(mobileToken)
          : null;
        if (mobileToken && !mobileCustomer)
          throw fail(401, "Воридшавӣ ба ҳисоб анҷом ёфт. Аз нав ворид шавед.");
        const details = validateCustomer(body);
        if (mobileCustomer) {
          details.customer.name = mobileCustomer.name;
          details.customer.phone = mobileCustomer.phone;
        }
        const keyHash = hash(key),
          tokenHash = hash(token);
        const requestHash = hash(
          JSON.stringify({
            items: body.items,
            quoteId: body.quoteId,
            promoCode: body.promoCode || '',
            ...details,
            customerId: mobileCustomer?.id || null,
            tokenHash,
          }),
        );
        const pool = context.pool();
        const db = context.db;
        client = pool ? await pool.connect() : null;
        if (client) {
          await client.query("BEGIN");
          transaction = true;
          // Cross-process serialization of retries; the unique key is durable too.
          await client.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            [keyHash],
          );
        } else {
          db.exec("BEGIN IMMEDIATE");
          transaction = true;
        }
        const existing = client
          ? (
              await client.query(
                "SELECT * FROM guest_checkouts WHERE key_hash = $1",
                [keyHash],
              )
            ).rows[0]
          : db
              .prepare("SELECT * FROM guest_checkouts WHERE key_hash = ?")
              .get(keyHash);
        if (existing) {
          if (existing.request_hash !== requestHash)
            throw fail(409, "Этот ключ уже использован для другого заказа.");
          const row = client
            ? (
                await client.query("SELECT * FROM orders WHERE id = $1", [
                  existing.order_id,
                ])
              ).rows[0]
            : db
                .prepare("SELECT * FROM orders WHERE id = ?")
                .get(existing.order_id);
          if (client) await client.query("COMMIT");
          else db.exec("COMMIT");
          transaction = false;
          return res.json({ order: publicOrder(row), replayed: true });
        }
        const quote = quoteOrder(
          body.items,
          context.products(),
          context.settings(),
          body.promoCode || '',
        );
        if (body.quoteId !== quote.quoteId)
          throw fail(
            409,
            "Цены или доставка изменились. Проверьте обновлённую сумму.",
          );
        const id = crypto.randomUUID();
        const orderNumber = client
          ? Number(
              (await client.query("SELECT nextval('order_number_seq') AS n"))
                .rows[0].n,
            )
          : Number(
              db
                .prepare(
                  "SELECT COALESCE(MAX(order_number),1000)+1 AS n FROM orders",
                )
                .get().n,
            );
        const order = {
          ...quote,
          ...details,
          id,
          orderNumber,
          time: new Date().toLocaleString("tg-TJ"),
          createdAt: new Date().toISOString(),
          customerId: mobileCustomer?.id || null,
          paymentMethod: "cash",
          paymentStatus: "Нақдӣ ҳангоми расонидан",
          status: "Нав",
        };
        const values = [
          id,
          orderNumber,
          JSON.stringify(order.items),
          order.totalPrice,
          order.time,
          order.createdAt,
          JSON.stringify(order.customer),
          order.paymentMethod,
          order.paymentStatus,
          order.status,
          order.deliveryFee,
          order.discountAmount,
          order.customerNote,
          order.customerId,
        ];
        const columns =
          "id,order_number,items,total_price,time,created_at,customer,payment_method,payment_status,status,delivery_fee,discount_amount,customer_note,customer_id";
        if (client)
          await client.query(
            `INSERT INTO orders(${columns}) VALUES(${values.map((_, i) => "$" + (i + 1)).join(",")})`,
            values,
          );
        else
          db.prepare(
            `INSERT INTO orders(${columns}) VALUES(${values.map(() => "?").join(",")})`,
          ).run(...values);
        for (const [index, item] of order.items.entries()) {
          const args = [
            crypto.randomUUID(),
            id,
            index,
            item.id,
            item.name,
            item.quantity,
            item.price,
            (minor(item.price) * item.quantity) / 100,
          ];
          const columns =
            "id,order_id,line_number,product_id,product_name,quantity,unit_price,line_total";
          if (client)
            await client.query(
              `INSERT INTO order_items(${columns}) VALUES(${args.map((_, i) => "$" + (i + 1)).join(",")})`,
              args,
            );
          else
            db.prepare(
              `INSERT INTO order_items(${columns}) VALUES(${args.map(() => "?").join(",")})`,
            ).run(...args);
        }
        if (client) {
          await client.query(
            "INSERT INTO guest_checkouts VALUES($1,$2,$3,$4)",
            [keyHash, requestHash, tokenHash, id],
          );
          await client.query("COMMIT");
        } else {
          db.prepare("INSERT INTO guest_checkouts VALUES(?,?,?,?)").run(
            keyHash,
            requestHash,
            tokenHash,
            id,
          );
          db.exec("COMMIT");
        }
        transaction = false;
        context.orders.push(order); // Existing admin endpoints see the same order shape.
        res
          .status(201)
          .json({
            order: {
              id,
              orderNumber,
              status: order.status,
              ...quote,
              createdAt: order.createdAt,
              paymentMethod: "cash",
            },
          });
      } catch (error) {
        if (transaction) {
          if (client) await client.query("ROLLBACK");
          else context.db.exec("ROLLBACK");
        }
        next(error);
      } finally {
        client?.release();
      }
    },
  );
  app.get(
    "/api/guest/orders/:id",
    limiter(120, 60_000),
    async (req, res, next) => {
      try {
        const token = (req.get("Authorization") || "").replace(/^Bearer /, "");
        if (
          !/^[a-f0-9]{64}$/.test(token) ||
          !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(
            req.params.id,
          )
        )
          throw fail(404, "Заказ не найден.");
        const sql =
          "SELECT o.* FROM orders o JOIN guest_checkouts g ON g.order_id=o.id WHERE o.id=";
        const pool = context.pool();
        const row = pool
          ? (
              await pool.query(sql + "$1 AND g.token_hash=$2", [
                req.params.id,
                hash(token),
              ])
            ).rows[0]
          : context.db
              .prepare(sql + "? AND g.token_hash=?")
              .get(req.params.id, hash(token));
        if (!row) throw fail(404, "Заказ не найден.");
        res.json({ order: publicOrder(row) });
      } catch (error) {
        next(error);
      }
    },
  );
  app.use("/api/guest", (error, req, res, next) => {
    if (!error.status) console.error("Guest checkout failed:", error.message);
    res
      .status(error.status || 503)
      .json({
        message: error.status
          ? error.message
          : "Сервер временно недоступен. Повторите запрос с тем же ключом.",
      });
  });
}
function publicOrder(row) {
  return {
    id: row.id,
    orderNumber: Number(row.order_number),
    items: typeof row.items === "string" ? JSON.parse(row.items) : row.items,
    totalPrice: Number(row.total_price),
    deliveryFee: Number(row.delivery_fee),
    discountAmount: Number(row.discount_amount),
    currency: "TJS",
    status: row.status,
    paymentMethod: row.payment_method,
    createdAt: row.created_at,
  };
}
module.exports = { registerGuestRoutes, initializeGuestSchema, quoteOrder };
