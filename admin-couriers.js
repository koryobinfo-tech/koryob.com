/* BURGER Admin — courier accounts and dispatch. Existing web-admin login required. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[c]);
  let couriers=[],orders=[],assignments=[],active=false,initialized=false,loading=false;
  let dialog=null,dialogOrder=null,dialogChoice=null,dialogLoading=false;
  let refreshTimer=null;
  const note=(message,error=false)=>{
    const field=$('courier-admin-message');
    if(field){field.textContent=message;field.style.color=error?'#ffc3bc':'#a6e4c1';}
  };
  async function call(url,options={}){
    const response=await fetch(url,{
      credentials:'same-origin',cache:'no-store',
      ...options,
      headers:{Accept:'application/json',...(options.body instanceof FormData?{}:{'Content-Type':'application/json'}),...(options.headers||{})}
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(result.message||'Хатои сервер: '+response.status);
    return result;
  }
  const courierName=id=>couriers.find(c=>c.id===id)?.name||'—';
  const courierAvailabilityText=c=>{
    if(!c.active)return '<span class="courier-status courier-status-off">Ғайрифаъол</span>';
    if(c.busy)return '<span class="courier-status courier-status-busy">● Банд'+
      (c.busyOrderNumber?' — № '+escape(c.busyOrderNumber):'')+'</span>';
    return '<span class="courier-status courier-status-free">● Холӣ</span>';
  };
  const badge=status=>'<span class="courier-pill">'+escape(status||'Нав')+'</span>';
  function render(){
    if(!$('courier-admin-list'))return;
    $('courier-admin-count').textContent=String(couriers.length);
    const activeCouriers=couriers.filter(c=>c.active);
    const assigned=assignments.filter(a=>orders.some(o=>o.id===a.orderId&&
      !['Расонида шуд','Бекор шуд'].includes(o.status)&&!o.received));
    const inRoad=orders.filter(o=>o.status==='Дар роҳ').length;
    $('courier-admin-stats').innerHTML=[
      ['Доставчикҳои фаъол',activeCouriers.length,'fa-motorcycle'],
      ['Фармоишҳои таъиншуда',assigned.length,'fa-clipboard-check'],
      ['Фармоишҳо дар роҳ',inRoad,'fa-route']
    ].map(([name,n,icon])=>'<div class="courier-stat">'+
      '<i class="fa-solid '+icon+'"></i><strong>'+n+'</strong><span>'+escape(name)+'</span></div>').join('');
    $('courier-admin-list').innerHTML=couriers.length?couriers.map(c=>'<article class="courier-item">'+
      '<div class="courier-person"><strong>'+escape(c.name)+'</strong><small>'+escape(c.phone)+'</small>'+
      courierAvailabilityText(c)+'</div>'+
      '<div class="courier-person-buttons">'+
      '<button type="button" class="courier-ui-button" data-courier-reset="'+escape(c.id)+'">Пароли нав</button>'+
      '<button type="button" class="courier-ui-button" data-courier-active="'+escape(c.id)+'" data-next="'+(!c.active)+'">'+
      (c.active?'Хомӯш кардан':'Фаъол кардан')+'</button></div></article>').join('')
      :'<p class="courier-empty">Ҳоло доставчик нест. Дар чап ҳисоби аввалро созед.</p>';
    const toAssign=orders.filter(o=>!o.archivedAt&&
      !['Расонида шуд','Бекор шуд'].includes(o.status)&&!o.received);
    $('courier-admin-orders-count').textContent=toAssign.length+' фармоиш';
    $('courier-admin-orders').innerHTML=toAssign.length?toAssign.map(o=>{
      const linked=assignments.find(a=>a.orderId===o.id),inTransit=o.status==='Дар роҳ',
        canDispatch=o.status==='Омода барои гирифтан';
      const point=linked?.location,destination=o.deliveryLocation;
      const validGps=p=>p&&Number.isFinite(Number(p.latitude))&&Number.isFinite(Number(p.longitude))&&
        Math.abs(Number(p.latitude))<=90&&Math.abs(Number(p.longitude))<=180;
      const maps=validGps(point)?
        '<a class="courier-ui-button" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps?q='+
        encodeURIComponent(point.latitude+','+point.longitude)+'">🛵 GPS-и доставчик</a>':'';
      const customerMap=validGps(destination)?
        '<a class="courier-ui-button" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps?q='+
        encodeURIComponent(destination.latitude+','+destination.longitude)+'">📍 GPS-и муштарӣ</a>':'';
      const route=validGps(point)&&validGps(destination)?
        '<a class="courier-ui-button" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&origin='+
        encodeURIComponent(point.latitude+','+point.longitude)+'&destination='+
        encodeURIComponent(destination.latitude+','+destination.longitude)+'">🧭 Роҳ</a>':'';
      return '<article class="courier-order">'+
        '<div><strong>№ '+escape(o.orderNumber||String(o.id).slice(0,8))+'</strong> '+badge(o.status)+
        '<p>'+escape(o.customer?.name||'Муштарӣ')+' · '+escape(o.customer?.address||'Суроға нест')+'</p>'+
        '<small>Маблағ: '+escape(o.totalPrice||0)+' сомонӣ'+(linked?' · Ба '+escape(courierName(linked.courierId))+' таъин шуд':'')+'</small></div>'+
        '<div class="courier-order-actions"><button type="button" class="courier-ui-button courier-button-accent" data-dispatch-order="'+escape(o.id)+'" '+(!canDispatch?'disabled title="Аввал ошхона омода будани хӯрокро тасдиқ кунад"':'')+'>🛵 Ба доставчик фиристодан</button>'+
        (linked&&!inTransit?'<button class="courier-ui-button" data-unassign="'+escape(o.id)+'">Гирифтан</button>':'')+
        maps+customerMap+route+'</div></article>';
    }).join(''):'<p class="courier-empty">Ҳоло фармоиши фаъол нест.</p>';
  }
  async function refresh(){
    if(!active||loading||$('couriers-section')?.classList.contains('hidden'))return;
    loading=true;
    try{
      const [people,jobs,links]=await Promise.all([
        call('/api/admin/couriers'),call('/api/orders'),call('/api/admin/courier-assignments')
      ]);
      couriers=Array.isArray(people.couriers)?people.couriers:[];
      orders=Array.isArray(jobs)?jobs:[];
      assignments=Array.isArray(links.assignments)?links.assignments:[];
      render();
    }catch(e){note('Боркунӣ ноком шуд: '+e.message,true);}
    finally{loading=false;}
  }
  async function createCourier(e){
    e.preventDefault();
    const form=e.currentTarget,btn=form.querySelector('[type=submit]');
    if(btn.disabled)return;
    const data=Object.fromEntries(new FormData(form));
    if(data.password.length<12){note('Парол камаш 12 аломат бошад.',true);return;}
    btn.disabled=true;
    try{
      await call('/api/admin/couriers',{method:'POST',body:JSON.stringify(data)});
      form.reset();note('Ҳисоби доставчик сохта шуд.',false);
      await refresh();
    }catch(error){note(error.message,true);}
    finally{btn.disabled=false;}
  }
  async function onClick(e){
    const button=e.target.closest('button');
    if(!button)return;
    const assign=button.dataset.assign,unassign=button.dataset.unassign,
      courierId=button.dataset.courierActive,resetId=button.dataset.courierReset;
    const direct=button.dataset.dispatchOrder;
    if(direct){openDispatch(direct);return;}
    if(!assign&&!unassign&&!courierId&&!resetId)return;
    button.disabled=true;
    try{
      if(assign){
        const value=document.querySelector('[data-assign-select="'+assign+'"]')?.value;
        if(!value)throw Error('Доставчикро интихоб кунед.');
        await call('/api/admin/courier-assignments',{method:'POST',body:JSON.stringify({orderId:assign,courierId:value})});
        note('Фармоиш ба доставчик таъин шуд.',false);
      } else if(unassign){
        if(!confirm('Фармоишро аз доставчик мегиред?'))return;
        await call('/api/admin/courier-assignments/'+encodeURIComponent(unassign),{method:'DELETE'});
        note('Таъини доставчик бекор карда шуд.',false);
      } else if(courierId){
        const enabled=button.dataset.next==='true';
        if(!confirm(enabled?'Ҳисобро фаъол мекунед?':'Ҳисоби доставчикро хомӯш мекунед?'))return;
        await call('/api/admin/couriers/'+encodeURIComponent(courierId),{method:'PATCH',body:JSON.stringify({active:enabled})});
        note('Ҳолати доставчик нав шуд.',false);
      } else if(resetId){
        const pwd=prompt('Пароли нав (камаш 12 аломат):');
        if(pwd===null)return;
        if(pwd.length<12||pwd.length>128)throw Error('Парол бояд 12–128 аломат бошад.');
        await call('/api/admin/couriers/'+encodeURIComponent(resetId),{method:'PATCH',body:JSON.stringify({password:pwd})});
        note('Парол иваз шуд; сеансҳои кӯҳна қатъ гардиданд.',false);
      }
      await refresh();
    }catch(error){note(error.message,true);}
    finally{button.disabled=false;}
  }

  function ensureDialog(){
    if(dialog)return dialog;
    dialog=document.createElement('dialog');
    dialog.id='burger-courier-dispatch-dialog';
    dialog.className='courier-dispatch-dialog';
    dialog.setAttribute('aria-labelledby','dispatch-dialog-title');
    document.body.appendChild(dialog);
    dialog.addEventListener('click',event=>{
      if(event.target===dialog){closeDialog();return;}
      const button=event.target.closest('button');
      if(!button)return;
      if(button.dataset.dispatchClose!==undefined){closeDialog();return;}
      if(button.dataset.dispatchConfirm!==undefined)sendDispatch();
    });
    dialog.addEventListener('change',event=>{
      if(event.target.name==='dispatch-courier'){
        dialogChoice=event.target.value;
        const submit=dialog.querySelector('[data-dispatch-confirm]');
        if(submit)submit.disabled=!dialogChoice||dialogLoading;
      }
    });
    dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog();});
    return dialog;
  }
  function closeDialog(){
    if(dialog?.open)dialog.close();
    dialogOrder=null;dialogChoice=null;dialogLoading=false;
  }
  function renderDialog(busyMessage=''){
    if(!dialog||!dialogOrder)return;
    const activeOrder=orders.find(o=>o.id===dialogOrder);
    const already=assignments.find(a=>a.orderId===dialogOrder);
    const sorted=[...couriers].sort((a,b)=>(a.busy&&already?.courierId!==a.id?1:0)-
      (b.busy&&already?.courierId!==b.id?1:0));
    const free=sorted.filter(c=>c.active&&(!c.busy||already?.courierId===c.id));
    const current=already&&couriers.find(c=>c.id===already.courierId);
    const cards=sorted.map(c=>{
      const currentMatch=already?.courierId===c.id;
      const unavailable=!c.active||(c.busy&&!currentMatch);
      const checked=dialogChoice===c.id;
      return '<label class="courier-choose '+(unavailable?'busy':'')+'">'+
        '<input type="radio" name="dispatch-courier" value="'+escape(c.id)+'" '+
        (checked?'checked ':'')+(unavailable?'disabled':'')+'>'+
        '<span class="courier-choose-avatar">🛵</span>'+
        '<span class="courier-choose-info"><strong>'+escape(c.name)+'</strong>'+
        '<small>'+escape(c.phone)+'</small></span>'+
        '<span>'+ (currentMatch?'<span class="courier-status courier-status-selected">✓ Ба ҳамин заказ</span>':
          courierAvailabilityText(c))+'</span></label>';
    }).join('');
    dialog.innerHTML='<div class="dispatch-dialog-body">'+
      '<div class="dispatch-top"><div><span class="courier-admin-eyebrow">BURGER • DISPATCH</span>'+
      '<h2 id="dispatch-dialog-title">🛵 Ба доставчик фиристодан</h2>'+
      '<p>Фармоиш № '+escape(activeOrder?.orderNumber||String(dialogOrder).slice(0,8))+'</p></div>'+
      '<button type="button" data-dispatch-close aria-label="Пӯшидан" class="dispatch-close">×</button></div>'+
      '<div class="dispatch-summary"><b>'+free.length+' холӣ</b><span>·</span>'+
      '<b>'+sorted.filter(c=>c.active&&c.busy&&!free.some(f=>f.id===c.id)).length+' банд</b>'+
      '</div>'+(current?'<p class="dispatch-current">Ҳоло ба '+escape(current.name)+' таъин шудааст.</p>':'')+
      (busyMessage?'<p class="dispatch-error" role="alert">'+escape(busyMessage)+'</p>':'')+
      '<div class="dispatch-options">'+(cards||'<p class="dispatch-empty">Ҳоло доставчик сабт нашудааст. Аз менюи «Доставчикҳо» ҳисоб созед.</p>')+'</div>'+
      (!free.length?'<p class="dispatch-warning">Ҳамаи доставчикҳо банданд. Ҳамин ки яке аз онҳо заказро расонд, «Холӣ» мешавад.</p>':'')+
      '<div class="dispatch-actions"><button type="button" data-dispatch-close class="courier-ui-button">Бекор кардан</button>'+
      '<button type="button" data-dispatch-confirm class="courier-ui-button courier-button-accent" '+
      (!dialogChoice||dialogLoading?'disabled':'')+'>'+
      (dialogLoading?'Фиристода истодааст…':'🚀 Фиристодан')+'</button></div></div>';
  }
  async function openDispatch(orderId){
    if(dialogLoading)return;
    dialogOrder=String(orderId);dialogChoice=null;
    ensureDialog();
    dialog.innerHTML='<div class="dispatch-dialog-body"><p class="courier-empty">Рӯйхати доставчикҳо бор мешавад…</p></div>';
    if(!dialog.open)dialog.showModal();
    try{
      const [people,links,jobs]=await Promise.all([
        call('/api/admin/couriers'),
        call('/api/admin/courier-assignments'),
        call('/api/orders')
      ]);
      if(dialogOrder!==String(orderId))return;
      couriers=people.couriers||[];
      assignments=links.assignments||[];
      orders=jobs||[];
      if(!orders.some(o=>o.id===dialogOrder))
        throw Error('Фармоиш ёфт нашуд. Рӯйхатро нав кунед.');
      const order=orders.find(o=>o.id===dialogOrder);
      if(order.received||['Бекор шуд','Расонида шуд'].includes(order.status))
        throw Error('Ин фармоиш аллакай анҷом ёфтааст.');
      if(order.status!=='Омода барои гирифтан')
        throw Error('Аввал ошхона омода будани хӯрокро тасдиқ кунад.');
      renderDialog();
    }catch(e){if(dialogOrder)dialog.innerHTML=
      '<div class="dispatch-dialog-body"><p class="dispatch-error">'+escape(e.message)+'</p>'+
      '<button type="button" data-dispatch-close class="courier-ui-button">Пӯшидан</button></div>';}
  }
  async function sendDispatch(){
    if(!dialogChoice||!dialogOrder||dialogLoading)return;
    const orderId=dialogOrder,courierId=dialogChoice;
    dialogLoading=true;renderDialog();
    try{
      await call('/api/admin/courier-assignments',{method:'POST',
        body:JSON.stringify({orderId,courierId})});
      closeDialog();
      note('Фармоиш ба доставчик фиристода шуд.',false);
      if(window.loadOrders)window.loadOrders();
      if(active)refresh();
    }catch(e){
      dialogLoading=false;dialogChoice=null;
      // Availability may have changed between showing the list and assigning.
      try{
        const [people,links]=await Promise.all([
          call('/api/admin/couriers'),call('/api/admin/courier-assignments')
        ]);
        couriers=people.couriers||[];assignments=links.assignments||[];
      }catch{}
      if(dialogOrder)renderDialog(e.message);
    }
  }
  function start(){
    active=true;
    if(!initialized){
      initialized=true;
      $('courier-admin-create')?.addEventListener('submit',createCourier);
      $('courier-admin-refresh')?.addEventListener('click',refresh);
      $('courier-admin-list')?.addEventListener('click',onClick);
      $('courier-admin-orders')?.addEventListener('click',onClick);
    }
    refresh();
    if(!refreshTimer)refreshTimer=setInterval(()=>{
      if(active&&!document.hidden)refresh();
    },20000);
  }
  function stop(){
    active=false;
    if(refreshTimer){clearInterval(refreshTimer);refreshTimer=null;}
    closeDialog();couriers=[];orders=[];assignments=[];render();
  }
  window.BurgerAdminCouriers={start,stop,refresh,openDispatch};
})();
