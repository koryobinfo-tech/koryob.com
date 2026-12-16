const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {ORDER_STATUS:S,adminNextStatuses,checkAdminTransition} = require('../order-lifecycle');

function expectAllowed(from,to) {
  const result=checkAdminTransition({status:from,received:false},to);
  assert.equal(result.ok,true,from+' -> '+to+': '+result.reason);
  assert.equal(result.unchanged,false);
}
function expectDenied(from,to) {
  const result=checkAdminTransition({status:from,received:false},to);
  assert.equal(result.ok,false,from+' must not move to '+to);
}
expectAllowed(S.NEW,S.ACCEPTED);
expectAllowed(S.ACCEPTED,S.PREPARING);
expectAllowed(S.PREPARING,S.READY);
for(const from of [S.NEW,S.ACCEPTED,S.PREPARING,S.READY])
  expectAllowed(from,S.CANCELLED);
for(const from of [S.NEW,S.ACCEPTED,S.PREPARING,S.READY,S.IN_TRANSIT,S.CANCELLED,S.DELIVERED]) {
  expectDenied(from,S.IN_TRANSIT===from?S.DELIVERED:S.IN_TRANSIT);
  if(from!==S.DELIVERED)expectDenied(from,S.DELIVERED);
}
expectDenied(S.NEW,S.PREPARING);
expectDenied(S.ACCEPTED,S.READY);
expectDenied(S.CANCELLED,S.ACCEPTED);
expectDenied(S.CANCELLED,S.READY);
expectDenied(S.IN_TRANSIT,S.CANCELLED);
expectDenied(S.DELIVERED,S.CANCELLED);
assert.equal(checkAdminTransition({status:S.NEW,received:true},S.ACCEPTED).ok,false);
assert.equal(checkAdminTransition({status:S.NEW},'not-a-status').ok,false);
assert.equal(checkAdminTransition({status:S.NEW},S.NEW).unchanged,true);
assert.equal(checkAdminTransition({status:S.NEW,paymentStatus:'PAID'},S.CANCELLED).ok,false,
  'Captured online payments require a refund before cancellation');
assert.equal(checkAdminTransition({status:S.PREPARING,paymentStatus:'SUCCEEDED'},S.CANCELLED).ok,false);
assert.equal(checkAdminTransition({status:S.NEW,paymentStatus:'REFUNDED'},S.CANCELLED).ok,true,
  'Orders already refunded can be cancelled');
assert.equal(checkAdminTransition({status:S.NEW,paymentMethod:'cash',
  paymentStatus:'Нақдӣ ҳангоми расонидан'},S.CANCELLED).ok,true,
  'Unpaid cash orders retain the cancellation option');

assert.deepEqual(adminNextStatuses(S.PREPARING),[S.READY,S.CANCELLED]);

const root=path.resolve(__dirname,'..');
const kitchen=fs.readFileSync(path.join(root,'admin-kitchen.js'),'utf8');
const admin=fs.readFileSync(path.join(root,'admin.html'),'utf8');
const courier=fs.readFileSync(path.join(root,'courier-system.js'),'utf8');
const ui=fs.readFileSync(path.join(root,'capacitor-app','src','components','UI.jsx'),'utf8');
assert.match(kitchen,/Хӯрок омода аст/,'kitchen must expose a ready action');
assert.match(kitchen,/update\(order\.id,'Омода барои гирифтан'\)/);
assert.match(kitchen,/statuses=new Set\(\['Нав','Қабул шуд','Дар тайёркунӣ','Омода барои гирифтан'\]\)/);
assert.match(admin,/adminStatusChoices\(order\.status/);
assert.match(admin,/Омода барои гирифтан/);
assert.match(courier,/order\.status!=='Омода барои гирифтан'/,
  'courier must not pickup food before kitchen marks it ready');
assert.match(courier,/verifyDeliveryCode\(/,'delivery must be verified by QR or backup code');
assert.match(ui,/Омода барои гирифтан/,'customer app must display the ready stage');
console.log('Order lifecycle passed: sequential kitchen readiness, courier proof requirements, terminal states, UI links.');
