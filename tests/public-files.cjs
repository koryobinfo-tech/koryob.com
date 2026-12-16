const assert = require('node:assert/strict');

const baseUrl = new URL(process.env.TEST_BASE_URL || 'http://localhost:5001');
const publicFiles = [
    '/',
    '/index.html',
    '/admin.html',
    '/style.css',
    '/script.js',
    '/default-products.js'
];
const privateFiles = [
    '/orders.json',
    '/customers.json',
    '/products.json',
    '/settings.json',
    '/burger.db',
    '/backups/',
    '/server.js',
    '/database-schema.js',
    '/package.json',
    '/tests/'
];

async function statusFor(pathname) {
    const response = await fetch(new URL(pathname, baseUrl), { method: 'HEAD' });
    return response.status;
}

async function run() {
    for (const pathname of publicFiles) {
        assert.equal(await statusFor(pathname), 200, `${pathname} should be served`);
    }

    for (const pathname of privateFiles) {
        const status = await statusFor(pathname);
        assert.ok(status === 404 || status === 403, `${pathname} should not be public (received ${status})`);
    }

    assert.equal(await statusFor('/health'), 200, 'health endpoint should be available');
    assert.equal(await statusFor('/api/products'), 200, 'public products API should be available');
    console.log('Public-file smoke tests passed: storefront assets and APIs are available; private files are blocked.');
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
