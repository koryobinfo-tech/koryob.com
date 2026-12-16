const assert=require('node:assert/strict');
const {quoteOrder}=require('../guest-orders');
const {validatePromo,resolvePromo,normalizeCode}=require('../promo-codes');
const now=new Date('2026-11-04T14:00:00+05:00');
assert.equal(normalizeCode(' burger10 '),'BURGER10');
assert.throws(()=>normalizeCode('hi'));
const promo=validatePromo({code:'burger10',percent:10,active:true,minSubtotal:0,expiresOn:null});
assert.deepEqual(promo,{code:'BURGER10',percent:10,active:true,minSubtotal:0,expiresOn:null});
for(const invalid of [
  {code:'BAD',percent:10,active:true,minSubtotal:0},
  {code:'BURGER10',percent:70,active:true,minSubtotal:0},
  {code:'BURGER10',percent:10,active:true,minSubtotal:-10},
  {code:'BURGER10',percent:10,active:false,minSubtotal:0,expiresOn:'2026-02-30'},
  {code:'BURGER10',percent:10,active:'true',minSubtotal:0}
])assert.throws(()=>validatePromo(invalid));
assert.equal(resolvePromo([promo],'burger10',3000,now).percent,10);
assert.throws(()=>resolvePromo([],'BURGER10',3000,now));
assert.throws(()=>resolvePromo([{...promo,active:false}],'BURGER10',3000,now));
assert.throws(()=>resolvePromo([{...promo,minSubtotal:50}],'BURGER10',3000,now));
assert.throws(()=>resolvePromo([{...promo,expiresOn:'2026-11-03'}],'BURGER10',3000,now));
assert.equal(resolvePromo([{...promo,expiresOn:'2026-11-04'}],'BURGER10',3000,now).percent,10);
const items=[{id:'b',quantity:2}];
const products=[{id:'b',name:'Burger',price:25}];
const settings={sale:{active:true,percent:20},delivery:{fee:5,freeDeliveryThreshold:100},promoCodes:[promo]};
const regular=quoteOrder(items,products,settings);
const withCode=quoteOrder(items,products,settings,'burger10');
assert.equal(regular.discountAmount,10);
assert.equal(regular.totalPrice,45);
assert.equal(withCode.discountAmount,5,'promo overrides site-wide sale (no stacking)');
assert.equal(withCode.totalPrice,50);
assert.equal(withCode.promoCode,'BURGER10');
assert.notEqual(withCode.quoteId,regular.quoteId);
assert.throws(()=>quoteOrder(items,products,settings,'wrong-code'),e=>e.status===409);
console.log('Promo code pricing tests passed: validate, expiration, threshold, quote binding, no stacking.');
