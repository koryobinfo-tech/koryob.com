const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { normalizeHours, serviceStatus, productAvailable, localDateParts } = require('../service-policy');
const { quoteOrder } = require('../guest-orders');
const time = (date,h,m) => new Date(date+'T'+h+':'+m+':00+05:00');
const daily = {enabled:true,open:'09:00',close:'22:00',days:[0,1,2,3,4,5,6]};
assert.equal(serviceStatus(undefined).isOpen,true,'safe legacy default');
assert.equal(serviceStatus(daily,time('2026-11-04','12','00')).isOpen,true);
assert.equal(serviceStatus(daily,time('2026-11-04','08','59')).isOpen,false);
assert.equal(serviceStatus(daily,time('2026-11-04','22','00')).isOpen,false);
assert.equal(serviceStatus(daily,time('2026-11-04','09','00')).isOpen,true);
const weekday = localDateParts(time('2026-11-04','21','30')).day;
assert.equal(weekday,3,'Asia/Dushanbe calendar day');
const overnight={enabled:true,open:'20:00',close:'02:00',days:[3]};
assert.equal(serviceStatus(overnight,time('2026-11-04','21','00')).isOpen,true);
assert.equal(serviceStatus(overnight,time('2026-11-05','01','00')).isOpen,true);
assert.equal(serviceStatus(overnight,time('2026-11-05','03','00')).isOpen,false);
const fullDay={enabled:true,open:'00:00',close:'00:00',days:[3]};
assert.equal(serviceStatus(fullDay,time('2026-11-04','16','00')).isOpen,true);
assert.equal(serviceStatus(fullDay,time('2026-11-05','16','00')).isOpen,false);
for (const bad of [
  {enabled:true,open:'99:99',close:'22:00',days:[1]},
  {enabled:true,open:'12:00',close:'22:00',days:[]},
  {enabled:'false',open:'09:00',close:'22:00',days:[1]},
  {enabled:true,open:'09:00',close:'22:00',days:[1,1]}
]) assert.throws(()=>normalizeHours(bad));
assert.equal(productAvailable({},'1'),true);
assert.equal(productAvailable({unavailableProductIds:['1']},'1'),false);
const products=[{id:'p1',name:'Burger',price:25},{id:'p2',name:'Pizza',price:45}];
const items=[{id:'p1',quantity:1}];
const normal={sale:{active:false},delivery:{fee:5,freeDeliveryThreshold:100}};
assert.equal(quoteOrder(items,products,normal).totalPrice,30);
assert.throws(()=>quoteOrder(items,products,{...normal,
  unavailableProductIds:['p1']}),e=>e.status===409);
const today=localDateParts().day;
assert.throws(()=>quoteOrder(items,products,{...normal,
  businessHours:{enabled:true,open:'00:00',close:'00:00',days:[(today+1)%7]}}),
  error=>error.status===409);
const server=fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
assert.match(server,/\/api\/products\/:id\/availability/);
assert.match(server,/\/api\/settings\/business-hours/);
console.log('Phase 3 business-hours and availability checks passed.');
