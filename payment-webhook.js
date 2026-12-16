const crypto = require('node:crypto');

const allowedPaymentStatuses = new Set(['PAID', 'FAILED', 'CANCELLED', 'EXPIRED']);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function verifyWebhookSignature(rawBody, signatureHeader, secret) {
    if (!Buffer.isBuffer(rawBody) || !signatureHeader || !secret) return false;
    const match = /^sha256=([a-f0-9]{64})$/i.exec(signatureHeader);
    if (!match) return false;

    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
    const supplied = Buffer.from(match[1], 'hex');
    return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

function normalizeWebhookPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { error: 'Webhook payload бояд объекти JSON бошад.' };
    }

    const eventId = typeof payload.eventId === 'string' ? payload.eventId.trim() : '';
    const paymentId = typeof payload.paymentId === 'string' ? payload.paymentId.trim().toLowerCase() : '';
    const orderId = typeof payload.orderId === 'string' ? payload.orderId.trim().toLowerCase() : '';
    const currency = typeof payload.currency === 'string' ? payload.currency.trim().toUpperCase() : '';
    const status = typeof payload.status === 'string' ? payload.status.trim().toUpperCase() : '';
    const amount = Number(payload.amount);

    if (!eventId || eventId.length > 200) return { error: 'eventId нодуруст аст.' };
    if (!uuidPattern.test(paymentId) || !uuidPattern.test(orderId)) return { error: 'paymentId ё orderId нодуруст аст.' };
    if (!Number.isFinite(amount) || amount < 0 || Math.round(amount * 100) !== amount * 100) {
        return { error: 'amount бояд маблағи ғайриманфӣ бо ҳадди аксар ду рақами даҳӣ бошад.' };
    }
    if (!/^[A-Z]{3}$/.test(currency)) return { error: 'currency нодуруст аст.' };
    if (!allowedPaymentStatuses.has(status)) return { error: 'status transition иҷозат дода нашудааст.' };

    return {
        event: {
            eventId,
            paymentId,
            orderId,
            amount: Number(amount.toFixed(2)),
            currency,
            status,
            providerPaymentId: typeof payload.providerPaymentId === 'string'
                ? payload.providerPaymentId.trim().slice(0, 200)
                : null
        }
    };
}

function toMinorUnits(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) return null;
    return Math.round(number * 100);
}

function timestampColumn(status) {
    return {
        PAID: 'paid_at',
        FAILED: 'failed_at',
        CANCELLED: 'cancelled_at',
        EXPIRED: 'expired_at'
    }[status];
}

async function processPostgresWebhook(pool, event) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await client.query(
            `SELECT id, order_id, amount, currency, status
             FROM payments
             WHERE id = $1 AND provider = 'smartpay'
             FOR UPDATE`,
            [event.paymentId]
        );
        const payment = result.rows[0];

        if (!payment || payment.order_id !== event.orderId) {
            await client.query('ROLLBACK');
            return { outcome: 'not_found' };
        }
        if (toMinorUnits(payment.amount) !== toMinorUnits(event.amount) || payment.currency.trim().toUpperCase() !== event.currency) {
            await client.query('ROLLBACK');
            return { outcome: 'mismatch' };
        }

        const duplicate = await client.query(
            'SELECT 1 FROM payment_events WHERE payment_id = $1 AND provider_event_id = $2',
            [event.paymentId, event.eventId]
        );
        if (duplicate.rowCount) {
            await client.query('COMMIT');
            return { outcome: 'duplicate', status: payment.status };
        }

        await client.query(
            `INSERT INTO payment_events(id, payment_id, event_type, provider_event_id, payload)
             VALUES($1, $2, $3, $4, $5::jsonb)`,
            [crypto.randomUUID(), event.paymentId, event.status, event.eventId, JSON.stringify(event)]
        );

        if (payment.status !== 'PENDING') {
            await client.query('COMMIT');
            return { outcome: 'invalid_transition', status: payment.status };
        }

        const timeColumn = timestampColumn(event.status);
        await client.query(
            `UPDATE payments
             SET status = $1,
                 provider_payment_id = COALESCE($2, provider_payment_id),
                 ${timeColumn} = NOW()
             WHERE id = $3`,
            [event.status, event.providerPaymentId, event.paymentId]
        );
        await client.query(
            `UPDATE orders
             SET payment_status = $1
             WHERE id = $2`,
            [event.status, event.orderId]
        );
        await client.query('COMMIT');
        return { outcome: 'applied', status: event.status };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

function processSqliteWebhook(database, event) {
    database.exec('BEGIN IMMEDIATE');
    try {
        const payment = database.prepare(
            `SELECT id, order_id, amount, currency, status
             FROM payments
             WHERE id = ? AND provider = 'smartpay'`
        ).get(event.paymentId);

        if (!payment || payment.order_id !== event.orderId) {
            database.exec('ROLLBACK');
            return { outcome: 'not_found' };
        }
        if (toMinorUnits(payment.amount) !== toMinorUnits(event.amount) || payment.currency.trim().toUpperCase() !== event.currency) {
            database.exec('ROLLBACK');
            return { outcome: 'mismatch' };
        }

        const duplicate = database.prepare(
            'SELECT 1 FROM payment_events WHERE payment_id = ? AND provider_event_id = ?'
        ).get(event.paymentId, event.eventId);
        if (duplicate) {
            database.exec('COMMIT');
            return { outcome: 'duplicate', status: payment.status };
        }

        database.prepare(
            `INSERT INTO payment_events(id, payment_id, event_type, provider_event_id, payload)
             VALUES(?, ?, ?, ?, ?)`
        ).run(crypto.randomUUID(), event.paymentId, event.status, event.eventId, JSON.stringify(event));

        if (payment.status !== 'PENDING') {
            database.exec('COMMIT');
            return { outcome: 'invalid_transition', status: payment.status };
        }

        const timeColumn = timestampColumn(event.status);
        const timestamp = new Date().toISOString();
        database.prepare(
            `UPDATE payments
             SET status = ?, provider_payment_id = COALESCE(?, provider_payment_id), ${timeColumn} = ?
             WHERE id = ?`
        ).run(event.status, event.providerPaymentId, timestamp, event.paymentId);
        database.prepare('UPDATE orders SET payment_status = ? WHERE id = ?').run(event.status, event.orderId);
        database.exec('COMMIT');
        return { outcome: 'applied', status: event.status };
    } catch (error) {
        database.exec('ROLLBACK');
        throw error;
    }
}

async function processPaymentWebhook({ postgresPool, sqliteDb, usePostgres, event }) {
    if (usePostgres && postgresPool) return processPostgresWebhook(postgresPool, event);
    return processSqliteWebhook(sqliteDb, event);
}

module.exports = {
    normalizeWebhookPayload,
    processPaymentWebhook,
    verifyWebhookSignature
};
