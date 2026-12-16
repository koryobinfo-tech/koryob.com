require('dotenv').config();

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { normalizeWebhookPayload, processPaymentWebhook } = require('../payment-webhook');

async function run() {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });

    const orderId = crypto.randomUUID();
    const paymentId = crypto.randomUUID();
    const eventId = `pg-test-${crypto.randomUUID()}`;
    let fixtureClient;
    try {
        const baseline = await pool.query(
            'SELECT COUNT(*)::int AS count FROM orders'
        );
        if (baseline.rows[0].count !== 0) {
            throw new Error('Refusing test fixture: PostgreSQL orders must be empty.');
        }

        fixtureClient = await pool.connect();
        await fixtureClient.query('BEGIN');
        await fixtureClient.query(
            `INSERT INTO orders(id, items, total_price, time, payment_status, status)
             VALUES($1, '[]'::jsonb, 25, 'test', 'PENDING', 'Нав')`,
            [orderId]
        );
        await fixtureClient.query(
            `INSERT INTO payments(id, order_id, provider, amount, currency, status)
             VALUES($1, $2, 'smartpay', 25, 'TJS', 'PENDING')`,
            [paymentId, orderId]
        );
        await fixtureClient.query('COMMIT');
        fixtureClient.release();
        fixtureClient = null;

        const payload = {
            eventId,
            paymentId,
            orderId,
            amount: 25,
            currency: 'TJS',
            status: 'PAID',
            providerPaymentId: `provider-${crypto.randomUUID()}`
        };
        const event = normalizeWebhookPayload(payload).event;
        const first = await processPaymentWebhook({
            postgresPool: pool,
            sqliteDb: null,
            usePostgres: true,
            event
        });
        assert.deepEqual(first, { outcome: 'applied', status: 'PAID' });

        const duplicate = await processPaymentWebhook({
            postgresPool: pool,
            sqliteDb: null,
            usePostgres: true,
            event
        });
        assert.deepEqual(duplicate, { outcome: 'duplicate', status: 'PAID' });

        const mismatched = await processPaymentWebhook({
            postgresPool: pool,
            sqliteDb: null,
            usePostgres: true,
            event: normalizeWebhookPayload({ ...payload, eventId: `${eventId}-wrong-amount`, amount: 12 }).event
        });
        assert.deepEqual(mismatched, { outcome: 'mismatch' });
        const wrongCurrency = await processPaymentWebhook({
            postgresPool: pool,
            sqliteDb: null,
            usePostgres: true,
            event: normalizeWebhookPayload({ ...payload, eventId: `${eventId}-wrong-currency`, currency: 'USD' }).event
        });
        assert.deepEqual(wrongCurrency, { outcome: 'mismatch' });

        const state = await pool.query(
            `SELECT p.status AS payment_status, o.payment_status AS order_status,
                    (SELECT COUNT(*)::int FROM payment_events WHERE payment_id = p.id) AS event_count
             FROM payments p JOIN orders o ON o.id = p.order_id
             WHERE p.id = $1`,
            [paymentId]
        );
        assert.deepEqual(state.rows[0], {
            payment_status: 'PAID',
            order_status: 'PAID',
            event_count: 1
        });

        await pool.query('DELETE FROM orders WHERE id = $1', [orderId]);
        const clean = await pool.query(
            `SELECT
                (SELECT COUNT(*)::int FROM orders WHERE id = $1) AS orders,
                (SELECT COUNT(*)::int FROM payments WHERE id = $2) AS payments,
                (SELECT COUNT(*)::int FROM payment_events WHERE payment_id = $2) AS events`,
            [orderId, paymentId]
        );
        assert.deepEqual(clean.rows[0], { orders: 0, payments: 0, events: 0 });
        console.log('PostgreSQL webhook tests passed: transactional payment/order update, idempotent duplicate, amount validation, event storage, and fixture cleanup.');
    } catch (error) {
        if (fixtureClient) {
            await fixtureClient.query('ROLLBACK').catch(() => {});
            fixtureClient.release();
            fixtureClient = null;
        }
        await pool.query('DELETE FROM orders WHERE id = $1', [orderId]).catch(() => {});
        throw error;
    } finally {
        await pool.end();
    }
}

run().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
