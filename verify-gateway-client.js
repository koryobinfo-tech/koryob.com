'use strict';
const ORIGIN = 'https://koryob-verify.vercel.app';
const key = () => process.env.VERIFY_GATEWAY_SERVICE_KEY;
function configured() {return process.env.VERIFY_GATEWAY_MODE==='central' && /^[A-Za-z0-9_-]{48,256}$/.test(key()||'')}
async function request(action,body) {
 if(!configured()||!['start','status','verify'].includes(action)) throw new Error('VERIFY_GATEWAY_UNAVAILABLE');
 try {
  const response=await fetch(ORIGIN+'/api/'+action,{method:'POST',headers:{'Authorization':'Bearer '+key(),'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(8000)});
  const payload=await response.json();
  return {status:response.status,body:payload};
 } catch {throw new Error('VERIFY_GATEWAY_UNAVAILABLE')}
}
// Startup-only diagnostic. No account, phone, OTP or challenge is created.
// A random nonexistent proof returns 404 only after gateway authentication and DB lookup.
async function connectionProbe(fetcher=globalThis.fetch) {
 const credential=key();
 if(!/^[A-Za-z0-9_-]{48,256}$/.test(credential||''))return 'NOT_CONFIGURED';
 const {randomUUID,randomBytes}=require('node:crypto');
 try{
  const response=await fetcher(ORIGIN+'/api/status',{method:'POST',headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({challengeId:randomUUID(),challengeSecret:randomBytes(32).toString('base64url')}),redirect:'error',signal:AbortSignal.timeout(8000)});
  const payload=await response.json();
  if(response.status===404&&payload?.error==='CHALLENGE_NOT_FOUND')return 'AUTHENTICATED_DB_OK';
  if(response.status===401)return 'AUTH_REJECTED';
  return 'UNEXPECTED_RESPONSE';
 }catch{return 'UNREACHABLE'}
}
// Read-only deployment preflight, independent of customer OTP feature flags.
async function routerProbe(fetcher=globalThis.fetch) {
 const credential=key();
 if(!/^[A-Za-z0-9_-]{48,256}$/.test(credential||''))return 'NOT_CONFIGURED';
 try{
  const response=await fetcher(ORIGIN+'/api/router-health',{method:'POST',headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json',Accept:'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(65000)});
  const payload=await response.json();
  if(response.status===200&&payload?.ready===true&&payload?.legacy===true)return 'LEGACY_AND_TFS_OK';
  if(response.status===401)return 'AUTH_REJECTED';
  if(response.status===503)return payload?.error==='ROUTER_NOT_READY'?'ROUTER_NOT_READY':'LEGACY_OR_DATABASE_UNAVAILABLE';
  return 'UNEXPECTED_RESPONSE';
 }catch{return 'UNREACHABLE'}
}
module.exports={configured,request,connectionProbe,routerProbe};
