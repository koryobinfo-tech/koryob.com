import { formatDate, getLanguage, languageOptions, setAppLanguage, t } from "../../mobile-shared/i18n.js";
import '../../mobile-shared/premium-red.css';
import './style.css';
import {icon} from '../../mobile-shared/icons.js';
import '../../mobile-shared/delivery-map.css';
import '../../mobile-shared/interface-quality.css';
import {applyInterfaceQuality,readInterfaceQuality,qualityOptions} from '../../mobile-shared/interface-quality.js';
import * as api from './api.js';
import {readSession,writeSession,deleteSession} from './storage.js';
import {Capacitor,registerPlugin} from '@capacitor/core';
import {BarcodeScanner,BarcodeFormat} from '@capacitor-mlkit/barcode-scanning';

const app=document.getElementById('app');
let interfaceQuality=readInterfaceQuality();
applyInterfaceQuality(interfaceQuality);
const validPoint=p=>p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180;
const trackingPlugin=registerPlugin('CourierTracking');
const android=Capacitor.getPlatform()==='android';
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[ch]);
const money=v=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(Number(v)||0)+' '+t('сомонӣ');
const date=v=>formatDate(v,{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const done=o=>['Расонида шуд','Бекор шуд'].includes(o.status)||o.received;
const state={
  session:null,courier:null,orders:[],screen:'jobs',selected:null,
  form:{phone:'+992',password:''},
  loading:true,busy:false,message:'',error:'',lastUpdate:null,
  tracking:false,trackingOrder:null,gps:{status:'stopped'},restaurant:null,
  qrProof:null,qrVerified:false,qrOrder:null,qrBusy:false,scanCode:'',successOrder:null
};
let fetching = false, reconnecting = false;
let savedSession = null;
function btn(label,action,extra='',cls=''){
  return '<button type="button" data-action="'+esc(action)+'" '+extra+
    ' class="btn '+cls+'" '+(state.busy?'disabled':'')+'>'+label+'</button>';
}
function alertBox(){
  const msg=state.error||state.message;
  if(!msg)return '';
  return '<div role="status" class="notice '+(state.error?'danger':'success')+'">'+esc(t(msg))+'</div>';
}
function languageControl(){
  return '<label class="language-select">'+t('Забони барнома')+'<select id="app-language">'+
    languageOptions.map(([code,label])=>'<option value="'+code+'" '+(code===getLanguage()?'selected':'')+'>'+label+'</option>').join('')+
    '</select></label>';
}
function loginPage(){
  return '<main class="login-shell"><section class="login-panel">'+
    '<div class="login-logo"><img class="tfs-courier-logo" src="/branding/tfs-courier.webp" alt="TFS Courier"><div><b>TFS</b><small>COURIER • DELIVERY TEAM</small></div></div>'+
    ("<div class=\"login-hero\"><span class=\"eyebrow\">" + t("КОРИ ДАСТАВКА") + "</span>")+
    ("<h1>" + t("Роҳат оғоз мешавад.") + "</h1><p>" + t("Фармоишҳоро гир, ба муштариён бирасон ва корҳоятро назорат кун.") + "</p></div>")+
    '<form id="courier-login" class="login-form">'+
    '<label>'+t('Телефони доставчик')+'<input name="phone" type="tel" inputmode="tel" autocomplete="username" required value="'+
    esc(state.form.phone)+'" placeholder="+992900000000"></label>'+
    ("<label>" + t("Парол") + "<input name=\"password\" type=\"password\" autocomplete=\"current-password\" required maxlength=\"128\" placeholder=\"" + t("Пароли аз админ гирифташуда") + "\"></label>")+
    btn(state.busy?t("Мепайвандем…"):t("Ворид шудан"),'submit-login','','primary wide')+
    '</form>'+alertBox()+languageControl()+
    ("<p class=\"footnote\">" + t("Ҳисобро танҳо админи BURGER месозад. Доставчик худсарона сабти ном карда наметавонад.") + "</p>")+
    '</section></main>';
}
function itemCount(order){
  return (order.items||[]).reduce((sum,it)=>sum+(Number(it.quantity)||1),0);
}
function statusClass(o){
  if(o.status==='Расонида шуд')return 'complete';
  if(o.status==='Бекор шуд')return 'cancel';
  if(o.status==='Дар роҳ')return 'transit';
  return 'pending';
}
function renderHeader(){
  return '<header class="header"><div class="brand"><img class="tfs-courier-logo" src="/branding/tfs-courier.webp" alt="TFS">'+
    '<div><strong>TFS</strong><small>COURIER</small></div></div>'+
    '<div class="head-side"><div class="online-dot'+(navigator.onLine?'':' disconnected')+'"></div>'+
    ("<span>" + t("Салом,") + " ")+esc((state.courier?.name||t("Доставчик")).split(' ')[0])+'</span></div></header>';
}
// Карточка истории использует статусы API и показывает перевод только на экране.
function orderCard(o){
  const isDone=done(o),level=statusClass(o),name=o.customer?.name||t("Муштарӣ");
  return '<button class="job-card" data-action="view-job" data-id="'+esc(o.id)+'">'+
    ("<div class=\"job-top\"><span class=\"job-number\">" + t("ФАРМОИШ №") + " ")+esc(o.orderNumber||o.id.slice(0,8))+'</span>'+
    '<span class="status '+level+'">'+esc(t(o.status||'Нав'))+'</span></div>'+
    '<div class="job-body"><div class="job-icon">'+icon('orders')+'</div><div>'+
    '<strong>'+esc(name)+'</strong><p>'+esc(o.customer?.address||t("Суроға нишон дода нашудааст"))+'</p></div></div>'+
    '<div class="job-footer"><span>'+itemCount(o)+(" " + t("маҳсулот") + "</span>")+
    '<b>'+money(o.totalPrice)+'</b><span class="job-arrow">→</span></div>'+
    (!o.acceptedAt&&!isDone?("<div class=\"job-attention\">" + t("Интизори қабули ту") + "</div>"):'')+
    '</button>';
}
// Главная курьера показывает текущую доставку и доступность.
function jobsPage(){
  const active=state.orders.filter(order=>!done(order));
  const completed=state.orders.filter(done);
  if(state.screen==='orders'){
    return ("<section class=\"page\"><h1>" + t("Фармоишҳо") + "</h1>")+alertBox()+
      ("<div class=\"section-row\"><h2>" + t("Фармоишҳои фаъол") + "</h2></div>")+
      (active.map(orderCard).join('')||("<p class=\"muted\">" + t("Ҳоло фармоиши фаъол нест") + "</p>"))+
      ("<div class=\"section-row\"><h2>" + t("Фармоишҳои анҷомёфта") + "</h2><span class=\"count\">")+(state.historyTotal??completed.length)+'</span></div>'+
      (completed.map(orderCard).join('')||("<p class=\"muted\">" + t("Баъд аз доставка дар ҳамин ҷо намоён мешаванд.") + "</p>"))+
      '</section>';
  }
  const order=active.find(o=>o.status==='Дар роҳ')||active[0];
  const ready=Boolean(state.courier?.ready)&&!active.length;
  const availability='<section class="ready-switch"><div>'+icon('bike')+
    ("<div><h2>" + t("Ҳолати кор") + "</h2><small>")+(!navigator.onLine?t("Интернет нест."):order?t("Расонидан дар ҷараён"):t("Ба интернет пайваст аст"))+'</small></div></div>'+
    '<button type="button" data-action="toggle-ready" class="state '+(ready?'free':'')+'">'+
    (ready?t("Холӣ"):t("Банд"))+'</button></section>';
  const current=order?'<article class="detail-card active-job">'+
    ("<div class=\"job-top\"><h2>" + t("Фармоиш №") + " ")+esc(order.orderNumber||order.id.slice(0,8))+'</h2>'+
    '<span class="status '+statusClass(order)+'">'+esc(t(order.status))+'</span></div>'+
    '<p class="detail-address">'+icon('pin')+' '+esc(order.customer?.address||t("Суроға дастрас нест"))+'</p>'+
    '<div class="quick-actions">'+routeButton(order)+
    btn(icon('orders')+(" " + t("Маълумоти фармоиш")),'view-job',orderAttr(order),'secondary')+'</div>'+
    customerMap(order)+gpsControls(order)+jobActions(order)+'</article>':
    '<div class="empty">'+icon('orders')+("<strong>" + t("Ҳоло фармоиши фаъол нест") + "</strong>")+
    ("<p>" + t("Мудир фармоиши омодаро ба шумо таъин мекунад.") + "</p></div>");
  return ("<section class=\"page\"><div class=\"welcome\"><h1>" + t("Асосӣ") + "</h1>")+
    btn(icon('refresh'),'refresh',("aria-label=\"" + t("Навсозӣ") + "\""),'secondary icon-btn')+'</div>'+
    alertBox()+availability+current+
    (active.length>1?active.filter(o=>o!==order).map(orderCard).join(''):'')+'</section>';
}
function orderAttr(order){return 'data-id="'+esc(order.id)+'"';}
function routeButton(order){
  return mapLink(order)?btn(icon('route')+(" " + t("Роҳ дар Google Maps")),'map',orderAttr(order),'secondary'):'';
}
function jobActions(order){
  const id=orderAttr(order);
  if(done(order))return ("<p class=\"done-notice\">" + t("Ин фармоиш ба анҷом расидааст."))+
      (order.status==='Расонида шуд'&&!order.received?(" " + t("Интизори тасдиқи гирифтани муштарӣ.")):'')+'</p>';
  if(!order.acceptedAt)return btn(icon('check')+(" " + t("Қабул кардани фармоиш")),'accept',id,'primary wide');
  if(order.status==='Дар роҳ')return btn(icon('qr')+(" " + t("Скан кардани QR ва супоридан")),'open-scanner',id,'primary wide');
  if(order.status==='Омода барои гирифтан')return btn(icon('bike')+(" " + t("Аз ошхона гирифтам — дар роҳ")),'pickup',id,'primary wide');
  return ("<p class=\"waiting\">" + t("Аввал ошхона бояд омода будани фармоишро тасдиқ кунад.") + "</p>");
}
function gpsControls(order){
  if(order.status!=='Дар роҳ'||!order.acceptedAt||done(order))return '';
  const tracking=state.tracking&&state.trackingOrder===order.id;
  return '<div class="gps-widget"><div><strong>'+icon('center')+(" " + t("GPS-и доставчик") + "</strong>")+
    ("<p>" + t("Ҷойгиршавӣ бо иҷозати ту ҳангоми расонидан фиристода мешавад.") + "</p></div>")+
    btn(tracking?t("Қатъ кардани GPS"):t("Фаъол кардани GPS"),'toggle-gps',orderAttr(order),'secondary gps-button')+'</div>';
}
function mapLink(order){
  const point=order.customerLocation;
  const address=order.customer?.address;
  const target=validPoint(point)?point.latitude+','+point.longitude:address;
  return target?'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(target):null;
}
function customerMap(order){
  if(order.status!=='Дар роҳ'||!order.acceptedAt||done(order))return '';
  return '<div class="courier-map-status" role="status"></div>'+
    '<div class="tfs-delivery-map" data-courier-map="'+esc(order.id)+("\" role=\"region\" aria-label=\"" + t("Харитаи расонидан") + "\"></div>");
}
let mountedMap=null;
let mapLibrary=null;
// Перестраиваем карточки отдельно от карты. Leaflet хранит текущий масштаб.
function syncCourierMap(){
  const placeholder=app.querySelector('[data-courier-map]');
  if(!placeholder){
    mountedMap?.instance?.destroy();
    mountedMap=null;
    return;
  }
  const order=state.orders.find(item=>item.id===placeholder.dataset.courierMap);
  if(!order)return;
  const gps=state.gps.orderId===order.id?state.gps:{status:'stopped'};
  const labels={
    starting:t("GPS оғоз мешавад"), 'waiting-fix':t("Интизори мавқеи GPS"), live:t("Мавқеъ фиристода шуд"),
    offline:t("Пайвастшавӣ нест. Мавқеъ нав нест"), 'gps-disabled':t("GPS-и телефон хомӯш аст"),
    permission:t("Иҷозати GPS ё огоҳинома қатъ шуд"), unavailable:t("GPS дастнорас аст"),
    ended:t("Пайгирӣ анҷом ёфт"), stopped:t("GPS хомӯш аст"),
  };
  const last=gps.updatedAt?' · '+date(gps.updatedAt):'';
  const network=navigator.onLine?'':(t("Интернет нест.") + " ");
  const status=network+(labels[gps.status]||labels.stopped)+last;
  const statusNode=app.querySelector('.courier-map-status');
  if(statusNode.textContent!==status)statusNode.textContent=status;
  const points={courier:gps.active&&gps.status==='live'?gps.point:null,
    destination:order.customerLocation,restaurant:state.restaurant};
  if(mountedMap?.orderId!==order.id){
    mountedMap?.instance?.destroy();
    mountedMap={orderId:order.id,host:placeholder,points};
  }else if(mountedMap.host!==placeholder){
    placeholder.replaceWith(mountedMap.host);
    mountedMap.instance?.resize();
  }
  const attached=mountedMap;
  attached.points=points;
  if(attached.instance){
    attached.instance.update(points);
  }else if(Object.values(points).some(validPoint)&&!attached.loading){
    attached.loading=true;
    mapLibrary ||= import('./leaflet-map.js').catch(error=>{mapLibrary=null;throw error;});
    mapLibrary.then(({mountDeliveryMap})=>{
      if(mountedMap!==attached)return;
      attached.host.textContent='';
      attached.instance=mountDeliveryMap(attached.host);
      attached.instance.update(attached.points);
    }).catch(()=>{
      if(mountedMap===attached)attached.host.textContent=t("Харита бор нашуд");
    }).finally(()=>{attached.loading=false;});
  }else if(!attached.loading){
    attached.host.textContent=t("Нуқтаи GPS ҳоло дастрас нест");
  }
}
function detailPage(){
  const o=state.orders.find(x=>x.id===state.selected);
  if(!o)return ("<section class=\"page\"><div class=\"empty\">" + t("Фармоиш ёфт нашуд.") + "</div>")+
    btn(t("Бозгашт"),'jobs','','secondary')+'</section>';
  const eligible=!done(o);
  const statuses=[
    [t("Хӯрок омода"), ['Омода барои гирифтан','Дар роҳ','Расонида шуд'].includes(o.status)],
    ['Дар роҳ',o.status==='Дар роҳ'||o.status==='Расонида шуд'],
    ['Расонида шуд',o.status==='Расонида шуд']
  ];
  const progress='<div class="timeline">'+statuses.map(([label,complete],i)=>
    '<div class="progress-step '+(complete?'completed':'')+'"><span>'+(complete?icon('check'):i+1)+
    '</span><small>'+esc(t(label))+'</small></div>').join('')+'</div>';
  const address=o.customer?.address||t("Суроға дастрас нест");
  const phone=String(o.customer?.phone||'');
  return '<section class="page details-page"><div class="back-row">'+btn(icon('back')+(" " + t("Бозгашт")),'jobs','','text-btn')+
    '<span class="status '+statusClass(o)+'">'+esc(t(o.status))+'</span></div>'+
    ("<div class=\"detail-title\"><span class=\"eyebrow\">" + t("ФАРМОИШИ ДАСТАВКА") + "</span>")+
    '<h1>№ '+esc(o.orderNumber||o.id.slice(0,8))+'</h1>'+
    ("<p>" + t("Таъин шуд:") + " ")+esc(date(o.assignedAt))+'</p></div>'+
    progress+alertBox()+
    ("<article class=\"detail-card\"><div class=\"card-label\">" + t("МАЪЛУМОТИ МУШТАРӢ") + "</div>")+
    '<h2>'+esc(o.customer?.name||t("Муштарӣ"))+'</h2>'+
    '<p class="detail-address">'+icon('pin')+' '+esc(address)+'</p>'+
    (o.customerNote?("<div class=\"customer-note\">" + t("Эзоҳ:") + " ")+esc(o.customerNote)+'</div>':'')+
    '<div class="quick-actions">'+
    (eligible?routeButton(o):'')+
    (phone?btn(icon('phone')+(" " + t("Занг задан")),'call',orderAttr(o),'secondary'):'')+'</div>'+
    customerMap(o)+'</article>'+
    ("<article class=\"detail-card\"><div class=\"card-label\">" + t("МУНДАРИҶАИ ФАРМОИШ") + "</div>")+
    (o.items||[]).map(it=>'<div class="detail-product"><span>'+esc(it.name||t("Маҳсулот"))+
      '</span><b>× '+esc(it.quantity||1)+'</b></div>').join('')+
    ("<div class=\"detail-total\"><span>" + t("Ҳамагӣ") + "</span><strong>")+money(o.totalPrice)+'</strong></div>'+
    ("<p class=\"payment-note\">" + t("Пардохт:") + " ")+(o.paymentMethod==='cash'?t("Нақдӣ ҳангоми доставка"):esc(o.paymentMethod||t("Номуайян")))+
    (t(". Ҳолат:") + " ")+esc(t(o.paymentStatus||'—'))+'</p>'+
    '</article><div class="action-panel">'+gpsControls(o)+jobActions(o)+'</div></section>';
}
function accountPage(){
  return ("<section class=\"page\"><div class=\"welcome\"><div><p class=\"eyebrow\">" + t("ҲИСОБИ ДАСТАВЧИК") + "</p>")+
    ("<h1>" + t("Профили ман") + "</h1></div></div><div class=\"account-hero\">")+
    '<div class="avatar">'+esc((state.courier?.name||'D').slice(0,1).toUpperCase())+'</div>'+
    '<h2>'+esc(state.courier?.name||t("Доставчик"))+'</h2>'+
    '<p>'+esc(state.courier?.phone||'')+("</p><span class=\"status complete\">" + t("Ҳисоб фаъол") + "</span></div>")+
    ("<article class=\"detail-card\"><h2>" + t("Танзимот") + "</h2><label class=\"interface-quality\">" + t("Сифати интерфейс") + "<select id=\"interface-quality\">")+
    qualityOptions.map(([mode,label])=>'<option value="'+mode+'" '+(mode===interfaceQuality?'selected':'')+'>'+t(label)+'</option>').join('')+
    '</select></label>'+languageControl()+'</article>'+
    ("<article class=\"detail-card\"><h2>" + t("Қоидаҳои доставка") + "</h2>")+
    ("<p class=\"guide-line\">" + t("1. Админ фармоишро ба ту таъин мекунад.") + "</p>")+
    ("<p class=\"guide-line\">" + t("2. Ту онро қабул мекунӣ ва ҳангоми омода шудан аз ошхона мегирӣ.") + "</p>")+
    ("<p class=\"guide-line\">" + t("3. Ба суроға меравӣ, QR-и муштариро скан карда супориданро тасдиқ мекунӣ.") + "</p>")+
    ("<p class=\"guide-line\">" + t("4. Муштарӣ гирифтани хӯрокро дар барномаи BURGER тасдиқ мекунад.") + "</p></article>")+
    btn(t("Баромадан аз ҳисоб"),'logout','','logout-btn wide')+'</section>';
}

function scanPage(){
  const road=state.orders.filter(o=>o.status==='Дар роҳ'&&o.acceptedAt&&!o.received);
  const selected=road.find(o=>o.id===state.selected);
  const opts=("<option value=\"\">" + t("Фармоишро интихоб кунед") + "</option>")+road.map(o=>
    '<option value="'+esc(o.id)+'" '+(o.id===state.selected?'selected':'')+
    '>№ '+esc(o.orderNumber||o.id.slice(0,8))+' — '+esc(o.customer?.name||t("Муштарӣ"))+'</option>').join('');
  const top='<section class="page"><div class="welcome"><div><p class="eyebrow">BURGER • QR SCANNER</p>'+
    ("<h1>" + t("Сканери доставка") + "</h1><p>" + t("QR-и муштариро скан кунед. Танҳо фармоиши ба шумо таъиншуда қабул мешавад.") + "</p></div></div>");
  const pick=("<div class=\"scan-select\"><label for=\"scan-order-picker\">" + t("Фармоиши дар роҳ"))+
    '<select id="scan-order-picker">'+opts+'</select></label></div>';
  const shown=state.qrVerified&&state.qrOrder===state.selected;
  const verified=shown?'<div class="scan-success" role="status"><div class="check" aria-hidden="true">'+icon('check')+'</div>'+
    ("<h3>" + t("Фармоиш мувофиқат кард!") + "</h3>")+
    '<p>№ '+esc(selected?.orderNumber||'—')+(" " + t("ба шумо таъин шудааст. Ҳангоми супоридани хӯрок тасдиқ кунед.") + "</p></div>")+
    ("<button type=\"button\" data-action=\"confirm-delivery\" class=\"btn primary wide\">" + t("Супориданро тасдиқ кардан") + "</button>"):'';
  const scanner='<div class="scan-hero"><div class="scan-corners">'+icon('qr')+'</div>'+
    ("<p>" + t("Камера QR-ро мехонад ва сервер мувофиқати фармоишро месанҷад.") + "</p>")+
    btn(state.qrBusy?t("Камера кушода мешавад…"):icon('qr')+(" " + t("Камераро кушодан")),'start-scan','','primary wide')+'</div>';
  const fallback=("<section class=\"scan-card\"><h3>" + t("Рамзи эҳтиётии 6-рақама") + "</h3>")+
    ("<p>" + t("Агар сканер кор накунад, рамзи дар экрани муштарӣ нишон додашударо ворид кунед.") + "</p>")+
    ("<form id=\"backup-form\" class=\"manual-code\"><input type=\"text\" name=\"backup\" inputmode=\"numeric\" autocomplete=\"one-time-code\" pattern=\"[0-9]{6}\" maxlength=\"6\" required placeholder=\"000000\" aria-label=\"" + t("Рамзи эҳтиётӣ") + "\">")+
    '<button type="submit" class="btn primary" '+(state.busy?'disabled':'')+(">" + t("Санҷидан") + "</button></form></section>");
  return top+alertBox()+(road.length?pick+scanner+fallback+verified:
    '<div class="empty">'+icon('qr')+("<strong>" + t("Фармоиши дар роҳ нест") + "</strong>")+
      ("<p>" + t("Аввал фармоишро қабул карда, аз ошхона гиред.") + "</p></div>"))+
    '</section>';
}
function availabilityPage(){
  return '<section class="page"><div class="availability-choice">'+
    icon('check')+
    ("<h2>" + t("Фармоиш супорида шуд!") + "</h2>")+
    ("<p>" + t("Муштарӣ гирифтани фармоишро дар барномаи BURGER тасдиқ мекунад.") + " ")+
    (t("Ҳоло барои фармоиши дигар омода ҳастед?") + "</p>")+
    '<div class="choice-buttons">'+
      btn(icon('check')+("<small>" + t("Холӣ ҳастам") + "</small>"),'ready-true','','primary')+
      btn(icon('pause')+("<small>" + t("Банд ҳастам") + "</small>"),'ready-false','','secondary')+
    '</div></div></section>';
}

function render(){
  if(state.loading){
    mountedMap?.instance?.destroy();
    mountedMap=null;
    app.innerHTML='<div class="loading"><div class="spinner"></div><strong>BURGER Courier</strong>'+
      ("<small>" + t("Ба сервер пайваст шуда истодаем…") + "</small></div>");return;
  }
  if(!state.session){app.innerHTML=loginPage();syncCourierMap();return;}
  const view=state.screen==='account'?accountPage():state.screen==='detail'?detailPage():
    state.screen==='scan'?scanPage():state.screen==='availability'?availabilityPage():jobsPage();
  const nav=("<nav class=\"bottom-nav\" aria-label=\"" + t("Навигатсия") + "\">")+
    [['jobs','menu',t("Асосӣ")],['orders','orders',t("Фармоишҳо")],['scan','qr',t("Сканер")],['account','account',t("Профил")]].map(([id,em,label])=>
    '<button type="button" data-action="'+id+'" class="'+(
      state.screen===id||(state.screen==='detail'&&id==='orders')||
      (state.screen==='availability'&&id==='jobs')?'active':'')+
    '"><span>'+icon(em)+'</span><small>'+label+'</small></button>').join('')+'</nav>';
  const offline = navigator.onLine ? '' : ("<p class=\"network-status\" role=\"status\">" + t("Интернет нест. Маълумот метавонад кӯҳна бошад.") + "</p>");
  app.innerHTML=renderHeader()+offline+'<main class="app-main">'+view+'</main>'+nav;
  syncCourierMap();
}
let gpsOperation=false;
let webWatcher=null;
let webUpload=null;
let lastWebUpload=0;
function showGps(status){
  const changed=state.tracking!==Boolean(status.active)||state.trackingOrder!==(status.active?status.orderId:null);
  state.gps=status;
  state.tracking=Boolean(status.active);
  state.trackingOrder=status.active?status.orderId:null;
  if(changed)render();
  else syncCourierMap();
}
async function stopGPS(clear=true){
  if(android){
    await trackingPlugin.stop({clear});
    showGps({status:'stopped'});
    return;
  }
  const id=state.trackingOrder;
  if(webWatcher!==null)navigator.geolocation.clearWatch(webWatcher);
  webWatcher=null;
  showGps({status:'stopped'});
  if(webUpload)await webUpload.catch(()=>{});
  if(clear&&id&&state.session?.token){
    await api.clearLocation(state.session.token,id).catch(()=>{});
  }
}
function sendWebFix(id,fix){
  if(state.trackingOrder!==id||webUpload||!navigator.onLine||Date.now()-fix.timestamp>45000)return;
  const {latitude,longitude,accuracy}=fix.coords;
  if(!Number.isFinite(accuracy)||accuracy<0||accuracy>5000)return;
  const previous=state.gps.point;
  const moved=!previous||Math.hypot(latitude-previous.latitude,longitude-previous.longitude)>0.00015;
  if(Date.now()-lastWebUpload<(moved?7000:35000))return;
  const point={latitude,longitude,accuracy};
  lastWebUpload=Date.now();
  webUpload=api.location(state.session.token,id,{...point,capturedAt:fix.timestamp});
  webUpload.then(result=>{
    if(state.trackingOrder===id)showGps({active:true,orderId:id,status:'live',point,updatedAt:result.updatedAt});
  },error=>{
    if(state.trackingOrder!==id)return;
    if([401,403,404,409].includes(error.status))void stopGPS(false);
    else showGps({...state.gps,status:'offline'});
  }).finally(()=>{webUpload=null;});
}
// Android отслеживает координаты через нативный сервис, браузер хранит наблюдение в открытой вкладке.
async function gpsFor(id){
  if(gpsOperation)return;
  gpsOperation=true;
  try{
    if(state.tracking){
      const same=state.trackingOrder===id;
      await stopGPS(true);
      if(same)return;
    }
    const job=state.orders.find(order=>order.id===id);
    if(!job?.acceptedAt||job.status!=='Дар роҳ'||job.received)
      throw Error(t("GPS танҳо барои фармоиши фаъол дар роҳ аст."));
    if(android){
      showGps({active:true,orderId:id,status:'starting'});
      try{
        await trackingPlugin.start({orderId:id,token:state.session.token,origin:api.configuredUrl(),language:getLanguage()});
      }catch(error){
        showGps({status:'stopped'});
        throw error;
      }
    }else{
      if(!navigator.geolocation)throw Error(t("GPS дар ин дастгоҳ дастрас нест."));
      lastWebUpload=0;
      showGps({active:true,orderId:id,status:'waiting-fix'});
      webWatcher=navigator.geolocation.watchPosition(
        fix=>sendWebFix(id,fix),
        error=>{
          if(error.code===1){void stopGPS(false);state.error=t("Иҷозати ҷойгиршавӣ дода нашуд.");render();}
          else showGps({...state.gps,status:'waiting-fix'});
        },
        {enableHighAccuracy:true,timeout:25000,maximumAge:4000}
      );
    }
  }finally{gpsOperation=false;}
}
if(android){
  trackingPlugin.addListener('status',showGps).catch(()=>{});
  trackingPlugin.getStatus().then(showGps).catch(()=>{});
}
// Один запрос синхронизации на сессию. Офлайн оставляет последний подтверждённый список.
async function refresh(force=false){
  const token = state.session?.token;
  if (!token || state.busy || fetching || !navigator.onLine) return;
  fetching = true;
  try {
    const result = await api.orders(token, { attempts: force ? 3 : 1, timeoutMs: 12000 });
    if (state.session?.token !== token || state.busy) return;
    const orders=Array.isArray(result.orders)?result.orders:[];
    const restaurant=result.restaurant||null;
    const changed=JSON.stringify(state.orders)!==JSON.stringify(orders)
      || JSON.stringify(state.restaurant)!==JSON.stringify(restaurant)
      || state.historyTotal!==result.historyTotal;
    state.orders=orders;
    state.restaurant=restaurant;
    state.historyTotal=result.historyTotal;
    state.lastUpdate=new Date().toISOString();
    if(state.selected&&!state.orders.some(o=>o.id===state.selected)&&state.screen==='detail'){
      state.screen='jobs';state.selected=null;
    }
    if(state.tracking&&state.trackingOrder){
      const job=state.orders.find(o=>o.id===state.trackingOrder);
      if(!job||job.status!=='Дар роҳ')await stopGPS(true);
    }
    if(force){state.error='';state.message=t("Фармоишҳо нав шуданд.");}
    if(changed||force)render();
    else syncCourierMap();
  }catch(e){
    if (state.session?.token !== token || state.busy) return;
    if(e.status===401||e.status===403){
      if(state.tracking)await stopGPS(false);
      await deleteSession();
      state.session=null;state.courier=null;
      state.error=t("Сеанс ба охир расид. Аз нав ворид шавед.");
    }else state.error=e.message;
    render();
  } finally {
    fetching = false;
  }
}
async function doLogin(){
  if(state.busy)return;
  const phone=state.form.phone,field=document.querySelector('[name=password]');
  const password=field?.value||'';
  if(!phone.trim()||!password){state.error=t("Телефон ва паролро пур кунед.");render();return;}
  state.busy=true;state.error='';render();
  try{
    const result=await api.login(phone,password);
    await writeSession({token:result.token,expiresAt:result.expiresAt});
    savedSession = null;
    state.session={token:result.token};
    state.courier=result.courier;
    state.form.password='';state.screen='jobs';
    state.loading=false;state.message=t("Хуш омадед!");
    await refreshAfterAction(state.session.token);
  }catch(e){state.error=e.message;render();}
  finally{state.busy=false;render();}
}
async function doAction(action,id){
  if(state.busy)return;
  state.busy=true;state.error='';state.message='';render();
  const token=state.session.token;
  try{
    if(action==='accept')await api.accept(token,id);
    if(action==='pickup')await api.pickup(token,id);
    if(action==='delivered')throw Error(t("Пеш аз тасдиқи доставка QR-и муштариро скан кунед."));
    await refreshAfterAction(token);
    if(action==='pickup'&&confirm(t("Мехоҳед GPS-и худро ба муштарӣ ҳангоми расонидан нишон диҳед? GPS-ро аз огоҳиномаи телефон қатъ карда метавонед."))){
      try{await gpsFor(id);}catch(error){state.error=(t("Иҷозати GPS:") + " ")+error.message;}
    }
    state.message=action==='delivered'?t("Фармоиш расонида шуд. Муштарӣ бояд гирифтани онро тасдиқ кунад."):
      action==='pickup'?t("Дар роҳ! Ба суроғаи муштарӣ равед."):t("Фармоиш қабул шуд.");
  }catch(e){state.error=e.message;}
  finally{state.busy=false;render();}
}
async function refreshAfterAction(token){
  const result=await api.orders(token);
  state.orders=Array.isArray(result.orders)?result.orders:[];
  state.restaurant=result.restaurant||null;
  state.historyTotal=result.historyTotal;
}

async function checkQrProof(proof,id){
  if(state.busy||!state.session)return;
  state.busy=true;state.error='';state.message='';state.qrVerified=false;state.qrProof=null;render();
  try{
    const verified=await api.verifyQr(state.session.token,id,proof);
    if(!verified.match)throw Error(t("QR мувофиқат накард."));
    state.selected=id;state.qrOrder=id;state.qrProof=proof;state.qrVerified=true;
    state.message=t("Фармоиш мувофиқат кард!");
  }catch(error){
    state.error=error.message;state.qrVerified=false;state.qrProof=null;
  }finally{state.busy=false;state.qrBusy=false;state.screen='scan';render();}
}
// Камера и резервный код проверяют назначенный заказ через один серверный сценарий.
async function scanCamera(){
  if(state.busy||state.qrBusy||!state.session)return;
  state.qrBusy=true;state.error='';render();
  try{
    if(!Capacitor.isNativePlatform())
      throw Error(t("Сканери камера барои APK-и Android аст. Барои санҷиш рамзи эҳтиётиро истифода баред."));
    const {supported}=await BarcodeScanner.isSupported();
    if(!supported)throw Error(t("Камераи сканер дар ин телефон дастрас нест."));
    const {available}=await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    if(!available){
      await BarcodeScanner.installGoogleBarcodeScannerModule();
      throw Error(t("Модули сканер бор шуда истодааст. Ба интернет пайваст шуда, дубора скан кунед."));
    }
    const result=await BarcodeScanner.scan({formats:[BarcodeFormat.QrCode],autoZoom:true});
    const payload=String(result.barcodes?.[0]?.rawValue||'');
    if(!payload){state.qrBusy=false;render();return;}
    const match=/^burger-delivery:v1:([a-f0-9-]{36}):[a-f0-9]{64}$/i.exec(payload);
    if(!match)throw Error(t("Ин QR-коди BURGER нест."));
    const orderId=match[1].toLowerCase();
    const target=state.orders.find(o=>o.id?.toLowerCase()===orderId&&o.status==='Дар роҳ'&&o.acceptedAt);
    if(!target)throw Error(t("Ин фармоиш ба шумо таъин нашудааст ё дар роҳ нест."));
    state.selected=target.id;
    state.qrBusy=false;
    await checkQrProof({qrPayload:payload},target.id);
  }catch(error){
    state.qrBusy=false;state.qrProof=null;state.qrVerified=false;
    state.error=error.message||t("Скан иҷро нашуд.");
    state.screen='scan';render();
  }
}
async function confirmDeliveredWithQr(){
  if(state.busy||!state.qrVerified||!state.qrProof||state.qrOrder!==state.selected)return;
  if(!confirm(t("Хӯрокро воқеан ба ҳамин муштарӣ супоридед?")))return;
  state.busy=true;state.error='';render();
  try{
    await api.delivered(state.session.token,state.selected,state.qrProof);
    if(android||state.tracking)await stopGPS(true);
    await refreshAfterAction(state.session.token);
    state.courier={...state.courier,ready:false};
    state.qrProof=null;state.qrVerified=false;state.qrOrder=null;
    state.screen='availability';
    state.message=t("Фармоиш супорида шуд.");
  }catch(error){state.error=error.message;state.qrVerified=false;state.qrProof=null;}
  finally{state.busy=false;render();}
}
async function updateAvailability(ready){
  if(state.busy||!state.session)return;
  state.busy=true;state.error='';render();
  try{
    const data=await api.setAvailability(state.session.token,ready);
    state.courier={...state.courier,ready:Boolean(data.ready)};
    state.screen='jobs';
    state.message=ready?t("Шумо холӣ ҳастед. Акнун метавонед заказ гиред."):t("Ҳолат «Банд» шуд. Админ закази нав намефиристад.");
  }catch(e){state.error=e.message;}
  finally{state.busy=false;render();}
}

async function logout() {
  if (state.busy || !state.session) return;
  state.busy = true;
  render();
  try {
    if (android || state.tracking) await stopGPS(true);
    await api.logout(state.session.token).catch(error => {
      if (error.status !== 401 && error.status !== 403) throw error;
    });
    await deleteSession();
    savedSession = null;
    Object.assign(state, { session: null, courier: null, screen: 'jobs', selected: null, orders: [], error: '', message: '' });
  } catch (error) {
    state.error = error.message;
  } finally {
    state.busy = false;
    render();
  }
}
app.addEventListener('input',event=>{
  if(event.target.name==='phone')state.form.phone=event.target.value;
});
app.addEventListener('submit',event=>{
  if(event.target.id==='courier-login'){event.preventDefault();doLogin();}
  if(event.target.id==='backup-form'){
    event.preventDefault();
    const backupCode=String(new FormData(event.target).get('backup')||'').trim();
    if(!/^[0-9]{6}$/.test(backupCode)||!state.selected){
      state.error=t("Аввал фармоиш ва рамзи 6-рақамаро дуруст интихоб кунед.");render();return;
    }
    checkQrProof({backupCode},state.selected);
  }
});
app.addEventListener('change',event=>{
  if(event.target.id==='app-language'){
    const password=app.querySelector('[name=password]')?.value;
    const language=setAppLanguage(event.target.value);
    if(android)void trackingPlugin.setLanguage({language}).catch(()=>{});
    render();
    if(password){
      const field=app.querySelector('[name=password]');
      if(field)field.value=password;
    }
    return;
  }
  if(event.target.id==='interface-quality'){
    interfaceQuality=event.target.value;
    applyInterfaceQuality(interfaceQuality);
    return;
  }
  if(event.target.id==='scan-order-picker'){
    state.selected=event.target.value||null;
    state.qrVerified=false;state.qrProof=null;state.qrOrder=null;state.error='';render();
  }
});
app.addEventListener('click',async event=>{
  const clicked=event.target.closest('[data-action]');
  if(!clicked)return;
  const action=clicked.dataset.action,id=clicked.dataset.id||state.selected;
  if(action==='submit-login'){clicked.closest('form')?.requestSubmit();return;}
  if(!state.session)return;
  if(['jobs','orders','account','scan'].includes(action)){
    state.screen=action;
    if(action==='scan'&&!state.selected)state.selected=state.orders.find(o=>o.status==='Дар роҳ'&&o.acceptedAt)?.id||null;
    if(action!=='scan'){state.qrProof=null;state.qrVerified=false;state.qrOrder=null;}
    state.error='';state.message='';render();return;
  }
  if(action==='open-scanner'){
    state.screen='scan';
    const chosen=state.orders.find(o=>o.id===id&&o.status==='Дар роҳ')?.id||
      state.orders.find(o=>o.status==='Дар роҳ'&&o.acceptedAt)?.id;
    state.selected=chosen||null;
    state.qrProof=null;state.qrVerified=false;state.qrOrder=null;
    state.error='';render();return;
  }
  if(action==='start-scan'){await scanCamera();return;}
  if(action==='confirm-delivery'){await confirmDeliveredWithQr();return;}
  if(action==='ready-true'||action==='ready-false'){
    await updateAvailability(action==='ready-true');return;
  }
  if(action==='toggle-ready'){
    await updateAvailability(!Boolean(state.courier?.ready));return;
  }
  if(action==='view-job'){
    state.selected=id;state.screen='detail';state.error='';state.message='';render();return;
  }
  if(action==='refresh'){state.error='';state.message='';await refresh(true);return;}
  if(action==='logout'){if(confirm(t("Аз ҳисоби доставчик мебароед?")))await logout();return;}
  if(action==='map'){
    const o=state.orders.find(x=>x.id===id);
    if(!o)return;
    const url=mapLink(o);
    if(!url)return;
    if(android)await trackingPlugin.openNavigation({url}).catch(error=>{state.error=error.message;render();});
    else window.open(url,'_blank','noopener,noreferrer');
    return;
  }
  if(action==='call'){
    const o=state.orders.find(x=>x.id===state.selected);
    const phone=String(o?.customer?.phone||'').replace(/[^\d+]/g,'');
    if(phone&&phone.length>=7)window.location.href='tel:'+phone;
    return;
  }
  if(['accept','pickup','delivered'].includes(action)){
    if(action==='delivered'&&!confirm(t("Фармоишро воқеан ба муштарӣ расондед?")))return;
    await doAction(action,id);return;
  }
  if(action==='toggle-gps'){
    try{await gpsFor(id);}catch(e){state.error=e.message;render();}
  }
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    if(!android&&state.tracking)void stopGPS(true);
  }else if(state.session&&!state.busy)refresh();
});
// Сбой сети при запуске сохраняет токен в защищённом хранилище до повторной проверки.
async function restoreSession() {
  if (!savedSession || state.session || state.busy || reconnecting || !navigator.onLine) return;
  reconnecting = true;
  const saved = savedSession;
  try {
    const { courier } = await api.me(saved.token);
    if (state.session || state.busy || savedSession !== saved) return;
    state.session = { token: saved.token };
    savedSession = null;
    state.courier = courier;
    state.error = '';
    state.loading = false;
    await refresh();
  } catch (error) {
    if (savedSession !== saved || state.session) return;
    if (error.status === 401 || error.status === 403) {
      await deleteSession();
      savedSession = null;
      state.error = t("Сеанс ба охир расид. Аз нав ворид шавед.");
    } else {
      state.error = t("Пайвастшавӣ муваққатан дастрас нест.");
    }
  } finally {
    reconnecting = false;
    state.loading = false;
    render();
  }
}

window.addEventListener('online', () => {
  if (state.session) void refresh();
  else void restoreSession();
});
window.addEventListener('offline', () => {
  if (state.session) render();
});

async function init() {
  try {
    const session = await readSession();
    if (session?.token && Date.parse(session.expiresAt) > Date.now()) {
      savedSession = session;
      if (!navigator.onLine) state.error = t("Интернет дастрас нест. Сеанс пас аз пайвастшавӣ санҷида мешавад.");
      await restoreSession();
    } else if (session?.token) await deleteSession();
  } catch (error) {
    state.error = error.message;
  } finally {
    state.loading = false;
    render();
  }
  setInterval(() => {
    if (document.hidden || !navigator.onLine) return;
    if (state.session) void refresh();
    else if (savedSession) void restoreSession();
  }, 20000);
}
init();
