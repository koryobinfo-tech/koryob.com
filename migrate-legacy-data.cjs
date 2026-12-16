require('dotenv').config();

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { DatabaseSync } = require('node:sqlite');
const { migratePostgresSchema } = require('./database-schema');

const root = __dirname;
const applyChanges = process.argv.includes('--apply');
const dataFiles = ['burger.db', 'orders.json', 'customers.json', 'products.json', 'settings.json'];

function readJsonFile(filename) {
    const filepath = path.join(root, filename);
    return fs.existsSync(filepath) ? JSON.parse(fs.readFileSync(filepath, 'utf8')) : [];
}

function parseJson(value, label) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value !== 'string') return value;
    try {
        return JSON.parse(value);
    } catch (error) {
        throw new Error(`Cannot parse ${label}: ${error.message}`);
    }
}

function latestVerifiedDataBackup() {
    const backupRoot = path.join(root, 'backups');
    if (!fs.existsSync(backupRoot)) throw new Error('No backups directory exists; back up source files first.');

    const candidates = fs.readdirSync(backupRoot, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => path.join(backupRoot, entry.name))
        .filter(directory => dataFiles.every(filename => fs.existsSync(path.join(directory, filename))))
        .sort((first, second) => fs.statSync(second).mtimeMs - fs.statSync(first).mtimeMs);

    const backupDirectory = candidates[0];
    if (!backupDirectory) throw new Error('No complete backup of burger.db and JSON data files was found.');

    for (const filename of dataFiles) {
        const source = path.join(root, filename);
        const backup = path.join(backupDirectory, filename);
        if (!fs.existsSync(source)) continue;
        const sourceHash = crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex');
        const backupHash = crypto.createHash('sha256').update(fs.readFileSync(backup)).digest('hex');
        if (sourceHash !== backupHash) {
            throw new Error(`Backup is stale for ${filename}; create a fresh verified backup before migrating.`);
        }
    }
    return backupDirectory;
}

function readSqliteRows(database, table) {
    const exists = database.prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
    ).get(table);
    return exists ? database.prepare(`SELECT * FROM "${table}"`).all() : [];
}

function loadLegacySources() {
    const sqlitePath = path.join(root, 'burger.db');
    const sqlite = fs.existsSync(sqlitePath) ? new DatabaseSync(sqlitePath, { readOnly: true }) : null;
    try {
        const customers = new Map();
        const products = new Map();
        const orders = new Map();

        for (const customer of readJsonFile('customers.json')) customers.set(customer.id, customer);
        for (const product of readJsonFile('products.json')) products.set(product.id, product);
        for (const order of readJsonFile('orders.json')) orders.set(order.id, order);

        if (sqlite) {
            for (const row of readSqliteRows(sqlite, 'customers')) {
                customers.set(row.id, {
                    id: row.id,
                    name: row.name,
                    phone: row.phone,
                    address: row.address,
                    password: row.password,
                    registeredAt: row.registered_at,
                    updatedAt: row.updated_at
                });
            }

            for (const row of readSqliteRows(sqlite, 'products')) {
                products.set(row.id, {
                    id: row.id,
                    name: row.name,
                    image: row.image,
                    price: Number(row.price),
                    category: row.category,
                    description: row.description,
                    tag: row.tag
                });
            }

            for (const row of readSqliteRows(sqlite, 'orders')) {
                orders.set(row.id, {
                    id: row.id,
                    items: parseJson(row.items, `items for order ${row.id}`) || [],
                    totalPrice: Number(row.total_price),
                    time: row.time,
                    createdAt: row.created_at,
                    customer: parseJson(row.customer, `customer for order ${row.id}`),
                    customerId: row.customer_id,
                    paymentMethod: row.payment_method,
                    paymentStatus: row.payment_status,
                    status: row.status,
                    received: Boolean(row.received),
                    receivedAt: row.received_at,
                    archivedAt: row.archived_at,
                    acceptedAt: row.accepted_at,
                    review: parseJson(row.review, `review for order ${row.id}`),
                    paymentId: row.payment_id || null,
                    deliveryFee: Number(row.delivery_fee || 0),
                    discountAmount: Number(row.discount_amount || 0),
                    cancelTime: row.cancel_time || null,
                    cancellationReason: row.cancellation_reason || null,
                    customerNote: row.customer_note || null
                });
            }
        }

        const settingsPath = path.join(root, 'settings.json');
        const settings = fs.existsSync(settingsPath)
            ? JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
            : null;

        return {
            customers: [...customers.values()],
            products: [...products.values()],
            orders: [...orders.values()],
            settings
        };
    } finally {
        if (sqlite) sqlite.close();
    }
}

function timestampOrNull(value) {
    if (!value) return null;
    const timestamp = new Date(value);
    return Number.isNaN(timestamp.getTime()) ? null : timestamp.toISOString();
}

async function insertLegacyData(client, legacy) {
    for (const customer of legacy.customers) {
        await client.query(
            `INSERT INTO customers(id, name, phone, address, password, registered_at, updated_at)
             VALUES($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()), COALESCE($7::timestamptz, $6::timestamptz, NOW()))
             ON CONFLICT(id) DO NOTHING`,
            [
                customer.id, customer.name, customer.phone, customer.address || '',
                customer.password || '', timestampOrNull(customer.registeredAt),
                timestampOrNull(customer.updatedAt)
            ]
        );
    }

    for (const product of legacy.products) {
        await client.query(
            `INSERT INTO products(id, name, image, price, category, description, tag)
             VALUES($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT(id) DO NOTHING`,
            [
                product.id, product.name, product.image, Number(product.price),
                product.category || 'burgers', product.description || '', product.tag || ''
            ]
        );
    }

    for (const order of legacy.orders) {
        await client.query(
            `INSERT INTO orders(
                 id, items, total_price, time, created_at, customer, customer_id,
                 payment_method, payment_status, status, received, received_at,
                 archived_at, accepted_at, review, payment_id, delivery_fee,
                 discount_amount, cancel_time, cancellation_reason, customer_note
             )
             VALUES(
                 $1, $2::jsonb, $3, $4, COALESCE($5::timestamptz, NOW()), $6::jsonb, $7,
                 $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17, $18, $19, $20, $21
             )
             ON CONFLICT(id) DO NOTHING`,
            [
                order.id, JSON.stringify(order.items || []), Number(order.totalPrice || 0),
                order.time || '', timestampOrNull(order.createdAt), JSON.stringify(order.customer || null),
                order.customerId || null, order.paymentMethod || 'Номуайян',
                order.paymentStatus || 'Интизори тасдиқ', order.status || 'Нав',
                Boolean(order.received), timestampOrNull(order.receivedAt),
                timestampOrNull(order.archivedAt), timestampOrNull(order.acceptedAt),
                order.review ? JSON.stringify(order.review) : null, order.paymentId || null,
                Number(order.deliveryFee || 0), Number(order.discountAmount || 0),
                timestampOrNull(order.cancelTime), order.cancellationReason || null,
                order.customerNote || null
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
                 ON CONFLICT(order_id, line_number) DO NOTHING`,
                [
                    crypto.randomUUID(), order.id, lineNumber,
                    item.id ? String(item.id) : null, String(item.name || 'Маҳсулот'),
                    quantity, unitPrice, unitPrice * quantity
                ]
            );
        }
    }

    if (legacy.settings) {
        await client.query(
            'INSERT INTO settings(key, value) VALUES($1, $2::jsonb) ON CONFLICT(key) DO NOTHING',
            ['app', JSON.stringify(legacy.settings)]
        );
    }
}

async function main() {
    const legacy = loadLegacySources();
    const counts = {
        customers: legacy.customers.length,
        products: legacy.products.length,
        orders: legacy.orders.length,
        orderItems: legacy.orders.reduce((total, order) => total + (order.items || []).length, 0),
        settings: legacy.settings ? 1 : 0
    };

    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
    if (applyChanges) {
        const backupDirectory = latestVerifiedDataBackup();
        const postgresBackups = fs.readdirSync(path.join(root, 'backups'), { withFileTypes: true })
            .filter(entry => entry.isDirectory() && entry.name.startsWith('postgres-pre-schema-'))
            .map(entry => path.join(root, 'backups', entry.name, 'burger.dump'))
            .filter(filepath => fs.existsSync(filepath));
        if (!postgresBackups.length) throw new Error('A PostgreSQL backup is required before applying the migration.');
        console.log(`Verified source backup: ${path.relative(root, backupDirectory)}`);
    }

    const pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.NODE_ENV === 'production' || process.env.PG_SSL === 'true' ? true : undefined,
        max: 2,
        connectionTimeoutMillis: 5000
    });

    try {
        const before = await pool.query(`
            SELECT
                (SELECT COUNT(*) FROM customers) AS customers,
                (SELECT COUNT(*) FROM products) AS products,
                (SELECT COUNT(*) FROM orders) AS orders
        `).catch(error => {
            if (error.code !== '42P01') throw error;
            return { rows: [{ customers: '0', products: '0', orders: '0' }] };
        });

        console.log(JSON.stringify({
            mode: applyChanges ? 'apply' : 'dry-run',
            sourceCounts: counts,
            targetCountsBefore: before.rows[0],
            sourceFilesWillRemainUntouched: true
        }));

        if (!applyChanges) return;

        await migratePostgresSchema(pool);
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            await insertLegacyData(client, legacy);
            await client.query(
                `INSERT INTO settings(key, value) VALUES($1, $2::jsonb)
                 ON CONFLICT(key) DO NOTHING`,
                ['migration:legacy-local-v1', JSON.stringify({ completedAt: new Date().toISOString(), counts })]
            );
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }

        console.log('Migration committed. Source JSON and SQLite files were not modified.');
    } finally {
        await pool.end();
    }
}

main().catch(error => {
    console.error('Legacy data migration failed:', error.message);
    process.exitCode = 1;
});
