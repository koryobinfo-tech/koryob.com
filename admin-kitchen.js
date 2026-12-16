/* Kitchen screen for BURGER admin — reads authenticated orders, reuses existing status/dispatch API. */
(function() {
  'use strict';
  const $=id=>document.getElementById(id);
  const statuses=new Set(['Нав','Қабул шуд','Дар тайёркунӣ','Омода барои гирифтан']);
  let started=false,interval=null,busy=false,bound=false;
  const status=(text,bad=false)=>{
    const node=$('kitchen-message');if(node){node.textContent=text;node.style.color=bad?'#fca5a5':'#a7f3d0';}
  };
  async function call(url,options={}) {
    const res=await fetch(url,{credentials:'same-origin',cache:'no-store',...options,
      headers:{Accept:'application/json',...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw Error(data.message||'HTTP '+res.status);
    return data;
  }
  function text(tag,value,cls='') {
    const element=document.createElement(tag);element.textContent=String(value??'');
    if(cls)element.className=cls;
    return element;
  }
  function action(label,click,primary=false) {
    const button=document.createElement('button');
    button.type='button';
    button.className='rounded-xl px-4 py-2.5 text-xs font-extrabold '+(primary
      ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
      : 'border border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700');
    button.textContent=label;
    button.addEventListener('click',async()=>{
      button.disabled=true;
      try{await click();await refresh();}
      catch(error){status(error.message,true);}
      finally{button.disabled=false;}
    });
    return button;
  }
  function orderCard(order){
    const box=document.createElement('article');
    box.className='rounded-2xl border border-slate-700 bg-slate-950/60 p-5';
    const heading=document.createElement('div');heading.className='flex justify-between items-center gap-3 mb-3';
    heading.append(text('strong','№'+(order.orderNumber||String(order.id).slice(0,8)),'text-amber-300 text-lg'),
      text('span',order.status||'Нав','text-xs font-bold text-slate-300'));
    box.append(heading);
    box.append(text('p',order.customer?.name||'Муштарӣ','font-bold text-sm text-white'));
    box.append(text('p',order.customerNote||'','text-xs text-slate-400 mt-1'));
    const items=document.createElement('ul');items.className='mt-4 space-y-2 border-t border-slate-800 pt-3';
    for(const item of Array.isArray(order.items)?order.items:[]) {
      items.append(text('li',String(item.quantity||1)+' × '+(item.name||'Маҳсулот'),
        'text-sm text-slate-200'));
    }
    box.append(items);
    const controls=document.createElement('div');
    controls.className='flex flex-wrap gap-2 mt-5';
    if(order.status==='Нав')controls.append(action('Қабул кардан',()=>update(order.id,'Қабул шуд'),true));
    if(order.status==='Қабул шуд')controls.append(action('Оғози тайёркунӣ',()=>update(order.id,'Дар тайёркунӣ'),true));
    if(order.status==='Дар тайёркунӣ')
      controls.append(action('Хӯрок омода аст ✓',()=>update(order.id,'Омода барои гирифтан'),true));
    if(order.status==='Омода барои гирифтан')
      controls.append(action('Ба доставчик таъин кардан',()=>{
        const nav=document.querySelector('#admin-navigation [data-panel="couriers-section"]');
        if(nav)nav.click();
        window.BurgerAdminCouriers?.openDispatch?.(order.id);
      }));
    box.append(controls);
    return box;
  }
  async function update(id,value) {
    return call('/api/orders/'+encodeURIComponent(id)+'/status',{
      method:'PATCH',body:JSON.stringify({status:value})
    });
  }
  async function refresh() {
    if(!started||busy)return;
    const section=$('kitchen-section');
    if(!section||section.classList.contains('hidden'))return;
    busy=true;
    try{
      const orders=await call('/api/orders');
      if(!Array.isArray(orders))throw Error('Ҷавоби сервер нодуруст аст.');
      const active=orders.filter(o=>statuses.has(o.status)&&!o.received)
        .sort((a,b)=>Date.parse(a.createdAt||0)-Date.parse(b.createdAt||0));
      const list=$('kitchen-orders');
      list.replaceChildren();
      if(!active.length){
        list.append(text('p','Фармоиши интизори тайёркунӣ нест.',
          'text-sm text-slate-400 col-span-full py-8 text-center'));
      } else active.forEach(order=>list.append(orderCard(order)));
      status(active.length+' фармоиш дар навбат · аз аввал то охир');
    }catch(error){status(error.message,true);}
    finally{busy=false;}
  }
  function start(){
    started=true;
    if(!bound){
      bound=true;
      $('kitchen-refresh')?.addEventListener('click',refresh);
      $('admin-navigation')?.addEventListener('click',event=>{
        if(event.target.closest('[data-panel="kitchen-section"]'))
          Promise.resolve().then(refresh);
      });
    }
    if(interval)clearInterval(interval);
    interval=setInterval(()=>{if(!document.hidden)refresh();},12000);
  }
  function stop(){
    started=false;
    if(interval)clearInterval(interval);
    interval=null;
    $('kitchen-orders')?.replaceChildren();
    status('');
  }
  window.BurgerKitchen={start,stop,refresh};
})();
