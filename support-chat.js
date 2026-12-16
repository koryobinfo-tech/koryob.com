'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { verifyImage } = require('./product-media');

const PAGE_SIZE = 30;
const TEXT_LIMIT = 2000;
const PHOTO_LIMIT = 3 * 1024 * 1024;
const BASE64_LIMIT = Math.ceil(PHOTO_LIMIT / 3) * 4;
const CLIENT_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function isChatSend(req) {
    return req.method === 'POST' && /^\/api\/(?:mobile\/chat|admin\/chat\/[^/]+)\/messages\/?$/i.test(req.path);
}

// Миграция добавляет отдельную таблицу, не изменяя существующие записи.
async function initializeSupportChat(db, pool) {
    const sql = `
        CREATE TABLE IF NOT EXISTS support_chat_messages (
            id ${pool ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT'},
            customer_id ${pool ? 'UUID' : 'TEXT'} NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
            sender TEXT NOT NULL CHECK (sender IN ('customer', 'manager')),
            client_id TEXT NOT NULL,
            message_text TEXT NOT NULL,
            photo_type TEXT,
            photo_data ${pool ? 'BYTEA' : 'BLOB'},
            created_at TEXT NOT NULL,
            read_at TEXT,
            UNIQUE (customer_id, sender, client_id)
        );
        CREATE INDEX IF NOT EXISTS support_chat_history ON support_chat_messages(customer_id, id DESC);
        CREATE INDEX IF NOT EXISTS support_chat_unread ON support_chat_messages(sender, customer_id, id)
            WHERE read_at IS NULL;
    `;
    if (pool) await pool.query(sql);
    else db.exec(sql);
}

function positiveId(value) {
    if (!/^\d{1,16}$/.test(String(value))) return null;
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function decodePhoto(photo) {
    if (!photo || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) return null;
    if (typeof photo.data !== 'string' || photo.data.length > BASE64_LIMIT) return null;
    const buffer = Buffer.from(photo.data, 'base64');
    if (buffer.length > PHOTO_LIMIT || buffer.toString('base64') !== photo.data) return null;
    return verifyImage({ buffer, size: buffer.length, mimetype: photo.type }) ? buffer : null;
}

const messageColumns = 'id, sender, message_text, photo_type, created_at, read_at';
function publicMessage(row) {
    return {
        id: Number(row.id),
        sender: row.sender,
        text: row.message_text,
        hasPhoto: Boolean(row.photo_type),
        createdAt: row.created_at,
        read: row.read_at !== null
    };
}

function createSupportChat({ db, getPool, findCustomer, requireCustomer, requireAdmin, notifyCustomer }) {
    async function query(sql, params = []) {
        const pool = getPool();
        if (!pool) return db.prepare(sql).all(...params);
        let index = 0;
        const result = await pool.query(sql.replace(/\?/g, () => '$' + ++index), params);
        return result.rows;
    }

    // Снимок счётчика не меняет состояние прочтения.
    async function unread(sender, customerId) {
        const scoped = customerId !== undefined;
        const [row] = await query(`
            SELECT COUNT(*) AS count, MAX(id) AS latest FROM support_chat_messages
            WHERE sender = ? AND read_at IS NULL ${scoped ? 'AND customer_id = ?' : ''}
        `, scoped ? [sender, customerId] : [sender]);
        return { unread: Number(row.count), latest: row.latest === null ? null : Number(row.latest) };
    }

    const fail = (res, status, message) => res.status(status).json({ message });
    const noStore = (_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        next();
    };
    const sendLimit = rateLimit({
        windowMs: 60_000,
        limit: 20,
        keyGenerator: req => req.mobileCustomer ? 'chat:' + req.mobileCustomer.id : 'manager:' + req.admin.username,
        standardHeaders: true,
        legacyHeaders: false,
        message: { message: 'Паёмҳо зиёданд. Пас аз як дақиқа дубора кӯшиш кунед.' }
    });
    // Большой JSON разрешён только после проверки сессии и только для одной фотографии.
    let activeSends = 0;
    const parseMessage = express.json({ limit: BASE64_LIMIT + 16_384, inflate: false });
    function readBody(req, res, next) {
        if (activeSends >= 12) return fail(res, 503, 'Сервер сербор аст. Дубора кӯшиш кунед.');
        activeSends++;
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            activeSends--;
        };
        res.once('finish', release).once('close', release);
        parseMessage(req, res, error => {
            if (!error) return next();
            if (error.status === 413) return fail(res, 413, 'Акс бояд то 3 МБ бошад.');
            return fail(res, 400, 'Дархости паём нодуруст аст.');
        });
    }

    function registerConversation(app, prefix, side, authorize, identify) {
        function access(req, res, next) {
            const customer = identify(req);
            if (!customer) return fail(res, 404, 'Суҳбат ёфт нашуд.');
            req.chatCustomerId = String(customer.id);
            next();
        }
        const guard = [noStore, authorize, access];
        const incoming = side === 'customer' ? 'manager' : 'customer';

        app.get(prefix + '/messages', guard, async (req, res) => {
            // Клиентский опрос читает только новые строки и запрошенные квитанции из этой беседы.
            if (side === 'customer' && req.query.after !== undefined) {
                const after = req.query.after === '0' ? 0 : positiveId(req.query.after);
                const receipts = typeof req.query.receipts === 'string'
                    ? [...new Set(req.query.receipts.split(','))].map(positiveId) : [];
                if (after === null || req.query.before !== undefined || receipts.length > PAGE_SIZE ||
                    receipts.includes(null) || (req.query.receipts !== undefined && !receipts.length)) {
                    return fail(res, 400, 'Саҳифаи нодуруст.');
                }
                const [rows, confirmed] = await Promise.all([
                    query(`SELECT ${messageColumns} FROM support_chat_messages
                        WHERE customer_id = ? AND id > ? ORDER BY id ASC LIMIT ${PAGE_SIZE + 1}`,
                    [req.chatCustomerId, after]),
                    receipts.length ? query(`SELECT id FROM support_chat_messages
                        WHERE customer_id = ? AND sender = 'customer' AND read_at IS NOT NULL
                        AND id IN (${receipts.map(() => '?').join(',')})`, [req.chatCustomerId, ...receipts]) : [],
                ]);
                return res.json({
                    messages: rows.slice(0, PAGE_SIZE).map(publicMessage),
                    hasMore: rows.length > PAGE_SIZE,
                    readIds: confirmed.map(row => Number(row.id)),
                });
            }
            const before = positiveId(req.query.before);
            if (req.query.before !== undefined && !before) return fail(res, 400, 'Саҳифаи нодуруст.');
            const params = before ? [req.chatCustomerId, before] : [req.chatCustomerId];
            const rows = await query(`
                SELECT ${messageColumns} FROM support_chat_messages
                WHERE customer_id = ? ${before ? 'AND id < ?' : ''}
                ORDER BY id DESC LIMIT ${PAGE_SIZE + 1}
            `, params);
            const messages = rows.slice(0, PAGE_SIZE).reverse().map(publicMessage);
            return res.json({ messages, before: rows.length > PAGE_SIZE ? messages[0].id : null });
        });

        app.post(prefix + '/messages', guard, sendLimit, readBody, async (req, res) => {
            const { clientId, photo, text = '' } = req.body || {};
            if (typeof clientId !== 'string' || !CLIENT_ID.test(clientId) ||
                typeof text !== 'string' || text.length > TEXT_LIMIT || text.includes('\0')) {
                return fail(res, 400, 'Матн ё рақами паём нодуруст аст.');
            }
            const photoData = photo === undefined ? null : decodePhoto(photo);
            if (photo !== undefined && !photoData) {
                return fail(res, 400, 'Акс бояд JPG, PNG ё WebP ва то 3 МБ бошад.');
            }
            if (!text.trim() && !photoData) return fail(res, 400, 'Паём холӣ аст.');
            const keys = [req.chatCustomerId, side, clientId.toLowerCase()];
            // Повтор после потери ответа возвращает уже сохранённое сообщение.
            let [row] = await query(`
                INSERT INTO support_chat_messages (customer_id, sender, client_id, message_text, photo_type, photo_data, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (customer_id, sender, client_id) DO NOTHING
                RETURNING ${messageColumns}
            `, [...keys, text.trim(), photoData ? photo.type : null, photoData, new Date().toISOString()]);
            const created = Boolean(row);
            if (!row) {
                [row] = await query(`SELECT ${messageColumns}, photo_data FROM support_chat_messages
                    WHERE customer_id = ? AND sender = ? AND client_id = ?`, keys);
                const samePhoto = photoData ? row?.photo_data && photoData.equals(Buffer.from(row.photo_data))
                    : row?.photo_data === null;
                if (!row || row.message_text !== text.trim() || row.photo_type !== (photoData ? photo.type : null) || !samePhoto)
                    return fail(res, 409, 'Рақами паём аллакай истифода шуд.');
            }
            if (created && side === 'manager' && notifyCustomer) void notifyCustomer(req.chatCustomerId);
            return res.status(created ? 201 : 200).json({ message: publicMessage(row) });
        });

        app.patch(prefix + '/read', guard, async (req, res) => {
            const list = req.body?.ids;
            const ids = Array.isArray(list) && list.length <= 100 ? [...new Set(list)].map(positiveId) : [];
            if (!ids.length || ids.includes(null)) return fail(res, 400, 'Рақамҳои паём нодурустанд.');
            // Помечаем только полученные сообщения, фактически открытые в этой беседе.
            await query(`UPDATE support_chat_messages SET read_at = ?
                WHERE customer_id = ? AND sender = ? AND read_at IS NULL
                AND id IN (${ids.map(() => '?').join(', ')}) RETURNING id`,
            [new Date().toISOString(), req.chatCustomerId, incoming, ...ids]);
            return res.json(await unread(incoming, req.chatCustomerId));
        });

        app.get(prefix + '/photos/:id', guard, async (req, res) => {
            const id = positiveId(req.params.id);
            const [photo] = id ? await query(`SELECT photo_type, photo_data FROM support_chat_messages
                WHERE customer_id = ? AND id = ? AND photo_data IS NOT NULL`, [req.chatCustomerId, id]) : [];
            if (!photo) return fail(res, 404, 'Акс ёфт нашуд.');
            const data = Buffer.from(photo.photo_data);
            if (side === 'customer') return res.json({ type: photo.photo_type, data: data.toString('base64') });
            return res.type(photo.photo_type).send(data);
        });
    }

    function register(app) {
        const mobile = '/api/mobile/chat';
        const manager = '/api/admin/chat';
        app.get(mobile + '/unread', noStore, requireCustomer, async (req, res) => {
            res.json(await unread('manager', String(req.mobileCustomer.id)));
        });
        app.get(manager + '/unread', noStore, requireAdmin, async (_req, res) => {
            res.json(await unread('customer'));
        });
        app.get(manager + '/threads', noStore, requireAdmin, async (req, res) => {
            const before = positiveId(req.query.before);
            if (req.query.before !== undefined && !before) return fail(res, 400, 'Саҳифаи нодуруст.');
            const rows = await query(`
                WITH threads AS (
                    SELECT customer_id, MAX(id) AS latest,
                           SUM(CASE WHEN sender = 'customer' AND read_at IS NULL THEN 1 ELSE 0 END) AS unread
                    FROM support_chat_messages GROUP BY customer_id
                )
                SELECT t.customer_id, t.latest, t.unread, c.name, c.phone
                FROM threads t JOIN customers c ON c.id = t.customer_id
                ${before ? 'WHERE t.latest < ?' : ''}
                ORDER BY t.latest DESC LIMIT ${PAGE_SIZE + 1}
            `, before ? [before] : []);
            const threads = rows.slice(0, PAGE_SIZE).map(row => ({
                customerId: row.customer_id, name: row.name, phone: row.phone,
                latest: Number(row.latest), unread: Number(row.unread)
            }));
            return res.json({ threads, before: rows.length > PAGE_SIZE ? threads.at(-1).latest : null });
        });
        registerConversation(app, mobile, 'customer', requireCustomer, req => req.mobileCustomer);
        registerConversation(app, manager + '/:customerId', 'manager', requireAdmin,
            req => findCustomer(req.params.customerId));
        app.use([mobile, manager], (error, _req, res, _next) => {
            console.error('Support chat request failed:', error.code || error.name);
            return fail(res, 503, 'Паёмрасонӣ муваққатан дастнорас аст.');
        });
    }

    return { register };
}

module.exports = { createSupportChat, initializeSupportChat, isChatSend };
