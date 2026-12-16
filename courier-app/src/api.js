import { fetchText } from "../../mobile-shared/fetch-with-timeout.js";
import {Capacitor,CapacitorHttp} from '@capacitor/core';
// Separate from customer APK. Only the same trusted HTTPS BURGER backend is used.
const PROD='https://burger-app-919c.onrender.com';
export const configuredUrl=()=>{
  if(!Capacitor.isNativePlatform()&&import.meta.env.DEV&&!import.meta.env.VITE_API_URL)
    return window.location.origin;
  const target=String(import.meta.env.VITE_API_URL||PROD).replace(/\/+$/,'');
  if(Capacitor.isNativePlatform()&&!/^https:\/\/[^/]+$/i.test(target))
    throw Error('Доставчик танҳо ба сервери HTTPS пайваст мешавад.');
  return target;
};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let lastResponse=0;
let healthCheck;
async function verifyServiceReady(){
  if(Date.now()-lastResponse<15000)return;
  healthCheck??=run('/health',{attempts:8,timeoutMs:12000}).finally(()=>{healthCheck=null;});
  await healthCheck;
}
async function run(path,opts={}){
  if (!navigator.onLine) throw Error('Интернет дастрас нест.');
  const method=opts.method||'GET';
  const target=configuredUrl()+path;
  // Render free may sleep: wake with safe GET; never auto-retry mutating requests.
  if(!['GET','HEAD'].includes(method)&&path!=='/health'&&!opts.noPreflight)await verifyServiceReady();
  const headers={Accept:'application/json',...(opts.data!==undefined?{'Content-Type':'application/json'}:{}),
    ...(opts.token?{Authorization:'Bearer '+opts.token}:{})};
  const maxAttempts=method==='GET'?Math.min(25,opts.attempts||14):1;
  for(let i=0;i<maxAttempts;i++){
    try{
      let status,data;
      if(Capacitor.isNativePlatform()){
        const result=await CapacitorHttp.request({
          url:target,method,headers,...(opts.data!==undefined?{data:opts.data}:{}),
          connectTimeout:opts.timeoutMs||25000,readTimeout:opts.timeoutMs||30000,responseType:'json'
        });
        status=result.status;data=result.data;
      }else{
        ({status,data}=await fetchText(target,{method,headers,cache:'no-store',
          ...(opts.data!==undefined?{body:JSON.stringify(opts.data)}:{})},opts.timeoutMs||30000));
      }
      if(typeof data==='string'){
        try{data=JSON.parse(data);}catch{
          const e=new Error('Сервер ҳоло ҷавоби JSON надод. Ҳолати Render-ро санҷед.');
          e.status=status;e.transient=status>=500;throw e;
        }
      }
      if(status<200||status>=300){
        const e=new Error(data?.message||('Хатои сервер '+status));
        e.status=status;e.transient=status>=500;throw e;
      }
      if(path==='/health'&&data.status!=='ok'){
        const e=new Error('Сервер ҳоло фаъол нест.');e.transient=true;throw e;
      }
      lastResponse=Date.now();
      return data;
    }catch(e){
      if(navigator.onLine&&i+1<maxAttempts&&(e.transient||(!e.status&&method==='GET'))){
        await delay(2700);continue;
      }
      throw e;
    }
  }
}
export const login=(phone,password)=>run('/api/courier/auth/login',{method:'POST',data:{phone,password}});
export const me=token=>run('/api/courier/me',{token,attempts:2,timeoutMs:10000});
export const logout=token=>run('/api/courier/auth/logout',{token,method:'POST'});
export const orders=(token,options={})=>run('/api/courier/orders?recent=12',{token,...options});
export const order= (token,id)=>run('/api/courier/orders/'+encodeURIComponent(id),{token});
export const accept=(token,id)=>run('/api/courier/orders/'+encodeURIComponent(id)+'/accept',{token,method:'POST'});
export const pickup=(token,id)=>run('/api/courier/orders/'+encodeURIComponent(id)+'/pickup',{token,method:'POST'});
export const delivered=(token,id,proof)=>run('/api/courier/orders/'+encodeURIComponent(id)+'/delivered',{token,method:'POST',data:proof});
export const verifyQr=(token,id,proof)=>run('/api/courier/orders/'+encodeURIComponent(id)+'/verify-qr',{token,method:'POST',data:proof});
export const setAvailability=(token,ready)=>run('/api/courier/availability',{token,method:'POST',data:{ready}});
export const location=(token,id,point)=>run('/api/courier/orders/'+encodeURIComponent(id)+'/location',{token,method:'POST',data:point,noPreflight:true,timeoutMs:9000});
export const clearLocation=(token,id)=>run('/api/courier/orders/'+encodeURIComponent(id)+'/location',{token,method:'DELETE',noPreflight:true,timeoutMs:9000});
