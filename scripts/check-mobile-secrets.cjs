'use strict';
// CI guardrail: reject server-only secret names and recognizable credential literals
// in customer/courier application sources and generated web bundles.
const fs=require('node:fs');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'..');
const APP_ROOTS=['capacitor-app','courier-app'];
const EXCLUDES=new Set(['node_modules','.git','android','ios','.gradle','coverage','build','.vite','.cache']);
const SOURCE_EXT=/\.(?:js|jsx|ts|tsx|mjs|cjs|html|json)$/i;
const SECRET_NAMES=/\b(?:DATABASE_URL|POSTGRES_PASSWORD|SMARTPAY_API_KEY|SMARTPAY_WEBHOOK_SECRET|ADMIN_2FA_ENCRYPTION_KEY|BACKUP_ENCRYPTION_KEY|PGPASSWORD|FCM_SERVICE_ACCOUNT_JSON|SERVICE_ACCOUNT_PRIVATE_KEY)\b/;
const MATERIAL=[
  ['private key block',/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['OpenAI credential',/\bsk-(?:proj-|live-)?[a-zA-Z0-9_-]{24,}\b/],
  ['GitHub access token',/\bgh[pousr]_[a-zA-Z0-9]{30,}\b/],
  ['Google API credential',/\bAIza[0-9A-Za-z_-]{35}\b/],
  ['embedded database password',/\bpostgres(?:ql)?:\/\/[^/\s:@]+:[^@\s/]+@/i],
  ['payment provider secret',/\b(?:whsec|rk_live|sk_live)_[a-zA-Z0-9]{16,}\b/]
];
function scanText(content,{source=true}={}){
  const found=[];
  if(source&&SECRET_NAMES.test(content))found.push('server-only environment variable');
  for(const [name,pattern] of MATERIAL)if(pattern.test(content))found.push(name);
  return found;
}
function walk(base,into){
  if(!fs.existsSync(base))return;
  for(const entry of fs.readdirSync(base,{withFileTypes:true})){
    if(EXCLUDES.has(entry.name))continue;
    const full=path.join(base,entry.name);
    if(entry.isDirectory())walk(full,into);
    else if(entry.isFile()&&SOURCE_EXT.test(entry.name)&&fs.statSync(full).size<=3_000_000)
      into.push(full);
  }
}
function run(includeDist=false){
  let count=0,failed=0;
  for(const name of APP_ROOTS){
    for(const folder of ['src','index.html',...(includeDist?['dist']:[])]){
      const location=path.join(ROOT,name,folder);
      if(!fs.existsSync(location))continue;
      const list=[];
      if(fs.statSync(location).isDirectory())walk(location,list);
      else list.push(location);
      for(const file of list){
        count++;
        const issues=scanText(fs.readFileSync(file,'utf8'),{source:folder!=='dist'});
        if(issues.length){
          failed++;
          // Never print the matched key or value into CI logs.
          console.error('Secret exposure risk:',path.relative(ROOT,file),issues.join(', '));
        }
      }
    }
  }
  if(failed)throw Error(failed+' application files may contain server-side secrets.');
  console.log('Mobile credential guard PASS: scanned '+count+' files'+(includeDist?' including generated bundles':'')+'.');
}
if(require.main===module){
  try{run(process.argv.includes('--dist'))}
  catch(error){console.error(error.message);process.exitCode=1}
}
module.exports={scanText,run};
