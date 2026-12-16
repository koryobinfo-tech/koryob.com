'use strict';
const assert=require('node:assert/strict');
const express=require('express');
const {DatabaseSync}=require('node:sqlite');
const {initializeProductMediaSchema,createProductMedia,normalizeMediaUrl}=require('../product-media');
async function run(){
  const db=new DatabaseSync(':memory:');
  let server;
  try{
    await initializeProductMediaSchema(db,null);
    const app=express();
    const requireAdmin=(req,res,next)=>req.get('x-test-admin')==='yes'
      ?next():res.status(401).json({message:'Auth required'});
    createProductMedia({db,pool:()=>null,requireAdmin}).register(app);
    server=app.listen(0,'127.0.0.1');
    await new Promise(resolve=>server.once('listening',resolve));
    const base='http://127.0.0.1:'+server.address().port;
    assert.equal(normalizeMediaUrl('javascript:alert(1)'),'');
    assert.equal(normalizeMediaUrl('data:image/png;base64,abcdef'),'');
    assert.equal(normalizeMediaUrl('https://user:pass@host.test/image.png'),'');
    assert.equal(normalizeMediaUrl('http://host.test/image.png'),'');
    assert.equal(normalizeMediaUrl('https://cdn.example.com/abc.jpg?x=1'),
      'https://cdn.example.com/abc.jpg?x=1');
    const valid=Buffer.from('89504e470d0a1a0a0000000049454e44ae426082','hex');
    const form=()=>{const d=new FormData();d.set('image',new Blob([valid],{type:'image/png'}),'photo.png');return d;};
    const unauthorized=await fetch(base+'/api/admin/products/image',{method:'POST',body:form()});
    assert.equal(unauthorized.status,401,'Photo upload requires admin authentication');
    const uploaded=await fetch(base+'/api/admin/products/image',{method:'POST',
      headers:{'x-test-admin':'yes'},body:form()});
    const payload=await uploaded.json();
    assert.equal(uploaded.status,201,JSON.stringify(payload));
    assert.match(payload.url,/^\/media\/products\/[a-f0-9-]{36}\.png$/);
    assert.equal(normalizeMediaUrl(payload.url),payload.url);
    const publicRead=await fetch(base+payload.url);
    assert.equal(publicRead.status,200);
    assert.equal(publicRead.headers.get('content-type'),'image/png');
    assert.deepEqual(Buffer.from(await publicRead.arrayBuffer()),valid);
    const bad=new FormData();
    bad.set('image',new Blob([Buffer.from('<script>alert(1)</script>')],{type:'image/png'}),'fake.png');
    const wrong=await fetch(base+'/api/admin/products/image',{method:'POST',
      headers:{'x-test-admin':'yes'},body:bad});
    assert.equal(wrong.status,400,'Signature spoofing must be rejected');
    const missing=await fetch(base+'/media/products/../../server.js');
    assert.equal(missing.status,404);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM burger_product_media').get().n,1);
    console.log('PASS TFS media: authorized photo upload, persistence, MIME validation and safe URLs.');
  }finally{
    if(server)await new Promise(resolve=>server.close(resolve));
    db.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
