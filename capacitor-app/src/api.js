import { fetchText } from "../../mobile-shared/fetch-with-timeout.js";
import { Capacitor, CapacitorHttp } from '@capacitor/core';

// BURGER is a customer app: backend configuration is NOT exposed in its UI.
// Local dev uses Vite's /api proxy. Released APK uses one verified HTTPS origin.
const PRODUCTION_URL = 'https://burger-app-919c.onrender.com';
export function configuredUrl() {
  if (!Capacitor.isNativePlatform() && import.meta.env.DEV && !import.meta.env.VITE_API_URL)
    return window.location.origin;
  const target=String(import.meta.env.VITE_API_URL || PRODUCTION_URL).replace(/\/+$/, '');
  if (Capacitor.isNativePlatform() && !/^https:\/\/[^/]+$/i.test(target))
    throw Error('Барномаи Android танҳо ба сервери HTTPS пайваст мешавад.');
  return target;
}
export function resolveMedia(value) {
  if (!value || typeof value !== 'string') return '';
  try {
    const url = new URL(value, configuredUrl() + '/');
    return (url.protocol==='https:' || (!Capacitor.isNativePlatform() && url.protocol==='http:')) ? url.href : '';
  } catch { return ''; }
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let lastResponse = 0;
let healthCheck;
async function verifyServiceReady() {
  if (Date.now() - lastResponse < 15000) return;
  healthCheck ??= api('/health', { noPreflight: true }).finally(() => { healthCheck = null; });
  await healthCheck;
}
async function requestOnce(url, method, headers, body, timeoutMs) {
  let status, data;
  if (Capacitor.isNativePlatform()) {
    const result = await CapacitorHttp.request({
      url, method, headers, ...(body !== undefined ? { data: body } : {}),
      connectTimeout: timeoutMs || 90000, readTimeout: timeoutMs || 90000, responseType: 'json'
    });
    status = result.status; data = result.data;
  } else {
    ({status,data} = await fetchText(url, {
      method, headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    }, timeoutMs));
  }
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch {
      const error = new Error(status === 404
        ? 'Ин функсия дар сервери Render ҳанӯз насб нашудааст. Версияи серверро нав кунед.'
        : 'Сервер ҳоло ҷавоби HTML дод. Render Free метавонад бедор шуда истода бошад.');
      error.status = status;
      error.serverNotReady = status !== 404;
      throw error;
    }
  }
  if (status < 200 || status >= 300) {
    const error = new Error((data && data.message) || (status===429
      ? 'Дархостҳо зиёданд. Баъдтар кӯшиш кунед.'
      : status===404 ? 'Дар сервер чунин функсия нест. Версияи Render-ро нав кунед.' : 'Хатои сервер ('+status+')'));
    error.status = status;
    throw error;
  }
  return data;
}
export async function api(path, options={}) {
  const method = options.method || 'GET';
  // Render Free may answer with a temporary HTML spinner after an idle spin-down.
  // Wake it via a harmless GET before non-idempotent writes: never retry a submitted order.
  if (!['GET','HEAD'].includes(method) && !options.noPreflight) {
    await verifyServiceReady();
  }
  const headers={Accept:'application/json',
    ...(options.data!==undefined ? {'Content-Type':'application/json'} :{}),
    ...(options.headers || {})};
  const url=configuredUrl()+path;
  const safeRead=method==='GET'||method==='HEAD';
  const deadline=Date.now()+110000;
  for (;;) {
    try {
      const result=await requestOnce(url,method,headers,options.data,options.timeoutMs);
      if (path==='/health' && (!result || result.status!=='ok'))
        throw Object.assign(new Error('Сервер ҳоло омода нест.'),{serverNotReady:true});
      lastResponse = Date.now();
      return result;
    } catch(err) {
      if (safeRead && options.retryRead !== false && Date.now()<deadline && (err.serverNotReady || (!err.status && err.name!=='SyntaxError'))) {
        await sleep(3500);
        continue;
      }
      if (err.status) throw err;
      throw new Error('Ба сервер пайваст нашуд. Интернетро санҷед ва дубора кӯшиш кунед.');
    }
  }
}
const bearer=token=>({Authorization:'Bearer '+token});
export const registerCustomer = data => api('/api/mobile/auth/register',{method:'POST',data});
export const loginCustomer = data => api('/api/mobile/auth/login',{method:'POST',data});
export const meCustomer = token => api('/api/mobile/auth/me',{headers:bearer(token)});
export const logoutCustomer = token => api('/api/mobile/auth/logout',{method:'POST',headers:bearer(token)});
export const updateProfile = (token,data) => api('/api/mobile/auth/profile',{method:'PATCH',data,headers:bearer(token)});
export const getCustomerOrders = (token,offset=0) => api('/api/mobile/orders?limit=20&offset='+offset,{headers:bearer(token)});
export const getMobileOrder = (token,id,{background=false}={}) => api('/api/mobile/orders/'+encodeURIComponent(id),{
  headers:bearer(token),...(background?{retryRead:false,timeoutMs:10000}:{})
});
// Fresh courier GPS is visible only to the customer owning this active order.
export const getCourierTracking = (token,id) => api('/api/mobile/orders/'+encodeURIComponent(id)+'/courier-location',{headers:bearer(token),retryRead:false,timeoutMs:9000});
export const cancelCustomerOrder = (token,id,reason) => api('/api/mobile/orders/'+encodeURIComponent(id)+'/cancel',{method:'POST',data:{reason},headers:bearer(token)});
export const confirmReceipt = (token,id) => api('/api/mobile/orders/'+encodeURIComponent(id)+'/received',{method:'PATCH',headers:bearer(token)});
export const sendReview = (token,id,data) => api('/api/mobile/orders/'+encodeURIComponent(id)+'/review',{method:'POST',data,headers:bearer(token)});
export const updateCourierLocation = (token,id,data) => api('/api/mobile/orders/'+encodeURIComponent(id)+'/location',{method:'POST',data,headers:bearer(token),noPreflight:true,timeoutMs:12000});
export const stopCourierLocation = (token,id) => api('/api/mobile/orders/'+encodeURIComponent(id)+'/location',{method:'DELETE',headers:bearer(token),noPreflight:true,timeoutMs:12000});
export const getAdvertisements = () => api('/api/advertisements', { timeoutMs: 12000, retryRead: false });
let combinedCatalog = true;
export async function getCatalog() {
  if (combinedCatalog) {
    try {
      const catalog = await api('/api/mobile/catalog');
      if (Array.isArray(catalog?.products)) return catalog;
      throw Error('Каталоги сервер шакли дуруст надорад.');
    } catch (error) {
      if (error.status !== 404) throw error;
      combinedCatalog = false;
    }
  }
  // Старый сервер обслуживает каталог двумя независимыми маршрутами.
  const [catalogResult,settingsResult] = await Promise.allSettled([api('/api/products'),api('/api/settings')]);
  if (catalogResult.status === 'rejected') throw catalogResult.reason;
  if (!Array.isArray(catalogResult.value)) throw Error('Каталоги сервер шакли дуруст надорад.');
  return {products:catalogResult.value,settings:settingsResult.status === 'fulfilled' ? settingsResult.value : null};
}
export const getQuote = (items,promoCode='') => api('/api/guest/quote',{method:'POST',data:{items,promoCode}});
export const createOrder = (payload,key,token,customerToken) => api('/api/guest/orders',{
  method:'POST',data:payload,headers:{'Idempotency-Key':key,'X-Order-Token':token,
    ...(customerToken?{'X-Customer-Token':customerToken}:{})}
});
export const getOrder = (id,token) => api('/api/guest/orders/'+encodeURIComponent(id),{
  headers:bearer(token)
});

// Short-lived customer-only QR for a single order. Rotates every time this screen is opened.
export const issueOrderQr=(token,id)=>api('/api/mobile/orders/'+encodeURIComponent(id)+'/qr',{method:'POST',headers:bearer(token)});

// Чат: короткие фоновые запросы и повтор отправки с ключом черновика.
const chatApi = (token, path, options = {}) => api('/api/mobile/chat' + path, {
  headers: bearer(token), timeoutMs: 12000, retryRead: false, noPreflight: true, ...options
});
export const getChatUnread = token => chatApi(token, '/unread');
export const getChatMessages = (token, before) => chatApi(token, '/messages' + (before ? '?before=' + before : ''));
export const getChatUpdates = (token, after, receipts) => {
  const query = new URLSearchParams({ after });
  if (receipts.length) query.set('receipts', receipts.join(','));
  return chatApi(token, '/messages?' + query);
};
export const markChatRead = (token, ids) => chatApi(token, '/read', { method: 'PATCH', data: { ids } });
export const sendChatMessage = (token, data) => chatApi(token, '/messages', { method: 'POST', data, timeoutMs: 30000 });
