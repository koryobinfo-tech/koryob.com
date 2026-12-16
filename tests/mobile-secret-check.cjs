'use strict';
const assert=require('node:assert/strict');
const {scanText,run}=require('../scripts/check-mobile-secrets.cjs');
for(const [sample,type] of [
  ['const DATABASE_URL=process.env.DATABASE_URL','server-only environment variable'],
  ['const key="-----BEGIN PRIVATE KEY-----"','private key block'],
  ['postgres://owner:pass123@db.internal/service','embedded database password'],
  ['const key="sk-live-12345678901234567890123456"','OpenAI credential'],
  ['const pay="sk_live_ABCDEFGHIJKLMNOPQRSTUV"','payment provider secret'],
]){
  assert.ok(scanText(sample).includes(type),type);
}
for(const ok of [
  "const PRODUCTION_URL='https://example.com'",
  'const id=crypto.randomUUID()',
  'const value=import.meta.env.VITE_API_URL',
  'const token=await authorizeUser()'
])assert.deepEqual(scanText(ok),[]);
run(false);
console.log('Mobile secret scanner regression tests passed.');
