'use strict';
// Real HTTP TOTP enrollment/login/recovery tests against an isolated disposable DB.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const net=require('node:net');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {hotp}=require('../admin-two-factor');
const root=path.resolve(__dirname,'..');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function port(){
 const listener=net.createServer();
 listener.listen(0,'127.0.0.1');await once(listener,'listening');
 const value=listener.address().port;await new Promise(resolve=>listener.close(resolve));
 return value;
}
async function run(){
 await fs.mkdir(path.join(root,'work'),{recursive:true});
 const dir=await fs.mkdtemp(path.join(root,'work','admin-2fa-http-'));
 let child,logs='';
 try{
  for(const file of await fs.readdir(root))if(/\.(js|html|css)$/.test(file))
    await fs.copyFile(path.join(root,file),path.join(dir,file));
  const origin='http://127.0.0.1:'+(await port());
  child=spawn(process.execPath,['server.js'],{cwd:dir,
    env:{...process.env,NODE_ENV:'test',DATABASE_URL:'',PG_SSL:'false',
      PORT:new URL(origin).port,TRUST_PROXY_HOPS:'0',ALLOWED_ORIGIN:origin,
      ADMIN_2FA_ENCRYPTION_KEY:crypto.randomBytes(32).toString('hex')},
    stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>logs+=String(chunk));
  child.stderr.on('data',chunk=>logs+=String(chunk));
  let ready=false;
  for(let tries=0;tries<120;tries++){
    if(child.exitCode!==null)throw Error('Server failed: '+logs.slice(-1500));
    try{if((await fetch(origin+'/health')).ok){ready=true;break;}}catch(_){}
    await sleep(100);
  }
  assert.ok(ready,'Cannot start temporary test server: '+logs.slice(-1500));
  async function api(route,method='GET',body,cookie){
    const res=await fetch(origin+route,{method,
      headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),
        ...(cookie?{Cookie:cookie}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
    return {status:res.status,body:await res.json().catch(()=>({})),
      cookie:res.headers.get('set-cookie')?.split(';')[0]};
  }
  const username='security-test-admin',password='Very-Strong-Test-Password-2026!';
  const setup=await api('/api/admin/setup','POST',
    {username,password,confirmPassword:password});
  assert.equal(setup.status,201,JSON.stringify(setup.body));
  let cookie=setup.cookie;assert.ok(cookie);
  assert.equal((await api('/api/admin/2fa/status')).status,401);
  const initial=await api('/api/admin/2fa/status','GET',undefined,cookie);
  assert.deepEqual({enabled:initial.body.enabled,available:initial.body.available},
    {enabled:false,available:true});
  assert.equal((await api('/api/admin/2fa/setup','POST',{password:'wrong'},cookie)).status,401);
  const started=await api('/api/admin/2fa/setup','POST',{password},cookie);
  assert.equal(started.status,200,JSON.stringify(started.body));
  const code=hotp(started.body.secret,Math.floor(Date.now()/30000));
  assert.equal((await api('/api/admin/2fa/confirm','POST',{code:'0000000'},cookie)).status,401);
  const activated=await api('/api/admin/2fa/confirm','POST',{code},cookie);
  assert.equal(activated.status,200,JSON.stringify(activated.body));
  assert.equal(activated.body.recoveryCodes.length,8);
  assert.equal((await api('/api/admin/2fa/status','GET',undefined,cookie)).body.enabled,true);
  assert.equal((await api('/api/admin/logout','POST',{},cookie)).status,200);
  const noCode=await api('/api/admin/login','POST',{username,password});
  assert.equal(noCode.status,401,'Login must not succeed with password alone');
  assert.equal(noCode.body.needs2fa,true);
  const authenticated=await api('/api/admin/login','POST',{username,password,totp:code});
  assert.equal(authenticated.status,200,JSON.stringify(authenticated.body));
  cookie=authenticated.cookie;assert.ok(cookie);
  assert.equal((await api('/api/admin/me','GET',undefined,cookie)).status,200);
  assert.equal((await api('/api/admin/logout','POST',{},cookie)).status,200);
  const recovery=await api('/api/admin/login','POST',
    {username,password,totp:activated.body.recoveryCodes[0]});
  assert.equal(recovery.status,200,'Recovery code can log in once');
  cookie=recovery.cookie;
  const disabled=await api('/api/admin/2fa/disable','POST',
    {password,code:activated.body.recoveryCodes[1]},cookie);
  assert.equal(disabled.status,200,JSON.stringify(disabled.body));
  assert.equal((await api('/api/admin/logout','POST',{},cookie)).status,200);
  const login=await api('/api/admin/login','POST',{username,password});
  assert.equal(login.status,200,'Password-only login returns after explicit MFA disable');
  console.log('Admin MFA HTTP PASS: paired TOTP, password-only denied, recovery and authorized disable.');
 }finally{
   if(child&&child.exitCode===null){
     child.kill('SIGTERM');
     await Promise.race([once(child,'exit'),sleep(2500)]);
     if(child.exitCode===null)child.kill('SIGKILL');
   }
   await fs.rm(dir,{force:true,recursive:true});
 }
}
run().catch(error=>{console.error(error);process.exitCode=1});
