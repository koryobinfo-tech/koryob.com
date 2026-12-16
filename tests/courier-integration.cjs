const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const express=require('express');
const {DatabaseSync}=require('node:sqlite');
const {createCourierSystem,initializeCourierSchema}=require('../courier-system');
const {initializeCustomerOrderQr}=require('../customer-order-qr');
const a='c3874bd6-d0c5-4fb5-a6af-08c47188cd13';
const b='a891dc9d-3dd6-40db-8978-f1d61a5674a9';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
async function test(){
  const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
  db.exec('CREATE TABLE orders(id TEXT PRIMARY KEY,status TEXT NOT NULL,customer_id TEXT NOT NULL,received INTEGER NOT NULL DEFAULT 0)');
  for(const id of [a,b])db.prepare('INSERT INTO orders(id,status,received,customer_id) VALUES(?,?,?,?)').run(id,'Қабул шуд',0,'owner-A');
  await initializeCourierSchema(db,null);
  await initializeCustomerOrderQr(db,null);
  const orders=[a,b].map((id,i)=>({id,customerId:'owner-A',orderNumber:2010+i,status:'Қабул шуд',received:false,items:[],
    totalPrice:40,customer:{name:'Test customer',phone:'+992900000000',address:'Dushanbe'}}));
  const saveOrders=async()=>{for(const o of orders)db.prepare('UPDATE orders SET status=?,received=? WHERE id=?')
    .run(o.status,o.received?1:0,o.id)};
  const customerAToken='a'.repeat(64),customerBToken='b'.repeat(64);
  const customerLocation=new Map([[a,{latitude:38.58,longitude:68.78,accuracy:15}]]);
  const gpsDeleted=[];
  const app=express();app.use(express.json());
  const admin=(req,res,next)=>req.get('x-admin')==='yes'?next():res.status(401).json({message:'Admin only'});
  createCourierSystem({db,pool:()=>null,orders,saveOrders,requireAdmin:admin,
    customerDeliveryPoint:async id=>customerLocation.get(id),
    clearCustomerLocation:async id=>{gpsDeleted.push(id);customerLocation.delete(id);},
    mobileAuth:{findByToken:async token=>token===customerAToken?{id:'owner-A'}:
      token===customerBToken?{id:'owner-B'}:null},
    hashPassword:p=>'test-hash:'+p,
    passwordMatches:(p,h)=>h==='test-hash:'+p}).registerRoutes(app);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const request=async(path,{admin=false,token=null,method='GET',data}={})=>{
    const res=await fetch(origin+path,{method,headers:{
      Accept:'application/json',...(data?{'Content-Type':'application/json'}:{}),
      ...(admin?{'x-admin':'yes'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
      ...(data?{body:JSON.stringify(data)}:{})});
    const body=await res.json().catch(()=>({}));
    return {status:res.status,body};
  };
  try{
    const courierGpsApi='/api/mobile/orders/'+a+'/courier-location';
    assert.equal((await request(courierGpsApi)).status,401,
      'Anonymous user must not access courier position');
    assert.equal((await request(courierGpsApi,{token:customerBToken})).status,404,
      'Customer cannot access GPS of another customer order');
    assert.equal((await request(courierGpsApi,{token:customerAToken})).body.tracking,'waiting');
    assert.equal((await request('/api/admin/couriers')).status,401);
    const created=await request('/api/admin/couriers',{admin:true,method:'POST',
      data:{name:'Доставчик Test',phone:'+992933456789',password:'strongpassword123'}});
    assert.equal(created.status,201,JSON.stringify(created.body));
    const courierId=created.body.courier.id;
    assert.equal(created.body.courier.ready,true);
    const login=await request('/api/courier/auth/login',{method:'POST',
      data:{phone:'+992933456789',password:'strongpassword123'}});
    assert.equal(login.status,200,JSON.stringify(login.body));
    const token=login.body.token;
    const other=await request('/api/admin/couriers',{admin:true,method:'POST',
      data:{name:'Second Test Courier',phone:'+992933456780',password:'SecondTestCourierPassword2026!'}});
    assert.equal(other.status,201);
    const otherLogin=await request('/api/courier/auth/login',{method:'POST',
      data:{phone:'+992933456780',password:'SecondTestCourierPassword2026!'}});
    assert.equal(otherLogin.status,200);
    const otherToken=otherLogin.body.token;
    assert.equal((await request('/api/courier/me',{token})).body.courier.ready,true);
    assert.equal((await request('/api/courier/orders')).status,401);
    assert.equal((await request('/api/admin/courier-assignments',{admin:false,method:'POST',
      data:{orderId:a,courierId}})).status,401);
    assert.equal((await request('/api/admin/courier-assignments',{admin:true,method:'POST',
      data:{orderId:a,courierId}})).status,409,
      'Kitchen must declare food ready before dispatch');
    orders[0].status='Омода барои гирифтан';
    orders[1].status='Омода барои гирифтан';
    await saveOrders();
    const link=await request('/api/admin/courier-assignments',{admin:true,method:'POST',
      data:{orderId:a,courierId}});
    assert.equal(link.status,200,JSON.stringify(link.body));
    assert.equal((await request('/api/admin/couriers',{admin:true})).body.couriers.find(c=>c.id===courierId).busy,true);
    const duplicate=await request('/api/admin/courier-assignments',{admin:true,method:'POST',
      data:{orderId:b,courierId}});
    assert.equal(duplicate.status,409,'Must reject assigning courier two active jobs');
    assert.equal((await request('/api/courier/orders',{token})).body.orders.length,1);
    const activePage=await request('/api/courier/orders?recent=1',{token});
    assert.equal(activePage.body.orders[0].id,a);
    assert.equal(activePage.body.historyTotal,0);
    assert.equal((await request('/api/courier/orders',{token:otherToken})).body.orders.length,0);
    assert.equal((await request('/api/courier/orders/'+b,{token})).status,404);
    assert.equal((await request('/api/courier/orders/'+a,{token:otherToken})).status,404);
    assert.equal((await request('/api/courier/orders/'+a+'/accept',
      {token:otherToken,method:'POST'})).status,404);
    assert.equal((await request('/api/courier/orders/'+a+'/pickup',
      {token:otherToken,method:'POST'})).status,404);
    assert.equal((await request('/api/courier/orders/'+a+'/location',
      {token:otherToken,method:'POST',data:{latitude:38.55,longitude:68.76,accuracy:12}})).status,404);
    assert.equal((await request('/api/courier/orders/'+a+'/verify-qr',
      {token:otherToken,method:'POST',data:{backupCode:'000000'}})).status,404);
    assert.equal((await request('/api/courier/orders/'+a+'/delivered',
      {token:otherToken,method:'POST',data:{backupCode:'000000'}})).status,404);
    assert.equal((await request('/api/courier/orders/'+a+'/location',
      {token:otherToken,method:'DELETE'})).status,404);
    const beforeAccept=(await request('/api/courier/orders/'+a,{token})).body.order;
    assert.equal(beforeAccept.customerLocation,undefined,'GPS hidden before courier accepts');
    assert.equal((await request('/api/courier/orders/'+a+'/accept',{token,method:'POST'})).status,200);
    assert.equal((await request('/api/courier/orders/'+a+'/pickup',{token,method:'POST'})).status,200);
    assert.equal(orders[0].status,'Дар роҳ');
    assert.equal((await request(courierGpsApi,{token:customerAToken})).body.tracking,'offline',
      'Courier has not transmitted a GPS point');
    const sent=await request('/api/courier/orders/'+a+'/location',{token,method:'POST',
      data:{latitude:38.58,longitude:68.77,accuracy:9}});
    assert.equal(sent.status,200,JSON.stringify(sent.body));
    const live=await request(courierGpsApi,{token:customerAToken});
    assert.equal(live.status,200);
    assert.equal(live.body.tracking,'live');
    assert.equal(live.body.location.latitude,38.58);
    assert.ok(live.body.courier.name);
    assert.equal(live.body.location.courierId,undefined,'Do not expose courier account IDs');
    assert.equal((await request(courierGpsApi,{token:customerBToken})).status,404);
    const upload='/api/courier/orders/'+a+'/location';
    const capturedAt=Date.now();
    assert.equal((await request(upload,{token,method:'POST',
      data:{latitude:38.59,longitude:68.77,accuracy:9,capturedAt:capturedAt-120000}})).status,422);
    const latest=await request(upload,{token,method:'POST',
      data:{latitude:38.59,longitude:68.77,accuracy:9,capturedAt:capturedAt+100}});
    assert.equal(latest.body.accepted,true);
    const late=await request(upload,{token,method:'POST',
      data:{latitude:38.57,longitude:68.77,accuracy:9,capturedAt:capturedAt-1000}});
    assert.equal(late.body.accepted,false);
    assert.equal((await request(courierGpsApi,{token:customerAToken})).body.location.latitude,38.59);
    db.prepare('UPDATE burger_courier_locations SET updated_at=? WHERE order_id=?')
      .run(new Date(Date.now()-180000).toISOString(),a);
    assert.equal((await request(courierGpsApi,{token:customerAToken})).body.tracking,'offline',
      'Stale GPS must never be claimed as live');
    await request('/api/courier/orders/'+a+'/location',{token,method:'POST',
      data:{latitude:38.581,longitude:68.771,accuracy:8}});
    const inTransit=(await request('/api/courier/orders/'+a,{token})).body.order;
    assert.equal(inTransit.customerLocation?.latitude,38.58,'GPS visible to assigned in-transit courier');
    assert.equal((await request('/api/courier/orders/'+a+'/verify-qr',{token,method:'POST',data:{backupCode:'000000'}})).status,409);
    const raw=crypto.randomBytes(32).toString('hex'),backup='674992';
    const qr='burger-delivery:v1:'+a+':'+raw;
    db.prepare('INSERT INTO customer_order_qr(order_id,token_hash,backup_hash,expires_at,updated_at) VALUES(?,?,?,?,?)')
      .run(a,sha(raw),sha(a+':'+backup),new Date(Date.now()+900000).toISOString(),new Date().toISOString());
    assert.equal((await request('/api/courier/orders/'+a+'/verify-qr',{token,method:'POST',data:{qrPayload:'burger-delivery:v1:'+b+':'+raw}})).status,403);
    assert.equal((await request('/api/courier/orders/'+a+'/verify-qr',{token,method:'POST',data:{backupCode:'000000'}})).status,403);
    const accepted=await request('/api/courier/orders/'+a+'/verify-qr',{token,method:'POST',data:{qrPayload:qr}});
    assert.equal(accepted.status,200,JSON.stringify(accepted.body));
    assert.equal(accepted.body.match,true);
    assert.equal((await request('/api/courier/orders/'+a+'/delivered',{token,method:'POST',data:{backupCode:'000000'}})).status,403);
    assert.equal(orders[0].status,'Дар роҳ');
    const final=await request('/api/courier/orders/'+a+'/delivered',{token,method:'POST',data:{backupCode:backup}});
    assert.equal(final.status,200,JSON.stringify(final.body));
    assert.equal(final.body.status,'Расонида шуд');
    assert.deepEqual(gpsDeleted,[a],'Delivered order clears customer GPS');
    const ended=await request(courierGpsApi,{token:customerAToken});
    assert.equal(ended.body.tracking,'ended');
    assert.equal(ended.body.location,null,'No courier location after delivery');
    const afterDelivery=(await request('/api/courier/orders/'+a,{token})).body.order;
    assert.equal(afterDelivery.customer.phone,'','Delivered history hides phone');
    assert.equal(afterDelivery.customer.address,'','Delivered history hides address');
    assert.equal(afterDelivery.customerNote,'','Delivered history hides instructions');
    assert.equal(afterDelivery.customerLocation,undefined,'Delivered history hides GPS');
    const recent=await request('/api/courier/orders?recent=1',{token});
    assert.equal(recent.body.historyTotal,1);
    assert.equal(recent.body.orders[0].id,a);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM customer_order_qr WHERE consumed_at IS NOT NULL').get().n,1);
    assert.equal((await request('/api/courier/me',{token})).body.courier.ready,false);
    assert.equal((await request('/api/admin/couriers',{admin:true})).body.couriers.find(c=>c.id===courierId).busy,true);
    assert.equal((await request('/api/courier/orders/'+a+'/verify-qr',{token,method:'POST',data:{qrPayload:qr}})).status,409);
    assert.equal((await request('/api/courier/availability',{token,method:'POST',data:{ready:true}})).status,200);
    assert.equal((await request('/api/admin/couriers',{admin:true})).body.couriers.find(c=>c.id===courierId).busy,false);
    assert.equal((await request('/api/courier/availability',{token,method:'POST',
      data:{ready:false}})).status,200);
    assert.equal((await request('/api/admin/couriers',{admin:true})).body.couriers.find(c=>c.id===courierId).busy,true);
    assert.equal((await request('/api/admin/courier-assignments',{admin:true,method:'POST',
      data:{orderId:b,courierId}})).status,409,'Manually busy courier cannot be dispatched');
    assert.equal((await request('/api/courier/availability',{token,method:'POST',
      data:{ready:true}})).status,200);
    assert.equal((await request('/api/admin/courier-assignments',{admin:true,method:'POST',
      data:{orderId:b,courierId}})).status,200);
    assert.equal((await request('/api/courier/availability',{token,method:'POST',data:{ready:true}})).status,409);
    assert.equal((await request('/api/courier/auth/logout',{token,method:'POST'})).status,200);
    assert.equal((await request('/api/courier/me',{token})).status,401);
    console.log('Courier integration: admin-only creation, login, ownership, atomic busy assignment, pickup, QR verification, backup, one-time completion, free/busy and logout passed.');
  }finally{
    await new Promise(resolve=>server.close(resolve));db.close();
  }
}
test().catch(error=>{console.error(error);process.exitCode=1});
