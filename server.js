require('dotenv').config();

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { DatabaseSync } = require('node:sqlite');
const { migratePostgresSchema, migrateSqliteSchema } = require('./database-schema');
const defaultProducts = require('./default-products');
const {normalizeHours, serviceStatus, productAvailable} = require('./service-policy');
const {createAdminTwoFactor,initializeAdminTwoFactor} = require('./admin-two-factor');
const {createAdminSessionStore,initializeAdminSessionStore,ADMIN_SESSION_TTL_MS} = require('./admin-session-store');
const {ORDER_STATUS,checkAdminTransition} = require('./order-lifecycle');
const {validatePromo, normalizeCode} = require('./promo-codes');
const { registerGuestRoutes, initializeGuestSchema } = require('./guest-orders');
const { createMobileAuth, initializeMobileAuthSchema } = require('./mobile-auth');
const { createMobileDelivery, initializeMobileDeliverySchema } = require('./mobile-delivery');
const { createCashReconciliation, initializeCashReconciliation } = require('./cash-reconciliation');
const { createCourierSystem, initializeCourierSchema } = require('./courier-system');
const { createCustomerOrderQr, initializeCustomerOrderQr } = require('./customer-order-qr');
const { createAdminBackground, initializeAdminBackground } = require('./admin-background');
const {createProductMedia,initializeProductMediaSchema,normalizeMediaUrl} = require('./product-media');
const { registerAdvertisements } = require('./advertisements');
const { createChatPush, initializeChatPush } = require('./chat-push');
const { createSupportChat, initializeSupportChat, isChatSend } = require('./support-chat');
const { createSmartPayProvider } = require('./smartpay');
const { normalizeWebhookPayload, processPaymentWebhook, verifyWebhookSignature } = require('./payment-webhook');

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
// Render provides a trusted HTTPS origin for its assigned .onrender.com domain.
// An explicit ALLOWED_ORIGIN overrides this when a custom domain is configured.
const renderUrl = process.env.RENDER === 'true' ? (process.env.RENDER_EXTERNAL_URL || '') : '';
const renderOrigin = /^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(renderUrl) ? renderUrl : '';
const allowedOrigin = (process.env.ALLOWED_ORIGIN || renderOrigin).trim();
const proxyHops = process.env.TRUST_PROXY_HOPS === undefined
    ? 0
    : Number(process.env.TRUST_PROXY_HOPS);
if (isProduction && !allowedOrigin) {
    throw new Error('ALLOWED_ORIGIN must be configured in production.');
}
if (!Number.isInteger(proxyHops) || proxyHops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.');
}
if (proxyHops > 0) app.set('trust proxy', proxyHops);
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.tailwindcss.com', 'https://cdnjs.cloudflare.com'],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com', 'https://fonts.googleapis.com'],
            imgSrc: ["'self'", 'blob:', 'data:', 'https:'],
            mediaSrc: ["'self'", 'blob:', 'https:'],
            fontSrc: ["'self'", 'data:', 'https://cdnjs.cloudflare.com', 'https://fonts.gstatic.com'],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
            formAction: ["'self'"],
            frameAncestors: ["'none'"]
        }
    }
}));
app.use(cors({
    origin(origin, callback) {
        callback(null, !origin || origin === allowedOrigin);
    },
    credentials: true
}));
const parseJson = bodyParser.json({
    limit: '64kb',
    verify(req, res, buffer) {
        req.rawBody = Buffer.from(buffer);
    }
});
app.use((req, res, next) => isChatSend(req) ? next() : parseJson(req, res, next));
app.use('/uploads/advertisements', (req, res) => res.status(404).end());
const publicAssetFiles = new Map([
    ['/', 'index.html'],
    ['/showcase.js','showcase.js'],
    ['/branding/tfs-customer.webp','branding/tfs-customer.webp'],
    ['/branding/tfs-courier.webp','branding/tfs-courier.webp'],
    ['/index.html', 'index.html'],
    ['/admin.html', 'admin.html'],
    ['/admin-premium.css', 'admin-premium.css'],
    ['/admin-analytics-core.js', 'admin-analytics-core.js'],
    ['/admin-dashboard.js', 'admin-dashboard.js'],
    ['/admin-order-alerts-core.js', 'admin-order-alerts-core.js'],
    ['/admin-order-alerts.js', 'admin-order-alerts.js'],
    ['/admin-order-alerts.css', 'admin-order-alerts.css'],
    ['/admin-support-chat.js', 'admin-support-chat.js'],
    ['/admin-advertisements.js', 'admin-advertisements.js'],
    ['/admin-support-chat.css', 'admin-support-chat.css'],
    ['/admin-background-ui.js', 'admin-background-ui.js'],
    ['/admin-glass.css', 'admin-glass.css'],
    ['/admin-couriers.js', 'admin-couriers.js'],
    ['/admin-promo-ui.js', 'admin-promo-ui.js'],
    ['/admin-kitchen.js', 'admin-kitchen.js'],
    ['/admin-cash-ui.js', 'admin-cash-ui.js'],
    ['/admin-two-factor-ui.js', 'admin-two-factor-ui.js'],
    ['/style.css', 'style.css'],
    ['/script.js', 'script.js'],
    ['/default-products.js', 'default-products.js']
]);
app.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) return next();
    const assetFile = publicAssetFiles.get(req.path);
    if (!assetFile) return next();
    res.sendFile(path.join(__dirname, assetFile), error => {
        if (error) next(error);
    });
});
const ADMIN_SESSION_TTL = ADMIN_SESSION_TTL_MS; // 2 hours, not 8; absolute expiration.
const ADMIN_SESSION_COOKIE = 'burger_admin_session';
const CUSTOMER_SESSION_TTL = 1000 * 60 * 60 * 8;
const CUSTOMER_SESSION_COOKIE = 'burger_customer_session';
const customerSessions = new Map();
const CUSTOMER_RESET_TTL = 10 * 60 * 1000;
const CUSTOMER_RESET_REQUEST_INTERVAL = 60 * 60 * 1000;
const CUSTOMER_RESET_REQUEST_LIMIT = 3;
const CUSTOMER_RESET_MAX_ATTEMPTS = 5;
const customerPasswordResets = new Map();
const customerPasswordResetRequests = new Map();
const customerPasswordResetPepper = crypto.randomBytes(32);

const createLoginRateLimiter = () => rateLimit({
    windowMs: 60_000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Кӯшишҳои зиёд. Пас аз як дақиқа дубора кӯшиш кунед.' }
});
const adminLoginRateLimiter = createLoginRateLimiter();
const adminTwoFactorLimiter = rateLimit({ windowMs: 15*60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message:{success:false,message:'Кӯшишҳо зиёданд. Баъдтар кӯшиш кунед.'} });
const customerLoginRateLimiter = createLoginRateLimiter();
const customerPasswordResetRequestRateLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Дархостҳо зиёданд. Каме баъдтар кӯшиш кунед.' }
});
const customerPasswordResetConfirmRateLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Кӯшишҳо зиёданд. Каме баъдтар кӯшиш кунед.' }
});
const paymentRateLimiter = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Дархостҳои пардохт зиёданд. Каме баъдтар кӯшиш кунед.' }
});
app.use('/api/payments', paymentRateLimiter);

app.get('/health', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (usePostgres && postgresPool) {
        try {
            await postgresPool.query({ text: 'SELECT 1', query_timeout: 3000 });
            return res.json({ status: 'ok', database: 'postgresql' });
        } catch (error) {
            console.error('Health check database query failed:', error.code || error.name);
            return res.status(503).json({ status: 'error', database: 'unavailable' });
        }
    }

    if (dbReady) {
        return res.json({ status: 'ok', database: 'sqlite' });
    }

    return res.status(503).json({ status: 'error', database: 'initializing' });
});

const databaseUrl = process.env.DATABASE_URL || null;
const paymentEnvironment = process.env.PAYMENT_ENV || 'sandbox';
const smartPayWebhookSecret = process.env.SMARTPAY_WEBHOOK_SECRET || '';
const smartPayProvider = createSmartPayProvider(paymentEnvironment);
// Render's internal Postgres URL uses a private network (PG_SSL=false).
// Other production hosts still use TLS by default unless explicitly overridden.
const pgSslEnabled = process.env.PG_SSL === 'false'
    ? false
    : (isProduction || process.env.PG_SSL === 'true');
const postgresPool = databaseUrl ? new Pool({
    connectionString: databaseUrl,
    ssl: pgSslEnabled ? true : undefined,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000
}) : null;
postgresPool?.on('error', error => {
    console.error('Idle PostgreSQL connection failed:', error.code || error.name);
});
let postgresReady = false;
let usePostgres = false;

const db = new DatabaseSync(path.join(__dirname, 'burger.db'));
const adminTwoFactor = createAdminTwoFactor({db,pool:()=>usePostgres?postgresPool:null});
const adminSessionStore=createAdminSessionStore({db,pool:()=>usePostgres?postgresPool:null});
let dbReady = false;

const orders = [];
const customers = [];
const ordersFile = path.join(__dirname, 'orders.json');
const productsFile = path.join(__dirname, 'products.json');
const settingsFile = path.join(__dirname, 'settings.json');
const customersFile = path.join(__dirname, 'customers.json');
let products = [];
let settings = {
    siteName: 'ЛАЗЗАТ',
    logoUrl: '',
    instagram: 'https://instagram.com/lazzat_fastfood',
    whatsapp: 'https://wa.me/992200035452',
    telegram: 'https://t.me/lazzat_fastfood',
    payments: {
        cash: { active: true, title: 'Нақдӣ ба курьер ҳангоми расонидан', number: '', card: '', note: 'Пули фармоишро ҳангоми гирифтани он ба курьер супоред.' },
        alif: { active: true, title: 'Alif Pay', number: '', card: '', note: 'Рақами ҳамён ё карта ворид карда нашудааст.' },
        eskhata: { active: true, title: 'Eskhata Online', number: '', card: '', note: '' },
        dushanbe: { active: true, title: 'Dushanbe City', number: '', card: '', note: '' }
    },
    sale: {
        active: false,
        percent: 0,
        title: 'Аксияи махсус',
        description: 'Фармоишҳои ин ҳафта бо арзиши махсус',
        badge: 'Аксия'
    },
    delivery: { fee: 0, freeDeliveryThreshold: 100 },
    businessHours: { enabled: false, open: '09:00', close: '22:00', days: [0,1,2,3,4,5,6] },
    unavailableProductIds: [],
    promoCodes: []
};

function toMinorUnits(amount) {
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount < 0) {
        throw new Error('Нархи маҳсулот ё танзимоти расонидан нодуруст аст.');
    }
    return Math.round(numericAmount * 100);
}

function fromMinorUnits(amount) {
    return Number((amount / 100).toFixed(2));
}

function legacyLocalRecordCount() {
    let count = orders.length + customers.length + products.length;
    for (const table of ['orders', 'customers', 'products']) {
        const exists = db.prepare(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
        ).get(table);
        if (exists) count += Number(db.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count);
    }
    return count;
}

if (fs.existsSync(ordersFile)) {
    try {
        orders.push(...JSON.parse(fs.readFileSync(ordersFile, 'utf8')));
    } catch (error) {
        console.error('Файли orders.json хонда нашуд:', error.message);
    }
}

if (fs.existsSync(productsFile)) {
    try {
        products = JSON.parse(fs.readFileSync(productsFile, 'utf8'));
    } catch (error) {
        console.error('Файли products.json хонда нашуд:', error.message);
    }
}

if (fs.existsSync(settingsFile)) {
    try {
        settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) };
    } catch (error) {
        console.error('Файли settings.json хонда нашуд:', error.message);
    }
}

if (fs.existsSync(customersFile)) {
    try {
        customers.push(...JSON.parse(fs.readFileSync(customersFile, 'utf8')));
    } catch (error) {
        console.error('Файли customers.json хонда нашуд:', error.message);
    }
}

async function initializePostgres() {
    if (!postgresPool) {
        console.log('PostgreSQL is not configured.');
        return false;
    }

    try {
        const result = await postgresPool.query('SELECT 1 AS ok');
        if (result.rows[0]?.ok === 1) {
            const existingProductsTable = await postgresPool.query(
                "SELECT to_regclass('public.products') AS table_name"
            );
            const productsTableExisted = Boolean(existingProductsTable.rows[0].table_name);
            const localRecordCount = legacyLocalRecordCount();
            if (localRecordCount > 0) {
                const settingsTable = await postgresPool.query(
                    "SELECT to_regclass('public.settings') AS table_name"
                );
                const migration = settingsTable.rows[0].table_name
                    ? await postgresPool.query(
                        'SELECT 1 FROM settings WHERE key = $1',
                        ['migration:legacy-local-v1']
                    )
                    : { rowCount: 0 };
                if (!migration.rowCount) {
                    throw new Error('Legacy local records exist; run and review migrate-legacy-data.cjs before switching to PostgreSQL.');
                }
            }

            postgresReady = true;
            usePostgres = true;
            console.log('PostgreSQL connected successfully.');
            await migratePostgresSchema(postgresPool);
            if (!productsTableExisted) await seedDefaultProductsPostgres();

            return true;
        }
    } catch (error) {
        console.error(`PostgreSQL initialization failed${isProduction ? ' in production' : ''}:`, error.message);
        postgresReady = false;
        usePostgres = false;
    }

    return false;
}

async function seedDefaultProductsPostgres() {
    const result = await postgresPool.query('SELECT COUNT(*)::int AS count FROM products');
    if (result.rows[0].count !== 0) return;

    for (const product of defaultProducts) {
        await postgresPool.query(
            `INSERT INTO products(id, name, image, price, category, description, tag)
             VALUES($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT(id) DO NOTHING`,
            [product.id, product.name, product.image, product.price, product.category, product.description, product.tag]
        );
    }
}

function initializeDatabase() {
    if (usePostgres) {
        console.log('Using PostgreSQL instance; SQLite is disabled for this run.');
        return;
    }

    try {
        const productsTableExisted = Boolean(db.prepare(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'products'"
        ).get());
        db.exec(`
            CREATE TABLE IF NOT EXISTS customers (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                phone TEXT NOT NULL UNIQUE,
                address TEXT,
                password TEXT NOT NULL,
                registered_at TEXT DEFAULT (datetime('now')),
                updated_at TEXT DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS products (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                image TEXT NOT NULL,
                price REAL NOT NULL,
                category TEXT NOT NULL,
                description TEXT,
                tag TEXT,
                created_at TEXT DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS orders (
                id TEXT PRIMARY KEY,
                items TEXT NOT NULL,
                total_price REAL NOT NULL,
                time TEXT NOT NULL,
                created_at TEXT DEFAULT (datetime('now')),
                customer TEXT,
                customer_id TEXT,
                payment_method TEXT,
                payment_status TEXT,
                status TEXT,
                received INTEGER DEFAULT 0,
                received_at TEXT,
                archived_at TEXT,
                accepted_at TEXT,
                review TEXT
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
        `);
        migrateSqliteSchema(db);

        const settingsRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('app');
        if (!settingsRow) {
            db.prepare('INSERT INTO settings(key, value) VALUES(?, ?)').run('app', JSON.stringify(settings));
        } else {
            settings = { ...settings, ...JSON.parse(settingsRow.value || '{}') };
        }

        if (db.prepare('SELECT COUNT(*) as count FROM products').get().count === 0
            && (!productsTableExisted || products.length > 0)) {
            const initialProducts = products.length ? products : defaultProducts;
            for (const product of initialProducts) {
                db.prepare(
                    'INSERT INTO products(id, name, image, price, category, description, tag) VALUES(?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING'
                ).run(
                    product.id,
                    product.name,
                    product.image,
                    Number(product.price),
                    product.category || 'burgers',
                    product.description || '',
                    product.tag || ''
                );
            }
            products = initialProducts;
        }

        if (db.prepare('SELECT COUNT(*) as count FROM customers').get().count === 0 && customers.length) {
            for (const customer of customers) {
                db.prepare(
                    'INSERT INTO customers(id, name, phone, address, password, registered_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING'
                ).run(
                    customer.id,
                    customer.name,
                    customer.phone,
                    customer.address || '',
                    customer.password || '',
                    customer.registeredAt || new Date().toISOString(),
                    customer.updatedAt || customer.registeredAt || new Date().toISOString()
                );
            }
        }

        if (db.prepare('SELECT COUNT(*) as count FROM orders').get().count === 0 && orders.length) {
            for (const order of orders) {
                db.prepare(
                    'INSERT INTO orders(id, items, total_price, time, created_at, customer, customer_id, payment_method, payment_status, status, received, received_at, archived_at, accepted_at, review) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING'
                ).run(
                    order.id,
                    JSON.stringify(order.items || []),
                    Number(order.totalPrice || 0),
                    order.time || '',
                    order.createdAt || new Date().toISOString(),
                    JSON.stringify(order.customer || null),
                    order.customerId || null,
                    order.paymentMethod || 'Номуайян',
                    order.paymentStatus || 'Интизори тасдиқ',
                    order.status || 'Нав',
                    Boolean(order.received) ? 1 : 0,
                    order.receivedAt || null,
                    order.archivedAt || null,
                    order.acceptedAt || null,
                    order.review ? JSON.stringify(order.review) : null
                );
            }
        }

        dbReady = true;
        console.log('SQLite database initialized successfully.');
    } catch (error) {
        console.error('SQLite initialization failed:', error.message);
        dbReady = false;
    }
}

async function saveProducts() {
    if (usePostgres && postgresPool) {
        const client = await postgresPool.connect();
        try {
            await client.query('BEGIN');
            for (const product of products) {
                await client.query(
                    `INSERT INTO products(id, name, image, price, category, description, tag)
                     VALUES($1, $2, $3, $4, $5, $6, $7)
                     ON CONFLICT(id) DO UPDATE SET
                         name = EXCLUDED.name,
                         image = EXCLUDED.image,
                         price = EXCLUDED.price,
                         category = EXCLUDED.category,
                         description = EXCLUDED.description,
                         tag = EXCLUDED.tag`,
                    [product.id, product.name, product.image, Number(product.price), product.category || 'burgers', product.description || '', product.tag || '']
                );
            }
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
        return;
    }

    if (!dbReady) {
        saveJsonFile(productsFile, products);
        return;
    }

    for (const product of products) {
        db.prepare(
            `INSERT INTO products(id, name, image, price, category, description, tag)
             VALUES(?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
                 name = excluded.name,
                 image = excluded.image,
                 price = excluded.price,
                 category = excluded.category,
                 description = excluded.description,
                 tag = excluded.tag`
        ).run(
            product.id,
            product.name,
            product.image,
            Number(product.price),
            product.category || 'burgers',
            product.description || '',
            product.tag || ''
        );
    }
}

async function saveOrders() {
    if (usePostgres && postgresPool) {
        const client = await postgresPool.connect();
        try {
            await client.query('BEGIN');
            for (const order of orders) {
                await client.query(
                    `INSERT INTO orders(
                         id, order_number, items, total_price, time, created_at, customer, customer_id,
                         payment_method, payment_status, status, received, received_at,
                         archived_at, accepted_at, review, payment_id, delivery_fee,
                         discount_amount, cancel_time, cancellation_reason, customer_note
                     )
                     VALUES(
                         $1, $2, $3::jsonb, $4, $5, $6, $7::jsonb, $8, $9, $10, $11,
                         $12, $13, $14, $15, $16::jsonb, $17, $18, $19, $20, $21, $22
                     )
                     ON CONFLICT(id) DO UPDATE SET
                         order_number = EXCLUDED.order_number,
                         items = EXCLUDED.items,
                         total_price = EXCLUDED.total_price,
                         time = EXCLUDED.time,
                         created_at = EXCLUDED.created_at,
                         customer = EXCLUDED.customer,
                         customer_id = EXCLUDED.customer_id,
                         payment_method = EXCLUDED.payment_method,
                         payment_status = EXCLUDED.payment_status,
                         status = EXCLUDED.status,
                         received = EXCLUDED.received,
                         received_at = EXCLUDED.received_at,
                         archived_at = EXCLUDED.archived_at,
                         accepted_at = EXCLUDED.accepted_at,
                         review = EXCLUDED.review,
                         payment_id = EXCLUDED.payment_id,
                         delivery_fee = EXCLUDED.delivery_fee,
                         discount_amount = EXCLUDED.discount_amount,
                         cancel_time = EXCLUDED.cancel_time,
                         cancellation_reason = EXCLUDED.cancellation_reason,
                         customer_note = EXCLUDED.customer_note`,
                    [
                        order.id, order.orderNumber, JSON.stringify(order.items || []), Number(order.totalPrice || 0),
                        order.time || '', order.createdAt || new Date().toISOString(),
                        JSON.stringify(order.customer || null), order.customerId || null,
                        order.paymentMethod || 'Номуайян', order.paymentStatus || 'Интизори тасдиқ',
                        order.status || 'Нав', Boolean(order.received), order.receivedAt || null,
                        order.archivedAt || null, order.acceptedAt || null,
                        order.review ? JSON.stringify(order.review) : null, order.paymentId || null,
                        Number(order.deliveryFee || 0), Number(order.discountAmount || 0),
                        order.cancelTime || null, order.cancellationReason || null, order.customerNote || null
                    ]
                );

                for (const [lineNumber, item] of (order.items || []).entries()) {
                    const quantity = Math.max(1, Number(item.quantity) || 1);
                    const unitPrice = Math.max(0, Number(item.price) || 0);
                    await client.query(
                        `INSERT INTO order_items(
                             id, order_id, line_number, product_id, product_name,
                             quantity, unit_price, line_total
                         )
                         VALUES($1, $2, $3, $4, $5, $6, $7, $8)
                         ON CONFLICT(order_id, line_number) DO UPDATE SET
                             product_id = EXCLUDED.product_id,
                             product_name = EXCLUDED.product_name,
                             quantity = EXCLUDED.quantity,
                             unit_price = EXCLUDED.unit_price,
                             line_total = EXCLUDED.line_total`,
                        [
                            crypto.randomUUID(), order.id, lineNumber,
                            item.id ? String(item.id) : null, String(item.name || 'Маҳсулот'),
                            quantity, unitPrice, quantity * unitPrice
                        ]
                    );
                }
            }
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
        return;
    }

    if (!dbReady) {
        saveJsonFile(ordersFile, orders);
        return;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
        for (const order of orders) {
            db.prepare(
                `INSERT INTO orders(id, order_number, items, total_price, time, created_at, customer, customer_id, payment_method, payment_status, status, received, received_at, archived_at, accepted_at, review, payment_id, delivery_fee, discount_amount, cancel_time, cancellation_reason, customer_note)
                 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET
                     order_number = excluded.order_number,
                     items = excluded.items,
                     total_price = excluded.total_price,
                     time = excluded.time,
                     created_at = excluded.created_at,
                     customer = excluded.customer,
                     customer_id = excluded.customer_id,
                     payment_method = excluded.payment_method,
                     payment_status = excluded.payment_status,
                     status = excluded.status,
                     received = excluded.received,
                     received_at = excluded.received_at,
                     archived_at = excluded.archived_at,
                     accepted_at = excluded.accepted_at,
                     review = excluded.review,
                     payment_id = excluded.payment_id,
                     delivery_fee = excluded.delivery_fee,
                     discount_amount = excluded.discount_amount,
                     cancel_time = excluded.cancel_time,
                     cancellation_reason = excluded.cancellation_reason,
                     customer_note = excluded.customer_note`
            ).run(
                order.id,
                order.orderNumber,
                JSON.stringify(order.items || []),
                Number(order.totalPrice || 0),
                order.time || '',
                order.createdAt || new Date().toISOString(),
                JSON.stringify(order.customer || null),
                order.customerId || null,
                order.paymentMethod || 'Номуайян',
                order.paymentStatus || 'Интизори тасдиқ',
                order.status || 'Нав',
                Boolean(order.received) ? 1 : 0,
                order.receivedAt || null,
                order.archivedAt || null,
                order.acceptedAt || null,
                order.review ? JSON.stringify(order.review) : null,
                order.paymentId || null,
                Number(order.deliveryFee || 0),
                Number(order.discountAmount || 0),
                order.cancelTime || null,
                order.cancellationReason || null,
                order.customerNote || null
            );

            db.prepare('DELETE FROM order_items WHERE order_id = ?').run(order.id);
            for (const [lineNumber, item] of (order.items || []).entries()) {
                const quantity = Math.max(1, Number(item.quantity) || 1);
                const unitPrice = Math.max(0, Number(item.price) || 0);
                db.prepare(
                    `INSERT INTO order_items(id, order_id, line_number, product_id, product_name, quantity, unit_price, line_total)
                     VALUES(?, ?, ?, ?, ?, ?, ?, ?)`
                ).run(
                    crypto.randomUUID(), order.id, lineNumber, item.id ? String(item.id) : null,
                    String(item.name || 'Маҳсулот'), quantity, unitPrice, quantity * unitPrice
                );
            }
        }
        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

async function saveCustomers(changedCustomer) {
    if (usePostgres && postgresPool) {
        const client = await postgresPool.connect();
        try {
            await client.query('BEGIN');
            if (!changedCustomer) throw new Error('CUSTOMER_WRITE_REQUIRES_TARGET');
            for (const customer of [changedCustomer]) {
                await client.query(
                    `INSERT INTO customers(id, name, phone, address, password, registered_at, updated_at)
                     VALUES($1, $2, $3, $4, $5, $6, $7)
                     ON CONFLICT(id) DO UPDATE SET
                         name = EXCLUDED.name,
                         phone = EXCLUDED.phone,
                         address = EXCLUDED.address,
                         updated_at = EXCLUDED.updated_at`,
                    [
                        customer.id, customer.name, customer.phone, customer.address || '',
                        customer.password || '', customer.registeredAt || new Date().toISOString(),
                        customer.updatedAt || customer.registeredAt || new Date().toISOString()
                    ]
                );
            }
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
        return;
    }

    if (!dbReady) {
        saveJsonFile(customersFile, customers);
        return;
    }

    for (const customer of customers) {
        db.prepare(
            `INSERT INTO customers(id, name, phone, address, password, registered_at, updated_at)
             VALUES(?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
                 name = excluded.name,
                 phone = excluded.phone,
                 address = excluded.address,
                 password = excluded.password,
                 updated_at = excluded.updated_at`
        ).run(
            customer.id,
            customer.name,
            customer.phone,
            customer.address || '',
            customer.password || '',
            customer.registeredAt || new Date().toISOString(),
            customer.updatedAt || customer.registeredAt || new Date().toISOString()
        );
    }
}

async function saveSettings() {
    if (usePostgres && postgresPool) {
        await postgresPool.query(
            `INSERT INTO settings(key, value) VALUES($1, $2::jsonb)
             ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value`,
            ['app', JSON.stringify(settings)]
        );
        return;
    }

    if (!dbReady) {
        saveJsonFile(settingsFile, settings);
        return;
    }

    db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('app', JSON.stringify(settings));
}

function saveJsonFile(filePath, value) {
    const temporaryFile = `${filePath}.tmp`;
    fs.writeFileSync(temporaryFile, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(temporaryFile, filePath);
}

function loadCustomersFromDb() {
    const rows = db.prepare('SELECT * FROM customers ORDER BY registered_at ASC').all();
    customers.splice(0, customers.length, ...rows.map(row => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        address: row.address,
        password: row.password,
        registeredAt: row.registered_at,
        updatedAt: row.updated_at
    })));
}

function loadProductsFromDb() {
    const rows = db.prepare('SELECT * FROM products ORDER BY created_at ASC').all();
    products = rows.map(row => ({
        id: row.id,
        name: row.name,
        image: row.image,
        price: Number(row.price),
        category: row.category,
        description: row.description,
        tag: row.tag
    }));
}

function loadOrdersFromDb() {
    const rows = db.prepare('SELECT * FROM orders ORDER BY created_at ASC').all();
    orders.splice(0, orders.length, ...rows.map(row => ({
        id: row.id,
        items: Array.isArray(JSON.parse(row.items || '[]')) ? JSON.parse(row.items || '[]') : [],
        totalPrice: Number(row.total_price),
        orderNumber: Number(row.order_number),
        time: row.time,
        createdAt: row.created_at,
        customer: row.customer ? JSON.parse(row.customer) : null,
        customerId: row.customer_id,
        paymentMethod: row.payment_method,
        paymentStatus: row.payment_status,
        status: row.status,
        received: Boolean(row.received),
        receivedAt: row.received_at,
        archivedAt: row.archived_at,
        acceptedAt: row.accepted_at,
        review: row.review ? JSON.parse(row.review) : null,
        paymentId: row.payment_id,
        deliveryFee: Number(row.delivery_fee || 0),
        discountAmount: Number(row.discount_amount || 0),
        cancelTime: row.cancel_time,
        cancellationReason: row.cancellation_reason,
        customerNote: row.customer_note
    })));
}

function loadSettingsFromDb() {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('app');
    if (row) {
        settings = { ...settings, ...JSON.parse(row.value || '{}') };
    }
}

async function hydrateDatabaseData() {
    if (usePostgres && postgresPool) {
        const [productRows, customerRows, orderRows, settingsResult] = await Promise.all([
            postgresPool.query('SELECT * FROM products ORDER BY created_at ASC'),
            postgresPool.query('SELECT * FROM customers ORDER BY registered_at ASC'),
            postgresPool.query('SELECT * FROM orders ORDER BY created_at ASC'),
            postgresPool.query('SELECT value FROM settings WHERE key = $1', ['app'])
        ]);

        products = productRows.rows.map(row => ({
            id: row.id,
            name: row.name,
            image: row.image,
            price: Number(row.price),
            category: row.category,
            description: row.description,
            tag: row.tag
        }));
        customers.splice(0, customers.length, ...customerRows.rows.map(row => ({
            id: row.id,
            name: row.name,
            phone: row.phone,
            address: row.address,
            password: row.password,
            registeredAt: row.registered_at,
            updatedAt: row.updated_at
        })));
        orders.splice(0, orders.length, ...orderRows.rows.map(row => ({
            id: row.id,
            items: Array.isArray(row.items) ? row.items : [],
            totalPrice: Number(row.total_price),
            orderNumber: Number(row.order_number),
            time: row.time,
            createdAt: row.created_at,
            customer: row.customer || null,
            customerId: row.customer_id,
            paymentMethod: row.payment_method,
            paymentStatus: row.payment_status,
            status: row.status,
            received: Boolean(row.received),
            receivedAt: row.received_at,
            archivedAt: row.archived_at,
            acceptedAt: row.accepted_at,
            review: row.review || null,
            paymentId: row.payment_id,
            deliveryFee: Number(row.delivery_fee || 0),
            discountAmount: Number(row.discount_amount || 0),
            cancelTime: row.cancel_time,
            cancellationReason: row.cancellation_reason,
            customerNote: row.customer_note
        })));

        if (settingsResult.rows[0]) {
            settings = { ...settings, ...settingsResult.rows[0].value };
        } else {
            await postgresPool.query(
                'INSERT INTO settings(key, value) VALUES($1, $2::jsonb) ON CONFLICT(key) DO NOTHING',
                ['app', JSON.stringify(settings)]
            );
        }
        return;
    }

    if (!dbReady) return;
    loadProductsFromDb();
    loadCustomersFromDb();
    loadOrdersFromDb();
    loadSettingsFromDb();
}

async function startServer() {
    if (isProduction && !databaseUrl) {
        throw new Error('DATABASE_URL is required in production; refusing to start with SQLite.');
    }

    const postgresAvailable = await initializePostgres();
    if (!postgresAvailable && isProduction) {
        throw new Error('PostgreSQL is unavailable in production; refusing to start with SQLite.');
    }
    if (!postgresAvailable && databaseUrl) {
        console.warn('PostgreSQL is unavailable; using SQLite fallback outside production.');
    }

    initializeDatabase();
    await hydrateDatabaseData();
    await initializeGuestSchema(db, usePostgres ? postgresPool : null);
    await initializeMobileAuthSchema(db, usePostgres ? postgresPool : null);
    await initializeSupportChat(db, usePostgres ? postgresPool : null);
    await initializeChatPush(db, usePostgres ? postgresPool : null);
    await initializeAdminTwoFactor(db, usePostgres ? postgresPool : null);
    await initializeAdminSessionStore(db, usePostgres ? postgresPool : null);
    await initializeMobileDeliverySchema(db, usePostgres ? postgresPool : null);
    await initializeCashReconciliation(db, usePostgres ? postgresPool : null);
    await initializeCustomerOrderQr(db, usePostgres ? postgresPool : null);
    await initializeCourierSchema(db, usePostgres ? postgresPool : null);
    await initializeAdminBackground(db, usePostgres ? postgresPool : null);
    await initializeProductMediaSchema(db, usePostgres ? postgresPool : null);

    const PORT = Number(process.env.PORT || 5001);
    const server = app.listen(PORT, () => {
        console.log(`Сервер дар суроғаи http://localhost:${PORT} кор карда истодааст`);
        console.log('Database engine:', usePostgres ? 'PostgreSQL' : 'SQLite');
        // Diagnostic only; report missing configuration too, independently of NODE_ENV.
        void require('./verify-gateway-client').connectionProbe().then(result=>console.log('TFS_OTP_CONNECTION='+result)).catch(()=>console.log('TFS_OTP_CONNECTION=UNREACHABLE'));
        void require('./verify-gateway-client').routerProbe().then(result=>console.log('TFS_OTP_ROUTER='+result)).catch(()=>console.log('TFS_OTP_ROUTER=UNREACHABLE'));
    });

    server.on('error', (error) => {
        console.error('Хатои сервер:', error.message);
        process.exit(1);
    });

    process.on('SIGINT', () => {
        console.log('Сервер хомӯш карда мешавад...');
        server.close(() => process.exit(0));
    });

    process.on('SIGTERM', () => {
        console.log('Сервер аз сигнали SIGTERM хомӯш карда мешавад...');
        server.close(() => process.exit(0));
    });
}

startServer().catch(error => {
    console.error('Server startup failed:', error.message);
    process.exit(1);
});

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt:${salt}:${hash}`;
}

function validateAdminCredentials(username, password, confirmation) {
    const cleanUsername = String(username || '').trim();
    const cleanPassword = String(password || '');
    if (!/^[A-Za-z0-9._-]{3,64}$/.test(cleanUsername)) {
        return { error: 'Номи корбар бояд 3–64 аломати лотинӣ, рақам, нуқта, хатти поён ё дефис дошта бошад.' };
    }
    if (cleanPassword.length < 12 || cleanPassword.length > 128) {
        return { error: 'Парол бояд аз 12 то 128 аломат дошта бошад.' };
    }
    if (confirmation !== undefined && cleanPassword !== confirmation) {
        return { error: 'Пароли нав ва такрори он мувофиқат намекунанд.' };
    }
    return { username: cleanUsername, password: cleanPassword };
}

function passwordMatches(password, storedPassword) {
    if (!storedPassword) return false;
    if (!storedPassword.startsWith('scrypt:')) return storedPassword === password;
    const [, salt, storedHash] = storedPassword.split(':');
    if (!salt || !storedHash || storedHash.length !== 128) return false;
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(storedHash, 'hex'));
}

function isLocalDevelopmentRequest(req) {
    const address = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    return !isProduction && ['127.0.0.1', '::1'].includes(address);
}

function customerResetCodeHash(phone, code) {
    return crypto.createHmac('sha256', customerPasswordResetPepper)
        .update(`${phone}:${code}`)
        .digest();
}

async function getAdminCredential() {
    if (usePostgres && postgresPool) {
        const result = await postgresPool.query(
            'SELECT username, password_hash FROM admin_credentials WHERE singleton_id = 1'
        );
        return result.rows[0] || null;
    }
    if (!dbReady) throw new Error('Базаи маълумот барои маълумоти админ омода нест.');
    return db.prepare(
        'SELECT username, password_hash FROM admin_credentials WHERE singleton_id = 1'
    ).get() || null;
}

async function createInitialAdminCredential(username, password) {
    const passwordHash = hashPassword(password);
    if (usePostgres && postgresPool) {
        const client = await postgresPool.connect();
        try {
            await client.query('BEGIN');
            await client.query('SELECT pg_advisory_xact_lock($1)', [742891006]);
            const existing = await client.query(
                'SELECT 1 FROM admin_credentials WHERE singleton_id = 1'
            );
            if (existing.rowCount) {
                await client.query('ROLLBACK');
                return false;
            }
            await client.query(
                'INSERT INTO admin_credentials(singleton_id, username, password_hash) VALUES(1, $1, $2)',
                [username, passwordHash]
            );
            await client.query('COMMIT');
            return true;
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    if (!dbReady) throw new Error('Базаи маълумот барои сабти админ омода нест.');
    db.exec('BEGIN IMMEDIATE');
    try {
        const existing = db.prepare(
            'SELECT 1 FROM admin_credentials WHERE singleton_id = 1'
        ).get();
        if (existing) {
            db.exec('ROLLBACK');
            return false;
        }
        db.prepare(
            'INSERT INTO admin_credentials(singleton_id, username, password_hash) VALUES(1, ?, ?)'
        ).run(username, passwordHash);
        db.exec('COMMIT');
        return true;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

async function updateAdminCredential(username, password) {
    const passwordHash = hashPassword(password);
    if (usePostgres && postgresPool) {
        const result = await postgresPool.query(
            `UPDATE admin_credentials
             SET username = $1, password_hash = $2, updated_at = NOW()
             WHERE singleton_id = 1`,
            [username, passwordHash]
        );
        return result.rowCount === 1;
    }
    if (!dbReady) throw new Error('Базаи маълумот барои навсозии админ омода нест.');
    const result = db.prepare(
        `UPDATE admin_credentials
         SET username = ?, password_hash = ?, updated_at = datetime('now')
         WHERE singleton_id = 1`
    ).run(username, passwordHash);
    return result.changes === 1;
}

function publicCustomer(customer) {
    const { password, ...safeCustomer } = customer;
    return safeCustomer;
}

async function createAdminSessionToken(username) {
    return adminSessionStore.issue(username);
}

async function getAdminSession(token) {
    return adminSessionStore.find(token);
}

function createCustomerSessionToken(customerId, passwordHash) {
    const token = crypto.randomUUID();
    customerSessions.set(token, {
        customerId,
        passwordStamp: crypto.createHash('sha256').update(String(passwordHash || '')).digest('hex'),
        expiresAt: Date.now() + CUSTOMER_SESSION_TTL
    });
    return token;
}

function getCustomerSession(token) {
    if (!token) return null;
    const session = customerSessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
        customerSessions.delete(token);
        return null;
    }
    return session;
}

function getCookieToken(req, cookieName) {
    const cookieHeader = req.headers.cookie || '';
    const cookie = cookieHeader.split(';').map(value => value.trim())
        .find(value => value.startsWith(`${cookieName}=`));
    return cookie ? cookie.slice(cookieName.length + 1) : null;
}

function setSessionCookie(res, cookieName, token, ttl) {
    const attributes = [
        `${cookieName}=${token}`,
        'HttpOnly',
        'Path=/api',
        'SameSite=Strict',
        `Max-Age=${ttl / 1000}`
    ];
    if (isProduction) attributes.push('Secure');
    res.setHeader('Set-Cookie', attributes.join('; '));
}

function clearSessionCookie(res, cookieName) {
    const attributes = [
        `${cookieName}=`,
        'HttpOnly',
        'Path=/api',
        'SameSite=Strict',
        'Max-Age=0'
    ];
    if (isProduction) attributes.push('Secure');
    res.setHeader('Set-Cookie', attributes.join('; '));
}

function getAdminCookieToken(req) {
    return getCookieToken(req, ADMIN_SESSION_COOKIE);
}

function getCustomerCookieToken(req) {
    return getCookieToken(req, CUSTOMER_SESSION_COOKIE);
}

async function requireAdmin(req, res, next) {
    try {
        const token = getAdminCookieToken(req);
        const session = await getAdminSession(token);

        if (!session) {
            clearSessionCookie(res, ADMIN_SESSION_COOKIE);
            return res.status(401).json({ success: false, message: 'Сеанси админ ба охир расид. Аз нав ворид шавед.' });
        }

        const origin = req.get('origin');
        if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
            const expectedOrigin = allowedOrigin || `${req.protocol}://${req.get('host')}`;
            if (origin !== expectedOrigin) {
                return res.status(403).json({ success: false, message: 'Дархости байнисомонагӣ иҷозат дода намешавад.' });
            }
        }

        req.admin = { username: session.username };
        return next();
    } catch(error) {
        // A transient PostgreSQL failure must not clear a valid cookie.
        console.error('Admin session lookup failed:',error.message);
        return res.status(503).json({success:false,message:'Пайвастшавӣ ба база муваққатан дастрас нест.'});
    }
}

async function requireCustomer(req, res, next) {
    const session = getCustomerSession(getCustomerCookieToken(req));
    const customer = session
        ? customers.find(item => String(item.id) === String(session.customerId))
        : null;
    if (!customer) {
        clearSessionCookie(res, CUSTOMER_SESSION_COOKIE);
        return res.status(401).json({ success: false, message: 'Барои идома ба ҳисоби худ ворид шавед.' });
    }

    if (usePostgres && postgresPool) {
        const row = (await postgresPool.query('SELECT password FROM customers WHERE id=$1',[String(customer.id)])).rows[0];
        if (!row || session.passwordStamp !== crypto.createHash('sha256').update(String(row.password || '')).digest('hex')) {
            customerSessions.delete(getCustomerCookieToken(req)); clearSessionCookie(res,CUSTOMER_SESSION_COOKIE);
            return res.status(401).json({success:false,message:'Аз нав ворид шавед.'});
        }
    }
    const origin = req.get('origin');
    if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        const expectedOrigin = allowedOrigin || `${req.protocol}://${req.get('host')}`;
        if (origin !== expectedOrigin) {
            return res.status(403).json({ success: false, message: 'Дархости байнисомонагӣ иҷозат дода намешавад.' });
        }
    }

    req.customer = customer;
    return next();
}

function getOrderDate(order) {
    if (order.createdAt) return new Date(order.createdAt).toISOString().slice(0, 10);
    if (order.date) return String(order.date).slice(0, 10);
    return null;
}

function buildDailyReport(date) {
    const dayOrders = orders.filter(order => getOrderDate(order) === date);
    const validOrders = dayOrders.filter(order => order.status !== 'Бекор шуд');
    const productMap = new Map();

    validOrders.forEach(order => {
        (order.items || []).forEach(item => {
            const key = String(item.id || item.name || 'unknown');
            const current = productMap.get(key) || { id: key, name: item.name || 'Маҳсулот', quantity: 0, revenue: 0 };
            current.quantity += Number(item.quantity || 1);
            current.revenue += Number(item.price || 0) * Number(item.quantity || 1);
            productMap.set(key, current);
        });
    });

    const productsSold = [...productMap.values()].sort((first, second) => second.quantity - first.quantity);
    const statusCounts = dayOrders.reduce((counts, order) => {
        counts[order.status || 'Номаълум'] = (counts[order.status || 'Номаълум'] || 0) + 1;
        return counts;
    }, {});

    return {
        date,
        ordersCount: dayOrders.length,
        validOrdersCount: validOrders.length,
        canceledOrdersCount: dayOrders.length - validOrders.length,
        revenue: validOrders.reduce((sum, order) => sum + Number(order.totalPrice || 0), 0),
        averageOrder: validOrders.length ? Math.round(validOrders.reduce((sum, order) => sum + Number(order.totalPrice || 0), 0) / validOrders.length) : 0,
        customersCount: new Set(validOrders.map(order => order.customerId || order.customer?.phone).filter(Boolean)).size,
        productsSold,
        statusCounts
    };
}

app.get('/api/admin/status', async (req, res) => {
    const credential = await getAdminCredential();
    return res.json({ setupRequired: !credential });
});

app.post('/api/admin/setup', adminLoginRateLimiter, async (req, res) => {
    const body = req.body || {};
    const validated = validateAdminCredentials(
        body.username,
        body.password,
        body.confirmPassword
    );
    if (validated.error) {
        return res.status(400).json({ success: false, message: validated.error });
    }

    const created = await createInitialAdminCredential(validated.username, validated.password);
    if (!created) {
        return res.status(409).json({ success: false, message: 'Админ аллакай танзим шудааст. Ба система ворид шавед.' });
    }

    const token = await createAdminSessionToken(validated.username);
    setSessionCookie(res, ADMIN_SESSION_COOKIE, token, ADMIN_SESSION_TTL);
    return res.status(201).json({ success: true, admin: { username: validated.username } });
});

app.post('/api/admin/login', adminLoginRateLimiter, async (req, res) => {
    const body = req.body || {};
    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Номи корбар ва парол бояд пур карда шаванд.' });
    }

    const credential = await getAdminCredential();
    if (!credential || username !== credential.username || !passwordMatches(password, credential.password_hash)) {
        return res.status(401).json({ success: false, message: 'Номи корбар ё парол нодуруст аст.' });
    }

    try {
        const secondFactor = await adminTwoFactor.status();
        if (secondFactor.enabled) {
            const code = typeof body.totp === 'string' ? body.totp.trim() : '';
            if (!code) return res.status(401).json({success:false,needs2fa:true,
                message:'Рамзи 6-рақамаи 2FA ё рамзи эҳтиётиро ворид кунед.'});
            const approved = await adminTwoFactor.verifyAndConsume(code);
            if (!approved) return res.status(401).json({success:false,needs2fa:true,
                message:'Рамзи 2FA нодуруст, истифода шуда ё муҳлаташ гузаштааст.'});
        }
    } catch(error) {
        console.error('Admin second factor verification unavailable:',error.message);
        return res.status(503).json({success:false,message:'Тасдиқи 2FA ҳоло дастрас нест. Ба мудири сервер муроҷиат кунед.'});
    }
    const token = await createAdminSessionToken(username);
    setSessionCookie(res, ADMIN_SESSION_COOKIE, token, ADMIN_SESSION_TTL);
    return res.json({ success: true, admin: { username } });
});

app.put('/api/admin/credentials', requireAdmin, async (req, res) => {
    const body = req.body || {};
    const currentPassword = String(body.currentPassword || '');
    const validated = validateAdminCredentials(
        body.username,
        body.newPassword,
        body.confirmPassword
    );
    if (validated.error) {
        return res.status(400).json({ success: false, message: validated.error });
    }

    const credential = await getAdminCredential();
    if (!credential || !passwordMatches(currentPassword, credential.password_hash)) {
        return res.status(401).json({ success: false, message: 'Пароли ҷорӣ нодуруст аст.' });
    }

    const updated = await updateAdminCredential(validated.username, validated.password);
    if (!updated) {
        return res.status(409).json({ success: false, message: 'Маълумоти админ нав карда нашуд.' });
    }

    await adminSessionStore.revokeAll();
    const token = await createAdminSessionToken(validated.username);
    setSessionCookie(res, ADMIN_SESSION_COOKIE, token, ADMIN_SESSION_TTL);
    return res.json({ success: true, admin: { username: validated.username } });
});

// Two-factor setup never activates until an OTP from the authenticator is verified.
app.get('/api/admin/2fa/status', requireAdmin, async(req,res)=>{
    try {
        res.set('Cache-Control','no-store');
        return res.json(await adminTwoFactor.status());
    }catch(error) {
        console.error('Admin 2FA status failed:',error.message);
        return res.status(503).json({message:'Ҳолати 2FA дастрас нест.'});
    }
});
app.post('/api/admin/2fa/setup', requireAdmin, adminTwoFactorLimiter, async(req,res)=>{
    const credential=await getAdminCredential();
    if(!credential || !passwordMatches(String(req.body?.password||''),credential.password_hash))
        return res.status(401).json({message:'Пароли ҷорӣ нодуруст аст.'});
    try {
        const setup=await adminTwoFactor.begin(getAdminCookieToken(req),credential.username);
        res.set('Cache-Control','no-store');
        return res.json(setup);
    }catch(error) {
        return res.status(409).json({message:error.message==='2FA encryption key is not configured.'
          ? 'Аввал ADMIN_2FA_ENCRYPTION_KEY-ро дар сервер насб кунед.'
          : '2FA аллакай фаъол аст ё танзимот дастрас нест.'});
    }
});
app.post('/api/admin/2fa/confirm', requireAdmin, adminTwoFactorLimiter, async(req,res)=>{
    try{
        const result=await adminTwoFactor.confirm(getAdminCookieToken(req),req.body?.code);
        if(!result)return res.status(401).json({message:'Рамзи 2FA нодуруст ё муҳлати танзим гузаштааст.'});
        // Only this fully authenticated session remains after activation.
        const token=getAdminCookieToken(req);
        await adminSessionStore.revokeOthers(token);
        res.set('Cache-Control','no-store');
        return res.json({success:true,recoveryCodes:result.recoveryCodes});
    }catch(error){
        console.error('Admin 2FA activation failed:',error.message);
        return res.status(503).json({message:'2FA фаъол нашуд. Танзимотро санҷед.'});
    }
});
app.post('/api/admin/2fa/disable', requireAdmin, adminTwoFactorLimiter, async(req,res)=>{
    const credential=await getAdminCredential();
    if(!credential||!passwordMatches(String(req.body?.password||''),credential.password_hash))
        return res.status(401).json({message:'Пароли ҷорӣ нодуруст аст.'});
    try{
        if(!(await adminTwoFactor.status()).enabled)
            return res.status(409).json({message:'2FA ҳоло фаъол нест.'});
        const valid=await adminTwoFactor.verifyAndConsume(req.body?.code);
        if(!valid)return res.status(401).json({message:'Рамзи 2FA ё эҳтиётӣ нодуруст аст.'});
        await adminTwoFactor.disable();
        const token=getAdminCookieToken(req);
        await adminSessionStore.revokeOthers(token);
        return res.json({success:true});
    }catch(error) {
        console.error('Admin 2FA deactivation failed:',error.message);
        return res.status(503).json({message:'2FA ғайрифаъол нашуд.'});
    }
});

app.post('/api/admin/logout', requireAdmin, async (req, res) => {
    try {
        await adminSessionStore.revoke(getAdminCookieToken(req));
        clearSessionCookie(res, ADMIN_SESSION_COOKIE);
        return res.json({ success: true, message: 'Сеанс ба анҷом расид.' });
    }catch(error){
        console.error('Admin logout failed:',error.message);
        return res.status(503).json({success:false,message:'Сеанс баста нашуд. Баъдтар кӯшиш кунед.'});
    }
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
    res.json({ success: true, admin: { username: req.admin.username } });
});

createAdminBackground({ db, pool: () => usePostgres ? postgresPool : null, requireAdmin }).register(app);
createProductMedia({db,pool:()=>usePostgres?postgresPool:null,requireAdmin}).register(app);

createCashReconciliation({db,pool:()=>usePostgres?postgresPool:null,orders,requireAdmin}).register(app);

app.get('/api/admin/payments', requireAdmin, async (req, res) => {
    const query = String(req.query.q || '').trim();
    const status = String(req.query.status || 'ALL').trim().toUpperCase();
    const allowedStatuses = new Set(['ALL', 'PENDING', 'PAID', 'FAILED', 'CANCELLED', 'EXPIRED', 'REFUNDED']);
    if (query.length > 120 || !allowedStatuses.has(status)) {
        return res.status(400).json({ success: false, message: 'Ҷустуҷӯ ё филтри пардохт нодуруст аст.' });
    }

    if (usePostgres && postgresPool) {
        const statusClause = status === 'ALL' ? '' : 'WHERE UPPER(status) = $1';
        const statsParams = status === 'ALL' ? [] : [status];
        const [summaryResult, providerResult] = await Promise.all([
            postgresPool.query(
                `SELECT COUNT(*)::int AS total,
                        COUNT(*) FILTER (WHERE UPPER(status) = 'PAID')::int AS paid,
                        COUNT(*) FILTER (WHERE UPPER(status) = 'PENDING')::int AS pending,
                        COUNT(*) FILTER (WHERE UPPER(status) = 'FAILED')::int AS failed,
                        COALESCE(SUM(amount) FILTER (WHERE UPPER(status) = 'PAID'), 0)::double precision AS revenue
                 FROM payments ${statusClause}`,
                statsParams
            ),
            postgresPool.query(
                `SELECT provider,
                        COUNT(*)::int AS total,
                        COUNT(*) FILTER (WHERE UPPER(status) = 'PAID')::int AS paid,
                        COALESCE(SUM(amount) FILTER (WHERE UPPER(status) = 'PAID'), 0)::double precision AS revenue
                 FROM payments ${statusClause}
                 GROUP BY provider ORDER BY provider`,
                statsParams
            )
        ]);

        const conditions = [];
        const params = [];
        if (status !== 'ALL') {
            params.push(status);
            conditions.push(`UPPER(p.status) = $${params.length}`);
        }
        if (query) {
            params.push(`%${query}%`);
            const searchParam = `$${params.length}`;
            conditions.push(`(
                CAST(o.order_number AS TEXT) ILIKE ${searchParam}
                OR COALESCE(c.phone, o.customer->>'phone', '') ILIKE ${searchParam}
                OR COALESCE(p.invoice_id, '') ILIKE ${searchParam}
            )`);
        }
        params.push(100);
        const rowsResult = await postgresPool.query(
            `SELECT p.id AS payment_id, p.order_id, o.order_number,
                    COALESCE(c.name, o.customer->>'name', 'Клиент') AS customer_name,
                    COALESCE(c.phone, o.customer->>'phone', '') AS customer_phone,
                    p.provider, p.invoice_id, p.amount::double precision AS amount,
                    p.currency, p.status, p.created_at, p.paid_at
             FROM payments p
             JOIN orders o ON o.id = p.order_id
             LEFT JOIN customers c ON c.id::text = o.customer_id
             ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
             ORDER BY p.created_at DESC, p.id DESC
             LIMIT $${params.length}`,
            params
        );

        return res.json({
            success: true,
            summary: summaryResult.rows[0],
            providers: providerResult.rows,
            payments: rowsResult.rows
        });
    }

    if (!dbReady) {
        return res.status(503).json({ success: false, message: 'Базаи маълумот ҳоло дастрас нест.' });
    }

    const statusClause = status === 'ALL' ? '' : 'WHERE UPPER(status) = ?';
    const statsParams = status === 'ALL' ? [] : [status];
    const summary = db.prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN UPPER(status) = 'PAID' THEN 1 ELSE 0 END) AS paid,
                SUM(CASE WHEN UPPER(status) = 'PENDING' THEN 1 ELSE 0 END) AS pending,
                SUM(CASE WHEN UPPER(status) = 'FAILED' THEN 1 ELSE 0 END) AS failed,
                COALESCE(SUM(CASE WHEN UPPER(status) = 'PAID' THEN amount ELSE 0 END), 0) AS revenue
         FROM payments ${statusClause}`
    ).get(...statsParams);
    const providers = db.prepare(
        `SELECT provider, COUNT(*) AS total,
                SUM(CASE WHEN UPPER(status) = 'PAID' THEN 1 ELSE 0 END) AS paid,
                COALESCE(SUM(CASE WHEN UPPER(status) = 'PAID' THEN amount ELSE 0 END), 0) AS revenue
         FROM payments ${statusClause}
         GROUP BY provider ORDER BY provider`
    ).all(...statsParams);

    const conditions = [];
    const params = [];
    if (status !== 'ALL') {
        params.push(status);
        conditions.push('UPPER(p.status) = ?');
    }
    if (query) {
        const searchPattern = `%${query}%`;
        params.push(searchPattern, searchPattern, searchPattern);
        conditions.push(`(
            CAST(o.order_number AS TEXT) LIKE ?
            OR COALESCE(c.phone, CASE WHEN json_valid(o.customer) THEN json_extract(o.customer, '$.phone') END, '') LIKE ?
            OR COALESCE(p.invoice_id, '') LIKE ?
        )`);
    }
    const payments = db.prepare(
        `SELECT p.id AS payment_id, p.order_id, o.order_number,
                COALESCE(c.name, CASE WHEN json_valid(o.customer) THEN json_extract(o.customer, '$.name') END, 'Клиент') AS customer_name,
                COALESCE(c.phone, CASE WHEN json_valid(o.customer) THEN json_extract(o.customer, '$.phone') END, '') AS customer_phone,
                p.provider, p.invoice_id, p.amount, p.currency, p.status, p.created_at, p.paid_at
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         LEFT JOIN customers c ON c.id = o.customer_id
         ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT 100`
    ).all(...params);

    return res.json({
        success: true,
        summary: {
            total: Number(summary.total || 0),
            paid: Number(summary.paid || 0),
            pending: Number(summary.pending || 0),
            failed: Number(summary.failed || 0),
            revenue: Number(summary.revenue || 0)
        },
        providers: providers.map(provider => ({
            ...provider,
            total: Number(provider.total || 0),
            paid: Number(provider.paid || 0),
            revenue: Number(provider.revenue || 0)
        })),
        payments
    });
});

function paymentProviderUnavailable(res) {
    return res.status(503).json({
        success: false,
        code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
        message: 'Пардохти онлайн ҳоло дастрас нест. Лутфан пардохти дигарро интихоб кунед.'
    });
}

function findOwnedOrder(customerId, orderId) {
    return orders.find(order => order.id === orderId && String(order.customerId) === String(customerId));
}

async function findOwnedPayment(customerId, paymentId) {
    if (usePostgres && postgresPool) {
        const result = await postgresPool.query(
            `SELECT p.id, p.order_id, p.provider, p.invoice_id, p.amount, p.currency,
                    p.payment_link, p.status, p.created_at, p.paid_at
             FROM payments p
             JOIN orders o ON o.id = p.order_id
             WHERE p.id = $1 AND o.customer_id = $2`,
            [paymentId, customerId]
        );
        return result.rows[0] || null;
    }

    if (!dbReady) return null;
    return db.prepare(
        `SELECT p.id, p.order_id, p.provider, p.invoice_id, p.amount, p.currency,
                p.payment_link, p.status, p.created_at, p.paid_at
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE p.id = ? AND o.customer_id = ?`
    ).get(paymentId, customerId) || null;
}

app.post('/api/payments/create', requireCustomer, (req, res) => {
    const orderId = typeof req.body.orderId === 'string' ? req.body.orderId : '';
    if (!findOwnedOrder(req.customer.id, orderId)) {
        return res.status(404).json({ success: false, message: 'Фармоиш ёфт нашуд.' });
    }
    if (!smartPayProvider.configured) return paymentProviderUnavailable(res);
    return res.status(503).json({ success: false, message: 'Провайдери пардохт дастрас нест.' });
});

app.get('/api/payments/:id', requireCustomer, async (req, res) => {
    const payment = await findOwnedPayment(req.customer.id, req.params.id);
    if (!payment) return res.status(404).json({ success: false, message: 'Пардохт ёфт нашуд.' });
    return res.json({
        success: true,
        payment: {
            id: payment.id,
            orderId: payment.order_id,
            provider: payment.provider,
            invoiceId: payment.invoice_id,
            amount: Number(payment.amount),
            currency: String(payment.currency).trim(),
            paymentLink: payment.payment_link,
            status: payment.status,
            createdAt: payment.created_at,
            paidAt: payment.paid_at
        }
    });
});

app.post('/api/payments/:id/retry', requireCustomer, async (req, res) => {
    const payment = await findOwnedPayment(req.customer.id, req.params.id);
    if (!payment) return res.status(404).json({ success: false, message: 'Пардохт ёфт нашуд.' });
    if (!smartPayProvider.configured) return paymentProviderUnavailable(res);
    return res.status(503).json({ success: false, message: 'Провайдери пардохт дастрас нест.' });
});

app.post('/api/payments/smartpay/webhook', async (req, res) => {
    if (!smartPayWebhookSecret) return paymentProviderUnavailable(res);
    if (!verifyWebhookSignature(req.rawBody, req.get('x-smartpay-signature'), smartPayWebhookSecret)) {
        return res.status(401).json({ success: false, message: 'Имзои webhook нодуруст аст.' });
    }

    const normalized = normalizeWebhookPayload(req.body);
    if (normalized.error) {
        return res.status(400).json({ success: false, message: normalized.error });
    }

    try {
        const result = await processPaymentWebhook({
            postgresPool,
            sqliteDb: db,
            usePostgres,
            event: normalized.event
        });

        if (result.outcome === 'not_found') {
            return res.status(404).json({ success: false, message: 'Пардохт ё фармоиш ёфт нашуд.' });
        }
        if (result.outcome === 'mismatch') {
            return res.status(400).json({ success: false, message: 'Маблағ ё асъори webhook бо пардохт мувофиқат намекунад.' });
        }
        if (result.outcome === 'invalid_transition') {
            return res.status(409).json({ success: false, message: `Тағйири статус аз ${result.status} ба ${normalized.event.status} иҷозат дода намешавад.` });
        }
        if (result.outcome === 'duplicate') {
            return res.status(200).json({ success: true, duplicate: true, status: result.status });
        }

        const order = orders.find(item => item.id === normalized.event.orderId);
        if (order) order.paymentStatus = normalized.event.status;
        return res.status(200).json({ success: true, duplicate: false, status: result.status });
    } catch (error) {
        console.error('SmartPay webhook transaction failed:', error.message);
        return res.status(500).json({ success: false, message: 'Коркарди webhook ноком шуд; лутфан такрор кунед.' });
    }
});

async function allocateOrderNumber() {
    if (usePostgres && postgresPool) {
        const result = await postgresPool.query("SELECT nextval('order_number_seq') AS order_number");
        return Number(result.rows[0].order_number);
    }

    return Number(
        db.prepare('SELECT COALESCE(MAX(order_number), 1000) + 1 AS order_number FROM orders').get().order_number
    );
}

const mobileAuth = createMobileAuth({
    db, pool: () => usePostgres ? postgresPool : null,
    customers, orders, saveCustomers, hashPassword, passwordMatches
});
const mobileDelivery = createMobileDelivery({
    db, pool: () => usePostgres ? postgresPool : null,
    customers, orders, saveOrders, mobileAuth
});
registerGuestRoutes(app, { db, pool: () => usePostgres ? postgresPool : null, products: () => products, settings: () => settings, orders, mobileAuth });
const chatPush = createChatPush({
    db, getPool: () => usePostgres ? postgresPool : null, requireCustomer: mobileAuth.requireCustomer
});
chatPush.register(app);
createSupportChat({
    db, getPool: () => usePostgres ? postgresPool : null,
    findCustomer: id => customers.find(customer => String(customer.id) === id),
    requireCustomer: mobileAuth.requireCustomer, requireAdmin, notifyCustomer: chatPush.notify
}).register(app);
mobileAuth.registerRoutes(app);
mobileDelivery.registerRoutes(app);
// Маркер ресторана доступен только когда владелец явно настроил обе координаты.
const restaurantLatitude=process.env.DELIVERY_RESTAURANT_LATITUDE?.trim();
const restaurantLongitude=process.env.DELIVERY_RESTAURANT_LONGITUDE?.trim();
const restaurantPoint=restaurantLatitude&&restaurantLongitude&&
  Math.abs(Number(restaurantLatitude))<=90&&Math.abs(Number(restaurantLongitude))<=180
  ? {latitude:Number(restaurantLatitude),longitude:Number(restaurantLongitude)} : null;
const courierSystem=createCourierSystem({
  db,pool:()=>usePostgres?postgresPool:null,orders,saveOrders,
  hashPassword,passwordMatches,requireAdmin,restaurantPoint,
  customerDeliveryPoint:mobileDelivery.deliveryPoint,
  clearCustomerLocation:id=>mobileDelivery.clearLocation(id),
  mobileAuth
});
courierSystem.registerRoutes(app);
createCustomerOrderQr({db,pool:()=>usePostgres?postgresPool:null,orders,mobileAuth}).registerRoutes(app);

app.post('/api/orders', requireCustomer, async (req, res) => {
    const { items, customer: submittedCustomer, paymentMethod } = req.body;
    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
        return res.status(400).json({ success: false, message: 'Сабад бояд аз 1 то 50 мавқеи дуруст дошта бошад.' });
    }

    if (!serviceStatus(settings.businessHours).isOpen) {
        return res.status(409).json({success:false,message:'Тарабхона ҳоло баста аст. Дар соатҳои корӣ фармоиш диҳед.'});
    }
    const registeredCustomer = req.customer;

    const paymentKey = String(paymentMethod || '').trim();
    const configuredPayment = paymentKey === 'cash'
        ? { active: true, title: 'Нақдӣ ба курьер ҳангоми расонидан' }
        : settings.payments?.[paymentKey];
    if (!configuredPayment || configuredPayment.active === false) {
        return res.status(400).json({ success: false, message: 'Усули интихобшудаи пардохт дастрас нест.' });
    }

    const quantities = new Map();
    for (const item of items) {
        const productId = typeof item?.id === 'string' ? item.id.trim() : '';
        const quantity = Number(item?.quantity ?? 1);
        if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
            return res.status(400).json({ success: false, message: 'Маҳсулот ё миқдори фармоиш нодуруст аст.' });
        }
        quantities.set(productId, (quantities.get(productId) || 0) + quantity);
    }

    if ([...quantities.values()].some(quantity => quantity > 99)) {
        return res.status(400).json({ success: false, message: 'Миқдори ҳар маҳсулот аз 99 зиёд буда наметавонад.' });
    }

    let subtotalMinor = 0;
    const orderItems = [];
    try {
        for (const [productId, quantity] of quantities) {
            const product = products.find(item => item.id === productId);
            if (!product || !productAvailable(settings,productId)) {
                return res.status(409).json({ success: false, message: 'Маҳсулот ҳоло дастрас нест. Менюро нав кунед.' });
            }
            const unitPriceMinor = toMinorUnits(product.price);
            subtotalMinor += unitPriceMinor * quantity;
            orderItems.push({
                id: product.id,
                name: product.name,
                price: fromMinorUnits(unitPriceMinor),
                quantity
            });
        }

        const salePercent = settings.sale?.active ? Number(settings.sale.percent) : 0;
        if (!Number.isFinite(salePercent) || salePercent < 0 || salePercent > 100) {
            throw new Error('Фоизи тахфиф дар танзимоти сервер нодуруст аст.');
        }
        const discountMinor = Math.round(subtotalMinor * salePercent / 100);

        const deliveryFeeMinor = toMinorUnits(settings.delivery?.fee ?? 0);
        const thresholdValue = settings.delivery?.freeDeliveryThreshold;
        const thresholdMinor = thresholdValue === null || thresholdValue === undefined
            ? null
            : toMinorUnits(thresholdValue);
        const chargedDeliveryMinor = thresholdMinor !== null && subtotalMinor >= thresholdMinor
            ? 0
            : deliveryFeeMinor;
        const totalMinor = subtotalMinor - discountMinor + chargedDeliveryMinor;

        const orderNumber = await allocateOrderNumber();
        const newOrder = {
            id: crypto.randomUUID(),
            orderNumber,
            items: orderItems,
            subtotal: fromMinorUnits(subtotalMinor),
            discountAmount: fromMinorUnits(discountMinor),
            deliveryFee: fromMinorUnits(chargedDeliveryMinor),
            totalPrice: fromMinorUnits(totalMinor),
            currency: 'TJS',
            time: new Date().toLocaleString('tg-TJ'),
            createdAt: new Date().toISOString(),
            customer: {
                id: registeredCustomer.id,
                name: registeredCustomer.name,
                phone: registeredCustomer.phone,
                address: String(submittedCustomer?.address || registeredCustomer.address || '').trim()
            },
            customerId: registeredCustomer.id,
            paymentMethod: paymentKey,
            paymentStatus: paymentKey === 'cash'
                ? 'Нақдӣ ҳангоми расонидан'
                : 'Интизори тасдиқ',
            status: 'Нав'
        };

        orders.push(newOrder);
        try {
            await saveOrders();
        } catch (error) {
            orders.pop();
            console.error('Фармоиш дар база сабт нашуд:', error.message);
            return res.status(500).json({ success: false, message: 'Фармоиш сабт нашуд. Лутфан баъдтар такрор кунед.' });
        }

        console.log(`Фармоиши #${orderNumber} қабул шуд.`);
        return res.status(201).json({
            success: true,
            message: 'Супориш бомуваффақият қабул шуд!',
            order: newOrder
        });
    } catch (error) {
        console.error('Ҳисоби маблағи фармоиш ноком шуд:', error.message);
        return res.status(500).json({ success: false, message: 'Танзимоти нарх ё расонидан нодуруст аст.' });
    }
});

app.get('/api/orders', requireAdmin, async (req, res) => {
    // An active courier pin is exposed only to an authenticated admin.
    let locations = new Map();
    try { locations = await mobileDelivery.adminLocationMap(); }
    catch(error) { console.error('Courier location lookup failed:', error.message); }
    res.json(orders.map(order => {
        const safeOrder = order.customerNote && !order.customerId && order.customer
            ? { ...order, customer: { ...order.customer, address: String(order.customer.address || '') + '\\nКомментарий: ' + order.customerNote } }
            : { ...order };
        const location = locations.get(String(order.id));
        if (location) safeOrder.deliveryLocation = location;
        return safeOrder;
    }));
});

app.get('/api/reports', requireAdmin, (req, res) => {
    const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ''))
        ? String(req.query.date)
        : new Date().toISOString().slice(0, 10);
    const dates = [...new Set(orders.map(getOrderDate).filter(Boolean))].sort().reverse();
    res.json({ report: buildDailyReport(requestedDate), availableDates: dates });
});

app.get('/api/orders/:id', requireCustomer, (req, res) => {
    const order = orders.find(item => item.id === req.params.id);
    if (!order || String(order.customerId) !== String(req.customer.id)) {
        return res.status(404).json({ success: false, message: 'Супориш ёфт нашуд.' });
    }

    res.json({ success: true, order });
});

app.get('/api/reviews', (req, res) => {
    const reviews = orders
        .filter(order => order.review)
        .map(order => ({
            ...order.review,
            orderNumber: order.orderNumber || null,
            customer: order.customer ? { name: order.customer.name || 'Клиент' } : null
        }))
        .sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt));

    res.json(reviews);
});

app.get('/api/admin/reviews', requireAdmin, (req, res) => {
    const reviews = orders
        .filter(order => order.review)
        .map(order => ({
            ...order.review,
            orderNumber: order.orderNumber || null,
            customer: order.customer ? {
                name: order.customer.name || 'Клиент',
                phone: order.customer.phone || ''
            } : null
        }))
        .sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt));

    res.json(reviews);
});

app.patch('/api/orders/:id/status', requireAdmin, async (req, res) => {
    const order=orders.find(item=>item.id===req.params.id);
    if(!order)return res.status(404).json({success:false,message:'Фармоиш ёфт нашуд.'});
    const {status}=req.body || {};
    const check=checkAdminTransition(order,status);
    if(!check.ok)return res.status(409).json({success:false,message:check.reason});
    if(check.unchanged)return res.json({success:true,unchanged:true,order});
    const previous={
        status:order.status,acceptedAt:order.acceptedAt,
        cancelTime:order.cancelTime,cancellationReason:order.cancellationReason
    };
    order.status=status;
    if(status===ORDER_STATUS.ACCEPTED&&!order.acceptedAt)
        order.acceptedAt=new Date().toISOString();
    if(status===ORDER_STATUS.CANCELLED){
        order.cancelTime=new Date().toISOString();
        order.cancellationReason='Аз ҷониби админ';
    }
    try { await saveOrders(); }
    catch(error) { Object.assign(order,previous); throw error; }
    if(status===ORDER_STATUS.CANCELLED){
        try{await mobileDelivery.clearLocation(order.id);}
        catch(error){console.error('Cancelled order GPS cleanup:',error.message);}
    }
    return res.json({success:true,order});
});

app.get('/api/customers', requireAdmin, (req, res) => {
    // Password hashes are never necessary for the admin customer directory.
    res.set('Cache-Control','no-store');
    res.json(customers.map(publicCustomer));
});

app.post('/api/customers', async (req, res) => {
    const { name, phone, address, password } = req.body;
    const trimmedName = String(name || '').trim();
    const trimmedPhone = String(phone || '').trim();
    const trimmedAddress = String(address || '').trim();
    const trimmedPassword = String(password || '').trim();

    if (!trimmedName || !trimmedPhone || !trimmedPassword) {
        return res.status(400).json({ success: false, message: 'Ном, рақами телефон ва парол ҳатмӣ мебошад.' });
    }

    const existingCustomer = customers.find(customer => customer.phone === trimmedPhone);
    if (existingCustomer) {
        return res.status(409).json({
            success: false,
            message: 'Ин рақами телефон аллакай сабт шудааст. Ба ҳисоби худ ворид шавед.'
        });
    }

    const customer = {
        id: crypto.randomUUID(),
        name: trimmedName,
        phone: trimmedPhone,
        address: trimmedAddress,
        password: hashPassword(trimmedPassword),
        registeredAt: new Date().toISOString()
    };

    customers.push(customer);
    await saveCustomers(customer);
    const token = createCustomerSessionToken(customer.id,customer.password);
    setSessionCookie(res, CUSTOMER_SESSION_COOKIE, token, CUSTOMER_SESSION_TTL);
    res.status(201).json({ success: true, customer: publicCustomer(customer), created: true });
});

app.post('/api/customers/login', customerLoginRateLimiter, async (req, res) => {
    const phone = String(req.body.phone || '').trim();
    const password = String(req.body.password || '').trim();
    const customer = customers.find(item => item.phone === phone);
    const persisted = customer && usePostgres && postgresPool ? (await postgresPool.query('SELECT phone,password FROM customers WHERE id=$1',[String(customer.id)])).rows[0] : customer;
    if (!customer || !persisted || persisted.phone!==phone || !passwordMatches(password, persisted.password)) {
        return res.status(401).json({ success: false, message: 'Рақам ё парол нодуруст аст.' });
    }

    const token = createCustomerSessionToken(customer.id,persisted.password);
    setSessionCookie(res, CUSTOMER_SESSION_COOKIE, token, CUSTOMER_SESSION_TTL);
    res.json({ success: true, customer: publicCustomer(customer) });
});

app.post('/api/customers/password-reset/request', customerPasswordResetRequestRateLimiter, (req, res) => {
    if (usePostgres || !isLocalDevelopmentRequest(req)) {
        return res.status(503).json({
            success: false,
            code: 'SMS_PROVIDER_NOT_CONFIGURED',
            message: 'Барқароркунии парол ҳоло дастрас нест. Хидмати SMS танзим нашудааст.'
        });
    }

    const phone = String(req.body.phone || '').trim();
    if (!phone || phone.length > 40) {
        return res.status(400).json({ success: false, message: 'Рақами телефонро санҷед.' });
    }

    const now = Date.now();
    const requestWindow = customerPasswordResetRequests.get(phone);
    if (requestWindow && now - requestWindow.startedAt < CUSTOMER_RESET_REQUEST_INTERVAL) {
        if (requestWindow.count >= CUSTOMER_RESET_REQUEST_LIMIT) {
            return res.json({
                success: true,
                message: 'Агар барои ин рақам ҳисоб бошад, рамзи барқароркунӣ дастрас мешавад.'
            });
        }
        requestWindow.count += 1;
    } else {
        customerPasswordResetRequests.set(phone, { startedAt: now, count: 1 });
    }

    const customer = customers.find(item => item.phone === phone);
    if (!customer) {
        return res.json({
            success: true,
            message: 'Агар барои ин рақам ҳисоб бошад, рамзи барқароркунӣ дастрас мешавад.'
        });
    }

    const code = String(crypto.randomInt(100_000, 1_000_000));
    customerPasswordResets.set(phone, {
        customerId: customer.id,
        codeHash: customerResetCodeHash(phone, code),
        expiresAt: now + CUSTOMER_RESET_TTL,
        attempts: 0
    });

    const response = {
        success: true,
        message: 'Дар реҷаи санҷиши маҳаллӣ рамзи барқароркунӣ нишон дода мешавад. Он пас аз 10 дақиқа беэътибор мешавад.'
    };
    if (isLocalDevelopmentRequest(req)) response.debugCode = code;
    return res.json(response);
});

app.post('/api/customers/password-reset/confirm', customerPasswordResetConfirmRateLimiter, async (req, res) => {
    if (usePostgres || !isLocalDevelopmentRequest(req)) {
        return res.status(503).json({
            success: false,
            code: 'SMS_PROVIDER_NOT_CONFIGURED',
            message: 'Барқароркунии парол ҳоло дастрас нест. Хидмати SMS танзим нашудааст.'
        });
    }

    const phone = String(req.body.phone || '').trim();
    const code = String(req.body.code || '').trim();
    const password = String(req.body.password || '');
    if (!phone || phone.length > 40 || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ success: false, message: 'Рақам ё рамзи барқароркунӣ нодуруст аст ё муҳлаташ гузаштааст.' });
    }
    if (password.length < 12 || password.length > 128) {
        return res.status(400).json({ success: false, message: 'Пароли нав бояд аз 12 то 128 аломат дошта бошад.' });
    }

    const challenge = customerPasswordResets.get(phone);
    if (!challenge || challenge.expiresAt <= Date.now()) {
        customerPasswordResets.delete(phone);
        return res.status(400).json({ success: false, message: 'Рақам ё рамзи барқароркунӣ нодуруст аст ё муҳлаташ гузаштааст.' });
    }

    const suppliedCodeHash = customerResetCodeHash(phone, code);
    if (!crypto.timingSafeEqual(challenge.codeHash, suppliedCodeHash)) {
        challenge.attempts += 1;
        if (challenge.attempts >= CUSTOMER_RESET_MAX_ATTEMPTS) {
            customerPasswordResets.delete(phone);
        }
        return res.status(400).json({ success: false, message: 'Рақам ё рамзи барқароркунӣ нодуруст аст ё муҳлаташ гузаштааст.' });
    }

    const customer = customers.find(item => item.id === challenge.customerId && item.phone === phone);
    if (!customer) {
        customerPasswordResets.delete(phone);
        return res.status(400).json({ success: false, message: 'Рақам ё рамзи барқароркунӣ нодуруст аст ё муҳлаташ гузаштааст.' });
    }

    const previousPassword = customer.password;
    customer.password = hashPassword(password);
    customer.updatedAt = new Date().toISOString();
    try {
        await saveCustomers(customer);
    } catch (error) {
        customer.password = previousPassword;
        console.error('Пароли муштарӣ сабт нашуд:', error.message);
        return res.status(500).json({ success: false, message: 'Парол нав карда нашуд. Баъдтар кӯшиш кунед.' });
    }

    customerPasswordResets.delete(phone);
    customerPasswordResetRequests.delete(phone);
    for (const [token, session] of customerSessions) {
        if (session.customerId === customer.id) customerSessions.delete(token);
    }
    return res.json({ success: true, message: 'Парол иваз шуд. Акнун бо пароли нав ворид шавед.' });
});

app.get('/api/customers/me', requireCustomer, (req, res) => {
    res.json({ success: true, customer: publicCustomer(req.customer) });
});

app.post('/api/customers/logout', requireCustomer, (req, res) => {
    const token = getCustomerCookieToken(req);
    if (token) customerSessions.delete(token);
    clearSessionCookie(res, CUSTOMER_SESSION_COOKIE);
    res.json({ success: true });
});

app.get('/api/customers/orders', requireCustomer, (req, res) => {
    const customerOrders = orders
        .filter(order => String(order.customerId) === String(req.customer.id))
        .sort((first, second) => new Date(second.createdAt || 0) - new Date(first.createdAt || 0));
    res.json({ success: true, orders: customerOrders });
});

function publicCatalogProducts(){
    return products.map(product => ({...product, available:productAvailable(settings,product.id)}));
}

app.get('/api/products', (req, res) => {
    res.set('Cache-Control','no-store');
    res.json(publicCatalogProducts());
});

app.get('/api/mobile/catalog', (req, res) => {
    res.set('Cache-Control','no-cache');
    res.json({products:publicCatalogProducts(),settings:publicSettings()});
});

// Availability is stored in settings instead of changing historical product/order records.
app.patch('/api/products/:id/availability', requireAdmin, async (req, res) => {
    const product=products.find(item=>String(item.id)===String(req.params.id));
    if(!product)return res.status(404).json({success:false,message:'Маҳсулот ёфт нашуд.'});
    if(typeof req.body?.available !== 'boolean')
        return res.status(400).json({success:false,message:'available бояд true ё false бошад.'});
    const previous=settings.unavailableProductIds;
    const unavailable=new Set(Array.isArray(previous)?previous:[]);
    if(req.body.available)unavailable.delete(String(product.id));
    else unavailable.add(String(product.id));
    settings.unavailableProductIds=[...unavailable];
    try {
        await saveSettings();
        return res.json({success:true,product:{...product,available:req.body.available}});
    } catch(error) {
        settings.unavailableProductIds=previous;
        console.error('Product availability save failed:',error.message);
        return res.status(503).json({success:false,message:'Дастрасии маҳсулот сабт нашуд.'});
    }
});

app.post('/api/products', requireAdmin, async (req, res) => {
    const { name, image, price, category = 'burgers', description = '', tag = 'Нав' } = req.body;
    const numericPrice = Number(price);
    const safeImage=normalizeMediaUrl(image,{allowHttp:!isProduction});

    if (!name || !safeImage || !Number.isFinite(numericPrice) || numericPrice < 0) {
        return res.status(400).json({
            success: false,
            message: 'Ном, HTTPS URL ё акси боршуда ва нархи дуруст ҳатмӣ мебошанд.'
        });
    }

    const product = {
        id: `product-${crypto.randomUUID()}`,
        name: String(name).trim(),
        image: safeImage,
        price: numericPrice,
        category: String(category).trim() || 'burgers',
        description: String(description).trim(),
        tag: String(tag).trim()
    };

    products.push(product);
    try{ await saveProducts(); }
    catch(error){ products.pop();console.error('Product create failed:',error.message);
      return res.status(503).json({success:false,message:'Маҳсулот дар база сабт нашуд.'}); }
    res.status(201).json({ success: true, product });
});

app.put('/api/products/:id', requireAdmin, async (req, res) => {
    const productIndex = products.findIndex(item => item.id === req.params.id);
    if (productIndex === -1) {
        return res.status(404).json({ success: false, message: 'Маҳсулот ёфт нашуд.' });
    }

    const { name, image, price, category, description, tag } = req.body;
    const numericPrice = Number(price);
    const safeImage=normalizeMediaUrl(image,{allowHttp:!isProduction});

    if (!name || !safeImage || !Number.isFinite(numericPrice) || numericPrice < 0) {
        return res.status(400).json({
            success: false,
            message: 'Ном, HTTPS URL ё акси боршуда ва нархи дуруст ҳатмӣ мебошанд.'
        });
    }

    const updatedProduct = {
        ...products[productIndex],
        name: String(name).trim(),
        image: safeImage,
        price: numericPrice,
        category: category !== undefined ? (String(category).trim() || 'burgers') : products[productIndex].category,
        description: description !== undefined ? String(description).trim() : products[productIndex].description,
        tag: tag !== undefined ? String(tag).trim() : (products[productIndex].tag || '')
    };

    products[productIndex] = updatedProduct;

    try {
        await saveProducts();
        res.json({ success: true, product: updatedProduct });
    } catch (error) {
        console.error('Product update failed:', error.message);
        res.status(500).json({
            success: false,
            message: 'Маҳсулот таҳрир нашуд. Хатои нигоҳдории базаи маълумот.'
        });
    }
});

app.patch('/api/products/:id', requireAdmin, async (req, res) => {
    const productIndex = products.findIndex(item => item.id === req.params.id);
    if (productIndex === -1) {
        return res.status(404).json({ success: false, message: 'Маҳсулот ёфт нашуд.' });
    }

    const currentProduct = products[productIndex];
    const { name, image, price, category, description, tag } = req.body;

    const newName = name !== undefined ? String(name).trim() : currentProduct.name;
    const newImage = image !== undefined ? normalizeMediaUrl(image,{allowHttp:!isProduction}) : currentProduct.image;
    const newPrice = price !== undefined ? Number(price) : currentProduct.price;

    if (!newName || !newImage || !Number.isFinite(newPrice) || newPrice < 0) {
        return res.status(400).json({
            success: false,
            message: 'Ном, HTTPS URL ё акси боршуда ва нархи дуруст ҳатмӣ мебошанд.'
        });
    }

    const updatedProduct = {
        ...currentProduct,
        name: newName,
        image: newImage,
        price: newPrice,
        category: category !== undefined ? (String(category).trim() || 'burgers') : currentProduct.category,
        description: description !== undefined ? String(description).trim() : currentProduct.description,
        tag: tag !== undefined ? String(tag).trim() : (currentProduct.tag || '')
    };

    products[productIndex] = updatedProduct;

    try {
        await saveProducts();
        res.json({ success: true, product: updatedProduct });
    } catch (error) {
        console.error('Product update failed:', error.message);
        res.status(500).json({
            success: false,
            message: 'Маҳсулот таҳрир нашуд. Хатои нигоҳдории базаи маълумот.'
        });
    }
});

app.delete('/api/products/:id', requireAdmin, async (req, res) => {
    const productIndex = products.findIndex(item => item.id === req.params.id);
    if (productIndex === -1) {
        return res.status(404).json({ success: false, message: 'Маҳсулот ёфт нашуд.' });
    }

    const deletedProduct = products[productIndex];
    try {
        if (usePostgres && postgresPool) {
            const result = await postgresPool.query(
                'DELETE FROM products WHERE id = $1 RETURNING id',
                [deletedProduct.id]
            );
            if (result.rowCount === 0) {
                return res.status(404).json({ success: false, message: 'Маҳсулот ёфт нашуд.' });
            }
        } else if (dbReady) {
            const result = db.prepare('DELETE FROM products WHERE id = ?').run(deletedProduct.id);
            if (result.changes === 0) {
                return res.status(404).json({ success: false, message: 'Маҳсулот ёфт нашуд.' });
            }
        } else {
            saveJsonFile(productsFile, products.filter(product => product.id !== deletedProduct.id));
        }
    } catch (error) {
        console.error('Product deletion failed:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Маҳсулот нест карда нашуд. Хатои нигоҳдории базаи маълумот.'
        });
    }

    products.splice(productIndex, 1);
    res.json({ success: true, product: deletedProduct });
});

function publicSettings(){
    return {
        site: { siteName: settings.siteName, logoUrl: settings.logoUrl },
        social: {
            instagram: settings.instagram,
            whatsapp: settings.whatsapp,
            telegram: settings.telegram
        },
        // Do not expose stored card numbers or payment requisites on a public API.
        sale: settings.sale || {
            active: false,
            percent: 0,
            title: 'Аксияи махсус',
            description: 'Фармоишҳои ин ҳафта бо арзиши махсус',
            badge: 'Аксия'
        },
        delivery: settings.delivery || { fee: 0, freeDeliveryThreshold: 100 },
        business: serviceStatus(settings.businessHours)
    };
}

app.get('/api/settings', (req, res) => {
    res.set('Cache-Control','no-store');
    res.json(publicSettings());
});

// Promo definitions remain admin-only; public settings never expose the code list.
app.get('/api/admin/promo-codes', requireAdmin, (req,res) => {
    res.set('Cache-Control','no-store');
    res.json({promoCodes:Array.isArray(settings.promoCodes)?settings.promoCodes:[]});
});
app.post('/api/admin/promo-codes', requireAdmin, async(req,res)=>{
    let promo;
    try {promo=validatePromo(req.body);}
    catch(error){return res.status(400).json({success:false,message:error.message});}
    const before=settings.promoCodes;
    const codes=Array.isArray(before)?before:[];
    if(!codes.some(item=>item.code===promo.code)&&codes.length>=50)
        return res.status(409).json({success:false,message:'Ҳадди 50 промокод пур шуд.'});
    settings.promoCodes=[...codes.filter(item=>item.code!==promo.code),promo]
        .sort((a,b)=>a.code.localeCompare(b.code));
    try {
        await saveSettings();
        return res.json({success:true,promoCodes:settings.promoCodes});
    }catch(error){
        settings.promoCodes=before;
        console.error('Promo save failed:',error.message);
        return res.status(503).json({success:false,message:'Промокод сабт нашуд.'});
    }
});
app.delete('/api/admin/promo-codes/:code', requireAdmin, async(req,res)=>{
    let code;
    try {code=normalizeCode(req.params.code);}
    catch(error){return res.status(400).json({success:false,message:error.message});}
    const before=settings.promoCodes;
    const codes=Array.isArray(before)?before:[];
    if(!codes.some(promo=>promo.code===code))
        return res.status(404).json({success:false,message:'Промокод ёфт нашуд.'});
    settings.promoCodes=codes.filter(promo=>promo.code!==code);
    try {
        await saveSettings();
        return res.json({success:true});
    }catch(error){
        settings.promoCodes=before;
        console.error('Promo deletion failed:',error.message);
        return res.status(503).json({success:false,message:'Промокод нест нашуд.'});
    }
});

registerAdvertisements(app, {
    db, getPool: () => usePostgres ? postgresPool : null, isSqliteReady: () => dbReady,
    requireAdmin, isProduction, hasAdminSession: async req => Boolean(await getAdminSession(getAdminCookieToken(req)))
});

app.post('/api/settings/business-hours', requireAdmin, async (req,res) => {
    let hours;
    try { hours=normalizeHours(req.body); }
    catch(error) { return res.status(400).json({success:false,message:error.message}); }
    const previous=settings.businessHours;
    settings.businessHours=hours;
    try {
        await saveSettings();
        return res.json({success:true,business:serviceStatus(hours)});
    } catch(error) {
        settings.businessHours=previous;
        console.error('Working hours save failed:',error.message);
        return res.status(503).json({success:false,message:'Соатҳои корӣ сабт нашуданд.'});
    }
});

app.post('/api/settings/delivery', requireAdmin, async (req, res) => {
    const fee = Number(req.body.fee);
    const thresholdInput = req.body.freeDeliveryThreshold;
    const freeDeliveryThreshold = thresholdInput === '' || thresholdInput === null || thresholdInput === undefined
        ? null
        : Number(thresholdInput);

    if (
        !Number.isFinite(fee) || fee < 0
        || (freeDeliveryThreshold !== null && (!Number.isFinite(freeDeliveryThreshold) || freeDeliveryThreshold < 0))
    ) {
        return res.status(400).json({ success: false, message: 'Нархи расонидан ва ҳадди расонидани ройгон бояд маблағи дуруст бошанд.' });
    }

    settings.delivery = { fee, freeDeliveryThreshold };
    await saveSettings();
    return res.json({ success: true, delivery: settings.delivery });
});

app.post('/api/settings/promo', requireAdmin, async (req, res) => {
    const { active, percent, title, description, badge } = req.body;
    const salePercent = Number(percent);

    if (!Number.isFinite(salePercent) || salePercent < 0 || salePercent > 100) {
        return res.status(400).json({ success: false, message: 'Фоиз бояд аз 0 то 100 бошад.' });
    }

    settings.sale = {
        active: Boolean(active),
        percent: Math.round(salePercent),
        title: String(title || 'Аксияи махсус').trim() || 'Аксияи махсус',
        description: String(description || 'Фармоишҳои ин ҳафта бо арзиши махсус').trim() || 'Фармоишҳои ин ҳафта бо арзиши махсус',
        badge: String(badge || 'Аксия').trim() || 'Аксия'
    };

    await saveSettings();
    res.json({ success: true, sale: settings.sale });
});

app.post('/api/settings/social', requireAdmin, async (req, res) => {
    const { instagram, whatsapp, telegram } = req.body;
    const social = { instagram, whatsapp, telegram };

    if (!Object.values(social).every(value => typeof value === 'string' && /^https?:\/\//i.test(value.trim()))) {
        return res.status(400).json({ success: false, message: 'Ҳамаи link-ҳо бояд URL-и дуруст бошанд.' });
    }

    settings = { ...settings, ...Object.fromEntries(Object.entries(social).map(([key, value]) => [key, value.trim()])) };
    await saveSettings();
    res.json({ success: true, social: settings });
});

app.post('/api/settings/site', requireAdmin, async (req, res) => {
    const { siteName, logoUrl = '' } = req.body;

    if (!siteName || typeof siteName !== 'string' || (logoUrl && !/^https?:\/\//i.test(logoUrl.trim()))) {
        return res.status(400).json({ success: false, message: 'Номи сайт ва URL-и дурусти logo лозим аст.' });
    }

    settings = { ...settings, siteName: siteName.trim(), logoUrl: logoUrl.trim() };
    await saveSettings();
    res.json({ success: true, site: { siteName: settings.siteName, logoUrl: settings.logoUrl } });
});

app.patch('/api/orders/:id/received', requireCustomer, async (req, res) => {
    const order = orders.find(item => item.id === req.params.id);
    if (!order || String(order.customerId) !== String(req.customer.id)) {
        return res.status(404).json({ success: false, message: 'Супориш ёфт нашуд.' });
    }

    if (order.status !== 'Расонида шуд') {
        return res.status(400).json({ success: false, message: 'Супориш ҳанӯз расонида нашудааст.' });
    }

    // Legacy web checkout and native checkout must enforce the same privacy
    // policy: a completed order no longer needs the customer's live GPS.
    if (!order.received) {
        const previous={received:order.received,receivedAt:order.receivedAt,archivedAt:order.archivedAt};
        order.received=true;
        order.receivedAt=new Date().toISOString();
        order.archivedAt=order.receivedAt;
        try{await saveOrders();}
        catch(error){Object.assign(order,previous);throw error;}
    }
    try{await mobileDelivery.clearLocation(order.id);}
    catch(error){console.error('Web receipt location cleanup failed:',error.message);}
    res.set('Cache-Control','no-store');
    res.json({ success: true, order });
});

app.post('/api/orders/:id/review', requireCustomer, async (req, res) => {
    const order = orders.find(item => item.id === req.params.id);
    const rating = Number(req.body.rating);
    const comment = String(req.body.comment || '').trim();

    if (!order || String(order.customerId) !== String(req.customer.id)) {
        return res.status(404).json({ success: false, message: 'Супориш ёфт нашуд.' });
    }

    if (!order.received || order.status !== 'Расонида шуд') {
        return res.status(400).json({ success: false, message: 'Аввал гирифтани фармоишро тасдиқ кунед.' });
    }

    if (order.review) {
        return res.status(409).json({ success: false, message: 'Барои ин фармоиш отзыв аллакай фиристода шудааст.' });
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ success: false, message: 'Баҳо бояд аз 1 то 5 бошад.' });
    }

    if (comment.length > 1000) {
        return res.status(400).json({ success: false, message: 'Матни отзыв набояд аз 1000 аломат зиёд бошад.' });
    }

    order.review = { rating, comment, createdAt: new Date().toISOString() };
    try {
        await saveOrders();
    } catch (error) {
        order.review = null;
        console.error('Отзиви муштарӣ сабт нашуд:', error.message);
        return res.status(500).json({ success: false, message: 'Отзив сабт нашуд. Баъдтар кӯшиш кунед.' });
    }
    res.status(201).json({ success: true, review: order.review });
});

app.patch('/api/orders/:id/accept', requireAdmin, async (req, res) => {
    const order=orders.find(item=>item.id===req.params.id);
    if(!order)return res.status(404).json({success:false,message:'Фармоиш ёфт нашуд.'});
    const check=checkAdminTransition(order,ORDER_STATUS.ACCEPTED);
    if(!check.ok)return res.status(409).json({success:false,message:check.reason});
    if(check.unchanged)return res.json({success:true,unchanged:true,order});
    const previous={status:order.status,acceptedAt:order.acceptedAt};
    order.status=ORDER_STATUS.ACCEPTED;
    order.acceptedAt=new Date().toISOString();
    try{await saveOrders();}
    catch(error){Object.assign(order,previous);throw error;}
    return res.json({success:true,order});
});

app.post('/api/settings/payments', requireAdmin, async (req, res) => {
    const source = req.body || {};
    const providerKeys = ['alif', 'eskhata', 'dushanbe'];
    const payments = {};

    providerKeys.forEach(key => {
        const payment = source[key] || {};
        payments[key] = {
            active: Boolean(payment.active),
            title: String(payment.title || key).trim(),
            number: String(payment.number || '').trim(),
            card: String(payment.card || '').trim(),
            link: String(payment.link || '').trim(),
            note: String(payment.note || '').trim()
        };
    });

    settings.payments = payments;
    await saveSettings();
    res.json({ success: true, payments });
});

// Последний обработчик не раскрывает клиенту трассировки, параметры SQL и пути сервера.
app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const provided = Number(error.status || error.statusCode);
    const status = provided >= 400 && provided < 500 && Number.isInteger(provided) ? provided : 500;
    if (status === 500) console.error('Request failed:', req.method, error.code || error.name);
    const message = status === 413 ? 'Ҳаҷми дархост аз ҳад зиёд аст.'
        : status < 500 ? 'Дархост нодуруст аст.' : 'Сервер муваққатан дастнорас аст.';
    return res.set('Cache-Control', 'no-store').status(status).json({ success: false, message });
});
