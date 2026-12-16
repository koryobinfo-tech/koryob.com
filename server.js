'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {openDatabase,withTx,ledgerEntry,quote,createJob,publicModels,creditPacks,changeTariff,changeRate,changePack}=require('./lib/storage');
const {verifyPassword,issueSession,clearSessionCookie,currentUser,revokeSession,addUser,emailOf}=require('./lib/auth');
const {startWorker}=require('./lib/jobs');
const {initializePurchases,createPurchase,listPurchases,listAdminPurchases,cancelPurchase}=require('./lib/purchases');
const provider=require('./lib/provider');
const {findModel}=require('./lib/models');
const {initializeImages,publicImageModels,imageQuote,changeImageTariff,createImageJob,startImageWorker}=require('./lib/image-generator');
const root=path.join(__dirname,'public');
const db=openDatabase();
initializeImages(db);
initializePurchases(db);
const worker=startWorker(db);
const imageWorker=startImageWorker(db);
const port=Number(process.env.PORT||3000);
const secure=process.env.NODE_ENV==='production';
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
const attempts=new Map();
function json(res,status,data,cookie){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...(cookie?{'Set-Cookie':cookie}:{})});res.end(JSON.stringify(data));}
function fail(res,status,message){json(res,status,{error:message});}
function limit(req,res,key,max=20){
  const now=Date.now();const id=`${req.socket.remoteAddress}:${key}`;
  const entry=attempts.get(id)||{count:0,until:now+60000};
  if(entry.until<=now){entry.count=0;entry.until=now+60000;}
  entry.count++;attempts.set(id,entry);
  if(entry.count>max){fail(res,429,'Too many requests. Try again later.');return true;}
  return false;
}
function validOrigin(req){const origin=req.headers.origin;if(!origin)return true;
  try {const parsed=new URL(origin);return parsed.host===req.headers.host && ['http:','https:'].includes(parsed.protocol);}catch{return false;}}
async function body(req){
  const chunks=[];let size=0;
  for await (const buf of req){size+=buf.length;if(size>16384) throw new Error('JSON body too large');chunks.push(buf);}
  try { const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(typeof value!=='object'||value===null||Array.isArray(value)) throw new Error();return value;}
  catch {throw new Error('Valid JSON object required');}
}
const uploadRoot=path.join(path.dirname(path.resolve(process.env.DB_FILE||path.join(__dirname,'data','viraforge.sqlite'))),'images');
function validImage(bytes,mime){
  if(mime==='image/png')return bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(mime==='image/jpeg')return bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217;
  if(mime==='image/webp')return bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  return false;
}
async function imageBody(req){
  const pieces=[];let total=0;const max=5*1024*1024;
  for await (const part of req){total+=part.length;if(total>max)throw new Error('Image exceeds 5 MB limit');pieces.push(part);}
  if(!total)throw new Error('Choose an image');
  return Buffer.concat(pieces);
}
function who(req,res){const user=currentUser(db,req);if(!user){fail(res,401,'Sign in first');return null;}return user;}
function administrator(req,res){const user=who(req,res);if(!user)return null;if(user.role!=='admin'){fail(res,403,'Administrator access required');return null;}return user;}
function publicUser(user){return {id:user.id,email:user.email,role:user.role,balance:user.balance};}
async function api(req,res,url){
  const route=url.pathname;
  if(req.method==='GET'&&route==='/api/health') return json(res,200,{status:'ok',database:'sqlite-local-dev',aiEnabled:worker.enabled,imageAiEnabled:imageWorker.enabled});
  if(req.method==='GET'&&route==='/api/config') return json(res,200,{aiEnabled:worker.enabled,signupEnabled:true,paymentsEnabled:false,imageToVideoEnabled:true,models:publicModels(db),imageModels:publicImageModels(db),imageAiEnabled:imageWorker.enabled});
  if(req.method==='GET'&&route==='/api/packs')return json(res,200,{packs:creditPacks(db)});
  if(req.method==='GET'&&route==='/api/purchases'){
    const user=who(req,res);if(!user)return;
    return json(res,200,{orders:listPurchases(db,user.id)});
  }
  if(req.method==='POST'&&route==='/api/purchases'){
    const user=who(req,res);if(!user)return;
    if(limit(req,res,'purchase-order',6))return;
    try {const input=await body(req);
      const order=createPurchase(db,user.id,{planId:input.planId,clientKey:req.headers['idempotency-key']});
      return json(res,order.duplicate?200:201,{order,paymentsEnabled:false,message:'Order saved; no payment collected and no credits issued.'});
    }catch(e){return fail(res,400,e.message);}
  }
  if(req.method==='POST'&&route==='/api/purchases/cancel'){
    const user=who(req,res);if(!user)return;
    if(limit(req,res,'purchase-cancel',12))return;
    try{const input=await body(req);const order=cancelPurchase(db,user.id,input.orderId);return json(res,200,{order});}
    catch(e){return fail(res,400,e.message);}
  }
  if(req.method==='GET'&&route==='/api/me') {const user=currentUser(db,req);return json(res,200,{user:user?publicUser(user):null});}
  if(req.method==='POST'&&route==='/api/auth/register'){
    if(limit(req,res,'register',5))return;
    const data=await body(req);const email=emailOf(data.email);const password=data.password;
    if(!email||typeof password!=='string'||password.length<12||password.length>200)return fail(res,400,'Use a valid email and password of 12–200 characters');
    try {const id=addUser(db,email,password);return json(res,201,{user:publicUser(currentUserById(id))},issueSession(db,id,secure));}
    catch(e){if(/UNIQUE/.test(e.message)) return fail(res,409,'Email already in use');throw e;}
  }
  if(req.method==='POST'&&route==='/api/auth/login'){
    if(limit(req,res,'login',10))return;
    const data=await body(req);const email=emailOf(data.email);const password=data.password;
    if(!email||typeof password!=='string')return fail(res,400,'Invalid credentials');
    const user=db.prepare('SELECT * FROM users WHERE email=?').get(email);
    if(!user||!verifyPassword(password,user.password_hash))return fail(res,401,'Invalid credentials');
    return json(res,200,{user:publicUser(user)},issueSession(db,user.id,secure));
  }
  if(req.method==='POST'&&route==='/api/auth/logout'){revokeSession(db,req);return json(res,200,{ok:true},clearSessionCookie(secure));}
  if(req.method==='GET'&&route==='/api/credits'){
    const user=who(req,res);if(!user)return;
    const entries=db.prepare('SELECT id,delta,kind,reason,created_at FROM credit_ledger WHERE user_id=? ORDER BY created_at DESC LIMIT 50').all(user.id);
    return json(res,200,{balance:user.balance,entries});
  }
  if(req.method==='POST'&&route==='/api/images'){
    const user=who(req,res);if(!user)return;
    if(limit(req,res,'images',12))return;
    const quota=db.prepare("SELECT COUNT(*) AS n FROM images WHERE user_id=? AND created_at>=datetime('now','-1 day')").get(user.id).n;
    if(quota>=30)return fail(res,429,'Daily image-upload limit reached');
    const mime=String(req.headers['content-type']||'').split(';')[0].toLowerCase();
    const extensions={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
    if(!extensions[mime])return fail(res,415,'Use a PNG, JPG or WEBP image');
    if(Number(req.headers['content-length']||0)>5*1024*1024)return fail(res,413,'Image exceeds 5 MB limit');
    const bytes=await imageBody(req);
    if(!validImage(bytes,mime))return fail(res,415,'Image file content does not match its type');
    const id=randomUUID(),filename=path.join(uploadRoot,id+'.'+extensions[mime]);
    fs.mkdirSync(uploadRoot,{recursive:true});
    fs.writeFileSync(filename,bytes,{flag:'wx',mode:0o600});
    try{
      db.prepare('INSERT INTO images (id,user_id,disk_path,mime,extension,size) VALUES (?,?,?,?,?,?)')
        .run(id,user.id,filename,mime,extensions[mime],bytes.length);
    }catch(e){fs.unlinkSync(filename);throw e;}
    return json(res,201,{imageId:id,size:bytes.length});
  }
  if(req.method==='GET'&&route==='/api/image-quote'){
    const q=imageQuote(db,{model:url.searchParams.get('model'),size:url.searchParams.get('size')});
    return q?json(res,200,q):fail(res,400,'Unsupported image model or size');
  }
  if(req.method==='GET'&&route==='/api/image-jobs'){
    const user=who(req,res);if(!user)return;
    const jobs=db.prepare('SELECT id,model,image_size,prompt,charged,status,error,created_at FROM generated_images WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(user.id);
    return json(res,200,{jobs});
  }
  if(req.method==='POST'&&route==='/api/image-jobs'){
    const user=who(req,res);if(!user)return;
    if(!imageWorker.enabled)return fail(res,503,'Image generation is not enabled; no credits were charged');
    if(limit(req,res,'image-generations',5))return;
    try{
      const data=await body(req);
      const job=createImageJob(db,user.id,{...data,clientKey:req.headers['idempotency-key']});
      return json(res,job.duplicate?200:201,{job,balance:currentUserById(user.id).balance});
    }catch(e){return fail(res,/Insufficient/.test(e.message)?402:400,e.message);}
  }
  if(req.method==='GET'&&route.startsWith('/api/image-file/')){
    const user=who(req,res);if(!user)return;
    const id=route.slice('/api/image-file/'.length);
    if(!/^[a-f0-9-]{36}$/i.test(id))return fail(res,404,'Image not found');
    const job=db.prepare("SELECT output_path,content_type FROM generated_images WHERE id=? AND user_id=? AND status='completed'").get(id,user.id);
    if(!job||!job.output_path||!fs.existsSync(job.output_path))return fail(res,404,'Image not found');
    const type=job.content_type;
    if(!['image/jpeg','image/png'].includes(type))return fail(res,404,'Image not available');
    const disposition=url.searchParams.get('download')==='1'?'attachment':'inline';
    res.writeHead(200,{'Content-Type':type,'Content-Disposition':disposition+'; filename="viraforge-'+id+'.'+(type==='image/png'?'png':'jpg')+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    fs.createReadStream(job.output_path).pipe(res);return;
  }
  if(req.method==='GET'&&route==='/api/quote'){
    const q=quote(db,{model:url.searchParams.get('model'),duration:Number(url.searchParams.get('duration')),mode:url.searchParams.get('mode')});
    return q?json(res,200,q):fail(res,400,'Unsupported generation combination');
  }
  if(req.method==='POST'&&route==='/api/plan-interest'){
    const user=who(req,res);if(!user)return;
    if(limit(req,res,'plans',15))return;
    const input=await body(req);
    if(!creditPacks(db).some(p=>p.planId===input.planId))return fail(res,400,'Unsupported or unavailable pack');
    const result=db.prepare('INSERT OR IGNORE INTO plan_interest (id,user_id,plan_id) VALUES (?,?,?)')
      .run(randomUUID(),user.id,input.planId);
    return json(res,200,{ok:true,alreadyRegistered:result.changes===0,message:'Interest saved. Notifications are not active yet.'});
  }
  if(req.method==='GET'&&route==='/api/jobs'){
    const user=who(req,res);if(!user)return;
    const jobs=db.prepare('SELECT id,mode,model,prompt,duration,charged,status,video_url,error,created_at FROM jobs WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(user.id);
    return json(res,200,{jobs});
  }
  if(req.method==='POST'&&route==='/api/jobs'){
    const user=who(req,res);if(!user)return;
    if(!worker.enabled)return fail(res,503,'Paid AI provider is disabled; no credits were charged');
    if(limit(req,res,'jobs',5))return;
    const data=await body(req);
    const requestedModel=findModel(data.model,data.mode);
    if(!provider.isConfigured(requestedModel))return fail(res,503,'Selected AI model is not configured; no credits were charged');
    try {
      const job=createJob(db,user.id,{...data,clientKey:req.headers['idempotency-key']});
      return json(res,job.duplicate?200:201,{job,balance:currentUserById(user.id).balance});
    }catch(e){return fail(res,/Insufficient/.test(e.message)?402:400,e.message);}
  }
  if(req.method==='GET'&&route==='/api/admin/image-pricing'){
    if(!administrator(req,res))return;
    return json(res,200,{models:publicImageModels(db,true)});
  }
  if(req.method==='POST'&&route==='/api/admin/image-price'){
    const admin=administrator(req,res);if(!admin)return;
    if(limit(req,res,'image-pricing',30))return;
    try{return json(res,200,changeImageTariff(db,admin.id,await body(req)));}
    catch(e){return fail(res,400,e.message);}
  }
  if(req.method==='GET'&&route==='/api/admin/pricing'){
    if(!administrator(req,res))return;
    return json(res,200,{models:publicModels(db,true),packs:creditPacks(db,true),paymentsEnabled:false});
  }
  if(req.method==='POST'&&route==='/api/admin/model-price'){
    const admin=administrator(req,res);if(!admin)return;
    if(limit(req,res,'pricing',30))return;
    try {const updated=changeTariff(db,admin.id,await body(req));return json(res,200,updated);}
    catch(e){return fail(res,400,e.message);}
  }
  if(req.method==='POST'&&route==='/api/admin/model-rate'){
    const admin=administrator(req,res);if(!admin)return;
    if(limit(req,res,'pricing',30))return;
    try {const updated=changeRate(db,admin.id,await body(req));return json(res,200,updated);}
    catch(e){return fail(res,400,e.message);}
  }
  if(req.method==='POST'&&route==='/api/admin/pack-price'){
    const admin=administrator(req,res);if(!admin)return;
    if(limit(req,res,'pricing',30))return;
    try {const updated=changePack(db,admin.id,await body(req));return json(res,200,updated);}
    catch(e){return fail(res,400,e.message);}
  }
  if(req.method==='GET'&&route==='/api/admin/purchases'){
    if(!administrator(req,res))return;
    return json(res,200,{orders:listAdminPurchases(db)});
  }
  if(req.method==='GET'&&route==='/api/admin/jobs'){
    const admin=administrator(req,res);if(!admin)return;
    const jobs=db.prepare(`SELECT j.id,j.status,j.mode,j.model,j.charged,j.error,j.created_at,u.email
      FROM jobs j JOIN users u ON u.id=j.user_id ORDER BY j.created_at DESC LIMIT 50`).all();
    return json(res,200,{jobs});
  }
  if(req.method==='GET'&&route==='/api/admin/plans'){
    const admin=administrator(req,res);if(!admin)return;
    const interests=db.prepare('SELECT plan_id,COUNT(*) AS count FROM plan_interest GROUP BY plan_id').all();
    return json(res,200,{interests});
  }
  if(req.method==='GET'&&route==='/api/admin/summary'){
    const admin=administrator(req,res);if(!admin)return;
    const users=db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    const jobs=db.prepare('SELECT COUNT(*) AS n FROM jobs').get().n;
    const imageJobs=db.prepare('SELECT COUNT(*) AS n FROM generated_images').get().n;
    const reserved=db.prepare("SELECT COALESCE(SUM(charged),0) AS n FROM jobs WHERE status IN ('queued','submitting','processing','needs_review','completed')").get().n;
    return json(res,200,{users,jobs,imageJobs,spentCredits:reserved});
  }
  if(req.method==='GET'&&route==='/api/admin/users'){
    const admin=administrator(req,res);if(!admin)return;
    const q=String(url.searchParams.get('search')||'').trim().slice(0,100);
    const users=db.prepare('SELECT id,email,role,balance,created_at FROM users WHERE email LIKE ? ORDER BY created_at DESC LIMIT 50').all(`%${q}%`);
    return json(res,200,{users});
  }
  if(req.method==='POST'&&route==='/api/admin/credits'){
    const admin=administrator(req,res);if(!admin)return;
    if(limit(req,res,'admin',30))return;
    const data=await body(req);
    if(typeof data.userId!=='string'||!Number.isSafeInteger(data.delta)||data.delta===0||Math.abs(data.delta)>10000||typeof data.reason!=='string'||data.reason.trim().length<8||data.reason.length>200||typeof data.operationKey!=='string'||! /^[a-zA-Z0-9-]{12,80}$/.test(data.operationKey))return fail(res,400,'Invalid credit adjustment');
    try {
      const result=withTx(db,()=>{
        const changed=ledgerEntry(db,data.userId,data.delta,`admin:${data.operationKey}`,'admin_adjustment',data.reason.trim(),admin.id);
        if(changed)db.prepare('INSERT INTO admin_audit (id,actor_id,action,subject_id,details) VALUES (?,?,?,?,?)').run(randomUUID(),admin.id,'credit_adjustment',data.userId,JSON.stringify({delta:data.delta,reason:data.reason,operationKey:data.operationKey}));
        return {changed,balance:db.prepare('SELECT balance FROM users WHERE id=?').get(data.userId)?.balance};
      });
      return json(res,200,result);
    }catch(e){return fail(res,400,e.message);}
  }
  return fail(res,404,'API route not found');
}
function currentUserById(id){return db.prepare('SELECT id,email,role,balance FROM users WHERE id=?').get(id);}
function serve(req,res,url){
  // Admin is a separate protected page, not linked from the customer studio.
  if(url.pathname==='/admin'||url.pathname==='/admin.html'){
    const account=currentUser(db,req);
    if(!account||account.role!=='admin')return fail(res,404,'Not found');
  }
  const route=url.pathname==='/'?'index.html':url.pathname==='/admin'?'admin.html':decodeURIComponent(url.pathname.slice(1));
  const file=path.resolve(root,route);
  if(!file.startsWith(root+path.sep))return fail(res,403,'Forbidden');
  const ext=path.extname(file);
  if(!mime[ext])return fail(res,404,'Not found');
  fs.readFile(file,(err,contents)=>{
    if(err)return fail(res,404,'Not found');
    res.writeHead(200,{'Content-Type':mime[ext],'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});
    res.end(contents);
  });
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self' https:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  try{
    const url=new URL(req.url,'http://localhost');
    if(!['GET','POST'].includes(req.method))return fail(res,405,'Method not allowed');
    if(req.method==='POST'&&!validOrigin(req))return fail(res,403,'Cross-origin request rejected');
    if(url.pathname.startsWith('/api/'))return await api(req,res,url);
    if(req.method!=='GET')return fail(res,405,'Method not allowed');
    return serve(req,res,url);
  }catch(e){console.error('request error',e);return fail(res,400,e.message==='JSON body too large'?e.message:'Invalid request');}
});
if(require.main===module)server.listen(port,()=>console.log(`ViraForge local MVP: http://localhost:${port} (real AI ${worker.enabled?'configured':'disabled'})`));
module.exports={server,db,worker,imageWorker};
