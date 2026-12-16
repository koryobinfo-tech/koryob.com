require('dotenv').config();

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { Pool } = require('pg');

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
    return { response, result: await response.json() };
}

async function waitForServer(child, baseUrl) {
    for (let attempt = 0; attempt < 40; attempt++) {
        if (child.exitCode !== null) throw new Error('Test app exited before becoming ready.');
        await new Promise(resolve => setTimeout(resolve, 500));
        try {
            const response = await fetch(`${baseUrl}/api/admin/status`);
            if (response.ok) return;
        } catch {
            // The app is still starting.
        }
    }
    throw new Error('Test admin app did not become ready.');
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
    if (!databaseUrl) throw new Error('DATABASE_URL is required for the admin credential integration test.');
    const database = new URL(databaseUrl);
    if (!['localhost', '127.0.0.1', '::1'].includes(database.hostname)) {
        throw new Error('Refusing to create an isolated admin schema outside a local PostgreSQL server.');
    }

    const schemaName = `admin_test_${crypto.randomBytes(8).toString('hex')}`;
    const schemaUrl = new URL(databaseUrl);
    schemaUrl.searchParams.set('options', `-c search_path=${schemaName},public`);
    const pool = new Pool({ connectionString: databaseUrl, max: 2 });
    const schemaPool = new Pool({ connectionString: schemaUrl.toString(), max: 2 });
    const baseUrl = `http://localhost:${5300 + Math.floor(Math.random() * 1000)}`;
    const firstCredentials = {
        username: `admin-${crypto.randomBytes(5).toString('hex')}`,
        password: `First-${crypto.randomBytes(16).toString('hex')}!`
    };
    const updatedCredentials = {
        username: `admin-${crypto.randomBytes(5).toString('hex')}`,
        password: `Next-${crypto.randomBytes(16).toString('hex')}!`
    };
    let child;

    try {
        await pool.query(`CREATE SCHEMA "${schemaName}"`);
        await schemaPool.query(
            `CREATE TABLE admin_credentials (
                singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`
        );
        await schemaPool.query('DELETE FROM admin_credentials');

        async function startApp() {
            child = spawn(process.execPath, ['server.js'], {
                cwd: process.cwd(),
                env: {
                    ...process.env,
                    DATABASE_URL: schemaUrl.toString(),
                    PORT: baseUrl.split(':').pop(),
                    NODE_ENV: 'development',
                    ALLOWED_ORIGIN: baseUrl,
                    TRUST_PROXY_HOPS: '0',
                    ADMIN_USERNAME: '',
                    ADMIN_PASSWORD: ''
                },
                stdio: 'ignore'
            });
            await waitForServer(child, baseUrl);
        }

        await startApp();

        const setupStatus = await requestJson(baseUrl, '/api/admin/status');
        assert.deepEqual(setupStatus.result, { setupRequired: true });

        const weakSetup = await requestJson(baseUrl, '/api/admin/setup', {
            method: 'POST',
            body: { username: 'ad', password: 'short', confirmPassword: 'short' }
        });
        assert.equal(weakSetup.response.status, 400);

        const setup = await requestJson(baseUrl, '/api/admin/setup', {
            method: 'POST',
            body: { ...firstCredentials, confirmPassword: firstCredentials.password }
        });
        assert.equal(setup.response.status, 201);
        assert.ok(setup.response.headers.get('set-cookie').includes('HttpOnly'));
        assert.ok(setup.response.headers.get('set-cookie').includes('SameSite=Strict'));
        assert.ok(!Object.hasOwn(setup.result, 'token'));
        const firstCookie = setup.response.headers.get('set-cookie').split(';', 1)[0];
        const adminReviews = await requestJson(baseUrl, '/api/admin/reviews', { cookie: firstCookie });
        assert.equal(adminReviews.response.status, 200);
        assert.deepEqual(adminReviews.result, []);

        const duplicateSetup = await requestJson(baseUrl, '/api/admin/setup', {
            method: 'POST',
            body: { ...updatedCredentials, confirmPassword: updatedCredentials.password }
        });
        assert.equal(duplicateSetup.response.status, 409);
        assert.deepEqual((await requestJson(baseUrl, '/api/admin/status')).result, { setupRequired: false });

        const incorrectCurrentPassword = await requestJson(baseUrl, '/api/admin/credentials', {
            method: 'PUT',
            cookie: firstCookie,
            body: {
                username: updatedCredentials.username,
                currentPassword: 'incorrect password',
                newPassword: updatedCredentials.password,
                confirmPassword: updatedCredentials.password
            }
        });
        assert.equal(incorrectCurrentPassword.response.status, 401);

        const update = await requestJson(baseUrl, '/api/admin/credentials', {
            method: 'PUT',
            cookie: firstCookie,
            body: {
                username: updatedCredentials.username,
                currentPassword: firstCredentials.password,
                newPassword: updatedCredentials.password,
                confirmPassword: updatedCredentials.password
            }
        });
        assert.equal(update.response.status, 200);
        assert.ok(!Object.hasOwn(update.result, 'token'));
        const updatedCookie = update.response.headers.get('set-cookie').split(';', 1)[0];
        assert.equal((await requestJson(baseUrl, '/api/admin/me', { cookie: firstCookie })).response.status, 401);
        assert.equal((await requestJson(baseUrl, '/api/admin/me', { cookie: updatedCookie })).response.status, 200);

        await stopServer(child);
        child = null;
        await startApp();

        const oldLogin = await requestJson(baseUrl, '/api/admin/login', {
            method: 'POST',
            body: firstCredentials
        });
        assert.equal(oldLogin.response.status, 401);
        const newLogin = await requestJson(baseUrl, '/api/admin/login', {
            method: 'POST',
            body: updatedCredentials
        });
        assert.equal(newLogin.response.status, 200);
        assert.ok(newLogin.response.headers.get('set-cookie').includes('HttpOnly'));

        const stored = await schemaPool.query(
            'SELECT username, password_hash FROM admin_credentials WHERE singleton_id = 1'
        );
        assert.equal(stored.rows[0].username, updatedCredentials.username);
        assert.match(stored.rows[0].password_hash, /^scrypt:[a-f0-9]+:[a-f0-9]{128}$/);
        assert.equal(stored.rows[0].password_hash.includes(updatedCredentials.password), false);
        console.log('Admin credential tests passed: first-run setup, one-time setup guard, password validation, authenticated changes, session revocation, scrypt persistence, and credential survival across restart.');
    } finally {
        await stopServer(child);
        await schemaPool.end();
        await pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
        await pool.end();
    }
}

run().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
