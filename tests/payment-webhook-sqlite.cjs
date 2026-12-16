const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { migrateSqliteSchema } = require('../database-schema');
const {
    normalizeWebhookPayload,
    processPaymentWebhook,
    verifyWebhookSignature
} = require('../payment-webhook');

const secret = 'test-only-webhook-secret';
const database = new DatabaseSync(':memory:');
database.exec(`
    CREATE TABLE orders (
        id TEXT PRIMARY KEY,
        items TEXT NOT NULL,
        total_price REAL NOT NULL,
        time TEXT NOT NULL,
        payment_status TEXT,
        created_at TEXT DEFAULT (datetime('now'))
    );
`);
migrateSqliteSchema(database);

const orderId = crypto.randomUUID();
const paymentId = crypto.randomUUID();
database.prepare(
    'INSERT INTO orders(id, items, total_price, time, payment_status) VALUES(?, ?, ?, ?, ?)'
).run(orderId, '[]', 25, 'test', 'PENDING');
database.prepare(
    `INSERT INTO payments(id, order_id, provider, amount, currency, status)
     VALUES(?, ?, 'smartpay', 25, 'TJS', 'PENDING')`
).run(paymentId, orderId);

function signedPayload(payload) {
    const rawBody = Buffer.from(JSON.stringify(payload));
    const digest = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    return {
        rawBody,
        signature: `sha256=${digest}`,
        valid: verifyWebhookSignature(rawBody, `sha256=${digest}`, secret)
    };
}

async function run() {
    const body = {
        eventId: 'evt-paid-once',
        paymentId,
        orderId,
        amount: 25,
        currency: 'tjs',
        status: 'paid',
        providerPaymentId: 'provider-pay-1'
    };
    const signed = signedPayload(body);
    assert.equal(signed.valid, true);
    // Changing even one field of the signed provider payload invalidates the HMAC.
    const tampered=Buffer.from(JSON.stringify({...body,amount:0}));
    assert.equal(verifyWebhookSignature(tampered,signed.signature,secret),false,
      'A customer cannot forge a paid amount by editing webhook JSON');
    assert.equal(verifyWebhookSignature(signed.rawBody, 'sha256=bad', secret), false);
    assert.equal(verifyWebhookSignature(signed.rawBody, signed.signature, ''), false);

    const normalized = normalizeWebhookPayload(body);
    assert.ok(normalized.event);
    assert.equal(normalized.event.status, 'PAID');
    assert.equal(normalized.event.currency, 'TJS');

    const applied = await processPaymentWebhook({
        postgresPool: null,
        sqliteDb: database,
        usePostgres: false,
        event: normalized.event
    });
    assert.deepEqual(applied, { outcome: 'applied', status: 'PAID' });

    const repeated = await processPaymentWebhook({
        postgresPool: null,
        sqliteDb: database,
        usePostgres: false,
        event: normalized.event
    });
    assert.deepEqual(repeated, { outcome: 'duplicate', status: 'PAID' });

    const invalidTransitionInput = normalizeWebhookPayload({
        ...body,
        eventId: 'evt-failed-after-paid',
        status: 'FAILED'
    });
    const invalidTransition = await processPaymentWebhook({
        postgresPool: null,
        sqliteDb: database,
        usePostgres: false,
        event: invalidTransitionInput.event
    });
    assert.deepEqual(invalidTransition, { outcome: 'invalid_transition', status: 'PAID' });

    assert.ok(normalizeWebhookPayload({ ...body, status: 'REFUNDED' }).error);
    assert.ok(normalizeWebhookPayload({ ...body, amount: 1 }).event);
    const amountMismatch = await processPaymentWebhook({
        postgresPool: null,
        sqliteDb: database,
        usePostgres: false,
        event: normalizeWebhookPayload({ ...body, eventId: 'evt-wrong-amount', amount: 1 }).event
    });
    assert.deepEqual(amountMismatch, { outcome: 'mismatch' });

    const currencyMismatch = await processPaymentWebhook({
        postgresPool: null,
        sqliteDb: database,
        usePostgres: false,
        event: normalizeWebhookPayload({ ...body, eventId: 'evt-wrong-currency', currency: 'USD' }).event
    });
    assert.deepEqual(currencyMismatch, { outcome: 'mismatch' });

    const persisted = {
        payment: { ...database.prepare('SELECT status, provider_payment_id FROM payments WHERE id = ?').get(paymentId) },
        order: { ...database.prepare('SELECT payment_status FROM orders WHERE id = ?').get(orderId) },
        events: database.prepare('SELECT COUNT(*) AS count FROM payment_events WHERE payment_id = ?').get(paymentId).count
    };
    assert.deepEqual(persisted, {
        payment: { status: 'PAID', provider_payment_id: 'provider-pay-1' },
        order: { payment_status: 'PAID' },
        events: 2
    });

    const rollbackOrderId = crypto.randomUUID();
    const rollbackPaymentId = crypto.randomUUID();
    database.prepare(
        'INSERT INTO orders(id, items, total_price, time, payment_status) VALUES(?, ?, ?, ?, ?)'
    ).run(rollbackOrderId, '[]', 25, 'test', 'PENDING');
    database.prepare(
        `INSERT INTO payments(id, order_id, provider, amount, currency, status)
         VALUES(?, ?, 'smartpay', 25, 'TJS', 'PENDING')`
    ).run(rollbackPaymentId, rollbackOrderId);
    database.exec(`
        CREATE TRIGGER fail_order_payment_update
        BEFORE UPDATE OF payment_status ON orders
        WHEN NEW.id = '${rollbackOrderId}' AND NEW.payment_status = 'PAID'
        BEGIN
            SELECT RAISE(ABORT, 'test transaction rollback');
        END;
    `);
    await assert.rejects(processPaymentWebhook({
        postgresPool: null,
        sqliteDb: database,
        usePostgres: false,
        event: normalizeWebhookPayload({
            ...body,
            eventId: 'evt-rollback-check',
            paymentId: rollbackPaymentId,
            orderId: rollbackOrderId
        }).event
    }), /test transaction rollback/);
    database.exec('DROP TRIGGER fail_order_payment_update');
    const rolledBack = {
        payment: database.prepare('SELECT status FROM payments WHERE id = ?').get(rollbackPaymentId).status,
        order: database.prepare('SELECT payment_status FROM orders WHERE id = ?').get(rollbackOrderId).payment_status,
        events: database.prepare('SELECT COUNT(*) AS count FROM payment_events WHERE payment_id = ?').get(rollbackPaymentId).count
    };
    assert.deepEqual(rolledBack, { payment: 'PENDING', order: 'PENDING', events: 0 });

    database.close();
    console.log('SQLite webhook tests passed: HMAC, invalid signature, amount/currency checks, PENDING->PAID, duplicate idempotency, invalid transition, refund rejection, and transaction rollback.');
}

run().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
