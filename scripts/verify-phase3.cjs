#!/usr/bin/env node
// Phase 3 read-only smoke check. NEVER creates orders, users, payments or couriers.
// Usage: node scripts/verify-phase3.cjs https://your-backend.example
'use strict';
const assert = require('node:assert/strict');
const input=process.argv[2] || process.env.BURGER_API_URL || 'http://localhost:5001';
let base;
try {
  const url=new URL(input);
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash)
    throw Error('Invalid backend URL or embedded credentials.');
  base=url.origin+url.pathname.replace(/\/+$/,'');
} catch(error) {
  console.error('Invalid server address. Use an HTTP(S) backend URL without credentials.');
  process.exit(2);
}
const cases=[
  {path:'/health',status:200,name:'Server health and database',
    valid:data=>data?.status==='ok'},
  {path:'/api/products',status:200,name:'Customer menu and stock visibility',
    valid:data=>Array.isArray(data) && data.every(p=>p && typeof p.id==='string' && typeof p.available==='boolean')},
  {path:'/api/settings',status:200,name:'Restaurant business hours and discounts',
    valid:data=>data?.business && typeof data.business.isOpen==='boolean' &&
      data.business.timeZone==='Asia/Dushanbe' && data.business.hours &&
      data.delivery && data.sale && !Object.hasOwn(data,'promoCodes')},
  {path:'/api/orders',status:401,name:'Private admin orders require login'},
  {path:'/api/admin/promo-codes',status:401,name:'Promo registry requires admin login'},
  {path:'/api/admin/couriers',status:401,name:'Courier roster requires admin login'},
  {path:'/api/admin/cash-reconciliation',status:401,name:'Cash register requires admin login'},
  {path:'/api/courier/orders',status:401,name:'Courier orders require courier login'},
  {path:'/api/mobile/orders',status:401,name:'Customer order history requires customer login'}
];
async function check(test) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try {
    const response=await fetch(base+test.path,{
      method:'GET',signal:controller.signal,headers:{Accept:'application/json'},
      redirect:'error',cache:'no-store'
    });
    assert.equal(response.status,test.status,'expected HTTP '+test.status);
    const type=response.headers.get('content-type')||'';
    assert.match(type,/application\/json/i,'expected JSON');
    if (test.valid) {
      const data=await response.json();
      assert.ok(test.valid(data),'response shape does not match Phase 3 API');
    }
    console.log('PASS '+test.name);
    return true;
  } catch(error) {
    console.error('FAIL '+test.name+': '+error.message);
    return false;
  } finally {clearTimeout(timer);}
}
(async()=>{
  console.log('BURGER Phase 3 read-only readiness check: '+base);
  let passed=0;
  for(const test of cases)if(await check(test))passed++;
  console.log(passed+'/'+cases.length+' checks passed.');
  if(passed!==cases.length){
    console.error('Deployment requires fixes before inviting customers.');
    process.exitCode=1;
  } else {
    console.log('Public API and access checks passed. This is NOT an APK or real-delivery certification.');
  }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
