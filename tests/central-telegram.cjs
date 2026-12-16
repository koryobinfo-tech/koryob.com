'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const express=require('express'),{Pool}=require('pg');
const {createMobileAuth,initializeMobileAuthSchema}=require('../mobile-auth');
const password='Isolated-Test-Password-11!',nextPassword='Isolated-Test-Password-22!';
const hashPassword=p=>{const salt=crypto.randomBytes(16).toString('hex');return 'scrypt:'+salt+':'+crypto.scryptSync(p,salt,64).toString('hex')};
const passwordMatches=(p,h)=>{if(!h||!h.startsWith('scrypt:'))return false;const [,salt,value]=h.split(':');return crypto.timingSafeEqual(crypto.scryptSync(p,salt,64),Buffer.from(value,'hex'))};
test('TFS verified link, recovery and revoked mobile sessions on isolated PostgreSQL',{timeout:60000},async()=>{
 const connectionString=process.env.VERIFY_TFS_TEST_DATABASE_URL;
 assert.ok(connectionString,'A disposable local PostgreSQL database is required');
 const url=new URL(connectionString);assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/verify_tfs_test');
 const pool=new Pool({connectionString,max:5});
 const key=crypto.randomBytes(32).toString('hex');
 const oldEnv={...process.env};
 const originalFetch=global.fetch;
 let server,wrongTenant=false,sequence=0;
 const records=new Map();
 const customer={id:crypto.randomUUID(),name:'Fixture Customer',phone:'+12025550101',address:'Fixture Address',password:hashPassword(password)};
 try{
  Object.assign(process.env,{VERIFY_GATEWAY_MODE:'central',VERIFY_GATEWAY_RECOVERY:'enabled',VERIFY_GATEWAY_SERVICE_KEY:key});
  await pool.query('CREATE TABLE customers(id UUID PRIMARY KEY,name TEXT NOT NULL,phone TEXT UNIQUE NOT NULL,address TEXT,password TEXT NOT NULL,updated_at TIMESTAMPTZ DEFAULT now())');
  await initializeMobileAuthSchema(null,pool);
  await pool.query('INSERT INTO customers(id,name,phone,address,password) VALUES($1,$2,$3,$4,$5)',[customer.id,customer.name,customer.phone,customer.address,customer.password]);
  global.fetch=async(input,init)=>{
   if(!String(input).startsWith('https://koryob-verify.vercel.app/api/'))return originalFetch(input,init);
   assert.equal(new Headers(init.headers).get('Authorization'),'Bearer '+key);
   const dto=JSON.parse(init.body);assert.ok(!('password' in dto));
   const send=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
   if(String(input).endsWith('/start')){
    const id=crypto.randomUUID(),secret=crypto.randomBytes(32).toString('base64url');
    records.set(id,{...dto,secret,telegramId:dto.expectedTelegramId||'101',used:false});
    return send({challengeId:id,challengeSecret:secret,telegramUrl:'https://t.me/KoryobVerifyBot?start='+crypto.randomBytes(32).toString('base64url'),expiresAt:new Date(Date.now()+900000).toISOString()},201);
   }
   const row=records.get(dto.challengeId);
   if(!row||row.secret!==dto.challengeSecret||row.used||dto.code!=='123456')return send({error:'INVALID_CODE'},400);
   row.used=true;
   return send({verified:true,app:wrongTenant?'koryob':'tfs',purpose:row.purpose,subject:row.subject,phone:row.phone,telegramId:row.telegramId,challengeId:dto.challengeId});
  };
  const app=express();app.use(express.json());app.set('trust proxy',1);
  const mobile=createMobileAuth({pool:()=>pool,db:null,customers:[customer],orders:[],hashPassword,passwordMatches,saveCustomers:async c=>{await pool.query('UPDATE customers SET name=$2,phone=$3,address=$4 WHERE id=$1',[c.id,c.name,c.phone,c.address])}});
  mobile.registerRoutes(app);
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port,prefix='/api/mobile/auth';
  async function call(path,body,token,method=body?'POST':'GET'){
   const response=await originalFetch(base+prefix+path,{method,headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.'+(++sequence),...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
   return {status:response.status,body:await response.json()};
  }
  const verify=(ch)=>({challengeId:ch.challengeId,challengeSecret:ch.challengeSecret,code:'123456'});
  const login=await call('/login',{phone:customer.phone,password});assert.equal(login.status,200);const oldToken=login.body.token;
  assert.equal((await call('/telegram/link/start',{password})).status,401);
  assert.equal((await call('/telegram/link/start',{password:'incorrect'},oldToken)).status,401);
  const begin=await call('/telegram/link/start',{password},oldToken);assert.equal(begin.status,201);
  assert.equal((await call('/telegram/link/verify',{...verify(begin.body),password},oldToken)).status,200);
  assert.equal((await pool.query('SELECT count(*)::int n FROM customer_telegram_identity')).rows[0].n,1);
  const start=async()=>{const result=await call('/telegram/recovery/start',{phone:customer.phone});assert.equal(result.status,201);return result.body};
  const confirm=ch=>call('/telegram/recovery/confirm',{...verify(ch),phone:customer.phone,password:nextPassword});
  const denied=await start();wrongTenant=true;assert.equal((await confirm(denied)).status,400);wrongTenant=false;
  assert.equal((await call('/me',null,oldToken)).status,200);
  const proof=await start(),stale=await start();
  assert.equal((await confirm(proof)).status,200);
  assert.equal((await confirm(stale)).status,400);
  assert.equal((await confirm(proof)).status,400);
  assert.equal((await call('/me',null,oldToken)).status,401);
  assert.equal((await call('/login',{phone:customer.phone,password})).status,401);
  const newLogin=await call('/login',{phone:customer.phone,password:nextPassword});assert.equal(newLogin.status,200);
  const stored=(await pool.query('SELECT password FROM customers WHERE id=$1',[customer.id])).rows[0].password;
  assert.equal(passwordMatches(nextPassword,stored),true);
  assert.equal((await call('/profile',{name:customer.name,phone:'+12025550102',address:customer.address},newLogin.body.token,'PATCH')).status,200);
  assert.equal((await pool.query('SELECT count(*)::int n FROM customer_telegram_identity')).rows[0].n,0);
  const fake=await call('/telegram/recovery/start',{phone:'+12025550102'});assert.equal(fake.status,201);
  assert.equal(records.has(fake.body.challengeId),false);
  assert.match(fake.body.telegramUrl,/^https:\/\/t\.me\/KoryobVerifyBot\?start=TFSv1_route_[A-Za-z0-9_-]{31}$/);
  assert.equal((await call('/telegram/recovery/confirm',{...verify(fake.body),phone:'+12025550102',password:password})).status,400);
 }finally{
  global.fetch=originalFetch;
  for(const name of ['VERIFY_GATEWAY_MODE','VERIFY_GATEWAY_RECOVERY','VERIFY_GATEWAY_SERVICE_KEY']){if(oldEnv[name]===undefined)delete process.env[name];else process.env[name]=oldEnv[name]}
  if(server)await new Promise(resolve=>server.close(resolve));
  await pool.end();
 }
});


test('startup probe distinguishes authenticated database response from rejection without creating an OTP',async()=>{
 const {connectionProbe}=require('../verify-gateway-client');
 const previous=process.env.VERIFY_GATEWAY_SERVICE_KEY;
 const fixture='a'.repeat(64);
 try{
  process.env.VERIFY_GATEWAY_SERVICE_KEY=fixture;
  let calls=0;
  const respond=(status,body)=>new Response(JSON.stringify(body),{status});
  const check=await connectionProbe(async(url,options)=>{
   calls++;assert.equal(url,'https://koryob-verify.vercel.app/api/status');
   assert.equal(options.headers.Authorization,'Bearer '+fixture);
   const body=JSON.parse(options.body);
   assert.deepEqual(Object.keys(body).sort(),['challengeId','challengeSecret']);
   assert.match(body.challengeId,/^[a-f0-9-]{36}$/);
   assert.match(body.challengeSecret,/^[A-Za-z0-9_-]{43}$/);
   return respond(404,{error:'CHALLENGE_NOT_FOUND'});
  });
  assert.equal(check,'AUTHENTICATED_DB_OK');assert.equal(calls,1);
  assert.equal(await connectionProbe(async()=>respond(401,{error:'UNAUTHORIZED'})),'AUTH_REJECTED');
  assert.equal(await connectionProbe(async()=>respond(404,{error:'OTHER'})),'UNEXPECTED_RESPONSE');
  assert.equal(await connectionProbe(async()=>{throw Error('network')}),'UNREACHABLE');
  delete process.env.VERIFY_GATEWAY_SERVICE_KEY;
  assert.equal(await connectionProbe(async()=>{throw Error('must not call')}),'NOT_CONFIGURED');
 }finally{if(previous===undefined)delete process.env.VERIFY_GATEWAY_SERVICE_KEY;else process.env.VERIFY_GATEWAY_SERVICE_KEY=previous}
});


test('router preflight authenticates, sends only empty body and reports legacy availability',async()=>{
 const {routerProbe}=require('../verify-gateway-client');
 const previous=process.env.VERIFY_GATEWAY_SERVICE_KEY;
 const fixture='a'.repeat(64);
 const respond=(status,body)=>new Response(JSON.stringify(body),{status});
 try{
  process.env.VERIFY_GATEWAY_SERVICE_KEY=fixture;
  assert.equal(await routerProbe(async(url,options)=>{
   assert.equal(url,'https://koryob-verify.vercel.app/api/router-health');
   assert.equal(options.headers.Authorization,'Bearer '+fixture);
   assert.equal(options.body,'{}');
   assert.equal(options.redirect,'error');
   return respond(200,{ready:true,legacy:true});
  }),'LEGACY_AND_TFS_OK');
  assert.equal(await routerProbe(async()=>respond(401,{error:'UNAUTHORIZED'})),'AUTH_REJECTED');
  assert.equal(await routerProbe(async()=>respond(503,{error:'ROUTER_NOT_READY'})),'ROUTER_NOT_READY');
  assert.equal(await routerProbe(async()=>respond(503,{error:'SERVICE_UNAVAILABLE'})),'LEGACY_OR_DATABASE_UNAVAILABLE');
  assert.equal(await routerProbe(async()=>respond(200,{ready:true})),'UNEXPECTED_RESPONSE');
  assert.equal(await routerProbe(async()=>{throw Error('offline')}),'UNREACHABLE');
  delete process.env.VERIFY_GATEWAY_SERVICE_KEY;
  assert.equal(await routerProbe(async()=>{throw Error('must not call')}),'NOT_CONFIGURED');
 }finally{if(previous===undefined)delete process.env.VERIFY_GATEWAY_SERVICE_KEY;else process.env.VERIFY_GATEWAY_SERVICE_KEY=previous}
});
