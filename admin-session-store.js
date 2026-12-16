'use strict';
// Durable, two-hour admin sessions. Only SHA-256 hashes of random session
// tokens are persisted; a Render process restart does not force a new TOTP.
// Sessions are created only after password + (when enabled) MFA verification.
const crypto=require('node:crypto');
const ADMIN_SESSION_TTL_MS=2*60*60*1000;
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const validToken=token=>typeof token==='string'&&/^[a-f0-9]{64}$/.test(token);
async function initializeAdminSessionStore(db,pool){
  const schema='CREATE TABLE IF NOT EXISTS burger_admin_sessions('+
    'token_hash TEXT PRIMARY KEY,username TEXT NOT NULL,'+
    'created_at TEXT NOT NULL,expires_at TEXT NOT NULL)';
  if(pool)await pool.query(schema);
  else db.exec(schema);
}
function createAdminSessionStore({db,pool,now=()=>Date.now()}){
  const pg=()=>pool();
  async function issue(username){
    if(typeof username!=='string'||!username.trim())throw Error('Admin username missing');
    const token=crypto.randomBytes(32).toString('hex');
    const createdAt=new Date(now()).toISOString();
    const expiresAt=new Date(now()+ADMIN_SESSION_TTL_MS).toISOString();
    if(pg()){
      await pg().query('INSERT INTO burger_admin_sessions(token_hash,username,created_at,expires_at) VALUES($1,$2,$3,$4)',
        [sha(token),username,createdAt,expiresAt]);
    }else{
      db.prepare('INSERT INTO burger_admin_sessions(token_hash,username,created_at,expires_at) VALUES(?,?,?,?)')
        .run(sha(token),username,createdAt,expiresAt);
    }
    return token;
  }
  async function find(token){
    if(!validToken(token))return null;
    const digest=sha(token),p=pg();
    const row=p?(await p.query('SELECT username,expires_at FROM burger_admin_sessions WHERE token_hash=$1',[digest])).rows[0]:
      db.prepare('SELECT username,expires_at FROM burger_admin_sessions WHERE token_hash=?').get(digest);
    if(!row)return null;
    const expiration=Date.parse(row.expires_at);
    if(!Number.isFinite(expiration)||expiration<=now()){
      await revoke(token);
      return null;
    }
    return {username:row.username,expiresAt:expiration};
  }
  async function revoke(token){
    if(!validToken(token))return;
    const digest=sha(token),p=pg();
    if(p)await p.query('DELETE FROM burger_admin_sessions WHERE token_hash=$1',[digest]);
    else db.prepare('DELETE FROM burger_admin_sessions WHERE token_hash=?').run(digest);
  }
  async function revokeAll(){
    const p=pg();
    if(p)await p.query('DELETE FROM burger_admin_sessions');
    else db.prepare('DELETE FROM burger_admin_sessions').run();
  }
  async function revokeOthers(token){
    if(!validToken(token))throw Error('Admin session missing');
    const digest=sha(token),p=pg();
    if(p)await p.query('DELETE FROM burger_admin_sessions WHERE token_hash<>$1',[digest]);
    else db.prepare('DELETE FROM burger_admin_sessions WHERE token_hash<>?').run(digest);
  }
  return {issue,find,revoke,revokeAll,revokeOthers};
}
module.exports={ADMIN_SESSION_TTL_MS,initializeAdminSessionStore,createAdminSessionStore};
