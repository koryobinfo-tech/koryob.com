'use strict';
// Server-only, opt-in TOTP second factor. The at-rest AES key must be supplied
// by the operator via ADMIN_2FA_ENCRYPTION_KEY (64 hex chars).
const crypto=require('node:crypto');
const ALPHABET='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(bytes) {
  let bits=0,buffer=0,out='';
  for(const b of bytes){buffer=(buffer<<8)|b;bits+=8;while(bits>=5){out+=ALPHABET[(buffer>>>(bits-=5))&31];}}
  if(bits>0)out+=ALPHABET[(buffer<<(5-bits))&31];
  return out;
}
function decodeBase32(input) {
  const text=String(input||'').replace(/=|\s/g,'').toUpperCase();
  if(!/^[A-Z2-7]{16,128}$/.test(text))throw Error('Invalid TOTP secret');
  let bits=0,buffer=0,out=[];
  for(const c of text){buffer=(buffer<<5)|ALPHABET.indexOf(c);bits+=5;if(bits>=8){out.push((buffer>>>(bits-=8))&255);}}
  return Buffer.from(out);
}
function hotp(secret,counter) {
  const bytes=Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(counter));
  const digest=crypto.createHmac('sha1',decodeBase32(secret)).update(bytes).digest();
  const index=digest[19]&15;
  return String((digest.readUInt32BE(index)&0x7fffffff)%1000000).padStart(6,'0');
}
function verifyTotp(secret,code,time=Date.now()) {
  if(typeof code!=='string'||!/^[0-9]{6}$/.test(code))return null;
  const base=Math.floor(time/30000);
  for(const offset of [-1,0,1]) {
    const step=base+offset;
    if(step<0)continue;
    const candidate=hotp(secret,step);
    if(crypto.timingSafeEqual(Buffer.from(code),Buffer.from(candidate)))return step;
  }
  return null;
}
function backupCode() {
  const raw=crypto.randomBytes(10).toString('hex').toUpperCase();
  return raw.match(/.{1,5}/g).join('-');
}
function normalizeBackup(code) {
  return typeof code==='string'?code.replace(/[-\s]/g,'').toUpperCase():'';
}
function backupHash(code){return crypto.createHash('sha256').update(normalizeBackup(code)).digest('hex');}
function readKey() {
  const value=process.env.ADMIN_2FA_ENCRYPTION_KEY||'';
  return /^[a-f0-9]{64}$/i.test(value)?Buffer.from(value,'hex'):null;
}
function encrypt(secret,key) {
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const ciphertext=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),ciphertext].map(buffer=>buffer.toString('base64url')).join('.');
}
function decrypt(payload,key) {
  const fields=String(payload).split('.');
  if(fields.length!==3)throw Error('Invalid encrypted TOTP payload');
  const [iv,tag,data]=fields.map(part=>Buffer.from(part,'base64url'));
  const cipher=crypto.createDecipheriv('aes-256-gcm',key,iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data),cipher.final()]).toString('utf8');
}
async function initializeAdminTwoFactor(db,pool) {
  const sql='CREATE TABLE IF NOT EXISTS admin_second_factor ('+
    'singleton_id INTEGER PRIMARY KEY CHECK(singleton_id=1),'+
    'secret_ciphertext TEXT NOT NULL,recovery_hashes TEXT NOT NULL,'+
    'last_counter BIGINT NOT NULL DEFAULT -1,enabled_at TEXT NOT NULL)';
  if(pool)await pool.query(sql);
  else db.exec(sql);
}
function createAdminTwoFactor({db,pool}) {
  const pending=new Map();
  const getPool=()=>pool();
  async function read() {
    const p=getPool();
    return p?(await p.query('SELECT * FROM admin_second_factor WHERE singleton_id=1')).rows[0]||null:
      db.prepare('SELECT * FROM admin_second_factor WHERE singleton_id=1').get();
  }
  async function status() {
    return {enabled:!!(await read()),available:!!readKey()};
  }
  async function begin(sessionId,username) {
    if(!readKey())throw Error('2FA encryption key is not configured.');
    if(await read())throw Error('2FA is already enabled.');
    const secret=base32(crypto.randomBytes(20));
    const token=String(sessionId||'');
    if(!token)throw Error('Missing admin session');
    pending.set(token,{secret,expires:Date.now()+10*60*1000});
    return {secret,otpauthUrl:'otpauth://totp/'+encodeURIComponent('BURGER.TJ:'+username)+
      '?secret='+secret+'&issuer='+encodeURIComponent('BURGER.TJ')+
      '&algorithm=SHA1&digits=6&period=30',expiresSeconds:600};
  }
  async function confirm(sessionId,code) {
    const token=String(sessionId||'');
    const row=pending.get(token);
    if(!row||row.expires<Date.now()) {pending.delete(token);return null;}
    if(verifyTotp(row.secret,code)===null)return null;
    const key=readKey();
    if(!key)throw Error('2FA encryption key missing');
    if(await read())throw Error('2FA is already enabled.');
    const recoveryCodes=Array.from({length:8},()=>backupCode());
    const hashes=JSON.stringify(recoveryCodes.map(backupHash));
    const ciphertext=encrypt(row.secret,key);
    const p=getPool();
    if(p)await p.query('INSERT INTO admin_second_factor(singleton_id,secret_ciphertext,recovery_hashes,last_counter,enabled_at) VALUES(1,$1,$2,-1,$3)',
      [ciphertext,hashes,new Date().toISOString()]);
    else db.prepare('INSERT INTO admin_second_factor(singleton_id,secret_ciphertext,recovery_hashes,last_counter,enabled_at) VALUES(1,?,?,-1,?)')
      .run(ciphertext,hashes,new Date().toISOString());
    pending.clear();
    return {recoveryCodes};
  }
  async function verifyAndConsume(code) {
    const row=await read();
    if(!row)return false;
    const key=readKey();
    if(!key)throw Error('2FA encryption key missing; login is fail-closed');
    const secret=decrypt(row.secret_ciphertext,key);
    const counter=verifyTotp(secret,code);
    if(counter!==null) {
      const p=getPool();
      const sql='UPDATE admin_second_factor SET last_counter=$1 WHERE singleton_id=1 AND last_counter<$1';
      const result=p?(await p.query(sql,[counter])).rowCount:
        db.prepare('UPDATE admin_second_factor SET last_counter=? WHERE singleton_id=1 AND last_counter<?').run(counter,counter).changes;
      return result===1;
    }
    const normalized=normalizeBackup(code);
    if(!/^[A-F0-9]{20}$/.test(normalized))return false;
    const hash=backupHash(normalized);
    const list=JSON.parse(row.recovery_hashes);
    if(!Array.isArray(list)||!list.includes(hash))return false;
    const updated=JSON.stringify(list.filter(entry=>entry!==hash));
    const p=getPool();
    const result=p?(await p.query('UPDATE admin_second_factor SET recovery_hashes=$1 WHERE singleton_id=1 AND recovery_hashes=$2',
      [updated,row.recovery_hashes])).rowCount:
      db.prepare('UPDATE admin_second_factor SET recovery_hashes=? WHERE singleton_id=1 AND recovery_hashes=?')
        .run(updated,row.recovery_hashes).changes;
    return result===1;
  }
  async function disable() {
    const p=getPool();
    if(p)await p.query('DELETE FROM admin_second_factor WHERE singleton_id=1');
    else db.prepare('DELETE FROM admin_second_factor WHERE singleton_id=1').run();
    pending.clear();
  }
  return {status,begin,confirm,verifyAndConsume,disable};
}
module.exports={initializeAdminTwoFactor,createAdminTwoFactor,base32,hotp,verifyTotp,
  backupHash,normalizeBackup,encrypt,decrypt,readKey};
