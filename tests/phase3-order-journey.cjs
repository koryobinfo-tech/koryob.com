// Isolated Phase 3 HTTP journey: registered customer -> kitchen -> courier -> QR -> receipt.
// Runs a disposable server with its own SQLite files. NEVER touches the deployed database.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const sourceDir = path.resolve(__dirname,'..');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const secret = () => crypto.randomBytes(32).toString('hex');

async function availablePort() {
  const listener=net.createServer();
  listener.listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port=listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  return port;
}

async function main() {
  const work=path.join(sourceDir,'work');
  await fs.mkdir(work,{recursive:true});
  const sandbox=await fs.mkdtemp(path.join(work,'phase3-'));
  const port=await availablePort();
  const base='http://127.0.0.1:'+port;
  let child=null,logs='';
  try {
    // The production app references root-level modules via relative require().
    for(const file of await fs.readdir(sourceDir)) {
      if (/\.(?:js|html|css)$/.test(file))
        await fs.copyFile(path.join(sourceDir,file),path.join(sandbox,file));
    }
    child=spawn(process.execPath,['server.js'],{
      cwd:sandbox,
      env:{...process.env,
        NODE_ENV:'test',PORT:String(port),DATABASE_URL:'',
        PG_SSL:'false',ALLOWED_ORIGIN:base,TRUST_PROXY_HOPS:'0'},
      stdio:['ignore','pipe','pipe']
    });
    child.stdout.on('data',data=>{logs+=String(data).slice(0,3000);});
    child.stderr.on('data',data=>{logs+=String(data).slice(0,3000);});
    let ready=false;
    for(let i=0;i<150;i++) {
      if(child.exitCode!==null)throw Error('Server exited early: '+logs.slice(-3000));
      try {
        const health=await fetch(base+'/health');
        if(health.ok){ready=true;break;}
      }catch{}
      await sleep(100);
    }
    assert.ok(ready,'Temporary server did not start: '+logs.slice(-3000));

    const send=async(route,{method='GET',body,adminCookie,token,headers={}}={})=>{
      const response=await fetch(base+route,{
        method,
        headers:{Accept:'application/json',
          ...(body!==undefined?{'Content-Type':'application/json'}:{}),
          ...(adminCookie?{Cookie:adminCookie}:{}),
          ...(token?{Authorization:'Bearer '+token}:{}),
          ...headers},
        ...(body!==undefined?{body:JSON.stringify(body)}:{})
      });
      return {status:response.status,body:await response.json(),headers:response.headers};
    };
    const requireStatus=(r,expected,label)=>{
      assert.equal(r.status,expected,label+' -> '+JSON.stringify(r.body));
      return r.body;
    };

    const admin=requireStatus(await send('/api/admin/setup',{
      method:'POST',body:{username:'phase3-admin',password:'Phase-3-Test-Password!23',
        confirmPassword:'Phase-3-Test-Password!23'}
    }),201,'Admin setup');
    assert.ok(admin);
    const adminSetup=await send('/api/admin/me');
    assert.equal(adminSetup.status,401,'Admin must require cookie');
    const adminResult=await send('/api/admin/login',{
      method:'POST',body:{username:'phase3-admin',password:'Phase-3-Test-Password!23'}
    });
    requireStatus(adminResult,200,'Admin login');
    const cookie=adminResult.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie,'Secure admin session cookie');

    const product=requireStatus(await send('/api/products',{
      method:'POST',adminCookie:cookie,body:{
        name:'Phase 3 Test Burger',image:'https://example.com/burger.png',
        price:26.75,category:'burgers'
      }
    }),201,'Create burger').product;
    assert.ok(product?.id);

    // Phase 3 public readiness verifier checks endpoints and anonymous access only.
    // It never places another order or changes production/development data.
    const smoke=spawn(process.execPath,[path.join(sourceDir,'scripts','verify-phase3.cjs'),base],{
      cwd:sourceDir,env:{...process.env,BURGER_API_URL:base},
      stdio:['ignore','pipe','pipe']
    });
    let smokeOutput='';
    smoke.stdout.on('data',data=>{smokeOutput+=String(data);});
    smoke.stderr.on('data',data=>{smokeOutput+=String(data);});
    const [smokeCode]=await once(smoke,'exit');
    assert.equal(smokeCode,0,'Read-only Phase 3 API readiness failed: '+smokeOutput);

    const customer=requireStatus(await send('/api/mobile/auth/register',{
      method:'POST',body:{name:'Phase Three Tester',phone:'+992900000789',
        address:'Dushanbe, test street 12',password:'StrongTestPassword2026!'}
    }),201,'Customer register');
    const customerToken=customer.token;
    assert.equal(customerToken?.length,64);

    const items=[{id:product.id,quantity:2}];
    const quote=requireStatus(await send('/api/guest/quote',{method:'POST',body:{items}}),
      200,'Quote').quote;
    const createOrder=async()=>{
      const key=secret(),orderToken=secret();
      const response=await send('/api/guest/orders',{
        method:'POST',headers:{
          'Idempotency-Key':key,'X-Order-Token':orderToken,
          'X-Customer-Token':customerToken
        },
        body:{items,quoteId:quote.quoteId,customer:{
          name:'Phase Three Tester',phone:'+992900000789',
          address:'Dushanbe, test street 12'},
          comment:'Integration test only',paymentMethod:'cash'}
      });
      return requireStatus(response,201,'Create registered mobile order').order;
    };
    const order=await createOrder();
    const id=order.id;
    // A second customer must not be able to view, cancel or obtain the first
    // customer's delivery QR, even when they know the order UUID.
    const stranger=requireStatus(await send('/api/mobile/auth/register',{
      method:'POST',body:{name:'Other Tester',phone:'+992900000788',
        address:'Dushanbe, other test street 18',password:'AnotherStrongTestPass2026!'}
    }),201,'Second customer registration');
    const otherToken=stranger.token;
    const directory=requireStatus(await send('/api/customers',{adminCookie:cookie}),
      200,'Admin customer directory');
    assert.ok(directory.length>=2);
    for(const account of directory){
      assert.equal(account.password,undefined,'Password hashes must not leak to admin clients');
      assert.equal(account.password_hash,undefined);
    }
    assert.equal((await send('/api/customers')).status,401,'Customer directory is admin-only');
    assert.equal((await send('/api/mobile/orders/'+id,{token:otherToken})).status,404,
      'Cross-account order read denied');
    assert.equal((await send('/api/mobile/orders/'+id+'/qr',{
      method:'POST',token:otherToken
    })).status,404,'Cross-account QR issuance denied');
    assert.equal((await send('/api/mobile/orders/'+id+'/cancel',{
      method:'POST',token:otherToken,body:{reason:'Дигар намехоҳам'}
    })).status,404,'Cross-account cancellation denied');
    for (const [method,route,body] of [
      ['POST','/location',{latitude:38.55,longitude:68.78,accuracy:10}],
      ['DELETE','/location',undefined],
      ['PATCH','/received',{}],
      ['POST','/review',{rating:5,recommended:true,comment:'Should not be allowed'}]
    ]) {
      const result=await send('/api/mobile/orders/'+id+route,
        {method,token:otherToken,...(body!==undefined?{body}:{})});
      assert.equal(result.status,404,'Cross-customer action denied: '+method+' '+route);
    }
    assert.equal((await send('/api/mobile/orders/'+id+'/cancel',
      {method:'POST',body:{reason:'Дигар намехоҳам'}})).status,401,
      'Order mutation requires customer login');
    assert.equal((await send('/api/orders/'+id+'/status',
      {method:'PATCH',token:otherToken,body:{status:'Бекор шуд'}})).status,401,
      'Customer bearer must never grant admin privileges');

    // Old web customer sessions have the same per-order isolation as native tokens.
    const webGuest=await send('/api/customers',{method:'POST',
      body:{name:'Other Web Customer',phone:'+992900000787',
        address:'Unrelated test address',password:'WebCustomerStrongTestPass2026!'}});
    requireStatus(webGuest,201,'Unrelated web customer signup');
    const webCookie=webGuest.headers.get('set-cookie')?.split(';')[0];
    assert.ok(webCookie,'Web customer session cookie');
    assert.equal((await send('/api/orders/'+id,{adminCookie:webCookie})).status,404);
    assert.equal((await send('/api/orders/'+id+'/received',
      {method:'PATCH',adminCookie:webCookie})).status,404);
    assert.equal((await send('/api/orders/'+id+'/review',
      {method:'POST',adminCookie:webCookie,body:{rating:5,comment:'no'}})).status,404);
    const webOrders=requireStatus(await send('/api/customers/orders',
      {adminCookie:webCookie}),200,'Isolated web customer order list');
    assert.deepEqual(webOrders.orders,[]);
    assert.ok(/^[a-f0-9-]{36}$/i.test(id));
    const orderUrl='/api/orders/'+encodeURIComponent(id);

    // Admin cannot skip kitchen / courier verification.
    assert.equal((await send(orderUrl+'/status',{
      method:'PATCH',adminCookie:cookie,body:{status:'Расонида шуд'}
    })).status,409,'Admin cannot mark an order delivered without QR proof');
    assert.equal((await send(orderUrl+'/status',{
      method:'PATCH',adminCookie:cookie,body:{status:'Дар роҳ'}
    })).status,409,'Admin cannot simulate courier pickup');

    for(const status of ['Қабул шуд','Дар тайёркунӣ','Омода барои гирифтан']) {
      requireStatus(await send(orderUrl+'/status',{
        method:'PATCH',adminCookie:cookie,body:{status}
      }),200,'Kitchen status '+status);
      const refreshed=await send('/api/mobile/orders/'+encodeURIComponent(id),{token:customerToken});
      assert.equal(refreshed.status,200);
      assert.equal(refreshed.body.order.status,status,'Customer sees status '+status);
    }

    const courier=requireStatus(await send('/api/admin/couriers',{
      method:'POST',adminCookie:cookie,body:{
        name:'Test Courier',phone:'+992939876543',password:'CourierPassword2026!'
      }
    }),201,'Create courier').courier;
    assert.ok(courier?.id);

    // Courier may not be assigned to an order still in preparation (separate order).
    const unready=await createOrder();
    assert.equal((await send('/api/admin/courier-assignments',{
      method:'POST',adminCookie:cookie,body:{orderId:unready.id,courierId:courier.id}
    })).status,409,'Cannot dispatch an unprepared order');

    requireStatus(await send('/api/admin/courier-assignments',{
      method:'POST',adminCookie:cookie,body:{orderId:id,courierId:courier.id}
    }),200,'Dispatch to courier');
    const courierLogin=requireStatus(await send('/api/courier/auth/login',{
      method:'POST',body:{phone:'+992939876543',password:'CourierPassword2026!'}
    }),200,'Courier login');
    const courierToken=courierLogin.token;
    assert.equal(courierToken?.length,64);

    requireStatus(await send('/api/courier/orders/'+id+'/accept',{
      method:'POST',token:courierToken
    }),200,'Courier accepts order');
    requireStatus(await send('/api/courier/orders/'+id+'/pickup',{
      method:'POST',token:courierToken
    }),200,'Courier pickup');
    let tracked=requireStatus(await send('/api/mobile/orders/'+id,{token:customerToken}),200,'Tracking after pickup').order;
    assert.equal(tracked.status,'Дар роҳ');

    const qr=requireStatus(await send('/api/mobile/orders/'+id+'/qr',{
      method:'POST',token:customerToken
    }),200,'Customer QR');
    assert.match(qr.payload,/^burger-delivery:v1:/);
    assert.match(qr.backupCode,/^\d{6}$/);

    assert.equal((await send('/api/courier/orders/'+id+'/delivered',{
      method:'POST',token:courierToken,body:{backupCode:'000000'}
    })).status,403,'Wrong proof rejected');
    requireStatus(await send('/api/courier/orders/'+id+'/verify-qr',{
      method:'POST',token:courierToken,body:{qrPayload:qr.payload}
    }),200,'Verify correct QR');
    requireStatus(await send('/api/courier/orders/'+id+'/delivered',{
      method:'POST',token:courierToken,body:{backupCode:qr.backupCode}
    }),200,'Deliver with customer proof');

    tracked=requireStatus(await send('/api/mobile/orders/'+id,{token:customerToken}),200,'Tracking after delivery').order;
    assert.equal(tracked.status,'Расонида шуд');

    assert.equal((await send('/api/admin/cash-reconciliation/'+id+'/confirm',{
      method:'POST',adminCookie:cookie,body:{confirmed:true}
    })).status,409,'Cash is not confirmed until customer receipt');
    requireStatus(await send('/api/mobile/orders/'+id+'/received',{
      method:'PATCH',token:customerToken
    }),200,'Customer receipt');
    // Delivery confirmation does not count as collected cash. A logged-in admin
    // must confirm actual receipt in the separate cash register.
    assert.equal((await send('/api/admin/cash-reconciliation')).status,401,
      'Cash register must not be public');
    const cashBefore=requireStatus(await send('/api/admin/cash-reconciliation',{
      adminCookie:cookie
    }),200,'Cash register');
    assert.ok(cashBefore.orders.some(row=>row.id===id&&!row.confirmation));
    const cash=requireStatus(await send('/api/admin/cash-reconciliation/'+id+'/confirm',{
      method:'POST',adminCookie:cookie,body:{confirmed:true}
    }),200,'Manual cash attestation');
    assert.equal(cash.confirmation.orderId,id);
    assert.equal(cash.confirmation.amount,order.totalPrice);
    const cashRepeated=requireStatus(await send('/api/admin/cash-reconciliation/'+id+'/confirm',{
      method:'POST',adminCookie:cookie,body:{confirmed:true}
    }),200,'Idempotent cash confirmation');
    assert.equal(cashRepeated.confirmation.confirmedAt,cash.confirmation.confirmedAt);
    const cashAfter=requireStatus(await send('/api/admin/cash-reconciliation',{
      adminCookie:cookie
    }),200,'Cash register after payment');
    assert.ok(cashAfter.orders.some(row=>row.id===id&&row.confirmation));
    const review=requireStatus(await send('/api/mobile/orders/'+id+'/review',{
      method:'POST',token:customerToken,
      body:{rating:5,recommended:true,comment:'Great test burger and prompt delivery'}
    }),201,'Customer review');
    assert.equal(review.review.rating,5);
    const history=requireStatus(await send('/api/mobile/orders',{token:customerToken}),200,'History');
    assert.ok(history.orders.some(o=>o.id===id&&o.received),'Delivered order in private history');

    // A second order can be cancelled only by its real customer, without modifying history.
    const next=unready;
    const cancel=requireStatus(await send('/api/mobile/orders/'+next.id+'/cancel',{
      method:'POST',token:customerToken,body:{reason:'Хато фармоиш додам'}
    }),200,'Customer cancellation');
    assert.equal(cancel.order.status,'Бекор шуд');
    assert.equal((await send('/api/admin/courier-assignments',{
      method:'POST',adminCookie:cookie,body:{orderId:next.id,courierId:courier.id}
    })).status,409,'Cancelled order cannot be dispatched');
    const finalHistory=requireStatus(await send('/api/mobile/orders',{token:customerToken}),200,'Final history');
    assert.equal(finalHistory.orders.find(o=>o.id===next.id)?.status,'Бекор шуд');

    requireStatus(await send('/api/admin/logout',{method:'POST',adminCookie:cookie}),
      200,'Admin logout');
    assert.equal((await send('/api/orders',{adminCookie:cookie})).status,401,
      'Logged-out admin must not access customer orders');
    assert.equal((await send('/api/admin/cash-reconciliation',{adminCookie:cookie})).status,401,
      'Logged-out admin must not access cash register');

    console.log('PASS Phase 3: customer -> kitchen -> courier -> QR -> delivered -> receipt -> cash confirmation -> review; cancellation + logout guard.');
  } finally {
    if(child && child.exitCode===null) {
      child.kill('SIGTERM');
      await Promise.race([once(child,'exit'),sleep(2500)]);
      if(child.exitCode===null)child.kill('SIGKILL');
    }
    await fs.rm(sandbox,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
