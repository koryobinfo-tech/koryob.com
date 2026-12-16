async function migratePostgresSchema(pool) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await client.query(`
                CREATE TABLE IF NOT EXISTS customers (
                    id UUID PRIMARY KEY,
                    name TEXT NOT NULL,
                    phone TEXT NOT NULL UNIQUE,
                    address TEXT,
                    password TEXT NOT NULL,
                    registered_at TIMESTAMPTZ DEFAULT NOW(),
                    updated_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS products (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    image TEXT NOT NULL,
                    price DOUBLE PRECISION NOT NULL,
                    category TEXT NOT NULL,
                    description TEXT,
                    tag TEXT,
                    created_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS orders (
                    id UUID PRIMARY KEY,
                    items JSONB NOT NULL,
                    total_price DOUBLE PRECISION NOT NULL,
                    time TEXT NOT NULL,
                    created_at TIMESTAMPTZ DEFAULT NOW(),
                    customer JSONB,
                    customer_id TEXT,
                    payment_method TEXT,
                    payment_status TEXT,
                    status TEXT,
                    received BOOLEAN DEFAULT FALSE,
                    received_at TIMESTAMPTZ,
                    archived_at TIMESTAMPTZ,
                    accepted_at TIMESTAMPTZ,
                    review JSONB
                );

                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value JSONB NOT NULL
                );

                CREATE TABLE IF NOT EXISTS advertisements (
                    id UUID PRIMARY KEY,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    media_filename TEXT NOT NULL,
                    media_type TEXT NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm')),
                    link_url TEXT NOT NULL DEFAULT '',
                    button_text TEXT NOT NULL DEFAULT 'Бештар фаҳм',
                    active BOOLEAN NOT NULL DEFAULT TRUE,
                    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    expires_at TIMESTAMPTZ NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                -- Порядок кампаний добавляется без изменения старых расписаний.
                ALTER TABLE advertisements ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE advertisements ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 2147483647;
                CREATE INDEX IF NOT EXISTS advertisements_order_idx ON advertisements(priority DESC, sort_order, created_at, id);
                ALTER TABLE advertisements DROP CONSTRAINT IF EXISTS advertisements_media_type_check;
                ALTER TABLE advertisements ADD CONSTRAINT advertisements_media_type_check
                    CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'));
                CREATE INDEX IF NOT EXISTS advertisements_public_idx
                    ON advertisements(active, starts_at, expires_at);

                CREATE TABLE IF NOT EXISTS advertisement_media_blobs (
                    filename TEXT PRIMARY KEY,
                    media_type TEXT NOT NULL,
                    data BYTEA NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS admin_credentials (
                    singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
                    username TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
        `);

        await client.query(`
                CREATE SEQUENCE IF NOT EXISTS order_number_seq START WITH 1001;
                ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_number BIGINT;
                WITH missing_order_numbers AS (
                    SELECT id FROM orders WHERE order_number IS NULL ORDER BY created_at, id
                )
                UPDATE orders AS existing
                SET order_number = nextval('order_number_seq')
                FROM missing_order_numbers
                WHERE existing.id = missing_order_numbers.id;
                SELECT setval(
                    'order_number_seq',
                    GREATEST(COALESCE((SELECT MAX(order_number) FROM orders), 1000), 1000),
                    true
                );
                ALTER TABLE orders ALTER COLUMN order_number SET DEFAULT nextval('order_number_seq');
                CREATE UNIQUE INDEX IF NOT EXISTS orders_order_number_unique ON orders(order_number);

                ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_id UUID;
                ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(12, 2) NOT NULL DEFAULT 0;
                ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
                ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_time TIMESTAMPTZ;
                ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
                ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_note TEXT;

                CREATE TABLE IF NOT EXISTS order_items (
                    id UUID PRIMARY KEY,
                    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                    line_number INTEGER NOT NULL,
                    product_id TEXT,
                    product_name TEXT NOT NULL,
                    quantity INTEGER NOT NULL CHECK (quantity > 0),
                    unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
                    line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE(order_id, line_number)
                );

                CREATE TABLE IF NOT EXISTS payments (
                    id UUID PRIMARY KEY,
                    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                    provider TEXT NOT NULL,
                    invoice_id TEXT,
                    provider_payment_id TEXT,
                    provider_reference TEXT,
                    amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
                    currency CHAR(3) NOT NULL,
                    payment_link TEXT,
                    status TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    paid_at TIMESTAMPTZ,
                    failed_at TIMESTAMPTZ,
                    cancelled_at TIMESTAMPTZ,
                    expired_at TIMESTAMPTZ,
                    UNIQUE(provider, invoice_id)
                );

                CREATE TABLE IF NOT EXISTS payment_attempts (
                    id UUID PRIMARY KEY,
                    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                    attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
                    provider TEXT NOT NULL,
                    amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
                    status TEXT NOT NULL,
                    provider_reference TEXT,
                    invoice JSONB,
                    payment_link TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE(order_id, attempt_number)
                );

                CREATE TABLE IF NOT EXISTS payment_events (
                    id UUID PRIMARY KEY,
                    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
                    event_type TEXT NOT NULL,
                    provider_event_id TEXT,
                    payload JSONB NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                CREATE UNIQUE INDEX IF NOT EXISTS payment_events_provider_event_unique
                    ON payment_events(payment_id, provider_event_id)
                    WHERE provider_event_id IS NOT NULL;

                CREATE TABLE IF NOT EXISTS refunds (
                    id UUID PRIMARY KEY,
                    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
                    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
                    reason TEXT,
                    provider_refund_id TEXT,
                    status TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS audit_logs (
                    id UUID PRIMARY KEY,
                    actor TEXT NOT NULL,
                    action TEXT NOT NULL,
                    entity_type TEXT NOT NULL,
                    entity_id TEXT NOT NULL,
                    old_value JSONB,
                    new_value JSONB,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                CREATE INDEX IF NOT EXISTS orders_customer_history_idx ON orders(customer_id, created_at DESC, id DESC);
                CREATE INDEX IF NOT EXISTS order_items_order_id_idx ON order_items(order_id);
                CREATE INDEX IF NOT EXISTS payments_order_id_idx ON payments(order_id);
                CREATE INDEX IF NOT EXISTS payment_attempts_order_id_idx ON payment_attempts(order_id);
                CREATE INDEX IF NOT EXISTS payment_events_payment_id_idx ON payment_events(payment_id);
                CREATE INDEX IF NOT EXISTS refunds_payment_id_idx ON refunds(payment_id);
                CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs(entity_type, entity_id);
        `);

        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

function addSqliteColumnIfMissing(db, table, column, definition) {
    const columns = db.prepare(`PRAGMA table_info("${table}")`).all();
    if (!columns.some(existing => existing.name === column)) {
        db.exec(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${definition}`);
    }
}

function migrateSqliteSchema(db) {
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('BEGIN IMMEDIATE');
    try {
        db.exec(`
            CREATE TABLE IF NOT EXISTS order_items (
                id TEXT PRIMARY KEY,
                order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                line_number INTEGER NOT NULL,
                product_id TEXT,
                product_name TEXT NOT NULL,
                quantity INTEGER NOT NULL CHECK (quantity > 0),
                unit_price REAL NOT NULL CHECK (unit_price >= 0),
                line_total REAL NOT NULL CHECK (line_total >= 0),
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                UNIQUE(order_id, line_number)
            );

            CREATE TABLE IF NOT EXISTS payments (
                id TEXT PRIMARY KEY,
                order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                provider TEXT NOT NULL,
                invoice_id TEXT,
                provider_payment_id TEXT,
                provider_reference TEXT,
                amount REAL NOT NULL CHECK (amount >= 0),
                currency TEXT NOT NULL CHECK (length(currency) = 3),
                payment_link TEXT,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                paid_at TEXT,
                failed_at TEXT,
                cancelled_at TEXT,
                expired_at TEXT,
                UNIQUE(provider, invoice_id)
            );

            CREATE TABLE IF NOT EXISTS payment_attempts (
                id TEXT PRIMARY KEY,
                order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
                provider TEXT NOT NULL,
                amount REAL NOT NULL CHECK (amount >= 0),
                status TEXT NOT NULL,
                provider_reference TEXT,
                invoice TEXT,
                payment_link TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                UNIQUE(order_id, attempt_number)
            );

            CREATE TABLE IF NOT EXISTS payment_events (
                id TEXT PRIMARY KEY,
                payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
                event_type TEXT NOT NULL,
                provider_event_id TEXT,
                payload TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE UNIQUE INDEX IF NOT EXISTS payment_events_provider_event_unique
                ON payment_events(payment_id, provider_event_id)
                WHERE provider_event_id IS NOT NULL;

            CREATE TABLE IF NOT EXISTS refunds (
                id TEXT PRIMARY KEY,
                payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
                amount REAL NOT NULL CHECK (amount > 0),
                reason TEXT,
                provider_refund_id TEXT,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id TEXT PRIMARY KEY,
                actor TEXT NOT NULL,
                action TEXT NOT NULL,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                old_value TEXT,
                new_value TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS advertisements (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                media_filename TEXT NOT NULL,
                media_type TEXT NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm')),
                link_url TEXT NOT NULL DEFAULT '',
                button_text TEXT NOT NULL DEFAULT 'Бештар фаҳм',
                active INTEGER NOT NULL DEFAULT 1,
                starts_at TEXT NOT NULL DEFAULT (datetime('now')),
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS advertisements_public_idx
                ON advertisements(active, starts_at, expires_at);

            CREATE TABLE IF NOT EXISTS admin_credentials (
                singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS order_items_order_id_idx ON order_items(order_id);
            CREATE INDEX IF NOT EXISTS payments_order_id_idx ON payments(order_id);
            CREATE INDEX IF NOT EXISTS payment_attempts_order_id_idx ON payment_attempts(order_id);
            CREATE INDEX IF NOT EXISTS payment_events_payment_id_idx ON payment_events(payment_id);
            CREATE INDEX IF NOT EXISTS refunds_payment_id_idx ON refunds(payment_id);
            CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs(entity_type, entity_id);
        `);

        const orderColumns = new Set(db.prepare('PRAGMA table_info(orders)').all().map(column => column.name));
        if (orderColumns.has('customer_id') && orderColumns.has('created_at'))
            db.exec("CREATE INDEX IF NOT EXISTS orders_customer_history_idx ON orders(customer_id, created_at DESC, id DESC)");

        const advertisementTable = db.prepare(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'advertisements'"
        ).get();
        if (advertisementTable && !advertisementTable.sql.includes("'image/png'")) {
            db.exec(`
                DROP INDEX IF EXISTS advertisements_public_idx;
                ALTER TABLE advertisements RENAME TO advertisements_legacy;
                CREATE TABLE advertisements (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    media_filename TEXT NOT NULL,
                    media_type TEXT NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm')),
                    link_url TEXT NOT NULL DEFAULT '',
                    button_text TEXT NOT NULL DEFAULT 'Бештар фаҳм',
                    active INTEGER NOT NULL DEFAULT 1,
                    starts_at TEXT NOT NULL DEFAULT (datetime('now')),
                    expires_at TEXT NOT NULL,
                    created_at TEXT NOT NULL DEFAULT (datetime('now')),
                    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                );
                INSERT INTO advertisements(
                    id, title, description, media_filename, media_type, link_url, button_text,
                    active, starts_at, expires_at, created_at, updated_at
                )
                SELECT id, title, description, media_filename, media_type, link_url, button_text,
                       active, starts_at, expires_at, created_at, updated_at
                FROM advertisements_legacy;
                DROP TABLE advertisements_legacy;
                CREATE INDEX advertisements_public_idx
                    ON advertisements(active, starts_at, expires_at);
            `);
        }

        addSqliteColumnIfMissing(db, 'advertisements', 'priority', 'INTEGER NOT NULL DEFAULT 0');
        addSqliteColumnIfMissing(db, 'advertisements', 'sort_order', 'INTEGER NOT NULL DEFAULT 2147483647');
        db.exec('CREATE INDEX IF NOT EXISTS advertisements_order_idx ON advertisements(priority DESC, sort_order, created_at, id)');

        addSqliteColumnIfMissing(db, 'orders', 'payment_id', 'TEXT');
        addSqliteColumnIfMissing(db, 'orders', 'order_number', 'INTEGER');
        const existingOrders = db.prepare(
            'SELECT id FROM orders WHERE order_number IS NULL ORDER BY created_at, id'
        ).all();
        let nextOrderNumber = Math.max(
            1000,
            Number(db.prepare('SELECT COALESCE(MAX(order_number), 1000) AS maximum FROM orders').get().maximum)
        );
        const updateOrderNumber = db.prepare('UPDATE orders SET order_number = ? WHERE id = ?');
        for (const order of existingOrders) {
            nextOrderNumber += 1;
            updateOrderNumber.run(nextOrderNumber, order.id);
        }
        db.exec('CREATE UNIQUE INDEX IF NOT EXISTS orders_order_number_unique ON orders(order_number)');
        addSqliteColumnIfMissing(db, 'orders', 'delivery_fee', 'REAL NOT NULL DEFAULT 0');
        addSqliteColumnIfMissing(db, 'orders', 'discount_amount', 'REAL NOT NULL DEFAULT 0');
        addSqliteColumnIfMissing(db, 'orders', 'cancel_time', 'TEXT');
        addSqliteColumnIfMissing(db, 'orders', 'cancellation_reason', 'TEXT');
        addSqliteColumnIfMissing(db, 'orders', 'customer_note', 'TEXT');
        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

module.exports = { migratePostgresSchema, migrateSqliteSchema };
