// Protect the admin analytics dashboard from mock values and regressions.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const core=require('../admin-analytics-core.js');
const root=path.resolve(__dirname,'..');
const iso='2026-11-04T05:00:00.000Z';
assert.equal(core.dateLabel(iso),'2026-11-04');
assert.equal(core.dateDaysAgo('2026-11-04',1),'2026-11-03');
const orders=[
  {id:'1',orderNumber:101,createdAt:'2026-11-04T03:00:00Z',
   status:'Нав',totalPrice:40,customer:{name:'One'},items:[{id:'p1',name:'Burger',quantity:2,price:20}]},
  {id:'2',orderNumber:102,createdAt:'2026-11-04T04:00:00Z',
   status:'Расонида шуд',paymentStatus:'PAID',totalPrice:70,customer:{name:'Two'},
   items:[{id:'p1',name:'Burger',quantity:1,price:30},{id:'p2',name:'Juice',quantity:2,price:20}]},
  {id:'3',orderNumber:103,createdAt:'2026-11-03T10:00:00Z',
   status:'Бекор шуд',totalPrice:120,items:[{id:'p1',name:'Burger',quantity:4}]},
  {id:'4',orderNumber:104,createdAt:'2026-10-01T10:00:00Z',
   status:'Расонида шуд',totalPrice:900,items:[]}
];
const sample={orders,customers:[{id:1},{id:2}],products:[{id:'p1'},{id:'p2'}],
  reviews:[{rating:5,comment:'Great'},{rating:3,comment:'Okay'}],
  now:new Date(iso),days:7};
const result=core.computeDashboard(sample);
assert.equal(result.metrics.todayOrders,2);
assert.equal(result.metrics.allOrders,4);
assert.equal(result.metrics.periodOrders,3);
assert.equal(result.metrics.activeOrders,1);
assert.equal(result.metrics.totalCustomers,2);
assert.equal(result.metrics.totalProducts,2);
assert.equal(result.metrics.deliveredValue,70);
assert.equal(result.metrics.paidValue,70);
assert.equal(result.metrics.avgRating,4);
assert.equal(result.daily.length,7);
assert.equal(result.daily.reduce((n,item)=>n+item.orders,0),3);
assert.deepEqual(result.topProducts.map(p=>p.name),['Burger','Juice']);
assert.deepEqual(result.topProducts.map(p=>p.quantity),[3,2]);
const wider=core.computeDashboard({...sample,days:30});
assert.equal(wider.daily.length,30);
assert.equal(wider.metrics.deliveredValue,70); // older 900 is out of range
const empty=core.computeDashboard({now:new Date(iso)});
assert.equal(empty.metrics.todayOrders,0);
assert.equal(empty.metrics.deliveredValue,0);
assert.equal(empty.daily.length,7);
assert.equal(empty.metrics.avgRating,0);
const html=fs.readFileSync(path.join(root,'admin.html'),'utf8');
const css=fs.readFileSync(path.join(root,'admin-premium.css'),'utf8');
const dashboard=fs.readFileSync(path.join(root,'admin-dashboard.js'),'utf8');
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
for(const file of ['admin-premium.css','admin-analytics-core.js','admin-dashboard.js']){
  assert.ok(server.includes("['/"+file+"', '"+file+"']"),
    'New admin static file must be in server route allowlist: '+file);
}

for(const required of [
 'id="dashboard-section"','id="dashboard-kpis"','id="dashboard-orders-chart"',
 'id="dashboard-sales-chart"','id="dashboard-statuses"','id="dashboard-recent-orders"',
 'id="admin-order-search"','id="admin-order-status"','id="admin-navigation"',
 '/admin-premium.css','/admin-dashboard.js','/admin-analytics-core.js',
 'id="payments-section"','id="advertisements-section"','id="admin-login"'
]) assert.ok(html.includes(required),'Missing admin UI anchor: '+required);
assert.ok(html.includes('window.BurgerAdminAnalytics?.start?.()'));
assert.ok(html.includes('window.BurgerAdminAnalytics?.stop?.()'));
assert.ok(!html.includes('admin-nav-button active"><i class="fa-solid fa-receipt"'),
 'Orders must not be active initially when dashboard is visible');
assert.ok(css.includes('@media(max-width:580px)')&&css.includes('.admin-shell>.dashboard-section:not(.hidden)'));
assert.ok(dashboard.includes("getJSON('/api/orders')")&&dashboard.includes("getJSON('/api/admin/reviews')"));
new vm.Script(dashboard,{filename:'admin-dashboard.js'});
assert.match(dashboard,/refreshGeneration/,'Dashboard must track session lifecycle');
assert.match(dashboard,/generation!==refreshGeneration/,'Stale analytics responses must be ignored');
assert.match(dashboard,/\$\(id\)\?\.replaceChildren\(\)/,
  'Dashboard metrics must be cleared at logout');
const inlineScripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(inlineScripts.length,1,'Exactly one existing inline admin controller is expected');
new vm.Script(inlineScripts[0][1],{filename:'admin.html:inline-controller.js'});
const bgUI=fs.readFileSync(path.join(root,'admin-background-ui.js'),'utf8');
const glass=fs.readFileSync(path.join(root,'admin-glass.css'),'utf8');
const bgServer=fs.readFileSync(path.join(root,'admin-background.js'),'utf8');
new vm.Script(bgUI,{filename:'admin-background-ui.js'});
new vm.Script(bgServer,{filename:'admin-background.js'});
for(const name of ['admin-background-ui.js','admin-glass.css']){
  assert.ok(server.includes("['/"+name+"', '"+name+"']"),'Background asset not served: '+name);
}
for(const id of ['admin-background-layer','admin-background-shade','admin-background-form',
  'admin-bg-input','admin-bg-overlay','admin-bg-submit','admin-bg-opacity-save','admin-bg-clear']){
  assert.ok(html.includes('id="'+id+'"'),'Background control missing: '+id);
}
assert.ok(html.includes('window.BurgerAdminBackground?.start?.()'));
assert.ok(html.includes('window.BurgerAdminBackground?.stop?.()'));
assert.ok(html.includes('data-panel="background-section"'));
assert.ok(glass.includes('backdrop-filter:blur')&&glass.includes('#admin-background-layer'));
assert.ok(bgServer.includes("'/api/admin/background/media'")&&bgServer.includes('requireAdmin'));
for(const id of ['admin-bg-blur','admin-bg-blur-text','admin-bg-fit']){
  assert.ok(html.includes('id="'+id+'"'),'Background sharpness setting missing: '+id);
}
assert.ok(glass.includes('--admin-overlay:0')&&glass.includes('--admin-blur:0px'),
  'Background should start with original colors and sharpness');
assert.ok(glass.includes('filter:blur(var(--admin-blur,0px))'));
assert.ok(glass.includes('object-fit:var(--admin-fit,cover)'));
assert.ok(!glass.includes('backdrop-filter:blur(23px)')&&!glass.includes('backdrop-filter:blur(25px)'),
  'Glass surfaces must not force blur behind the image/video');
assert.ok(bgUI.includes('applyBlur')&&bgUI.includes('applyFit'));

console.log('Admin analytics passed: timezone, real order totals, revenue semantics, review metrics, charts, UI anchors and inline syntax.');
