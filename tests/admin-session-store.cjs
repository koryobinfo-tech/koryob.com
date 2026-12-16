'use strict';
const assert=require('node:assert/strict');
const os=require('node:os');
const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createAdminSessionStore,initializeAdminSessionStore,ADMIN_SESSION_TTL_MS}=require('../admin-session-store');

async function main(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'burger-admin-session-'));
  const filename=path.join(dir,'test.db');
  let db;
  try{
    db=new DatabaseSync(filename);
    await initializeAdminSessionStore(db,null);
    let time=Date.UTC(2026,10,5,12,0,0);
    const store=createAdminSessionStore({db,pool:()=>null,now:()=>time});
    assert.equal(ADMIN_SESSION_TTL_MS,7200000,'Sessions last exactly two hours');
    assert.equal(await store.find(null),null);
    const first=await store.issue('test-admin');
    assert.match(first,/^[a-f0-9]{64}$/,'High-entropy opaque token');
    assert.equal((await store.find(first)).username,'test-admin');
    const row=db.prepare('SELECT * FROM burger_admin_sessions').get();
    assert.notEqual(row.token_hash,first,'Raw bearer token cannot be stored');
    assert.equal(row.username,'test-admin');
    assert.equal(Date.parse(row.expires_at)-Date.parse(row.created_at),ADMIN_SESSION_TTL_MS);
    assert.equal(await store.find('not a session'),null);
    db.close();db=null;
    // Simulate a fresh Render/Node process while keeping the same database.
    db=new DatabaseSync(filename);
    const restarted=createAdminSessionStore({db,pool:()=>null,now:()=>time});
    assert.equal((await restarted.find(first)).username,'test-admin',
      'A server restart cannot force a new authenticator code');
    time+=ADMIN_SESSION_TTL_MS-1000;
    assert.ok(await restarted.find(first),'Token survives until deadline');
    time+=1000;
    assert.equal(await restarted.find(first),null,'Expires at exactly two hours');
    const second=await restarted.issue('admin');
    const third=await restarted.issue('admin');
    await restarted.revokeOthers(third);
    assert.equal(await restarted.find(second),null,'Old sessions invalidated on MFA change');
    assert.ok(await restarted.find(third),'Current MFA-verified session retained');
    await restarted.revoke(third);
    assert.equal(await restarted.find(third),null,'Explicit logout revokes token');
    const fourth=await restarted.issue('admin');
    await restarted.revokeAll();
    assert.equal(await restarted.find(fourth),null,'Credential change revokes all sessions');
    console.log('PASS durable admin sessions: 2h TTL, process restart, opaque tokens, logout and MFA revocation.');
  }finally{
    db?.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
