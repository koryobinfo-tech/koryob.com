const assert = require('node:assert/strict');
const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const { createMobileDelivery, initializeMobileDeliverySchema } = require('../mobile-delivery');

const makeId = n => 'fc9ed02b-b79f-4894-b987-' + String(n).padStart(12, '0');
async function run() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE orders (id TEXT PRIMARY KEY,status TEXT,customer_id TEXT,received INTEGER DEFAULT 0,cancel_time TEXT,cancellation_reason TEXT);');
  await initializeMobileDeliverySchema(db, null);
  const makeOrder = (n, status='Нав', options={}) => ({
    id:makeId(n), customerId:options.owner || 'A', orderNumber:1000+n,
    status, paymentMethod:options.paymentMethod||'cash',
    paymentStatus:options.paymentStatus||'Нақдӣ ҳангоми расонидан',
    received:false, totalPrice:25
  });
  const orders = [
    makeOrder(1), makeOrder(2,'Қабул шуд'), makeOrder(3,'Дар тайёркунӣ'),
    makeOrder(4,'Нав',{owner:'B'}), makeOrder(5,'Нав',{paymentMethod:'card'}),
    makeOrder(6,'Нав',{paymentStatus:'PAID'}), makeOrder(7)
  ];
  for (const o of orders) db.prepare('INSERT INTO orders(id,status,customer_id) VALUES(?,?,?)').run(o.id,o.status,o.customerId);
  db.prepare('INSERT INTO mobile_order_locations(order_id,customer_id,latitude,longitude,accuracy,updated_at) VALUES(?,?,?,?,?,?)')
    .run(orders[0].id,'A',38.58,68.78,15,new Date().toISOString());
  let failSave=false;
  const saveOrders=async()=>{
    if(failSave)throw Error('Synthetic database failure');
    const stmt=db.prepare('UPDATE orders SET status=?,cancel_time=?,cancellation_reason=? WHERE id=?');
    for(const o of orders) stmt.run(o.status,o.cancelTime||null,o.cancellationReason||null,o.id);
  };
  const app=express();
  app.use(express.json());
  const delivery=createMobileDelivery({
    db,pool:()=>null,orders,saveOrders,
    mobileAuth:{findByToken:async t=>t==='customer-A'?{id:'A',name:'A',address:'home'}:
      t==='customer-B'?{id:'B',name:'B',address:'home'}:null}
  });
  delivery.registerRoutes(app);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  async function cancel(n,reason='Дигар намехоҳам',token='customer-A'){
    const response=await fetch(base+'/api/mobile/orders/'+makeId(n)+'/cancel',{
      method:'POST',headers:{'Content-Type':'application/json',
        'Authorization':'Bearer '+token},body:JSON.stringify({reason})
    });
    return {status:response.status,body:await response.json()};
  }
  try {
    assert.equal((await cancel(1,undefined,'')).status,401,'anonymous blocked');
    assert.equal((await cancel(4)).status,404,'customer cannot cancel others order');
    assert.equal((await cancel(1,'arbitrary untrusted reason')).status,400,'reasons whitelisted');
    assert.equal((await cancel(3)).status,409,'preparation status is not cancellable');
    assert.equal((await cancel(5)).status,409,'non-cash orders require admin review');
    assert.equal((await cancel(6)).status,409,'paid orders require admin review');
    failSave=true;
    assert.equal((await cancel(7)).status,503,'database failure returned');
    assert.equal(orders[6].status,'Нав','failure rolls back in-memory state');
    failSave=false;
    const first=await cancel(1,'Хато фармоиш додам');
    assert.equal(first.status,200,'new order cancellable');
    assert.equal(first.body.order.status,'Бекор шуд');
    assert.match(first.body.order.cancellationReason,/Хато фармоиш додам/);
    assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(makeId(1)).status,'Бекор шуд');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mobile_order_locations').get().n,0,
      'customer location deleted after cancellation');
    const again=await cancel(1);
    assert.equal(again.status,200,'repeat request idempotent');
    assert.equal(again.body.alreadyCancelled,true);
    assert.equal((await cancel(2,'Дигар намехоҳам')).status,200,'accepted but not preparing order cancellable');
    const owned=await fetch(base+'/api/mobile/orders/'+makeId(1),{
      headers:{Authorization:'Bearer customer-A'}
    });
    assert.equal(owned.status,200);
    const detail=(await owned.json()).order;
    assert.equal(detail.status,'Бекор шуд');
    assert.match(detail.cancellationReason,/Хато фармоиш додам/);
    assert.ok(detail.cancelTime);
    const deliveryUrl=base+'/api/mobile/orders/'+makeId(7);
    const headers={'Content-Type':'application/json',Authorization:'Bearer customer-A'};
    const pin={latitude:38.58,longitude:68.78,accuracy:10,kind:'delivery'};
    assert.equal((await fetch(deliveryUrl+'/location',{
      method:'POST',headers,body:JSON.stringify(pin)
    })).status,200);
    db.prepare('UPDATE mobile_order_locations SET updated_at=? WHERE order_id=?')
      .run(new Date(Date.now()-600000).toISOString(),makeId(7));
    assert.equal((await delivery.deliveryPoint(makeId(7),'A')).latitude,pin.latitude);
    assert.equal(await delivery.deliveryPoint(makeId(7),'B'),null);
    assert.equal((await (await fetch(deliveryUrl,{headers})).json()).deliveryPoint.latitude,pin.latitude);
    await fetch(deliveryUrl+'/location',{method:'POST',headers,
      body:JSON.stringify({latitude:38.59,longitude:68.78,accuracy:10})});
    assert.equal((await delivery.deliveryPoint(makeId(7),'A')).latitude,pin.latitude,
      'Old APK heartbeat must not replace the explicit delivery point');
    assert.equal((await fetch(deliveryUrl+'/location',{method:'DELETE',headers})).status,200);
    assert.equal(await delivery.deliveryPoint(makeId(7),'A'),null);
    // A customer must not resume GPS tracking after delivery, even if they
    // have not yet tapped the "received" button.
    orders[6].status='Расонида шуд';
    await saveOrders();
    const location=await fetch(base+'/api/mobile/orders/'+makeId(7)+'/location',{
      method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer customer-A'},
      body:JSON.stringify({latitude:38.58,longitude:68.78,accuracy:10})
    });
    assert.equal(location.status,409,'GPS updates denied after delivery');
    db.prepare('INSERT INTO mobile_order_locations(order_id,customer_id,latitude,longitude,accuracy,updated_at) VALUES(?,?,?,?,?,?)')
      .run(makeId(7),'A',38.58,68.78,10,new Date().toISOString());
    const visible=await delivery.adminLocationMap();
    assert.equal(visible.has(makeId(7)),false,'Already-delivered order GPS is not exposed');
    console.log('Customer cancellation and GPS access controls passed.');
  } finally {
    await new Promise(resolve=>server.close(resolve));
    db.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
