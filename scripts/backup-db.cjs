'use strict';
// Explicit, operator-run, AES-256-GCM encrypted database backups.
// "create" never reads a production database unless an operator runs the script there.
// "decrypt" never overwrites an existing file or restores into a live database.
const crypto=require('node:crypto');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {pipeline}=require('node:stream/promises');
const {createGzip,createGunzip}=require('node:zlib');
const MAGIC=Buffer.from('BGRBAK01');
const KEY_NAME='BACKUP_ENCRYPTION_KEY';
function readKey(){
  const value=process.env[KEY_NAME]||'';
  if(!/^[a-f0-9]{64}$/i.test(value))
    throw Error('BACKUP_ENCRYPTION_KEY must be 64 hex characters. No backup made.');
  return Buffer.from(value,'hex');
}
async function encryptStream(source,dest,key,kind){
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const output=fs.createWriteStream(dest,{flags:'wx',mode:0o600});
  let created=false;
  output.once('open',()=>{created=true;});
  output.write(Buffer.concat([MAGIC,Buffer.from(kind),iv]));
  try{
    await pipeline(source,createGzip({level:6}),cipher,output);
    await fsp.appendFile(dest,cipher.getAuthTag());
  }catch(e){if(created)await fsp.rm(dest,{force:true});throw e;}
}
async function decryptFile(input,dest,key){
  const fd=await fsp.open(input,'r');
  const stat=await fd.stat();
  if(stat.size<8+1+12+16)throw Error('Backup file too small.');
  const header=Buffer.alloc(21),tag=Buffer.alloc(16);
  await fd.read(header,0,21,0);
  await fd.read(tag,0,16,stat.size-16);
  await fd.close();
  if(!header.subarray(0,8).equals(MAGIC)||!['S','P'].includes(header.subarray(8,9).toString()))
    throw Error('Not a BURGER encrypted backup.');
  const decipher=crypto.createDecipheriv('aes-256-gcm',key,header.subarray(9,21));
  decipher.setAuthTag(tag);
  const output=fs.createWriteStream(dest,{flags:'wx',mode:0o600});
  let created=false;
  output.once('open',()=>{created=true;});
  try{
    await pipeline(fs.createReadStream(input,{start:21,end:stat.size-17}),
      decipher,createGunzip(),output);
  }catch(e){if(created)await fsp.rm(dest,{force:true});throw e;}
  return header.subarray(8,9).toString();
}
async function backup(){
  const key=readKey(),dir=path.resolve(process.env.BURGER_BACKUP_DIR||path.join(__dirname,'..','backups'));
  await fsp.mkdir(dir,{recursive:true,mode:0o700});
  const now=new Date().toISOString().replace(/[.:]/g,'-');
  const unique=crypto.randomBytes(4).toString('hex');
  const kind=process.env.DATABASE_URL?'P':'S';
  const dest=path.join(dir,'burger-'+now+'-'+unique+'-'+(kind==='P'?'postgres':'sqlite')+'.bak.enc');
  if(kind==='P'){
    const url=new URL(process.env.DATABASE_URL);
    if(!['postgres:','postgresql:'].includes(url.protocol))throw Error('Invalid DATABASE_URL protocol.');
    const env={...process.env,
      PGHOST:url.hostname,PGPORT:url.port||'5432',
      PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password),
      PGDATABASE:decodeURIComponent(url.pathname.slice(1)),
      PGSSLMODE:process.env.PG_SSL==='false'?'disable':'require'};
    const child=spawn('pg_dump',['--format=custom','--no-owner','--no-acl'],{
      env,stdio:['ignore','pipe','pipe']});
    // Register the close listener before piping; otherwise a fast pg_dump exit
    // could occur before we started awaiting it, hanging the backup job.
    const childExit=new Promise(resolve=>child.once('close',resolve));
    let stderr='';
    child.stderr.on('data',chunk=>{stderr=(stderr+String(chunk)).slice(-1000)});
    child.once('error',error=>{
      stderr='pg_dump failed to start: '+error.code;
      child.stdout?.destroy(error);
    });
    try{
      await encryptStream(child.stdout,dest,key,'P');
      const code=await childExit;
      if(code!==0)throw Error('pg_dump failed: '+stderr.replace(/password\s*[:=]\s*\S+/ig,'password:***'));
    }catch(e){if(child.exitCode===null)child.kill();await fsp.rm(dest,{force:true});throw e;}
  }else{
    const dbPath=path.resolve(process.env.BURGER_SQLITE_PATH||path.join(__dirname,'..','burger.db'));
    if(!fs.existsSync(dbPath))throw Error('SQLite database file does not exist: '+dbPath);
    const dirTemp=await fsp.mkdtemp(path.join(dir,'.pending-'));
    const temp=path.join(dirTemp,'consistent.sqlite');
    try{
      // VACUUM INTO takes a consistent transaction snapshot, including WAL data.
      const {DatabaseSync}=require('node:sqlite');
      const db=new DatabaseSync(dbPath,{readOnly:true});
      try{db.exec("VACUUM INTO '"+temp.replace(/'/g,"''")+"'");}
      finally{db.close();}
      await encryptStream(fs.createReadStream(temp),dest,key,'S');
    }finally{
      await fsp.rm(dirTemp,{recursive:true,force:true});
    }
  }
  console.log('Encrypted backup created:',dest);
  console.log('Store your encryption key separately. Test restoration before relying on this backup.');
}
async function main(){
  process.umask(0o077);
  const command=process.argv[2];
  const key=readKey();
  if(command==='create')return backup();
  if(command==='decrypt'){
    if(!process.argv[3]||!process.argv[4])
      throw Error('Usage: node scripts/backup-db.cjs decrypt <backup.bak.enc> <NEW output path>');
    const input=path.resolve(process.argv[3]),output=path.resolve(process.argv[4]);
    if(input===output)throw Error('Output must differ from encrypted backup.');
    const kind=await decryptFile(input,output,key);
    console.log('Decrypted to NEW file:',output,'(type '+(kind==='S'?'SQLite':'PostgreSQL custom dump')+')');
    console.log('Review this file in a safe offline environment. No live DB was modified.');
    return;
  }
  throw Error('Usage: node scripts/backup-db.cjs create | decrypt <backup> <NEW file>');
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={encryptStream,decryptFile,readKey};
