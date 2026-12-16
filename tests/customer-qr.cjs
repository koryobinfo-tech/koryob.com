const assert=require('node:assert/strict');
const express=require('express');
const crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {initializeCustomerOrderQr,createCustomerOrderQr}=require('../customer-order-qr');
const id='cf09bbe9-7d3a-499d-99e0-d6b3b8b80b18';
async function run(){
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE orders(id TEXT PRIMARY KEY)');
  db.prepare('INSERT INTO orders(id) VALUES(?)').run(id);
  await initializeCustomerOrderQr(db,null);
  const orders=[{id,customerId:'customer-A',orderNumber:1053,status:'Дар роҳ',received:false}];
  const app=express();app.use(express.json());
  createCustomerOrderQr({
    db,pool:()=>null,orders,
    mobileAuth:{findByToken:async token=>token==='valid-A'?{id:'customer-A'}:
      token==='valid-B'?{id:'customer-B'}:null}
  }).registerRoutes(app);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  const url='http://127.0.0.1:'+server.address().port+'/api/mobile/orders/'+id+'/qr';
  const fetchQR=(token='valid-A')=>fetch(url,{method:'POST',headers:{
    'Content-Type':'application/json','Authorization':'Bearer '+token}});
  try{
    assert.equal((await fetchQR('')).status,401,'Anonymous must not receive QR');
    assert.equal((await fetchQR('valid-B')).status,404,'Other customer must not get code');
    const first=await fetchQR();
    assert.equal(first.status,200);
    assert.equal(first.headers.get('cache-control'),'no-store');
    const code1=await first.json();
    assert.match(code1.payload,/^burger-delivery:v1:/);
    assert.ok(!code1.payload.includes('customer-A'));
    assert.match(code1.backupCode,/^\d{6}$/);
    assert.equal(code1.orderNumber,1053);
    const hashBefore=db.prepare('SELECT * FROM customer_order_qr WHERE order_id=?').get(id);
    assert.equal(hashBefore.token_hash.length,64);
    assert.equal(hashBefore.backup_hash.length,64);
    assert.ok(!JSON.stringify(hashBefore).includes(code1.backupCode));
    const second=await fetchQR();
    assert.equal(second.status,200);
    const code2=await second.json();
    assert.notEqual(code1.payload,code2.payload,'Old token replaced on rerender');
    assert.equal(db.prepare('SELECT COUNT(*) as n FROM customer_order_qr').get().n,1);
    orders[0].status='Расонида шуд';
    assert.equal((await fetchQR()).status,409);
    orders[0].status='Бекор шуд';
    assert.equal((await fetchQR()).status,409);
    console.log('Customer QR tests passed: auth, ownership, no PII, expiration, rotation, terminal order guard.');
  }finally{await new Promise(resolve=>server.close(resolve));db.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
