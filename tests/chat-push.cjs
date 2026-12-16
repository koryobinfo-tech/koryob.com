'use strict';

const { randomBytes, createHash } = require('node:crypto');
const { once } = require('node:events');
const { DatabaseSync } = require('node:sqlite');
const assert = require('node:assert/strict');
const express = require('express');
const { initializeMobileAuthSchema } = require('../mobile-auth');
const { createChatPush, initializeChatPush } = require('../chat-push');

async function main() {
    const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: true });
    await initializeMobileAuthSchema(db, null);
    await initializeChatPush(db, null);
    await initializeChatPush(db, null);
    const active = randomBytes(32).toString('hex'), expired = randomBytes(32).toString('hex');
    const hash = value => createHash('sha256').update(value).digest('hex');
    for (const [token, customerId, when] of [[active, 'customer-A', Date.now() + 60000], [expired, 'customer-B', 0]]) {
        db.prepare('INSERT INTO mobile_customer_sessions VALUES(?, ?, ?)').run(hash(token), customerId, new Date(when).toISOString());
    }

    const app = express();
    app.use(express.json());
    const sent = [];
    let revoked = false;
    let enabled = true;
    const push = createChatPush({
        db,
        getPool: () => null,
        requireCustomer(req, res, next) {
            const token = req.header('Authorization');
            if (token !== active) return res.status(401).end();
            req.mobileToken = active;
            req.mobileCustomer = { id: 'customer-A' };
            next();
        },
        async send(token, language) {
            if (!enabled) throw Error('Provider unavailable');
            sent.push({token, language});
            return revoked ? 'unregistered' : 'sent';
        }
    });
    push.register(app);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const route = 'http://127.0.0.1:' + server.address().port + '/api/mobile/chat/push-device';
    const device = 'device-local-test_A:abcdef0123456789';
    const request = (method, authorization, token, language) => fetch(route, {
        method,
        headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) },
        ...(token === undefined ? {} : { body: JSON.stringify({ token, language }) })
    });

    try {
        assert.equal((await request('PUT', null, device)).status, 401);
        assert.equal((await request('PUT', active, 'short')).status, 400);
        assert.equal((await request('PUT', active, device)).status, 200);
        assert.equal((await request('PUT', active, device)).status, 200);
        assert.deepEqual(await (await request('GET', active)).json(), { enabled: true });
        db.prepare('INSERT INTO support_chat_push_devices(device_token, session_hash, updated_at) VALUES(?, ?, ?)').run('other-expired-device', hash(expired), new Date().toISOString());
        await push.notify('customer-B');
        assert.deepEqual(sent, []);
        await push.notify('customer-A');
        assert.deepEqual(sent, [{token:device, language:'tg'}]);
        assert.equal((await request('PUT', active, device, 'ru')).status, 200);
        await push.notify('customer-A');
        assert.deepEqual(sent[1], {token:device, language:'ru'});
        enabled = false;
        await push.notify('customer-A');
        enabled = true;
        revoked = true;
        await push.notify('customer-A');
        assert.equal(db.prepare('SELECT count(*) AS count FROM support_chat_push_devices WHERE device_token = ?').get(device).count, 0);
        assert.equal((await request('PUT', active, device)).status, 200);
        assert.equal((await request('DELETE', active)).status, 200);
        assert.equal(db.prepare('SELECT count(*) AS count FROM support_chat_push_devices WHERE device_token = ?').get(device).count, 0);
        assert.equal((await request('PUT', active, device)).status, 200);
        db.prepare('DELETE FROM mobile_customer_sessions WHERE token_hash = ?').run(hash(active));
        assert.equal(db.prepare('SELECT count(*) AS count FROM support_chat_push_devices WHERE device_token = ?').get(device).count, 0);
        assert.equal(db.prepare('SELECT count(*) AS count FROM support_chat_push_devices').get().count, 1);
        console.log('Chat push passed: authentication, deduplication, customer isolation, expiry, provider failure and sign-out revocation.');
    } finally {
        await new Promise(resolve => server.close(resolve));
        db.close();
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
