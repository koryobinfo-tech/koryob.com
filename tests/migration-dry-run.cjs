// Verify the fail-closed offline migration dry run, without database or secrets.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'burger-import-test-'));
const fixture=path.join(temp,'backup.json');
const backup={format:'burger-admin-api-backup-v1',
  origin:'https://burger-app-919c.onrender.com',createdAt:new Date().toISOString(),
  counts:{customers:0,products:0,orders:0,advertisements:0,paymentsTotal:0},
  products:[],customers:[],orders:[],settings:{},advertisements:[],adMedia:[]};
try{
  fs.writeFileSync(fixture,JSON.stringify(backup));
  const script=path.resolve(__dirname,'../migration/import-to-neon.cjs');
  const args=[script,fixture,'--dry-run'];
  const cleanEnv={...process.env,DATABASE_URL:''};
  const dry=spawnSync(process.execPath,args,{encoding:'utf8',env:cleanEnv});
  assert.equal(dry.status,0,dry.stderr);
  assert.match(dry.stdout,/DRY RUN PASSED/);
  const noCredentials=spawnSync(process.execPath,[script,fixture,'--import'],{
    encoding:'utf8',env:cleanEnv});
  assert.notEqual(noCredentials.status,0);
  assert.match(noCredentials.stderr,/DATABASE_URL/);
  backup.counts.orders=1;
  fs.writeFileSync(fixture,JSON.stringify(backup));
  const tampered=spawnSync(process.execPath,args,{encoding:'utf8',env:cleanEnv});
  assert.notEqual(tampered.status,0);
  assert.match(tampered.stderr,/Count mismatch/);
  console.log('Migration dry-run, missing-credential and corrupt-backup safeguards passed.');
}finally{fs.rmSync(temp,{recursive:true,force:true});}
