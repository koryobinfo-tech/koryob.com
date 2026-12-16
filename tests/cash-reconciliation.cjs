'use strict';
// Cash confirmation is a human attestation. Tests use an isolated in-memory SQLite DB.
const assert=require('node:assert/strict');
const express=require('express');
const {DatabaseSync}=require('node:sqlite');
const {createCashReconciliation,initializeCashReconciliation}=require('../cash-reconciliation');
const ids=[
  '8a5acf0e-965c-4e37-b6d3-00e6517ee001',
  '8a5acf0e-965c-4e37-b6d3-00e6517ee002',
  '8a5acf0e-965c-4e37-b6d3-00e6517ee003',
  '8a5acf0e-965c-4e37-b6d3-00e6517ee004'
];
async function main(){
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE orders(id TEXT PRIMARY KEY);');
  for(const id of ids)db.prepare('INSERT INTO orders(id) VALUES(?)').run(id);
  await initializeCashReconciliation(db,null);
  const orders=[
    {id:ids[0],orderNumber:1001,paymentMethod:'cash',status:'Расонида шуд',received:true,
      totalPrice:66.5,customer:{name:'Customer One'},createdAt:new Date().toISOString()},
    {id:ids[1],orderNumber:1002,paymentMethod:'cash',status:'Расонида шуд',received:false,
      totalPrice:35,customer:{name:'Customer Two'}},
    {id:ids[2],orderNumber:1003,paymentMethod:'cash',status:'Дар роҳ',received:false,
      totalPrice:25,customer:{name:'Customer Three'}},
    {id:ids[3],orderNumber:1004,paymentMethod:'alif',status:'Расонида шуд',received:true,
      totalPrice:12,customer:{name:'Customer Four'}}
  ];
  const app=express();
  app.use(express.json());
  const requireAdmin=(req,res,next)=>{
    if(req.get('x-test-admin')!=='yes')return res.status(401).json({message:'Admin only'});
    req.admin={username:'test-manager'};
    next();
  };
  createCashReconciliation({db,pool:()=>null,orders,requireAdmin}).register(app);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  async function api(path,{admin=true,data,method=data?'POST':'GET'}={}){
    const r=await fetch(origin+path,{method,
      headers:{Accept:'application/json',...(admin?{'x-test-admin':'yes'}:{}),
        ...(data?{'Content-Type':'application/json'}:{})},
      ...(data?{body:JSON.stringify(data)}:{})});
    return {status:r.status,body:await r.json()};
  }
  try{
    const list='/api/admin/cash-reconciliation';
    const confirm=id=>list+'/'+id+'/confirm';
    assert.equal((await api(list,{admin:false})).status,401);
    assert.equal((await api(confirm(ids[0]),{admin:false,data:{confirmed:true}})).status,401);
    let initial=await api(list);
    assert.equal(initial.status,200);
    assert.equal(initial.body.summary.awaiting,2);
    assert.equal(initial.body.summary.awaitingAmount,101.5);
    assert.equal((await api(confirm(ids[1]),{data:{confirmed:true}})).status,409,
      'Cannot confirm before customer receipt');
    assert.equal((await api(confirm(ids[2]),{data:{confirmed:true}})).status,409,
      'Cannot confirm before courier delivery');
    assert.equal((await api(confirm(ids[3]),{data:{confirmed:true}})).status,409,
      'Cannot confirm an online payment as cash');
    assert.equal((await api(confirm(ids[0]),{data:{confirmed:false}})).status,400);
    assert.equal((await api(confirm(ids[0]),{data:{confirmed:true,note:'<script>'}})).status,400);
    assert.equal((await api(confirm('not-an-id'),{data:{confirmed:true}})).status,404);
    const first=await api(confirm(ids[0]),{data:{confirmed:true,note:'Counted in cash drawer'}});
    assert.equal(first.status,200,JSON.stringify(first.body));
    assert.equal(first.body.confirmation.amount,66.5);
    assert.equal(first.body.confirmation.confirmedBy,'test-manager');
    assert.ok(first.body.confirmation.confirmedAt);
    const second=await api(confirm(ids[0]),{data:{confirmed:true}});
    assert.equal(second.status,200,'Repeated confirmation idempotent');
    assert.deepEqual(second.body.confirmation,first.body.confirmation);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cash_reconciliations').get().n,1);
    assert.equal(db.prepare('SELECT confirmed_by FROM cash_reconciliations WHERE order_id=?').get(ids[0]).confirmed_by,
      'test-manager');
    const final=await api(list);
    assert.equal(final.status,200);
    assert.equal(final.body.summary.confirmed,1);
    assert.equal(final.body.summary.awaiting,1);
    assert.equal(final.body.summary.confirmedAmount,66.5);
    assert.equal(final.body.summary.awaitingAmount,35);
    assert.equal(orders[0].paymentStatus,undefined,
      'Cash acknowledgement does not forge a payment provider receipt');
    console.log('Cash reconciliation passed: admin auth, delivery/receipt gating, persistence, idempotency, audit.');
  } finally {
    await new Promise(resolve=>server.close(resolve));
    db.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
