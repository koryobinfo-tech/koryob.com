'use strict';
// Opt-in verified Telegram enrollment and recovery. Production is disabled until rollout QA.
const crypto=require('node:crypto');
const {configured,request}=require('./verify-gateway-client');
const normalize=value=>{
 const s=String(value??'').trim().replace(/[\s()-]/g,'');
 return /^\+[1-9]\d{8,14}$/.test(s)?s:null;
};
const proofInput=b=>typeof b?.challengeId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(b.challengeId)&&typeof b.challengeSecret==='string'&&/^[A-Za-z0-9_-]{43}$/.test(b.challengeSecret);
const unavailable=res=>res.status(503).json({code:'VERIFY_GATEWAY_UNAVAILABLE'});
const recoveryEnabled=()=>configured()&&process.env.VERIFY_GATEWAY_RECOVERY==='enabled';
const validCode=v=>typeof v==='string'&&/^\d{6}$/.test(v);
const validPassword=v=>typeof v==='string'&&v.length>=12&&v.length<=128;
const subject=row=>'recover:'+String(row.customer_id)+':'+crypto.createHash('sha256').update(row.password).digest('hex');
const fake=()=>({challengeId:crypto.randomUUID(),challengeSecret:crypto.randomBytes(32).toString('base64url'),telegramUrl:'https://t.me/KoryobVerifyBot?start=TFSv1_route_'+crypto.randomBytes(32).toString('base64url').slice(0,31),expiresAt:new Date(Date.now()+900000).toISOString()});
const safeChallenge=b=>proofInput(b)&&typeof b.telegramUrl==='string'&&/^https:\/\/t\.me\/KoryobVerifyBot\?start=[A-Za-z0-9_-]{43}$/.test(b.telegramUrl)&&typeof b.expiresAt==='string'&&Number.isFinite(Date.parse(b.expiresAt));
async function identity(pool,phone){
 const {rows}=await pool.query('SELECT i.customer_id,i.phone AS verified_phone,i.telegram_id,c.phone,c.password FROM customer_telegram_identity i JOIN customers c ON c.id::text=i.customer_id WHERE i.phone=$1',[phone]);
 const row=rows[0];return row&&normalize(row.phone)===phone&&typeof row.password==='string'&&row.password?row:null;
}
async function initialize(pool){
 if(!pool)return;
 await pool.query(`CREATE TABLE IF NOT EXISTS customer_telegram_identity (
 customer_id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, telegram_id TEXT NOT NULL UNIQUE,
 verified_at TIMESTAMPTZ NOT NULL DEFAULT now()
 )`);
 await pool.query(`CREATE OR REPLACE FUNCTION invalidate_customer_telegram_identity() RETURNS trigger LANGUAGE plpgsql AS $verify$
 BEGIN
  IF OLD.phone IS DISTINCT FROM NEW.phone THEN DELETE FROM customer_telegram_identity WHERE customer_id=OLD.id::text; END IF;
  RETURN NEW;
 END; $verify$`);
 await pool.query(`DO $verify$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='customer_phone_telegram_invalidate' AND tgrelid='customers'::regclass) THEN
   CREATE TRIGGER customer_phone_telegram_invalidate AFTER UPDATE OF phone ON customers FOR EACH ROW EXECUTE FUNCTION invalidate_customer_telegram_identity();
  END IF;
 END; $verify$`);
}
function register(app,{context,auth,limiter}){
 const prefix='/api/mobile/auth/telegram';
 app.get(prefix+'/config',(req,res)=>res.json({enabled:configured()&&!!context.pool(),passwordRecovery:recoveryEnabled()&&!!context.pool()}));
 app.post(prefix+'/recovery/start',limiter,async(req,res)=>{
  try{
   const pool=context.pool();if(!recoveryEnabled()||!pool)return unavailable(res);
   const phone=normalize(req.body?.phone);if(!phone)return res.status(400).json({code:'PHONE_E164_REQUIRED'});
   const row=await identity(pool,phone);
   if(!row)return res.status(201).json(fake());
   const result=await request('start',{purpose:'recover',subject:subject(row),phone,expectedTelegramId:row.telegram_id});
   if(result.status===429)return res.status(429).json({code:'RATE_LIMIT'});
   if(result.status!==201||!safeChallenge(result.body))return unavailable(res);
   const b=result.body;return res.status(201).json({challengeId:b.challengeId,challengeSecret:b.challengeSecret,telegramUrl:b.telegramUrl,expiresAt:b.expiresAt});
  }catch{return unavailable(res)}
 });
 app.post(prefix+'/recovery/confirm',limiter,async(req,res)=>{
  try{
   const pool=context.pool();if(!recoveryEnabled()||!pool)return unavailable(res);
   const b=req.body,phone=normalize(b?.phone);
   if(!phone||!proofInput(b)||!validCode(b.code)||!validPassword(b.password))return res.status(400).json({code:'INVALID_REQUEST'});
   const invalid=()=>res.status(400).json({code:'INVALID_VERIFICATION'});
   const row=await identity(pool,phone);if(!row)return invalid();
   const result=await request('verify',{challengeId:b.challengeId,challengeSecret:b.challengeSecret,code:b.code}),v=result.body;
   if(result.status===429)return res.status(429).json({code:'RATE_LIMIT'});
   if(result.status!==200||v.verified!==true||v.app!=='tfs'||v.purpose!=='recover'||v.subject!==subject(row)||v.phone!==phone||v.telegramId!==row.telegram_id||v.challengeId!==b.challengeId)return invalid();
   const passwordHash=context.hashPassword(b.password);
   const client=await pool.connect();
   try{
    await client.query('BEGIN');
    const current=(await client.query('SELECT phone,password FROM customers WHERE id=$1 FOR UPDATE',[row.customer_id])).rows[0];
    const link=(await client.query('SELECT phone,telegram_id FROM customer_telegram_identity WHERE customer_id=$1 FOR UPDATE',[row.customer_id])).rows[0];
    if(!current||!link||normalize(current.phone)!==phone||current.password!==row.password||link.phone!==phone||link.telegram_id!==row.telegram_id){await client.query('ROLLBACK');return invalid()}
    await client.query('UPDATE customers SET password=$2,updated_at=now() WHERE id=$1',[row.customer_id,passwordHash]);
    await client.query('DELETE FROM mobile_customer_sessions WHERE customer_id=$1',[row.customer_id]);
    await client.query('COMMIT');
    const cached=context.customers.find(x=>String(x.id)===row.customer_id);
    if(cached){cached.password=passwordHash;cached.updatedAt=new Date().toISOString()}
    return res.json({success:true});
   }catch{await client.query('ROLLBACK').catch(()=>{});return unavailable(res)}finally{client.release()}
  }catch{return unavailable(res)}
 });
 app.post(prefix+'/link/start',auth,limiter,async(req,res)=>{
  try{
   const pool=context.pool();if(!configured()||!pool)return unavailable(res);
   const customer=req.mobileCustomer,phone=normalize(customer.phone);
   const password=req.body?.password;
   if(typeof password!=='string'||password.length>128||!context.passwordMatches(password,customer.password))return res.status(401).json({code:'INVALID_CREDENTIALS'});
   if(!phone)return res.status(400).json({code:'PHONE_E164_REQUIRED'});
   const existing=await pool.query('SELECT 1 FROM customer_telegram_identity WHERE customer_id=$1',[String(customer.id)]);
   if(existing.rowCount)return res.status(409).json({code:'ALREADY_LINKED'});
   const response=await request('start',{purpose:'link',subject:String(customer.id),phone});
   if(response.status!==201)return res.status(response.status===429?429:503).json({code:'VERIFY_GATEWAY_UNAVAILABLE'});
   const b=response.body;
   if(!proofInput(b)||typeof b.telegramUrl!=='string'||!/^https:\/\/t\.me\/KoryobVerifyBot\?start=[A-Za-z0-9_-]{43}$/.test(b.telegramUrl))return unavailable(res);
   res.status(201).json({challengeId:b.challengeId,challengeSecret:b.challengeSecret,telegramUrl:b.telegramUrl,expiresAt:b.expiresAt});
  }catch{return unavailable(res)}
 });
 app.post(prefix+'/link/verify',auth,limiter,async(req,res)=>{
  try{
   const pool=context.pool();if(!configured()||!pool)return unavailable(res);
   const b=req.body,customer=req.mobileCustomer,phone=normalize(customer.phone);
   if(!proofInput(b)||!validCode(b.code)||typeof b.password!=='string'||b.password.length>128)return res.status(400).json({code:'INVALID_REQUEST'});
   if(!phone||!context.passwordMatches(b.password,customer.password))return res.status(401).json({code:'INVALID_CREDENTIALS'});
   const result=await request('verify',{challengeId:b.challengeId,challengeSecret:b.challengeSecret,code:b.code});
   const v=result.body;
   if(result.status!==200||v.verified!==true||v.app!=='tfs'||v.purpose!=='link'||v.subject!==String(customer.id)||v.phone!==phone||v.challengeId!==b.challengeId||typeof v.telegramId!=='string'||!/^[1-9]\d{0,15}$/.test(v.telegramId))return res.status(400).json({code:'INVALID_VERIFICATION'});
   // Recheck the current persisted customer and password under a row lock.
   const client=await pool.connect();
   try{
    await client.query('BEGIN');
    const current=(await client.query('SELECT phone,password FROM customers WHERE id=$1 FOR UPDATE',[String(customer.id)])).rows[0];
    if(!current||normalize(current.phone)!==phone||!context.passwordMatches(b.password,current.password)){
     await client.query('ROLLBACK');return res.status(409).json({code:'ACCOUNT_CHANGED'});
    }
    const inserted=await client.query('INSERT INTO customer_telegram_identity(customer_id,phone,telegram_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING customer_id',[String(customer.id),phone,v.telegramId]);
    await client.query('COMMIT');
    if(inserted.rowCount!==1)return res.status(409).json({code:'IDENTITY_CONFLICT'});
    return res.json({linked:true});
   }catch{await client.query('ROLLBACK').catch(()=>{});return unavailable(res)}finally{client.release()}
  }catch{return unavailable(res)}
 });
}
module.exports={initialize,register};
