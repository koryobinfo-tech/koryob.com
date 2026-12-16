require('dotenv').config();

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { Pool } = require('pg');

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt:${salt}:${hash}`;
}

async function requestJson(baseUrl, path, { method = 'GET', cookie, body } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
            Accept: 'application/json',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...(cookie ? { Cookie: cookie } : {})
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const result = await response.json();
    return { response, result };
}

async function findAvailablePort() {
    const server = net.createServer();
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
        await new Promise(resolve => server.close(resolve));
        throw new Error('Could not allocate a local port for the customer API test.');
    }
    const { port } = address;
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    return port;
}

async function run() {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL is required for the customer API integration test.');
    const database = new URL(databaseUrl);
    if (!['localhost', '127.0.0.1', '::1'].includes(database.hostname)) {
        throw new Error('Refusing to seed customer API fixtures outside a local PostgreSQL server.');
    }

    const pool = new Pool({ connectionString: databaseUrl, max: 2 });
    const firstCustomer = {
        id: crypto.randomUUID(),
        phone: `a-${crypto.randomUUID()}`,
        password: `customer-a-${crypto.randomUUID()}`
    };
    const secondCustomer = {
        id: crypto.randomUUID(),
        phone: `b-${crypto.randomUUID()}`,
        password: `customer-b-${crypto.randomUUID()}`
    };
    const orderId = crypto.randomUUID();
    const paymentId = crypto.randomUUID();
    const orderNumber = -Date.now();
    let cashOrderId;
    const port = await findAvailablePort();
    const baseUrl = `http://localhost:${port}`;
    let child;
    let fixtureClient;

    try {
        fixtureClient = await pool.connect();
        await fixtureClient.query('BEGIN');
        await fixtureClient.query(
            `INSERT INTO customers(id, name, phone, address, password)
             VALUES($1, 'Test Customer A', $2, 'Test address A', $3),
                   ($4, 'Test Customer B', $5, 'Test address B', $6)`,
            [
                firstCustomer.id,
                firstCustomer.phone,
                hashPassword(firstCustomer.password),
                secondCustomer.id,
                secondCustomer.phone,
                hashPassword(secondCustomer.password)
            ]
        );
        await fixtureClient.query(
            `INSERT INTO orders(
                 id, order_number, items, total_price, time, customer, customer_id,
                 payment_method, payment_status, status, received, received_at
             )
             VALUES($1, $2, '[{"id":"fixture-item","name":"Receipt test","price":12.5,"quantity":1}]'::jsonb,
                    12.5, 'test', $3::jsonb, $4, 'alif', 'PENDING', 'Расонида шуд', TRUE, NOW())`,
            [
                orderId,
                orderNumber,
                JSON.stringify({ id: firstCustomer.id, name: 'Test Customer A', phone: firstCustomer.phone, address: 'Test address A' }),
                firstCustomer.id
            ]
        );
        await fixtureClient.query(
            `INSERT INTO payments(id, order_id, provider, amount, currency, status)
             VALUES($1, $2, 'smartpay', 12.5, 'TJS', 'PENDING')`,
            [paymentId, orderId]
        );
        await fixtureClient.query('UPDATE orders SET payment_id = $1 WHERE id = $2', [paymentId, orderId]);
        await fixtureClient.query('COMMIT');
        fixtureClient.release();
        fixtureClient = null;

        child = spawn(process.execPath, ['server.js'], {
            cwd: process.cwd(),
            env: {
                ...process.env,
                PORT: String(port),
                NODE_ENV: 'development',
                ALLOWED_ORIGIN: baseUrl,
                TRUST_PROXY_HOPS: '0'
            },
            stdio: ['ignore', 'ignore', 'inherit']
        });

        let ready = false;
        for (let attempt = 0; attempt < 40; attempt++) {
            if (child.exitCode !== null) throw new Error('Test app exited before becoming ready.');
            await new Promise(resolve => setTimeout(resolve, 500));
            try {
                const response = await fetch(`${baseUrl}/api/products`);
                if (response.ok) {
                    ready = true;
                    break;
                }
            } catch {
                // The app is still starting; retry the health request.
            }
        }
        if (!ready) throw new Error('Test app did not become ready.');

        const unauthenticated = await requestJson(baseUrl, '/api/customers/orders');
        assert.equal(unauthenticated.response.status, 401);
        const anonymousOrder = await requestJson(baseUrl, '/api/orders', {
            method: 'POST',
            body: { items: [], customerId: firstCustomer.id }
        });
        assert.equal(anonymousOrder.response.status, 401);

        async function login(customer) {
            const result = await requestJson(baseUrl, '/api/customers/login', {
                method: 'POST',
                body: { phone: customer.phone, password: customer.password }
            });
            assert.equal(result.response.status, 200);
            assert.ok(result.response.headers.get('set-cookie').includes('HttpOnly'));
            assert.ok(result.response.headers.get('set-cookie').includes('SameSite=Strict'));
            assert.ok(!Object.hasOwn(result.result.customer, 'password'));
            return result.response.headers.get('set-cookie').split(';', 1)[0];
        }

        const firstCookie = await login(firstCustomer);
        const secondCookie = await login(secondCustomer);
        const unauthorizedAdminReviews = await requestJson(baseUrl, '/api/admin/reviews');
        assert.equal(unauthorizedAdminReviews.response.status, 401);

        const foreignReview = await requestJson(baseUrl, `/api/orders/${orderId}/review`, {
            method: 'POST',
            cookie: secondCookie,
            body: { rating: 5, comment: 'Foreign review' }
        });
        assert.equal(foreignReview.response.status, 404);
        const customerReview = await requestJson(baseUrl, `/api/orders/${orderId}/review`, {
            method: 'POST',
            cookie: firstCookie,
            body: { rating: 4, comment: 'Хизматрасонии хуб.' }
        });
        assert.equal(customerReview.response.status, 201, JSON.stringify(customerReview.result));
        const publicReviews = await requestJson(baseUrl, '/api/reviews');
        assert.equal(publicReviews.response.status, 200);
        assert.ok(publicReviews.result.some(review =>
            review.orderNumber === orderNumber && review.rating === 4 && review.comment === 'Хизматрасонии хуб.'
        ));
        assert.equal(Object.hasOwn(publicReviews.result[0]?.customer || {}, 'phone'), false);

        const productResult = await pool.query('SELECT id FROM products LIMIT 1');
        assert.ok(productResult.rows.length > 0, 'a product is required to test a cash order');
        const cashOrder = await requestJson(baseUrl, '/api/orders', {
            method: 'POST',
            cookie: firstCookie,
            body: {
                items: [{ id: productResult.rows[0].id, quantity: 1 }],
                customer: { address: 'Cash test address' },
                paymentMethod: 'cash'
            }
        });
        assert.equal(cashOrder.response.status, 201, JSON.stringify(cashOrder.result));
        assert.equal(cashOrder.result.order.paymentMethod, 'cash');
        assert.equal(cashOrder.result.order.paymentStatus, 'Нақдӣ ҳангоми расонидан');
        cashOrderId = cashOrder.result.order.id;

        const firstHistory = await requestJson(baseUrl, '/api/customers/orders', { cookie: firstCookie });
        const secondHistory = await requestJson(baseUrl, '/api/customers/orders', { cookie: secondCookie });
        assert.deepEqual(new Set(firstHistory.result.orders.map(order => order.id)), new Set([orderId, cashOrderId]));
        assert.deepEqual(secondHistory.result.orders, []);

        const ownOrder = await requestJson(baseUrl, `/api/orders/${orderId}`, { cookie: firstCookie });
        const otherOrder = await requestJson(baseUrl, `/api/orders/${orderId}`, { cookie: secondCookie });
        assert.equal(ownOrder.response.status, 200);
        assert.equal(otherOrder.response.status, 404);

        const ownPayment = await requestJson(baseUrl, `/api/payments/${paymentId}`, { cookie: firstCookie });
        const otherPayment = await requestJson(baseUrl, `/api/payments/${paymentId}`, { cookie: secondCookie });
        assert.equal(ownPayment.response.status, 200);
        assert.equal(ownPayment.result.payment.status, 'PENDING');
        assert.equal(otherPayment.response.status, 404);

        const unauthorizedCreate = await requestJson(baseUrl, '/api/payments/create', {
            method: 'POST',
            cookie: secondCookie,
            body: { orderId }
        });
        assert.equal(unauthorizedCreate.response.status, 404);
        const providerUnavailable = await requestJson(baseUrl, '/api/payments/create', {
            method: 'POST',
            cookie: firstCookie,
            body: { orderId }
        });
        assert.equal(providerUnavailable.response.status, 503);
        assert.equal(providerUnavailable.result.code, 'PAYMENT_PROVIDER_NOT_CONFIGURED');

        const foreignReceipt = await requestJson(baseUrl, `/api/orders/${orderId}/received`, {
            method: 'PATCH',
            cookie: secondCookie
        });
        assert.equal(foreignReceipt.response.status, 404);

        const unknownPhoneReset = await requestJson(baseUrl, '/api/customers/password-reset/request', {
            method: 'POST',
            body: { phone: crypto.randomUUID() }
        });
        assert.equal(unknownPhoneReset.response.status, 200);
        assert.equal(unknownPhoneReset.result.success, true);
        assert.equal(Object.hasOwn(unknownPhoneReset.result, 'debugCode'), false);

        const resetRequest = await requestJson(baseUrl, '/api/customers/password-reset/request', {
            method: 'POST',
            body: { phone: firstCustomer.phone }
        });
        assert.equal(resetRequest.response.status, 200);
        assert.match(resetRequest.result.debugCode, /^\d{6}$/);

        const rejectedReset = await requestJson(baseUrl, '/api/customers/password-reset/confirm', {
            method: 'POST',
            body: { phone: firstCustomer.phone, code: '000000', password: 'replacement-customer-password' }
        });
        assert.equal(rejectedReset.response.status, 400);

        const newPassword = `reset-customer-${crypto.randomUUID()}`;
        const resetConfirmation = await requestJson(baseUrl, '/api/customers/password-reset/confirm', {
            method: 'POST',
            body: { phone: firstCustomer.phone, code: resetRequest.result.debugCode, password: newPassword }
        });
        assert.equal(resetConfirmation.response.status, 200, JSON.stringify(resetConfirmation.result));
        assert.equal(resetConfirmation.result.success, true);

        const invalidatedSession = await requestJson(baseUrl, '/api/customers/me', { cookie: firstCookie });
        assert.equal(invalidatedSession.response.status, 401);
        const oldPasswordLogin = await requestJson(baseUrl, '/api/customers/login', {
            method: 'POST',
            body: { phone: firstCustomer.phone, password: firstCustomer.password }
        });
        assert.equal(oldPasswordLogin.response.status, 401);
        const newPasswordLogin = await requestJson(baseUrl, '/api/customers/login', {
            method: 'POST',
            body: { phone: firstCustomer.phone, password: newPassword }
        });
        assert.equal(newPasswordLogin.response.status, 200, JSON.stringify(newPasswordLogin.result));
        console.log('Customer API tests passed: authentication, private orders, verified customer reviews, protected admin review data, cash-on-delivery checkout, password recovery, and session revocation.');
    } finally {
        if (fixtureClient) {
            await fixtureClient.query('ROLLBACK').catch(() => {});
            fixtureClient.release();
        }
        if (child && child.exitCode === null && child.signalCode === null) {
            child.kill('SIGTERM');
            await Promise.race([
                once(child, 'exit'),
                new Promise(resolve => setTimeout(resolve, 5000))
            ]);
            if (child.exitCode === null && child.signalCode === null) child.kill();
        }
        const cleanupClient = await pool.connect();
        try {
            await cleanupClient.query('BEGIN');
            await cleanupClient.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [[orderId, cashOrderId].filter(Boolean)]);
            await cleanupClient.query('DELETE FROM customers WHERE id = ANY($1::uuid[])', [[firstCustomer.id, secondCustomer.id]]);
            await cleanupClient.query('COMMIT');
        } catch (error) {
            await cleanupClient.query('ROLLBACK');
            throw error;
        } finally {
            cleanupClient.release();
        }
        const remaining = await pool.query(
            `SELECT
                 (SELECT COUNT(*)::int FROM orders WHERE id = ANY($1::uuid[])) AS orders,
                 (SELECT COUNT(*)::int FROM payments WHERE id = $2) AS payments,
                 (SELECT COUNT(*)::int FROM customers WHERE id = ANY($3::uuid[])) AS customers`,
            [[orderId, cashOrderId].filter(Boolean), paymentId, [firstCustomer.id, secondCustomer.id]]
        );
        assert.deepEqual(remaining.rows[0], { orders: 0, payments: 0, customers: 0 });
        await pool.end();
    }
}

run().catch(error => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
});
