const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const { migrateSqliteSchema } = require('../database-schema');
const { registerGuestRoutes, initializeGuestSchema } = require('../guest-orders');
const { createMobileAuth, initializeMobileAuthSchema } = require('../mobile-auth');
const { createMobileDelivery, initializeMobileDeliverySchema } = require('../mobile-delivery');

async function main() {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE orders(id TEXT PRIMARY KEY, items TEXT NOT NULL, total_price REAL NOT NULL, time TEXT NOT NULL, customer TEXT, customer_id TEXT, payment_method TEXT, payment_status TEXT, status TEXT, received INTEGER DEFAULT 0, review TEXT, created_at TEXT DEFAULT (datetime('now')))");
  migrateSqliteSchema(db);
  await initializeMobileAuthSchema(db, null);
  await initializeGuestSchema(db, null);
  await initializeMobileDeliverySchema(db, null);
  const customers = [];
  const orders = [];
  const hashPassword = p => {
    const salt = crypto.randomBytes(16).toString('hex');
    return "scrypt:" + salt + ":" + crypto.scryptSync(p, salt, 64).toString('hex');
  };
  const passwordMatches = (p,h) => {
    if (!h?.startsWith('scrypt:')) return false;
    const [,salt,stored] = h.split(':');
    return crypto.timingSafeEqual(crypto.scryptSync(p,salt,64), Buffer.from(stored,'hex'));
  };
  const mobileAuth = createMobileAuth({
    db, pool: () => null, customers, orders,
    hashPassword, passwordMatches, saveCustomers: async () => {}
  });
  const mobileDelivery=createMobileDelivery({db,pool:()=>null,customers,orders,mobileAuth,saveOrders:async()=>{}});
  const app = express();
  app.use(express.json());
  registerGuestRoutes(app,{
    db, pool: () => null, products: () => [{id:"burger1",name:"Test",price:15}],
    settings: () => ({sale:{active:false}, delivery:{fee:0}}),orders,mobileAuth
  });
  mobileAuth.registerRoutes(app);
  mobileDelivery.registerRoutes(app);
  const server = app.listen(0,'127.0.0.1');
  await new Promise(resolve => server.once('listening',resolve));
  const url = "http://127.0.0.1:" + server.address().port;
  async function send(route,body,headers={},method=body?'POST':'GET'){
    const response = await fetch(url+route,{
      method,
      headers: {'Content-Type':'application/json',...headers},
      ...(body ? {body:JSON.stringify(body)}:{})
    });
    return {status:response.status,data:await response.json()};
  }
  try {
    const bad = await send('/api/mobile/auth/register',{name:"A",phone:"+992901234567",address:"Dushanbe",password:"123"});
    assert.equal(bad.status,400);
    const reg = await send('/api/mobile/auth/register',{
      name:"Test Customer",phone:"+992901234567",address:"Dushanbe, Rudaki street",
      password:"Strong-Test-Pass-123"
    });
    assert.equal(reg.status,201,JSON.stringify(reg.data));
    assert.equal(reg.data.customer.name,'Test Customer');
    assert.equal(reg.data.customer.password,undefined);
    const token = reg.data.token;
    assert.equal(token.length,64);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mobile_customer_sessions WHERE token_hash = ?').get(crypto.createHash('sha256').update(token).digest('hex')).n,1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mobile_customer_sessions WHERE token_hash = ?').get(token).n,0);
    assert.equal((await send('/api/mobile/auth/register',{
      name:"Test",phone:"+992901234567",address:"Dushanbe",password:"Strong-Test-Pass-123"
    })).status,409);
    assert.equal((await send('/api/mobile/auth/login',{phone:"+992901234567",password:"incorrect"})).status,401);
    const login=await send('/api/mobile/auth/login',{phone:"+992901234567",password:"Strong-Test-Pass-123"});
    assert.equal(login.status,200);
    assert.notEqual(login.data.token,token);
    assert.equal((await send('/api/mobile/auth/me',undefined,{Authorization:'Bearer '+token})).status,200);
    assert.equal((await send('/api/mobile/auth/me',undefined,{Authorization:'Bearer bad'})).status,401);

    const edit=await send('/api/mobile/auth/profile',{
      name:'Edited Customer',phone:'+992901234567',address:'Dushanbe, New Street 25'
    },{Authorization:'Bearer '+token},'PATCH');
    assert.equal(edit.status,200,JSON.stringify(edit.data));
    assert.equal(edit.data.customer.address,'Dushanbe, New Street 25');
    assert.equal((await send('/api/mobile/auth/me',undefined,{Authorization:'Bearer '+token})).data.customer.name,'Edited Customer');

    const items=[{id:"burger1",quantity:2}];
    const quote=await send('/api/guest/quote',{items});
    assert.equal(quote.status,200);
    const req = {items,quoteId:quote.data.quote.quoteId,
      customer:{name:"Fake Name",phone:"+992990001111",address:"Dushanbe, Demo street"},
      paymentMethod:'cash',comment:''};
    const orderToken=crypto.randomBytes(32).toString('hex');
    const idempotency=crypto.randomBytes(32).toString('hex');
    const headers={'Idempotency-Key':idempotency,'X-Order-Token':orderToken,'X-Customer-Token':token};
    const created=await send('/api/guest/orders',req,headers);
    assert.equal(created.status,201,JSON.stringify(created.data));
    const row=db.prepare('SELECT customer_id,customer FROM orders WHERE id=?').get(created.data.order.id);
    assert.equal(row.customer_id,reg.data.customer.id);
    assert.equal(JSON.parse(row.customer).name,'Edited Customer');
    const again=await send('/api/guest/orders',req,headers);
    assert.equal(again.status,200);
    assert.equal(again.data.replayed,true);
    const list=await send('/api/mobile/orders',undefined,{Authorization:'Bearer '+token});
    assert.equal(list.status,200);
    assert.equal(list.data.orders[0].id,created.data.order.id);
    const page=await send('/api/mobile/orders?limit=1&offset=0',undefined,{Authorization:'Bearer '+token});
    assert.equal(page.status,200);
    assert.equal(page.data.orders[0].id,created.data.order.id);
    assert.equal(page.data.nextOffset,null);

    assert.equal((await send('/api/guest/orders',req,{
      'Idempotency-Key':crypto.randomBytes(32).toString('hex'),
      'X-Order-Token':crypto.randomBytes(32).toString('hex'),
      'X-Customer-Token':'bad'
    })).status,401);

    const orderId=created.data.order.id;
    const h={Authorization:'Bearer '+token};
    const gps={latitude:38.553,longitude:68.78,accuracy:13};
    const noAuth=await send('/api/mobile/orders/'+orderId+'/location',gps);
    assert.equal(noAuth.status,401);
    assert.equal((await send('/api/mobile/orders/'+orderId+'/location',
      {latitude:999,longitude:68.78,accuracy:13},h)).status,400);
    assert.equal((await send('/api/mobile/orders/'+orderId+'/location',gps,h)).status,200);
    const pins=await mobileDelivery.adminLocationMap();
    assert.equal(pins.get(orderId).latitude,gps.latitude);
    assert.equal((await send('/api/mobile/orders/'+orderId+'/received',{},h,'PATCH')).status,409);
    orders.find(o=>o.id===orderId).status='Расонида шуд';
    const confirmed=await send('/api/mobile/orders/'+orderId+'/received',{},h,'PATCH');
    assert.equal(confirmed.status,200,JSON.stringify(confirmed.data));
    assert.equal(confirmed.data.order.received,true);
    assert.equal((await mobileDelivery.adminLocationMap()).has(orderId),false);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mobile_order_locations WHERE order_id=?').get(orderId).n,0);
    assert.equal((await send('/api/mobile/orders/'+orderId+'/location',gps,h)).status,409);
    assert.equal((await send('/api/mobile/orders/'+orderId+'/review',{
      rating:6,recommended:true,comment:'Nice delivery'
    },h)).status,400);
    const review=await send('/api/mobile/orders/'+orderId+'/review',{
      rating:5,recommended:true,comment:'Excellent food and delivery'
    },h);
    assert.equal(review.status,201,JSON.stringify(review.data));
    assert.equal(review.data.review.recommended,true);
    assert.equal((await send('/api/mobile/orders/'+orderId+'/review',{
      rating:3,recommended:false,comment:'retry'
    },h)).status,409);
    const history=await send('/api/mobile/orders',undefined,h);
    assert.equal(history.data.orders[0].received,true);
    assert.equal(history.data.orders[0].review.rating,5);

    assert.equal((await send('/api/mobile/auth/logout',{}, {Authorization:'Bearer '+token})).status,200);
    assert.equal((await send('/api/mobile/auth/me',undefined,{Authorization:'Bearer '+token})).status,401);
    assert.equal((await send('/api/mobile/auth/me',undefined,{Authorization:'Bearer '+login.data.token})).status,200);
    console.log('Mobile lifecycle passed: auth, persisted profile, delivery pin, receipt, GPS deletion, five-star recommendation, history and logout.');
  } finally {
    await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
    db.close();
  }
}
main().catch(err=>{console.error(err);process.exitCode=1});
