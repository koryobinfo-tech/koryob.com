'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');
const { normalizeMediaUrl } = require('./product-media');

const DAY = 24 * 60 * 60 * 1000;
const MAX_ORDER = 2147483647;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const columns = 'id, title, description, media_filename, media_type, link_url, button_text, active, starts_at, expires_at, created_at, updated_at, priority, sort_order';
const ordering = 'priority DESC, sort_order, created_at, id';
const isoDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const contentTypes = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm' };
const fail = (res, status, message) => res.status(status).json({ success: false, message });

function timestamp(date) {
    if (date instanceof Date) return date.getTime();
    return typeof date === 'string' && date.includes(' ') && !date.endsWith('Z')
        ? Date.parse(date.replace(' ', 'T') + 'Z')
        : Date.parse(date);
}

function wholePriority(value) {
    if (!/^-?\d{1,5}$/.test(String(value))) return null;
    const number = Number(value);
    return number >= -10000 && number <= 10000 ? number : null;
}

function publication(body, existing, now = Date.now()) {
    const active = body.active === undefined ? Boolean(existing?.active ?? true) : body.active === 'true';
    const priority = body.priority === undefined ? existing?.priority ?? 0 : wholePriority(body.priority);
    if (priority === null || (body.active !== undefined && !['true', 'false'].includes(body.active)) ||
        (body.restart !== undefined && !['true', 'false'].includes(body.restart))) return null;
    for (const value of [body.startsAt, body.expiresAt]) {
        if (value && (typeof value !== 'string' || !isoDate.test(value) || !Number.isFinite(timestamp(value)))) return null;
    }
    const renew = body.restart === 'true' && active && existing && timestamp(existing.expires_at) <= now;
    const start = body.startsAt ? timestamp(body.startsAt) : existing && !renew ? timestamp(existing.starts_at) : now;
    const end = body.expiresAt ? timestamp(body.expiresAt) : existing && !renew ? timestamp(existing.expires_at) : start + 30 * DAY;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
    return { active, priority, startsAt: new Date(start).toISOString(), expiresAt: new Date(end).toISOString() };
}

function status(row, now = Date.now()) {
    if (timestamp(row.expires_at) <= now) return 'EXPIRED';
    if (!row.active) return 'PAUSED';
    if (timestamp(row.starts_at) > now) return 'SCHEDULED';
    return 'ACTIVE';
}

function mapAdvertisement(row) {
    const external = row.media_filename.startsWith('external:');
    return {
        id: row.id, title: row.title, description: row.description,
        mediaUrl: external ? row.media_filename.slice(9) : '/media/ads/' + encodeURIComponent(row.media_filename),
        mediaType: row.media_type, linkUrl: row.link_url, buttonText: row.button_text,
        active: Boolean(row.active), startsAt: new Date(timestamp(row.starts_at)).toISOString(),
        expiresAt: new Date(timestamp(row.expires_at)).toISOString(),
        createdAt: row.created_at, updatedAt: row.updated_at, priority: row.priority, status: status(row)
    };
}

function registerAdvertisements(app, { db, getPool, isSqliteReady, requireAdmin, isProduction, hasAdminSession }) {
    const advertisementMediaDirectory = path.resolve(
        process.env.ADVERTISEMENT_MEDIA_DIR || path.join(__dirname, 'uploads', 'advertisements')
    );
    const advertisementUpload = multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 15, parts: 17, fieldSize: 4096 },
        fileFilter(req, file, callback) {
            const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']);
            if (!allowedTypes.has(file.mimetype)) {
                return callback(new Error('Танҳо JPG, PNG, WebP, GIF, MP4 ё WebM иҷозат аст.'));
            }
            return callback(null, true);
        }
    });

    let uploads = 0;
    function handleAdvertisementUpload(req, res, next) {
        if (req.is('multipart/form-data')) {
            if (uploads >= 3) return fail(res, 503, 'Боркуниҳо зиёданд. Баъдтар дубора кӯшиш кунед.');
            uploads++;
            let released = false;
            const release = () => {
                if (released) return;
                released = true;
                uploads--;
            };
            res.once('finish', release).once('close', release);
        }
        advertisementUpload.single('media')(req, res, error => {
            if (!error) return next();
            if (error instanceof multer.MulterError) {
                const message = error.code === 'LIMIT_FILE_SIZE'
                    ? 'Файл аз ҳадди 20 МБ калон аст.'
                    : 'Боркунии файл дуруст анҷом нашуд.';
                return res.status(400).json({ success: false, message });
            }
            return res.status(400).json({ success: false, message: error.message });
        });
    }

    // URL и загружаемые файлы проверяются до публикации.
    function safeAdvertisementMediaUrl(value){
      if(typeof value!=='string'||!value.trim())return '';
      const u=normalizeMediaUrl(value,{allowHttp:!isProduction});
      // Never download arbitrary URLs server-side (SSRF); images are browser-loaded.
      return /^https?:\/\//i.test(u)?u:'';
    }
    function advertisementRemoteMime(url,kind){
      const ext=new URL(url).pathname.toLowerCase();
      if(kind==='video'||/\.(mp4|webm)$/.test(ext))
        return /\.webm$/.test(ext)?'video/webm':'video/mp4';
      if(/\.gif$/.test(ext))return 'image/gif';
      if(/\.png$/.test(ext))return 'image/png';
      if(/\.webp$/.test(ext))return 'image/webp';
      return 'image/jpeg';
    }
    function validateAdvertisementFields(body) {
        const title = String(body.title || '').trim();
        const description = String(body.description || '').trim();
        const buttonText = String(body.buttonText || 'Бештар фаҳм').trim();
        const linkUrl = String(body.linkUrl || '').trim();
        const mediaUrl=String(body.mediaUrl||'').trim();
        const safeMediaUrl=mediaUrl?safeAdvertisementMediaUrl(mediaUrl):'';
        const mediaKind=String(body.mediaKind||'image');
        if(mediaUrl&&!safeMediaUrl)return {error:'URL-и медиа бояд HTTPS-и дуруст ва дастрас бошад.'};
        if(!['image','video'].includes(mediaKind))return {error:'Навъи медиа нодуруст аст.'};
        if (!title || title.length > 100 || description.length > 400 || buttonText.length > 40) {
            return { error: 'Унвон ҳатмӣ аст; ҳадди унвон 100, тавсиф 400 ва матни тугма 40 аломат мебошад.' };
        }
        if (linkUrl) {
            try {
                const url = new URL(linkUrl);
                if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || linkUrl.length > 2048) {
                    return { error: 'Пайванди реклама бояд URL-и HTTPS-и дуруст бошад.' };
                }
            } catch {
                return { error: 'Пайванди реклама нодуруст аст.' };
            }
        }
        if (linkUrl && !buttonText) {
            return { error: 'Барои пайванд матни тугмаро ворид кунед.' };
        }
        return { title, description, buttonText: buttonText || 'Бештар фаҳм', linkUrl, mediaUrl:safeMediaUrl, mediaKind };
    }

    function advertisementMediaExtension(file) {
        const signatures = {
            'image/jpeg': { extension: 'jpg', valid: buffer => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
            'image/png': { extension: 'png', valid: buffer => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
            'image/webp': { extension: 'webp', valid: buffer => buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP' },
            'image/gif': { extension: 'gif', valid: buffer => buffer.subarray(0, 6).toString('ascii').match(/^GIF8[79]a$/) !== null },
            'video/mp4': { extension: 'mp4', valid: buffer => buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp' },
            'video/webm': { extension: 'webm', valid: buffer => buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) }
        };
        const signature = signatures[file.mimetype];
        if (!signature || !signature.valid(file.buffer)) return null;
        if (file.mimetype.startsWith('image/') && file.size > 8 * 1024 * 1024) return null;
        return { extension: signature.extension, mediaType: file.mimetype };
    }

    // Ожидание загрузки не открывает транзакцию. Строка кампании и файл в Neon сохраняются вместе.
    async function transaction(pool, task) {
        if (!pool) return task(null);
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const result = await task(client);
            await client.query('COMMIT');
            return result;
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async function query(sql, args = [], client = getPool()) {
        if (!client) return db.prepare(sql).all(...args);
        let number = 0;
        return (await client.query(sql.replace(/\?/g, () => '$' + ++number), args)).rows;
    }

    function prepareMedia(file, fields) {
        if (!file) return fields.mediaUrl
            ? { filename: 'external:' + fields.mediaUrl, mediaType: advertisementRemoteMime(fields.mediaUrl, fields.mediaKind) }
            : null;
        const image = advertisementMediaExtension(file);
        return image && { filename: crypto.randomUUID() + '.' + image.extension, mediaType: image.mediaType, bytes: file.buffer };
    }

    async function writeMedia(client, media) {
        if (!media?.bytes) return;
        if (client) {
            await client.query('INSERT INTO advertisement_media_blobs(filename, media_type, data) VALUES($1,$2,$3)',
                [media.filename, media.mediaType, media.bytes]);
        } else {
            await fs.promises.mkdir(advertisementMediaDirectory, { recursive: true });
            await fs.promises.writeFile(path.join(advertisementMediaDirectory, media.filename), media.bytes, { flag: 'wx' });
        }
    }

    async function deleteMedia(client, filename) {
        if (!filename || !/^[0-9a-f-]{36}\.(jpg|png|webp|gif|mp4|webm)$/i.test(filename)) return;
        if (client) {
            await client.query('DELETE FROM advertisement_media_blobs WHERE filename=$1', [filename]);
        } else {
            await fs.promises.unlink(path.join(advertisementMediaDirectory, filename)).catch(error => {
                if (error.code !== 'ENOENT') console.error('Advertisement media cleanup failed:', error.code);
            });
        }
    }

    // Запись и очистка файла для SQLite обрамляют атомарное изменение строки.
    async function mutate(pool, media, previous, update) {
        if (!pool) await writeMedia(null, media);
        try {
            return await transaction(pool, async client => {
                if (client) await writeMedia(client, media);
                const [row] = await update(client);
                if (!row) {
                    await deleteMedia(client, media?.filename);
                    return null;
                }
                if (media?.filename !== previous && previous) await deleteMedia(client, previous);
                return row;
            });
        } catch (error) {
            if (!pool) await deleteMedia(null, media?.filename);
            throw error;
        }
    }

    function storeReady(_req, res, next) {
        if (getPool() || isSqliteReady()) return next();
        return fail(res, 503, 'Базаи маълумот ҳоло дастрас нест.');
    }

    // Витрина и прямой URL файла используют одинаковые границы публикации.
    app.get('/api/advertisements', storeReady, async (_req, res) => {
        const pool = getPool();
        const window = pool ? 'active = TRUE AND starts_at <= NOW() AND expires_at > NOW()'
            : "active = 1 AND julianday(starts_at) <= julianday('now') AND julianday(expires_at) > julianday('now')";
        const advertisements = await query(`SELECT ${columns} FROM advertisements
            WHERE ${window} ORDER BY ${ordering} LIMIT 20`);
        res.set('Cache-Control', 'no-store');
        return res.json({ success: true, advertisements: advertisements.map(mapAdvertisement), serverTime: new Date().toISOString() });
    });

    app.get('/api/admin/advertisements', requireAdmin, storeReady, async (_req, res) => {
        const rows = await query(`SELECT ${columns} FROM advertisements ORDER BY ${ordering}`);
        res.set('Cache-Control', 'no-store');
        return res.json({ success: true, advertisements: rows.map(mapAdvertisement) });
    });

    // Ручной порядок действует внутри одного приоритета. Устаревший список не перезаписывает другие кампании.
    app.put('/api/admin/advertisements/order', requireAdmin, storeReady, async (req, res) => {
        const priority = wholePriority(req.body?.priority);
        const ids = req.body?.ids;
        if (priority === null || !Array.isArray(ids) || !ids.length || ids.length > 1000 ||
            ids.some(id => typeof id !== 'string' || !uuid.test(id)) || new Set(ids).size !== ids.length)
            return fail(res, 400, 'Тартиби реклама нодуруст аст.');
        const pool = getPool();
        const rows = pool ? (await pool.query(`
            WITH requested AS (SELECT * FROM unnest($1::uuid[]) WITH ORDINALITY AS r(id, rank))
            UPDATE advertisements AS a SET sort_order = requested.rank
            FROM requested WHERE a.id = requested.id AND a.priority = $2
                AND (SELECT count(*) FROM advertisements WHERE priority = $2) = cardinality($1::uuid[])
                AND (SELECT count(*) FROM requested JOIN advertisements x USING(id) WHERE x.priority = $2) = cardinality($1::uuid[])
            RETURNING a.id`, [ids, priority])).rows
            : await query(`WITH requested AS (SELECT value AS id, key + 1 AS rank FROM json_each(?))
                UPDATE advertisements AS a SET sort_order = requested.rank
                FROM requested WHERE a.id = requested.id AND a.priority = ?
                    AND (SELECT count(*) FROM advertisements WHERE priority = ?) = ?
                    AND (SELECT count(*) FROM requested JOIN advertisements x USING(id) WHERE x.priority = ?) = ?
                RETURNING id`, [JSON.stringify(ids), priority, priority, ids.length, priority, ids.length]);
        if (rows.length !== ids.length) return fail(res, 409, 'Рӯйхати реклама тағйир ёфт. Онро нав кунед.');
        return res.json({ success: true });
    });

    app.post('/api/admin/advertisements', requireAdmin, storeReady, handleAdvertisementUpload, async (req, res) => {
        const body = req.body || {};
        const fields = validateAdvertisementFields(body);
        const schedule = publication(body);
        if (fields.error || !schedule) return fail(res, 400, fields.error || 'Муҳлати нашр ё афзалият нодуруст аст.');
        const media = prepareMedia(req.file, fields);
        if (!media) return fail(res, 400, 'Файл ё URL-и дурусти реклама лозим аст.');

        const pool = getPool();
        const now = new Date().toISOString();
        const row = await mutate(pool, media, null, client => query(`
            INSERT INTO advertisements(id, title, description, media_filename, media_type, link_url, button_text,
                active, starts_at, expires_at, priority, created_at, updated_at)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${columns}`,
        [crypto.randomUUID(), fields.title, fields.description, media.filename, media.mediaType, fields.linkUrl,
            fields.buttonText, pool ? schedule.active : Number(schedule.active), schedule.startsAt, schedule.expiresAt,
            schedule.priority, now, now], client));
        return res.status(201).json({ success: true, advertisement: mapAdvertisement(row) });
    });

    app.patch('/api/admin/advertisements/:id', requireAdmin, storeReady, handleAdvertisementUpload, async (req, res) => {
        const id = req.params.id;
        if (!uuid.test(id)) return fail(res, 404, 'Реклама ёфт нашуд.');
        const pool = getPool();
        const [existing] = await query(`SELECT ${columns}, CAST(updated_at AS TEXT) AS version FROM advertisements WHERE id = ?`, [id]);
        if (!existing) return fail(res, 404, 'Реклама ёфт нашуд.');
        const body = req.body || {};
        const fields = validateAdvertisementFields({ title: existing.title, description: existing.description,
            buttonText: existing.button_text, linkUrl: existing.link_url, ...body });
        const schedule = publication(body, existing);
        if (fields.error || !schedule) return fail(res, 400, fields.error || 'Муҳлати нашр ё афзалият нодуруст аст.');
        const source = prepareMedia(req.file, fields);
        if (req.file && !source) return fail(res, 400, 'Файл нодуруст аст.');
        const now = new Date().toISOString();
        const replaced = source && source.filename !== existing.media_filename ? existing.media_filename : null;
        const row = await mutate(pool, source, replaced, client => query(`
            UPDATE advertisements SET title = ?, description = ?, media_filename = ?, media_type = ?,
                link_url = ?, button_text = ?, active = ?, starts_at = ?, expires_at = ?,
                sort_order = CASE WHEN priority <> ? THEN ${MAX_ORDER} ELSE sort_order END,
                priority = ?, updated_at = ?
            WHERE id = ? AND media_filename = ? AND CAST(updated_at AS TEXT) = ? RETURNING ${columns}`,
        [fields.title, fields.description, source?.filename ?? existing.media_filename, source?.mediaType ?? existing.media_type,
            fields.linkUrl, fields.buttonText, pool ? schedule.active : Number(schedule.active), schedule.startsAt, schedule.expiresAt,
            schedule.priority, schedule.priority, now, id, existing.media_filename, existing.version], client));
        if (!row) return fail(res, 409, 'Реклама тағйир ёфт. Рӯйхатро нав кунед.');
        return res.json({ success: true, advertisement: mapAdvertisement(row) });
    });

    app.delete('/api/admin/advertisements/:id', requireAdmin, storeReady, async (req, res) => {
        if (!uuid.test(req.params.id)) return fail(res, 404, 'Реклама ёфт нашуд.');
        const deleted = await transaction(getPool(), async client => {
            const [row] = await query('DELETE FROM advertisements WHERE id = ? RETURNING media_filename', [req.params.id], client);
            if (row) await deleteMedia(client, row.media_filename);
            return row;
        });
        if (!deleted) return fail(res, 404, 'Реклама ёфт нашуд.');
        return res.json({ success: true });
    });

    // PostgreSQL выдаёт только запрошенный диапазон видео, без чтения целого файла для перемотки.
    app.get('/media/ads/:filename', storeReady, async (req, res) => {
        const filename = req.params.filename;
        if (!/^[0-9a-f-]{36}\.(jpg|png|webp|gif|mp4|webm)$/i.test(filename)) return res.status(404).end();
        const pool = getPool();
        const sql = pool ? `SELECT a.active, a.starts_at, a.expires_at, octet_length(b.data) AS size
            FROM advertisements a JOIN advertisement_media_blobs b ON a.media_filename = b.filename WHERE a.media_filename = ?`
            : 'SELECT active, starts_at, expires_at FROM advertisements WHERE media_filename = ?';
        const [ad] = await query(sql, [filename]);
        if (!ad) return res.status(404).end();

        const published = status(ad) === 'ACTIVE';
        const admin = !published && await hasAdminSession(req);
        if (!published && !admin) return res.status(404).end();
        if (published) res.set('Cross-Origin-Resource-Policy', 'cross-origin');

        res.type(contentTypes[path.extname(filename).slice(1).toLowerCase()]);
        res.set('Cache-Control', 'private, no-store');
        if (!pool) return res.sendFile(filename, { root: advertisementMediaDirectory });

        res.set('Accept-Ranges', 'bytes');
        const ranges = req.range(ad.size, { combine: true });
        if (ranges === -1 || (Array.isArray(ranges) && ranges.length > 1))
            return res.set('Content-Range', `bytes */${ad.size}`).status(416).end();
        const partial = Array.isArray(ranges) && ranges.type === 'bytes';
        const { start, end } = partial ? ranges[0] : { start: 0, end: ad.size - 1 };
        const size = end - start + 1;
        if (partial) res.status(206).set('Content-Range', `bytes ${start}-${end}/${ad.size}`);
        if (req.method === 'HEAD') return res.set('Content-Length', String(size)).end();
        const [blob] = await query(`SELECT substring(b.data FROM ? FOR ?) AS data
            FROM advertisement_media_blobs b JOIN advertisements a ON a.media_filename = b.filename
            WHERE b.filename = ? AND (? OR (a.active AND a.starts_at <= NOW() AND a.expires_at > NOW()))`,
        [start + 1, size, filename, admin]);
        if (!blob) {
            res.removeHeader('Content-Range');
            return res.status(404).end();
        }
        return res.send(blob.data);
    });
}

module.exports = { registerAdvertisements };
