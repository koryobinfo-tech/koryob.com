'use strict';

const { createHash } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const { GoogleAuth } = require('google-auth-library');

const validDevice = /^[A-Za-z0-9:_-]{20,4096}$/;
const sessionHash = value => createHash('sha256').update(value).digest('hex');

async function initializeChatPush(db, pool) {
    const schema = `
        CREATE TABLE IF NOT EXISTS support_chat_push_devices (
            device_token TEXT PRIMARY KEY,
            session_hash TEXT NOT NULL REFERENCES mobile_customer_sessions(token_hash) ON DELETE CASCADE,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS support_chat_push_session_idx ON support_chat_push_devices(session_hash);
        CREATE INDEX IF NOT EXISTS mobile_customer_sessions_customer_idx ON mobile_customer_sessions(customer_id, expires_at);
    `;
    if (pool) {
        await pool.query(schema);
        await pool.query("ALTER TABLE support_chat_push_devices ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'tg'");
    } else {
        db.exec(schema);
        if (!db.prepare('PRAGMA table_info(support_chat_push_devices)').all().some(column => column.name === 'language'))
            db.exec("ALTER TABLE support_chat_push_devices ADD COLUMN language TEXT NOT NULL DEFAULT 'tg'");
    }
}

// Секрет читается только на сервере. При отсутствии конфигурации остаётся обычный чат.
function configuredFirebase() {
    const raw = process.env.FCM_SERVICE_ACCOUNT_JSON;
    if (!raw) return null;
    try {
        const credentials = JSON.parse(raw);
        const { project_id: project, client_email: email, type, private_key: key } = credentials;
        if (type !== 'service_account' || typeof email !== 'string' || typeof key !== 'string' ||
            typeof project !== 'string' || !/^[a-z][a-z0-9-]{4,62}$/.test(project)) throw new Error('Invalid credentials');
        const auth = new GoogleAuth({
            credentials: { client_email: email, private_key: key },
            scopes: ['https://www.googleapis.com/auth/firebase.messaging']
        });
        const url = 'https://fcm.googleapis.com/v1/projects/' + project + '/messages:send';
        return async (token, language) => {
            const accessToken = await auth.getAccessToken();
            if (!accessToken) throw new Error('FCM authentication failed');
            const response = await fetch(url, {
                method: 'POST',
                signal: AbortSignal.timeout(5000),
                headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: {
                        token,
                        notification: { title: 'TFS', body: language === 'ru' ? 'У вас новое сообщение от поддержки.' : 'Дар суҳбат паёми нав доред.' },
                        data: { screen: 'chat' },
                        android: { collapse_key: 'tfs_support_chat', ttl: '600s', notification: { tag: 'tfs_support_chat' } }
                    }
                })
            });
            if (response.ok) return 'sent';
            const detail = await response.json().catch(() => ({}));
            if (detail.error?.details?.some?.(item => item.errorCode === 'UNREGISTERED')) return 'unregistered';
            throw new Error('FCM request failed with HTTP ' + response.status);
        };
    } catch {
        console.warn('Chat push disabled: invalid Firebase service account configuration.');
        return null;
    }
}

function createChatPush({ db, getPool, requireCustomer, send = configuredFirebase() }) {
    async function query(sql, parameters = [], write = false) {
        const pool = getPool();
        if (pool) {
            let index = 0;
            return (await pool.query(sql.replace(/\?/g, () => '$' + ++index), parameters)).rows;
        }
        const statement = db.prepare(sql);
        return write ? statement.run(...parameters) : statement.all(...parameters);
    }

    function register(app) {
        const limiter = rateLimit({
            windowMs: 60_000, limit: 12,
            keyGenerator: req => 'chat-push:' + req.mobileCustomer.id,
            standardHeaders: true, legacyHeaders: false
        });
        const route = '/api/mobile/chat/push-device';
        app.get(route, requireCustomer, (_req, res) => {
            res.set('Cache-Control', 'no-store').json({ enabled: Boolean(send) });
        });
        app.put(route, requireCustomer, limiter, async (req, res) => {
            if (!send) return res.status(503).json({ message: 'Огоҳиномаҳои Android ҳоло дастрас нестанд.' });
            const token = req.body?.token;
            if (typeof token !== 'string' || !validDevice.test(token)) return res.status(400).json({ message: 'Дастгоҳ нодуруст аст.' });
            // Один токен устройства принадлежит только последней авторизованной сессии.
            const language = req.body?.language === 'ru' ? 'ru' : 'tg';
            await query(`INSERT INTO support_chat_push_devices(device_token, session_hash, updated_at, language)
                VALUES (?, ?, ?, ?) ON CONFLICT (device_token) DO UPDATE
                SET session_hash = excluded.session_hash, updated_at = excluded.updated_at, language = excluded.language`,
            [token, sessionHash(req.mobileToken), new Date().toISOString(), language], true);
            return res.json({ success: true });
        });
        app.delete(route, requireCustomer, limiter, async (req, res) => {
            await query('DELETE FROM support_chat_push_devices WHERE session_hash = ?', [sessionHash(req.mobileToken)], true);
            res.json({ success: true });
        });
    }

    // Push содержит только признак нового сообщения. История загружается после авторизации.
    async function notify(customerId) {
        if (!send) return;
        try {
            const subscribed = await query(`SELECT d.device_token, d.session_hash, d.updated_at, d.language
                FROM support_chat_push_devices d JOIN mobile_customer_sessions s ON s.token_hash = d.session_hash
                WHERE s.customer_id = ? AND s.expires_at > ? ORDER BY d.updated_at DESC LIMIT 5`,
            [customerId, new Date().toISOString()]);
            const result = await Promise.allSettled(subscribed.map(async row => {
                if (await send(row.device_token, row.language) !== 'unregistered') return;
                await query('DELETE FROM support_chat_push_devices WHERE device_token = ? AND session_hash = ? AND updated_at = ?',
                    [row.device_token, row.session_hash, row.updated_at], true);
            }));
            if (result.some(item => item.status === 'rejected')) console.warn('One or more chat push notifications could not be sent.');
        } catch {
            console.warn('Chat push devices could not be loaded.');
        }
    }

    return { register, notify };
}

module.exports = { createChatPush, initializeChatPush };
