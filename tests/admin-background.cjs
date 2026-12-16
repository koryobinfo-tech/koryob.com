const assert=require('node:assert/strict');
const express=require('express');
const {DatabaseSync}=require('node:sqlite');
const {validateFile,initializeAdminBackground,createAdminBackground}=require('../admin-background');
const jpg=Buffer.from([255,216,255,224,0,14,1,2,3]);
const mp4=Buffer.from([0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,0,0,0,0]);
assert.equal(validateFile({mimetype:'image/jpeg',buffer:jpg,size:jpg.length}).kind,'image');
assert.equal(validateFile({mimetype:'video/mp4',buffer:mp4,size:mp4.length}).kind,'video');
assert.ok(validateFile({mimetype:'text/html',buffer:Buffer.from('<script>'),size:8}).error);
assert.ok(validateFile({mimetype:'image/png',buffer:jpg,size:jpg.length}).error);
assert.ok(validateFile({mimetype:'video/mp4',buffer:mp4,size:20*1024*1024}).error);
async function main(){
  const db=new DatabaseSync(':memory:');
  await initializeAdminBackground(db,null);
  // Existing local SQLite background from the previous release must migrate in place.
  const legacy=new DatabaseSync(':memory:');
  legacy.exec('CREATE TABLE admin_background_media(id INTEGER PRIMARY KEY, mime_type TEXT NOT NULL, content BLOB NOT NULL, overlay REAL NOT NULL, updated_at TEXT NOT NULL)');
  legacy.prepare('INSERT INTO admin_background_media VALUES(1,?,?,?,?)').run('image/jpeg',jpg,.25,new Date().toISOString());
  await initializeAdminBackground(legacy,null);
  assert.equal(legacy.prepare('SELECT blur_px FROM admin_background_media WHERE id=1').get().blur_px,0);
  assert.equal(legacy.prepare('SELECT fit_mode FROM admin_background_media WHERE id=1').get().fit_mode,'cover');
  assert.deepEqual(Buffer.from(legacy.prepare('SELECT content FROM admin_background_media WHERE id=1').get().content),jpg);
  legacy.close();
  const app=express();
  app.use(express.json());
  const auth=(req,res,next)=>req.get('x-test-admin')==='yes'?next():res.status(401).json({message:'Forbidden'});
  createAdminBackground({db,pool:()=>null,requireAdmin:auth}).register(app);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  const admin={'x-test-admin':'yes'};
  try{
    const request=(path,opts={})=>fetch(url+path,{...opts,headers:{...admin,...(opts.headers||{})}});
    assert.equal((await fetch(url+'/api/admin/background')).status,401);
    const before=await (await request('/api/admin/background')).json();
    assert.equal(before.enabled,false);
    assert.equal(before.overlay,0);
    assert.equal(before.blurPx,0);
    assert.equal(before.fitMode,'cover');
    const form=new FormData();
    form.append('background',new Blob([jpg],{type:'image/jpeg'}),'example.jpg');
    form.append('overlay','0');
    form.append('blurPx','0');
    form.append('fitMode','contain');
    const uploaded=await request('/api/admin/background',{method:'POST',body:form});
    assert.equal(uploaded.status,200,await uploaded.text().then(t=>t));
    const config=await (await request('/api/admin/background')).json();
    assert.equal(config.kind,'image');
    assert.equal(config.overlay,0);
    assert.equal(config.blurPx,0);
    assert.equal(config.fitMode,'contain');
    assert.equal(config.enabled,true);
    const media=await request('/api/admin/background/media');
    assert.equal(media.status,200);
    assert.equal(media.headers.get('content-type'),'image/jpeg');
    assert.deepEqual(Buffer.from(await media.arrayBuffer()),jpg);
    assert.equal((await fetch(url+'/api/admin/background/media')).status,401);
    const part=await request('/api/admin/background/media',{headers:{range:'bytes=2-5'}});
    assert.equal(part.status,206);
    assert.equal(part.headers.get('content-range'),'bytes 2-5/9');
    assert.deepEqual(Buffer.from(await part.arrayBuffer()),jpg.subarray(2,6));
    const suffix=await request('/api/admin/background/media',{headers:{range:'bytes=-3'}});
    assert.equal(suffix.status,206);
    assert.deepEqual(Buffer.from(await suffix.arrayBuffer()),jpg.subarray(-3));
    assert.equal((await request('/api/admin/background/media',{headers:{range:'bytes=99-120'}})).status,416);
    const updated=await request('/api/admin/background',{method:'PATCH',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({overlay:0.75,blurPx:13,fitMode:'cover'})});
    assert.equal(updated.status,200);
    const updateData=await request('/api/admin/background').then(r=>r.json());
    assert.equal(updateData.overlay,0.75);
    assert.equal(updateData.blurPx,13);
    assert.equal(updateData.fitMode,'cover');
    // 0% darkness is now legal; it must not be coerced into the old .45 fallback.
    const clear=await request('/api/admin/background',{method:'PATCH',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({overlay:0,blurPx:0,fitMode:'contain'})});
    assert.equal(clear.status,200);
    const cleared=await request('/api/admin/background').then(r=>r.json());
    assert.equal(cleared.overlay,0);
    assert.equal(cleared.blurPx,0);
    assert.equal(cleared.fitMode,'contain');
    assert.equal((await request('/api/admin/background',{method:'PATCH',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({overlay:-0.1})})).status,400);
    assert.equal((await request('/api/admin/background',{method:'PATCH',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({blurPx:25})})).status,400);
    assert.equal((await request('/api/admin/background',{method:'PATCH',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({fitMode:'stretch'})})).status,400);
    const video=new FormData();
    video.append('background',new Blob([mp4],{type:'video/mp4'}),'clip.mp4');
    video.append('overlay','0.1');
    video.append('blurPx','6');
    video.append('fitMode','contain');
    assert.equal((await request('/api/admin/background',{method:'POST',body:video})).status,200);
    const videoSettings=await request('/api/admin/background').then(r=>r.json());
    assert.equal(videoSettings.kind,'video');
    assert.equal(videoSettings.blurPx,6);
    assert.equal(videoSettings.overlay,0.1);
    assert.equal(videoSettings.fitMode,'contain');
    assert.deepEqual(Buffer.from(await (await request('/api/admin/background/media')).arrayBuffer()),mp4);
    assert.equal(db.prepare('SELECT count(*) AS n FROM admin_background_media').get().n,1);
    assert.equal((await request('/api/admin/background',{method:'DELETE'})).status,200);
    assert.equal((await request('/api/admin/background/media')).status,404);
    assert.equal((await request('/api/admin/background').then(r=>r.json())).enabled,false);
    console.log('Admin background passed: auth, legacy SQLite migration, crisp 0% darkness, adjustable blur/fit, photo/video replacement, range streaming and delete.');
  }finally{
    await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
    db.close();
  }
}
main().catch(err=>{console.error(err);process.exitCode=1});
