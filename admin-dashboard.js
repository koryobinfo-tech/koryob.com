/* BURGER admin analytics dashboard — all values from current authenticated APIs. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const html=v=>String(v??'').replace(/[&<>"']/g,c=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[c]);
  const formatNum=n=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0}).format(Number(n)||0);
  const somoni=n=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(Number(n)||0)+' смн';
  const dayText=iso=>iso?iso.slice(8,10)+'.'+iso.slice(5,7):'—';
  const core=()=>window.BurgerAnalyticsCore;
  let interval=null,started=false,period=7,busy=false,cache=null,refreshGeneration=0;
  const palettes=['#80aa8c','#e2ad7b','#8aacc5','#baa9d1','#527b60','#d6a1a0','#c6d1ca'];
  async function getJSON(url){
    const response=await fetch(url,{headers:{Accept:'application/json'},
      credentials:'same-origin',cache:'no-store'});
    if(!response.ok)throw Error(response.status===401?'Сеанси админ ба охир расид. Аз нав ворид шавед.':
      'API '+url+' — HTTP '+response.status);
    const data=await response.json();
    if(!Array.isArray(data))throw Error('Маълумоти нодурусти сервер: '+url);
    return data;
  }
  function statusClass(status){
    if(status==='Бекор шуд')return 'cancelled';
    if(['Нав','Қабул шуд','Дар тайёркунӣ','Омода барои гирифтан','Дар роҳ'].includes(status))return 'pending';
    return '';
  }
  function kpis(m,days){
    const defs=[
      ['Супоришҳо дар маҷмӯъ',formatNum(m.allOrders),'fa-bag-shopping','Ҳамаи давра',''],
      ['Супоришҳои имрӯз',formatNum(m.todayOrders),'fa-calendar-check','Имрӯз • Душанбе / Тоҷикистон','warm'],
      ['Дар иҷро',formatNum(m.activeOrders),'fa-truck-fast','Нав, дар тайёркунӣ ва дар роҳ','blue'],
      ['Мизоҷони сабтшуда',formatNum(m.totalCustomers),'fa-users','Ҳисобҳои воқеӣ',''],
      ['Арзиши расонидашуда',somoni(m.deliveredValue),'fa-sack-dollar',days+' рӯзи интихобшуда • на пардохти тасдиқшуда','warm'],
      ['Рейтинги миёна',m.ratingCount?m.avgRating.toFixed(1)+' ★':'—',
        'fa-star',m.ratingCount+' баҳогузорӣ','blue']
    ];
    return defs.map(([label,value,icon,note,color])=>
      '<article class="ba-kpi '+color+'"><span class="ba-kpi-icon"><i class="fa-solid '+icon+'"></i></span>'+
      '<div class="ba-kpi-label">'+html(label)+'</div>'+
      '<div class="ba-kpi-value">'+html(value)+'</div>'+
      '<div class="ba-kpi-note">'+html(note)+'</div></article>').join('');
  }
  function lineChart(daily){
    const max=Math.max(1,...daily.map(d=>d.orders));
    const plotX=i=>28+i*724/Math.max(1,daily.length-1);
    const plotY=v=>193-Math.max(0,v)*143/max;
    const coords=daily.map((v,i)=>[plotX(i),plotY(v.orders)]);
    const points=coords.map(([x,y])=>x.toFixed(1)+','+y.toFixed(1)).join(' ');
    const area='M'+coords[0][0]+',193 L'+points.replace(/ /g,' L')+' L'+coords[coords.length-1][0]+',193 Z';
    const guides=[0,.25,.5,.75,1].map(f=>{
      const y=193-f*143;
      return '<line x1="28" y1="'+y+'" x2="752" y2="'+y+'" stroke="#e7eee6" stroke-dasharray="4 6"/>'+
        '<text x="22" y="'+(y+4)+'" text-anchor="end" font-size="10" fill="#8d9c90">'+Math.round(f*max)+'</text>';
    }).join('');
    const labels=daily.map((v,i)=>{
      if(daily.length>10&&i%5!==0&&i!==daily.length-1)return '';
      return '<text x="'+plotX(i).toFixed(1)+'" y="218" text-anchor="middle" font-size="10" fill="#809185">'+
        html(dayText(v.date))+'</text>';
    }).join('');
    const dots=daily.length<=10?coords.map(([x,y])=>
      '<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="4" fill="#fff" stroke="#4c8866" stroke-width="2.5"/>').join(''):'';
    return '<svg viewBox="0 0 782 230" role="img" aria-label="Графики шумораи фармоишҳо" preserveAspectRatio="xMidYMid meet">'+
      '<defs><linearGradient id="ba-order-gradient" x1="0" y1="0" x2="0" y2="1">'+
      '<stop offset="0%" stop-color="#7caf87" stop-opacity=".30"/><stop offset="100%" stop-color="#7caf87" stop-opacity="0"/></linearGradient></defs>'+
      guides+'<path d="'+area+'" fill="url(#ba-order-gradient)" />'+
      '<polyline points="'+points+'" fill="none" stroke="#4e8c67" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>'+
      dots+labels+'</svg>';
  }
  function barChart(daily){
    const max=Math.max(1,...daily.map(v=>v.value));
    if(daily.every(v=>v.value===0))return '<div class="ba-empty">Ҳоло фармоиши расонидашуда дар ин давра нест.</div>';
    return '<div class="ba-bar-chart">'+daily.map((v,i)=>{
      const height=Math.max(3,Math.round(v.value*153/max));
      return '<div class="ba-bar-column" title="'+html(v.date+': '+somoni(v.value))+'">'+
        '<strong>'+(v.value>0?formatNum(v.value):'')+'</strong>'+
        '<div class="bar" style="height:'+height+'px"></div>'+
        '<small>'+(daily.length<10||i%5===0?html(dayText(v.date)):'')+'</small></div>';
    }).join('')+'</div>';
  }
  function statusDonut(items){
    const total=items.reduce((a,i)=>a+i.count,0);
    let start=0;
    const segments=items.map((s,i)=>{
      const from=start;start+=total?s.count/total*360:0;
      return palettes[i%palettes.length]+' '+from.toFixed(2)+'deg '+start.toFixed(2)+'deg';
    });
    const gradient=total?'conic-gradient('+segments.join(',')+')':'conic-gradient(#e4ebe4 0deg 360deg)';
    const labels=items.filter(item=>item.count>0).map(item=>{
      const index=items.indexOf(item);
      return '<div class="ba-legend-row"><span><span class="dot" style="background:'+palettes[index%palettes.length]+'"></span>'+
        html(item.name)+'</span><b>'+item.count+'</b></div>';
    }).join('')||'<div class="ba-empty">Ҳоло маълумот нест.</div>';
    return '<div class="ba-status-layout"><div class="ba-donut" style="background:'+gradient+'">'+
      '<div class="ba-donut-center"><strong>'+total+'</strong><small>фармоиш</small></div></div>'+
      '<div class="ba-legend">'+labels+'</div></div>';
  }
  function topProducts(items){
    if(!items.length)return '<div class="ba-empty">Баъд аз фармоиш додан маҳсулоти серхарид намоён мешаванд.</div>';
    const max=items[0].quantity||1;
    return items.map((p,i)=>'<div class="ba-top-item"><div class="ba-top-title">'+
      '<strong>'+(i+1)+'. '+html(p.name)+'</strong><span>'+formatNum(p.quantity)+' дона</span></div>'+
      '<div class="ba-track"><span style="width:'+(p.quantity/max*100).toFixed(1)+'%"></span></div></div>').join('');
  }
  function recentOrders(orders){
    if(!orders.length)return '<div class="ba-empty">Ҳоло ягон фармоиш нест.</div>';
    return '<div class="ba-table-wrap"><table class="ba-table"><thead><tr>'+
      '<th>Рақам</th><th>Мизоҷ</th><th>Ҳолат</th><th>Маблағ</th><th>Сана</th>'+
      '</tr></thead><tbody>'+orders.map(order=>
      '<tr><td><b>#'+html(order.number)+'</b></td><td>'+html(order.name)+'</td>'+
      '<td><span class="ba-status-chip '+statusClass(order.status)+'">'+html(order.status)+'</span></td>'+
      '<td><b>'+html(somoni(order.total))+'</b></td><td>'+html(dayText(order.date))+'</td></tr>').join('')+
      '</tbody></table></div>';
  }
  function reviews(items){
    if(!items.length)return '<div class="ba-empty">Ҳоло отзыв сабт нашудааст.</div>';
    return items.map(r=>
      '<div class="ba-review"><div style="display:flex;justify-content:space-between;gap:12px">'+
      '<strong>'+html(r.name)+'</strong><span class="ba-stars">'+html('★'.repeat(Math.min(5,r.rating||0)))+'</span></div>'+
      '<p>'+html(r.text||'Бе шарҳ')+'</p></div>').join('');
  }
  function render(data){
    if(!$('dashboard-kpis'))return;
    $('dashboard-kpis').innerHTML=kpis(data.metrics,data.days);
    $('dashboard-orders-chart').innerHTML=lineChart(data.daily);
    $('dashboard-sales-chart').innerHTML=barChart(data.daily);
    $('dashboard-statuses').innerHTML=statusDonut(data.statuses);
    $('dashboard-products').innerHTML=topProducts(data.topProducts);
    $('dashboard-recent-orders').innerHTML=recentOrders(data.recent);
    $('dashboard-reviews').innerHTML=reviews(data.reviews);
    $('dashboard-date-label').textContent=dayText(data.periodFrom)+' – '+dayText(data.periodTo);
    $('dashboard-last-update').textContent='Нав шуд: '+new Date().toLocaleTimeString('tg-TJ',{hour:'2-digit',minute:'2-digit'});
    $('dashboard-status').textContent='Маълумот аз сервери воқеӣ • нархи расонида ≠ пардохти тасдиқшуда';
  }
  async function refresh(){
    if(busy || !$('dashboard-section') || $('admin-shell').classList.contains('hidden'))return;
    const generation=refreshGeneration;
    busy=true;
    $('dashboard-status').textContent='Маълумот бор мешавад…';
    try{
      const [orders,customers,products,reviews]=await Promise.all([
        getJSON('/api/orders'),getJSON('/api/customers'),
        getJSON('/api/products'),getJSON('/api/admin/reviews')
      ]);
      if(generation!==refreshGeneration || $('admin-shell').classList.contains('hidden'))return;
      cache={orders,customers,products,reviews};
      render(core().computeDashboard({...cache,days:period}));
    }catch(error){
      if(generation===refreshGeneration && !$('admin-shell').classList.contains('hidden'))
        $('dashboard-status').textContent='Боркунӣ ноком шуд: '+error.message;
    }finally{
      if(generation===refreshGeneration)busy=false;
    }
  }
  function filterOrders(orders){
    const needle=String($('admin-order-search')?.value||'').trim().toLocaleLowerCase();
    const status=$('admin-order-status')?.value||'all';
    const filtered=orders.filter(order=>{
      if(status!=='all' && order.status!==status)return false;
      const hay=[order.orderNumber,order.id,order.customer?.name,order.customer?.phone,
        order.customer?.address].map(s=>String(s||'')).join(' ').toLocaleLowerCase();
      return !needle || hay.includes(needle);
    });
    if($('admin-orders-count')) $('admin-orders-count').textContent=
      filtered.length+' аз '+orders.length+' фармоиши фаъол';
    return filtered;
  }
  function showSection(id){
    const nav=document.querySelector('#admin-navigation [data-panel="'+id+'"]');
    if(nav){nav.click();$('admin-shell').scrollIntoView({behavior:'smooth',block:'start'});}
  }
  function registerEvents(){
    $('dashboard-refresh')?.addEventListener('click',refresh);
    document.querySelectorAll('[data-dashboard-range]').forEach(button=>{
      button.addEventListener('click',()=>{
        period=Number(button.dataset.dashboardRange)===30?30:7;
        document.querySelectorAll('[data-dashboard-range]').forEach(b=>b.classList.toggle('active',b===button));
        if(cache)render(core().computeDashboard({...cache,days:period}));
        else refresh();
      });
    });
    document.querySelectorAll('[data-shortcut]').forEach(button=>
      button.addEventListener('click',()=>showSection(button.dataset.shortcut)));
    ['admin-order-search','admin-order-status'].forEach(id=>{
      $(id)?.addEventListener(id==='admin-order-search'?'input':'change',()=>{
        if(window.loadOrders)window.loadOrders();
      });
    });
    $('admin-navigation')?.addEventListener('click',event=>{
      if(event.target.closest('[data-panel="dashboard-section"]'))refresh();
    });
  }
  function start(){
    if(!started){started=true;registerEvents();}
    ++refreshGeneration;
    busy=false;
    if(interval)clearInterval(interval);
    interval=setInterval(()=>{
      if(!document.hidden && $('dashboard-section') && !$('dashboard-section').classList.contains('hidden'))refresh();
    },30000);
    refresh();
  }
  function stop(){
    ++refreshGeneration;
    if(interval)clearInterval(interval);
    interval=null;cache=null;busy=false;
    for(const id of ['dashboard-kpis','dashboard-orders-chart','dashboard-sales-chart',
      'dashboard-statuses','dashboard-products','dashboard-recent-orders','dashboard-reviews',
      'dashboard-date-label','dashboard-last-update','dashboard-status']){
      $(id)?.replaceChildren();
    }
  }
  window.BurgerAdminAnalytics={start,stop,refresh,filterOrders};
})();
