'use strict';
// Read-only TFS showcase: no order submission, customer accounts or payment UI.
// Product, discount and advertising data all come from the SAME backend as APK.
const $=id=>document.getElementById(id);
const categories={burgers:'Бургерҳо',burger:'Бургерҳо',pizza:'Питтса',
  snacks:'Снакҳо',drinks:'Нӯшокиҳо',combo:'Комбо',other:'Дигар'};
let products=[],activeCategory='all',settings={},adverts=[];
const money=v=>(Number(v)||0).toLocaleString('ru-RU',{maximumFractionDigits:2})+' сомонӣ';
const el=(tag,cls,text)=>{
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(text!==undefined)n.textContent=String(text);
  return n;
};
function mediaUrl(value){
  if(typeof value!=='string'||!value)return '';
  try{
    const url=new URL(value,location.origin);
    return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password
      ? url.href:'';
  }catch{return ''}
}
function linkUrl(value){
  try{
    const u=new URL(value);
    return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';
  }catch{return ''}
}
async function read(url){
  const response=await fetch(url,{cache:'no-store',headers:{Accept:'application/json'}});
  if(!response.ok)throw Error('HTTP '+response.status);
  return response.json();
}
function imageNode(url,alt){
  const wrapper=el('div','image-fallback','🍔');
  const src=mediaUrl(url);
  if(!src)return wrapper;
  const img=el('img');
  img.src=src;img.alt=alt;img.loading='lazy';img.referrerPolicy='no-referrer';
  img.addEventListener('error',()=>img.replaceWith(wrapper),{once:true});
  return img;
}
function renderProducts(){
  const filters=$('categories');filters.replaceChildren();
  const list=['all',...new Set(products.map(p=>String(p.category||'other')))];
  for(const key of list){
    const b=el('button','filter'+(activeCategory===key?' active':''),key==='all'?'Ҳама':categories[key]||key);
    b.type='button';b.addEventListener('click',()=>{activeCategory=key;renderProducts()});
    filters.appendChild(b);
  }
  const filtered=products.filter(p=>activeCategory==='all'||String(p.category||'other')===activeCategory);
  $('catalog-status').textContent=filtered.length+' маҳсулот';
  const catalog=$('catalog');catalog.replaceChildren();
  if(!filtered.length){
    catalog.appendChild(el('div','empty','Ҳоло маҳсулот нест. Аз панели админ маҳсулот илова кунед.'));return;
  }
  for(const p of filtered){
    const card=el('article','product');
    const pic=el('div','product-picture');
    pic.appendChild(imageNode(p.image,p.name||'Маҳсулот'));
    if(p.tag||p.available===false){
      const label=el('span','product-tag',p.available===false?'Ҳоло дастрас нест':p.tag);
      pic.appendChild(label);
    }
    const body=el('div','product-body');
    body.append(el('h3','',p.name||'Маҳсулот'),el('p','',p.description||'Тоза омода мешавад'));
    const foot=el('div','product-foot');
    foot.append(el('strong','',money(p.price)),
      el('small','',p.available===false?'Ғайрифаъол':'Дар меню'));
    body.appendChild(foot);card.append(pic,body);catalog.appendChild(card);
  }
}
function renderPromo(){
  const sale=settings.sale||{},panel=$('promotion');
  panel.replaceChildren();panel.classList.toggle('active',sale.active===true);
  $('promotion-empty').hidden=sale.active===true;
  if(sale.active!==true)return;
  const copy=el('div');copy.append(el('b','',sale.title||'Аксияи махсус'),el('p','',sale.description||''));
  const label=el('span','promo-percent',sale.percent?'-'+Number(sale.percent)+'%':sale.badge||'АКСИЯ');
  panel.append(copy,label);
}
function renderAds(){
  const target=$('ads');target.replaceChildren();
  if(!adverts.length){target.appendChild(el('div','empty','Ҳоло рекламаи фаъол нест.'));return}
  for(const ad of adverts){
    const card=el('article','ad'),preview=el('div','ad-media');
    const url=mediaUrl(ad.mediaUrl);
    if(url){
      const video=String(ad.mediaType||'').startsWith('video/');
      const node=el(video?'video':'img');
      node.src=url;node.referrerPolicy='no-referrer';
      if(video){node.controls=true;node.muted=true;node.playsInline=true;node.preload='metadata';}
      else{node.alt=ad.title||'Реклама';node.loading='lazy';}
      node.addEventListener('error',()=>node.replaceWith(el('div','image-fallback','📣')),{once:true});
      preview.append(node);
    }else preview.append(el('div','image-fallback','📣'));
    const body=el('div','ad-body');
    body.append(el('h3','',ad.title||'Эълон'),el('p','',ad.description||''));
    const link=linkUrl(ad.linkUrl);
    if(link){
      const a=el('a','',ad.buttonText||'Бештар фаҳм');
      a.href=link;a.target='_blank';a.rel='noopener noreferrer';
      body.append(a);
    }
    card.append(preview,body);target.append(card);
  }
}
function renderContacts(){
  const target=$('contacts-list');target.replaceChildren();
  for(const [label,key] of [['Instagram','instagram'],['WhatsApp','whatsapp'],['Telegram','telegram']]){
    const href=linkUrl(settings[key]);if(!href)continue;
    const a=el('a','',label);a.href=href;a.target='_blank';a.rel='noopener noreferrer';target.append(a);
  }
  if(!target.children.length)target.append(el('span','', 'Рақамҳои тамос аз панели админ ворид мешаванд.'));
}
async function refresh(){
  const results=await Promise.allSettled([
    read('/api/products'),read('/api/settings'),read('/api/advertisements')
  ]);
  if(results[0].status==='fulfilled'){
    products=Array.isArray(results[0].value)?results[0].value:[];
    renderProducts();
  }else $('catalog-status').textContent='Меню бор нашуд — интернетро санҷед';
  if(results[1].status==='fulfilled'){
    settings=results[1].value||{};
    renderPromo();renderContacts();
  }
  if(results[2].status==='fulfilled'){
    adverts=Array.isArray(results[2].value?.advertisements)?
      results[2].value.advertisements:[];
    renderAds();
  }else if(!adverts.length)$('ads').replaceChildren(el('div','empty','Рекламаҳо муваққатан бор нашуданд.'));
}
$('year').textContent='© '+new Date().getFullYear();
refresh();
setInterval(()=>{if(!document.hidden)refresh()},45000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
