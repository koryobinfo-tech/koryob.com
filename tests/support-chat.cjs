'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { DatabaseSync } = require('node:sqlite');
const express = require('express');
const { Pool } = require('pg');
const { createSupportChat, initializeSupportChat, isChatSend } = require('../support-chat');

async function run() {
    const db = new DatabaseSync(':memory:');
    const customer = { id: randomUUID() }, other = { id: randomUUID() };
    const accounts = new Map([[customer.id, customer], [other.id, other]]);
    const schema = 'chat_test_' + randomUUID().replaceAll('-', '');
    const connection = process.env.TEST_CHAT_DATABASE_URL && new URL(process.env.TEST_CHAT_DATABASE_URL);
    let pool, rootPool, server;
    try {
        if (connection) {
            assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(connection.hostname), 'Use disposable local PostgreSQL');
            rootPool = new Pool({ connectionString: connection.href });
            await rootPool.query('CREATE SCHEMA ' + schema);
            connection.searchParams.set('options', '-c search_path=' + schema);
            pool = new Pool({ connectionString: connection.href });
            await pool.query('CREATE TABLE customers(id UUID PRIMARY KEY, name TEXT, phone TEXT)');
            await pool.query("INSERT INTO customers VALUES ($1, 'Alice', '100'), ($2, 'Bob', '200')", [customer.id, other.id]);
        } else {
            db.exec('CREATE TABLE customers(id TEXT PRIMARY KEY, name TEXT, phone TEXT)');
            db.prepare("INSERT INTO customers VALUES (?, 'Alice', '100'), (?, 'Bob', '200')").run(customer.id, other.id);
        }
        await initializeSupportChat(db, pool);
        await initializeSupportChat(db, pool);

        const app = express();
        const parse = express.json({ limit: '64kb' });
        app.use((req, res, next) => isChatSend(req) ? next() : parse(req, res, next));
        createSupportChat({
            db, getPool: () => pool, findCustomer: id => accounts.get(id),
            requireCustomer(req, res, next) {
                req.mobileCustomer = accounts.get(req.get('authorization'));
                if (req.mobileCustomer) return next();
                res.status(401).end();
            },
            requireAdmin(req, res, next) {
                if (req.get('authorization') === 'manager') {
                    req.admin = { username: 'manager' };
                    return next();
                }
                res.status(401).end();
            }
        }).register(app);
        server = app.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const origin = 'http://127.0.0.1:' + server.address().port;
        async function request(path, token, data, method = data ? 'POST' : 'GET') {
            const response = await fetch(origin + path, {
                method,
                headers: { ...(token ? { authorization: token } : {}), ...(data ? { 'content-type': 'application/json' } : {}) },
                ...(data ? { body: JSON.stringify(data) } : {})
            });
            const content = response.headers.get('content-type') || '';
            const body = content.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer());
            return { status: response.status, body, headers: response.headers };
        }
        const mobile = '/api/mobile/chat';
        const admin = '/api/admin/chat';
        const conversation = admin + '/' + customer.id;
        const img = {
            type: 'image/png',
            data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX/EAAAAASUVORK5CYII='
        };
        const oversized = { clientId: randomUUID(), photo: { type: 'image/png', data: 'A'.repeat(4_300_000) } };
        assert.equal((await request(mobile + '/messages', null, oversized)).status, 401);
        assert.equal((await request(mobile + '/messages', customer.id, oversized)).status, 413);
        assert.equal((await request(admin + '/threads', customer.id)).status, 401);
        assert.equal((await request(conversation + '/messages', other.id)).status, 401);
        assert.equal((await request(admin + '/' + randomUUID() + '/messages', 'manager')).status, 404);
        assert.equal((await request(mobile + '/messages', customer.id,
            { clientId: randomUUID(), photo: { ...img, type: 'image/webp' } })).status, 400);
        assert.equal((await request(mobile + '/messages', customer.id,
            { clientId: randomUUID(), text: 'x'.repeat(2001) })).status, 400);
        const draft = { clientId: randomUUID(), text: 'Order photo', photo: img };
        const duplicates = await Promise.all([
            request(mobile + '/messages', customer.id, draft), request(mobile + '/messages', customer.id, draft)
        ]);
        assert.deepEqual(duplicates.map(result => result.status).sort(), [200, 201]);
        const sent = duplicates[0].body.message;
        assert.deepEqual(duplicates[0].body, duplicates[1].body);
        assert.equal(sent.hasPhoto, true);
        assert.equal((await request(mobile + '/messages', customer.id, { ...draft, text: 'Changed draft' })).status, 409);
        assert.equal(sent.photo, undefined);
        assert.equal((await request(admin + '/unread', 'manager')).body.unread, 1);
        assert.equal((await request(mobile + '/unread', customer.id)).body.unread, 0);
        assert.deepEqual((await request(mobile + '/messages', other.id)).body.messages, []);
        assert.equal((await request(mobile + '/photos/' + sent.id, other.id)).status, 404);
        assert.deepEqual((await request(mobile + '/photos/' + sent.id, customer.id)).body, img);
        const photo = await request(conversation + '/photos/' + sent.id, 'manager');
        assert.deepEqual(photo.body, Buffer.from(img.data, 'base64'));
        assert.equal(photo.headers.get('cache-control'), 'private, no-store');
        assert.equal((await request(admin + '/threads', 'manager')).body.threads[0].unread, 1);
        await request(admin + '/' + other.id + '/read', 'manager', { ids: [sent.id] }, 'PATCH');
        assert.equal((await request(admin + '/unread', 'manager')).body.unread, 1);
        await request(conversation + '/read', 'manager', { ids: [sent.id] }, 'PATCH');
        assert.equal((await request(admin + '/unread', 'manager')).body.unread, 0);
        const reply = await request(conversation + '/messages', 'manager', { clientId: randomUUID(), text: 'Reply', photo: img });
        assert.equal(reply.status, 201);
        assert.equal((await request(mobile + '/unread', customer.id)).body.unread, 1);
        assert.equal((await request(mobile + '/unread', other.id)).body.unread, 0);
        await request(mobile + '/read', customer.id, { ids: [reply.body.message.id] }, 'PATCH');
        assert.equal((await request(mobile + '/unread', customer.id)).body.unread, 0);
        assert.equal((await request(mobile + '/messages?before=' + reply.body.message.id, customer.id)).body.messages.length, 1);
        assert.equal((await request(mobile + '/messages', customer.id)).body.messages[0].read, true);
        const update = await request(mobile + '/messages?after=' + sent.id + '&receipts=' + sent.id, customer.id);
        assert.deepEqual(update.body.messages.map(message => message.id), [reply.body.message.id]);
        assert.deepEqual(update.body.readIds, [sent.id]);
        assert.equal(update.body.hasMore, false);
        const otherUpdate = await request(mobile + '/messages?after=0&receipts=' + sent.id, other.id);
        assert.deepEqual(otherUpdate.body.messages, []);
        assert.deepEqual(otherUpdate.body.readIds, []);
        assert.equal((await request(mobile + '/messages?after=bad', customer.id)).status, 400);

        console.log('Support chat ' + (pool ? 'PostgreSQL' : 'SQLite') + ' passed: isolation, private photos, size/signature, deduplication, receipts and history.');
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        if (pool) await pool.end();
        if (rootPool) {
            await rootPool.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
            await rootPool.end();
        }
        db.close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
