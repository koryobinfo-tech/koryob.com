'use strict';

const assert = require('node:assert/strict');
const { adminUrl, navigationPolicy } = require('../desktop-tfs/navigation.cjs');

const origin = 'https://manager.example.test';
const policy = navigationPolicy(adminUrl(origin + '/admin.html'));
assert.throws(() => adminUrl('http://manager.example.test/admin.html'));
assert.throws(() => adminUrl(origin + '/'));
assert.throws(() => adminUrl(origin + '/admin.html#fragment'));
assert.equal(policy.trusted(origin + '/api/admin/me'), true);
assert.equal(policy.trusted('https://shop.example.test/admin.html'), false);
assert.equal(policy.external('https://shop.example.test/help'), 'https://shop.example.test/help');
assert.equal(policy.external('file:///offline.html'), undefined);
assert.equal(policy.permitsNotification('notifications', origin, true), true);
assert.equal(policy.permitsNotification('notifications', origin, false), false);
assert.equal(policy.permitsNotification('geolocation', origin, true), false);
assert.equal(policy.permitsNotification('notifications', 'https://shop.example.test', true), false);
console.log('Desktop navigation policy passed: HTTPS admin origin, safe external URLs and top-frame-only notifications.');
