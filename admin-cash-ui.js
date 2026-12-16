/* Admin-only manual cash register. Never equates delivery with bank-confirmed payment. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  let active=false,bound=false,loading=false;
  const format=n=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(Number(n)||0)+' сомонӣ';
  const label=(tag,value,cls)=>{
    const el=document.createElement(tag);
    el.textContent=String(value??'');
    if(cls)el.className=cls;
    return el;
  };
  const message=(text,bad=false)=>{
    const el=$('cash-admin-message');
    if(el){el.textContent=text;el.className='text-xs mt-3 '+(bad?'text-red-300':'text-emerald-300');}
  };
  async function call(path,options={}){
    const res=await fetch(path,{credentials:'same-origin',cache:'no-store',...options,
      headers:{Accept:'application/json',...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});
    const result=await res.json().catch(()=>({}));
    if(!res.ok)throw Error(result.message||'HTTP '+res.status);
    return result;
  }
  function render(data){
    const panel=$('cash-admin-list');
    if(!panel)return;
    panel.replaceChildren();
    const summary=$('cash-admin-summary');
    if(summary){
      summary.replaceChildren();
      const metrics=[
        ['Тасдиқи админ',data.summary?.confirmed||0,'text-emerald-300'],
        ['Интизори ҳисоб',data.summary?.awaiting||0,'text-amber-300'],
        ['Нақди сабтшуда',format(data.summary?.confirmedAmount),'text-emerald-300'],
        ['Ҳоло ҳисобнашуда',format(data.summary?.awaitingAmount),'text-amber-300']
      ];
      for(const [name,value,color] of metrics){
        const card=document.createElement('article');
        card.className='rounded-xl border border-slate-700 bg-slate-950/50 p-4';
        card.append(label('p',name,'text-xs text-slate-400'),
          label('strong',value,'block text-lg mt-1 '+color));
        summary.append(card);
      }
    }
    const rows=Array.isArray(data.orders)?data.orders:[];
    if(!rows.length){
      panel.append(label('p','Ҳоло фармоиши нақдии расонидашуда нест.',
        'text-xs text-slate-400 py-8 text-center'));
      return;
    }
    for(const row of rows){
      const item=document.createElement('article');
      item.className='rounded-2xl border border-slate-700 bg-slate-950/50 p-4';
      const head=document.createElement('div');head.className='flex flex-wrap justify-between gap-2';
      head.append(label('strong','№'+(row.orderNumber||row.id),'text-amber-300 text-base'),
        label('strong',format(row.amount),'text-white text-sm'));
      item.append(head,label('p',row.customerName,'text-xs text-slate-300 mt-2'));
      if(row.confirmation){
        const note='Тасдиқшуда: '+row.confirmation.confirmedBy+
          ' · '+new Date(row.confirmation.confirmedAt).toLocaleString('tg-TJ');
        item.append(label('p',note,'text-xs text-emerald-300 mt-2'));
        if(row.confirmation.note)item.append(label('p',row.confirmation.note,'text-xs text-slate-400 mt-1'));
      }else if(!row.received){
        item.append(label('p','Аввал муштарӣ гирифтани фармоишро тасдиқ кунад.',
          'text-xs text-amber-300 mt-2'));
      }else{
        item.append(label('p','Нақд ҳанӯз аз ҷониби админ ҳисоб нашудааст.',
          'text-xs text-amber-300 mt-2'));
        const button=document.createElement('button');
        button.type='button';button.className='mt-3 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-black text-slate-950';
        button.textContent='Қабули маблағро тасдиқ мекунам';
        button.addEventListener('click',async()=>{
          if(!window.confirm('Танҳо агар дар ҳақиқат маблағи '+format(row.amount)+
            ' ба касса гирифта шуда бошад, тасдиқ кунед.'))return;
          button.disabled=true;
          try{
            const result=await call('/api/admin/cash-reconciliation/'+encodeURIComponent(row.id)+'/confirm',{
              method:'POST',body:JSON.stringify({confirmed:true})
            });
            if(!result.success)throw Error('Тасдиқ нашуд.');
            message('Қабули пули нақд аз тарафи админ сабт шуд.');
            await refresh();
          }catch(error){message(error.message,true);}
          finally{button.disabled=false;}
        });
        item.append(button);
      }
      panel.append(item);
    }
  }
  async function refresh(){
    if(!active||loading)return;
    const section=$('cash-section');
    if(!section||section.classList.contains('hidden'))return;
    loading=true;
    try{
      const data=await call('/api/admin/cash-reconciliation');
      if(active)render(data);
    }catch(error){message(error.message,true);}
    finally{loading=false;}
  }
  function start(){
    active=true;
    if(!bound){
      bound=true;
      $('cash-admin-refresh')?.addEventListener('click',refresh);
      $('admin-navigation')?.addEventListener('click',event=>{
        if(event.target.closest('[data-panel="cash-section"]'))
          Promise.resolve().then(refresh);
      });
    }
  }
  function stop(){
    active=false;
    $('cash-admin-list')?.replaceChildren();
    $('cash-admin-summary')?.replaceChildren();
    message('');
  }
  window.BurgerAdminCash={start,stop,refresh};
})();
