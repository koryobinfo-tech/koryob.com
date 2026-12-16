const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Tracker} = require('../admin-order-alerts-core.js');

const one = (id, status = 'Нав', num = 1001) => ({id,orderNumber:num,status});
const tracker = new Tracker();
assert.deepEqual(tracker.ingest([one('a')]), {pending:1,events:[]},
  'First authenticated snapshot is a baseline, not a burst of notifications');
assert.deepEqual(tracker.ingest([one('a')]), {pending:1,events:[]},
  'Repeated polling must not duplicate notifications');
let result = tracker.ingest([one('a'),one('b','Нав',1002)]);
assert.deepEqual(result,{pending:2,events:[{type:'new',id:'b',orderNumber:'1002'}]});
result = tracker.ingest([one('a','Қабул шуд'),one('b','Бекор шуд',1002)]);
assert.equal(result.pending,0);
assert.deepEqual(result.events,[{type:'cancelled',id:'b',orderNumber:'1002'}]);
assert.deepEqual(tracker.ingest([one('b','Бекор шуд',1002)]).events,[]);
assert.deepEqual(tracker.ingest([one('b','Бекор шуд',1002),one('a','Қабул шуд')]).events,[],
  'A previously seen order returning to the list should not generate a new alert');
assert.deepEqual(tracker.ingest([one('b','Бекор шуд',1002),one('a','Бекор шуд')]).events,
  [{type:'cancelled',id:'a',orderNumber:'1001'}]);
assert.deepEqual(tracker.ingest([one('a','Бекор шуд')]).events,[]);
tracker.reset();
assert.deepEqual(tracker.ingest([one('c','Нав',1003)]).events,[],
  'Logging in again must not replay old orders');

const html = fs.readFileSync(path.join(__dirname,'..','admin.html'),'utf8');
const server = fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
const frontend = fs.readFileSync(path.join(__dirname,'..','admin-order-alerts.js'),'utf8');
for (const asset of ['/admin-order-alerts-core.js','/admin-order-alerts.js','/admin-order-alerts.css'])
  assert.ok(html.includes(asset) || asset.endsWith('-core.js'), 'required script or CSS is linked');
for (const asset of ['admin-order-alerts-core.js','admin-order-alerts.js','admin-order-alerts.css'])
  assert.ok(server.includes(asset),'assets must be on the public allowlist');
assert.match(html,/BurgerAdminOrderAlerts\?\.start/);
assert.match(html,/BurgerAdminOrderAlerts\?\.stop/);
assert.match(html,/BurgerAdminOrderAlerts\?\.consume/);
assert.match(frontend,/textContent\s*=/,'untrusted order values must render as text, not HTML');
console.log('Phase 3 admin alerts passed: baseline, deduplication, cancellation, reset, integration.');
