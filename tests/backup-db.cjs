'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
async function main(){
  const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'burger-backup-test-'));
  try{
    const original=path.join(dir,'source.sqlite'),backupDir=path.join(dir,'encrypted');
    const db=new DatabaseSync(original);
    db.exec("CREATE TABLE checkpoints(message TEXT); INSERT INTO checkpoints VALUES('PRIVATE_TEST_RECORD_999')");
    db.close();
    const key=crypto.randomBytes(32).toString('hex');
    const env={...process.env,DATABASE_URL:'',BURGER_SQLITE_PATH:original,
      BURGER_BACKUP_DIR:backupDir,BACKUP_ENCRYPTION_KEY:key};
    const create=spawnSync(process.execPath,[path.join(__dirname,'../scripts/backup-db.cjs'),'create'],
      {env,encoding:'utf8'});
    assert.equal(create.status,0,create.stderr);
    const files=await fsp.readdir(backupDir);
    assert.equal(files.length,1);
    const backup=path.join(backupDir,files[0]);
    const ciphertext=await fsp.readFile(backup);
    assert.ok(!ciphertext.includes(Buffer.from('PRIVATE_TEST_RECORD_999')));
    const restore=path.join(dir,'offline-copy.sqlite');
    const decrypt=spawnSync(process.execPath,[path.join(__dirname,'../scripts/backup-db.cjs'),
      'decrypt',backup,restore],{env,encoding:'utf8'});
    assert.equal(decrypt.status,0,decrypt.stderr);
    const inspected=new DatabaseSync(restore,{readOnly:true});
    assert.equal(inspected.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    assert.equal(inspected.prepare('SELECT message FROM checkpoints').get().message,
      'PRIVATE_TEST_RECORD_999');
    inspected.close();
    const overwrite=spawnSync(process.execPath,[path.join(__dirname,'../scripts/backup-db.cjs'),
      'decrypt',backup,restore],{env,encoding:'utf8'});
    assert.notEqual(overwrite.status,0,'Decryption must not overwrite existing DB');
    const preserved=new DatabaseSync(restore,{readOnly:true});
    assert.equal(preserved.prepare('SELECT message FROM checkpoints').get().message,
      'PRIVATE_TEST_RECORD_999','Existing destination must remain unmodified');
    preserved.close();
    const wrong=spawnSync(process.execPath,[path.join(__dirname,'../scripts/backup-db.cjs'),
      'decrypt',backup,path.join(dir,'wrong-key.sqlite')],
      {env:{...env,BACKUP_ENCRYPTION_KEY:crypto.randomBytes(32).toString('hex')},
        encoding:'utf8'});
    assert.notEqual(wrong.status,0,'Wrong key must fail authentication');
    console.log('Database backup: encrypted SQLite snapshot, offline restore, no overwrite and wrong-key rejection PASS.');
  }finally{await fsp.rm(dir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1});
