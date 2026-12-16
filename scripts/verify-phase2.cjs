#!/usr/bin/env node
// BURGER phase 2: safe, read-only backend connectivity checks.
// Usage: node scripts/verify-phase2.cjs [https://your-backend.example]
const assert = require('node:assert/strict');

const base = (process.argv[2] || process.env.BURGER_API_URL || 'http://localhost:5001').replace(/\/+$/, '');
if (!/^https?:\/\//i.test(base)) {
  console.error('Specify an HTTP(S) server URL.');
  process.exit(2);
}
const checks = [
  { path: '/health', label: 'Server and database', validate: data => data && data.status === 'ok' },
  { path: '/api/products', label: 'Customer catalog', validate: data => Array.isArray(data) },
  { path: '/api/settings', label: 'Customer settings', validate: data => data && typeof data === 'object' && !Array.isArray(data) }
];

async function check({ path, label, validate }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(base + path, {
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    const type = response.headers.get('content-type') || '';
    assert.ok(response.ok, 'HTTP ' + response.status);
    assert.match(type, /application\/json/i, 'expected JSON, got ' + (type || 'no content type'));
    const body = await response.json();
    assert.ok(validate(body), 'unexpected response shape');
    console.log('PASS  ' + label + ' (' + path + ')');
    return true;
  } catch (error) {
    console.error('FAIL  ' + label + ' (' + path + '): ' + error.message);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

(async () => {
  console.log('BURGER Phase 2 read-only API check: ' + base);
  let ok = true;
  for (const item of checks) ok = (await check(item)) && ok;
  if (!ok) {
    console.error('Check the server logs, database connection, and deployment URL.');
    process.exitCode = 1;
  } else {
    console.log('Read-only checks passed. End-to-end order, admin, and courier tests are still required.');
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
