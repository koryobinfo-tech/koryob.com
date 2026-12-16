require('dotenv').config();

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { Pool } = require('pg');

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    return `scrypt:${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}

async function request(baseUrl, route, { method = 'GET', cookie, body } = {}) {
    const response = await fetch(`${baseUrl}${route}`, {
        method,
        headers: {
            Accept: 'application/json',
            ...(cookie ? { Cookie: cookie } : {}),
            ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {})
        },
        ...(body === undefined ? {} : {
            body: body instanceof FormData ? body : JSON.stringify(body)
        })
    });
    const result = response.headers.get('content-type')?.includes('application/json')
        ? await response.json()
        : null;
    return { response, result };
}

function advertisementForm(fields, media = true, mediaType = 'image/gif') {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    if (media) {
        const mediaFiles = {
            'image/gif': ['advertisement.gif', Buffer.from('R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=', 'base64')],
            'image/png': ['advertisement.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
            'image/jpeg': ['advertisement.jpg', Buffer.from([0xff, 0xd8, 0xff])],
            'image/webp': ['advertisement.webp', Buffer.from('RIFF0000WEBP', 'ascii')],
            'video/mp4': ['advertisement.mp4', Buffer.from('0000ftypisom', 'ascii')],
            'video/webm': ['advertisement.webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3])]
        };
        const [filename, bytes] = mediaFiles[mediaType];
        form.append('media', new Blob([bytes], { type: mediaType }), filename);
    }
    return form;
}

async function stopServer(child) {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM');
    await Promise.race([
        once(child, 'exit'),
        new Promise(resolve => setTimeout(resolve, 5000))
    ]);
    if (child.exitCode === null && child.signalCode === null) child.kill();
}

async function run() {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL is required for advertisement integration tests.');
    const parsedDatabaseUrl = new URL(databaseUrl);
    if (!['localhost', '127.0.0.1', '::1'].includes(parsedDatabaseUrl.hostname)) {
        throw new Error('Refusing to run advertisement fixtures outside local PostgreSQL.');
    }

    const schemaName = `ads_test_${crypto.randomBytes(8).toString('hex')}`;
    const schemaUrl = new URL(databaseUrl);
    schemaUrl.searchParams.set('options', `-c search_path=${schemaName},public`);
    const testMediaPath = await fs.mkdtemp(path.join(os.tmpdir(), 'burger-advertisements-'));
    const pool = new Pool({ connectionString: databaseUrl, max: 2 });
    const schemaPool = new Pool({ connectionString: schemaUrl.toString(), max: 2 });
    const port = 5400 + Math.floor(Math.random() * 600);
    const baseUrl = `http://localhost:${port}`;
    const admin = {
        username: `ads-${crypto.randomBytes(5).toString('hex')}`,
        password: `Ads-${crypto.randomBytes(18).toString('hex')}!`
    };
    let child;
    let advertisementId;

    try {
        await pool.query(`CREATE SCHEMA "${schemaName}"`);
        child = spawn(process.execPath, ['server.js'], {
            cwd: process.cwd(),
            env: {
                ...process.env,
                DATABASE_URL: schemaUrl.toString(),
                ADVERTISEMENT_MEDIA_DIR: testMediaPath,
                PORT: String(port),
                NODE_ENV: 'development',
                ALLOWED_ORIGIN: baseUrl,
                TRUST_PROXY_HOPS: '0'
            },
            stdio: 'ignore'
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
                // The app is still starting.
            }
        }
        if (!ready) throw new Error('Advertisement test app did not become ready.');
        const adminPage = await fetch(`${baseUrl}/admin.html`);
        assert.equal(adminPage.status, 200);
        assert.match(adminPage.headers.get('content-security-policy') || '', /media-src[^;]*'self'[^;]*blob:/);

        await schemaPool.query(
            `INSERT INTO admin_credentials(singleton_id, username, password_hash)
             VALUES(1, $1, $2)`,
            [admin.username, hashPassword(admin.password)]
        );

        const anonymousList = await request(baseUrl, '/api/admin/advertisements');
        assert.equal(anonymousList.response.status, 401);
        const anonymousPublic = await request(baseUrl, '/api/advertisements');
        assert.equal(anonymousPublic.response.status, 200);
        assert.deepEqual(anonymousPublic.result.advertisements, []);

        const login = await request(baseUrl, '/api/admin/login', {
            method: 'POST',
            body: admin
        });
        assert.equal(login.response.status, 200);
        const cookie = login.response.headers.get('set-cookie').split(';', 1)[0];

        const invalidMediaForm = new FormData();
        invalidMediaForm.set('title', 'Bad file');
        invalidMediaForm.set('buttonText', 'Open');
        invalidMediaForm.set('description', '');
        invalidMediaForm.set('linkUrl', '');
        invalidMediaForm.append('media', new Blob(['not a gif'], { type: 'image/gif' }), 'invalid.gif');
        const badSignature = await request(baseUrl, '/api/admin/advertisements', {
            method: 'POST',
            cookie,
            body: invalidMediaForm
        });
        assert.equal(badSignature.response.status, 400);

        const insecureLink = await request(baseUrl, '/api/admin/advertisements', {
            method: 'POST',
            cookie,
            body: advertisementForm({
                title: 'Insecure link',
                buttonText: 'Open',
                description: '',
                linkUrl: 'http://example.com'
            })
        });
        assert.equal(insecureLink.response.status, 400);

        const created = await request(baseUrl, '/api/admin/advertisements', {
            method: 'POST',
            cookie,
            body: advertisementForm({
                title: 'Test advertisement',
                buttonText: 'Visit site',
                description: 'Short description',
                linkUrl: 'https://example.com/offer'
            }, true, 'video/mp4')
        });
        assert.equal(created.response.status, 201);
        advertisementId = created.result.advertisement.id;
        assert.equal(created.result.advertisement.status, 'ACTIVE');
        assert.equal(created.result.advertisement.mediaType, 'video/mp4');
        assert.ok(new Date(created.result.advertisement.expiresAt).getTime() - Date.now() > 23 * 60 * 60 * 1000);

        const publicList = await request(baseUrl, '/api/advertisements');
        assert.equal(publicList.result.advertisements.length, 1);
        const originalMediaUrl = publicList.result.advertisements[0].mediaUrl;
        const publicMedia = await fetch(`${baseUrl}${originalMediaUrl}`);
        assert.equal(publicMedia.status, 200);
        assert.equal(publicMedia.headers.get('content-type'), 'video/mp4');
        assert.equal(publicMedia.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(publicMedia.headers.get('cache-control'), 'private, no-store');
        const partial = await fetch(`${baseUrl}${originalMediaUrl}`, { headers: { Range: 'bytes=4-7' } });
        assert.equal(partial.status, 206);
        assert.equal(partial.headers.get('content-range'), 'bytes 4-7/12');
        assert.equal(await partial.text(), 'ftyp');
        const head = await fetch(`${baseUrl}${originalMediaUrl}`, { method: 'HEAD' });
        assert.equal(head.headers.get('content-length'), '12');

        const edited = await request(baseUrl, `/api/admin/advertisements/${advertisementId}`, {
            method: 'PATCH',
            cookie,
            body: advertisementForm({
                title: 'Updated advertisement',
                buttonText: 'Visit site',
                description: 'Updated copy',
                linkUrl: 'https://example.com/offer',
                active: 'true'
            })
        });
        assert.equal(edited.response.status, 200);
        assert.equal(edited.result.advertisement.title, 'Updated advertisement');
        assert.equal((await fetch(`${baseUrl}${originalMediaUrl}`)).status, 404);

        const paused = await request(baseUrl, `/api/admin/advertisements/${advertisementId}`, {
            method: 'PATCH',
            cookie,
            body: advertisementForm({
                title: 'Updated advertisement',
                buttonText: 'Visit site',
                description: 'Updated copy',
                linkUrl: 'https://example.com/offer',
                active: 'false'
            }, false)
        });
        assert.equal(paused.response.status, 200);
        assert.deepEqual((await request(baseUrl, '/api/advertisements')).result.advertisements, []);
        assert.equal((await fetch(`${baseUrl}${paused.result.advertisement.mediaUrl}`)).status, 404);
        assert.equal((await fetch(`${baseUrl}${paused.result.advertisement.mediaUrl}`, { headers: { Cookie: cookie } })).status, 200);

        const reactivated = await request(baseUrl, `/api/admin/advertisements/${advertisementId}`, {
            method: 'PATCH',
            cookie,
            body: advertisementForm({
                title: 'Updated advertisement',
                buttonText: 'Visit site',
                description: 'Updated copy',
                linkUrl: 'https://example.com/offer',
                active: 'true'
            }, false)
        });
        assert.equal(reactivated.response.status, 200);
        assert.ok(new Date(reactivated.result.advertisement.expiresAt).getTime() > Date.now());

        await schemaPool.query(
            `UPDATE advertisements SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`,
            [advertisementId]
        );
        assert.deepEqual((await request(baseUrl, '/api/advertisements')).result.advertisements, []);
        const adminList = await request(baseUrl, '/api/admin/advertisements', { cookie });
        assert.equal(adminList.result.advertisements[0].status, 'EXPIRED');
        assert.equal((await fetch(`${baseUrl}${reactivated.result.advertisement.mediaUrl}`)).status, 404);
        assert.equal((await fetch(`${baseUrl}${reactivated.result.advertisement.mediaUrl}`, { headers: { Cookie: cookie } })).status, 200);

        const expiredReactivateForm = advertisementForm({
            title: 'Updated advertisement',
            buttonText: 'Visit site',
            description: 'Updated copy',
            linkUrl: 'https://example.com/offer',
            active: 'true',
            restart: 'true'
        }, false);
        const reactivatedExpired = await request(baseUrl, `/api/admin/advertisements/${advertisementId}`, {
            method: 'PATCH',
            cookie,
            body: expiredReactivateForm
        });
        assert.equal(reactivatedExpired.response.status, 200);
        assert.equal(reactivatedExpired.result.advertisement.status, 'ACTIVE');
        assert.ok(new Date(reactivatedExpired.result.advertisement.expiresAt).getTime() - Date.now() > 23 * 60 * 60 * 1000);

        const deleted = await request(baseUrl, `/api/admin/advertisements/${advertisementId}`, {
            method: 'DELETE',
            cookie
        });
        assert.equal(deleted.response.status, 200);
        advertisementId = null;
        assert.deepEqual((await request(baseUrl, '/api/admin/advertisements', { cookie })).result.advertisements, []);

        const imageCreated = await request(baseUrl, '/api/admin/advertisements', {
            method: 'POST',
            cookie,
            body: advertisementForm({
                title: 'Image advertisement',
                buttonText: 'View',
                description: 'PNG image',
                linkUrl: ''
            }, true, 'image/png')
        });
        assert.equal(imageCreated.response.status, 201);
        advertisementId = imageCreated.result.advertisement.id;
        assert.equal(imageCreated.result.advertisement.mediaType, 'image/png');
        const uploadedImage = await fetch(`${baseUrl}${imageCreated.result.advertisement.mediaUrl}`);
        assert.equal(uploadedImage.status, 200);
        assert.equal(uploadedImage.headers.get('content-type'), 'image/png');
        assert.match(imageCreated.result.advertisement.mediaUrl, /\.png$/);

        const deletedImage = await request(baseUrl, `/api/admin/advertisements/${advertisementId}`, {
            method: 'DELETE',
            cookie
        });
        assert.equal(deletedImage.response.status, 200);
        advertisementId = null;
        console.log('Advertisement API tests passed: admin authentication, image/video upload signatures, HTTPS validation, 30-day default expiry and range playback, public media gating, edit, pause/reactivate, and deletion.');
    } finally {
        await stopServer(child);
        if (advertisementId) {
            await schemaPool.query('DELETE FROM advertisements WHERE id = $1', [advertisementId]).catch(() => {});
        }
        await schemaPool.end();
        await pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
        await pool.end();
        await fs.rm(testMediaPath, { recursive: true, force: true });
    }
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
