/* BURGER admin promo manager. Uses only protected admin routes. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  let bound=false,active=false;
  async function call(path,options={}) {
    const response=await fetch(path,{credentials:'same-origin',cache:'no-store',
      ...options,headers:{Accept:'application/json',
        ...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(data.message||'Хатои сервер '+response.status);
    return data;
  }
  function message(text,bad=false){
    const target=$('admin-promo-message');
    if(target){target.textContent=text;target.style.color=bad?'#fca5a5':'#86efac';}
  }
  function card(promo){
    const article=document.createElement('div');
    article.className='flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-800/50 p-3';
    const info=document.createElement('div');
    const title=document.createElement('strong');
    title.className='text-sm text-amber-300';
    title.textContent=promo.code+' · '+promo.percent+'%';
    const meta=document.createElement('p');
    meta.className='text-xs text-slate-400 mt-1';
    meta.textContent=(promo.active?'Фаъол':'Ғайрифаъол')+' · Аз '+promo.minSubtotal+
      ' сомонӣ'+(promo.expiresOn?' · То '+promo.expiresOn:'');
    info.append(title,meta);
    const buttons=document.createElement('div');
    buttons.className='flex gap-2';
    const edit=document.createElement('button');
    edit.type='button';edit.className='rounded-lg border border-amber-500/40 px-3 py-2 text-xs text-amber-300';
    edit.textContent='Таҳрир';
    edit.addEventListener('click',()=>{
      const form=$('admin-promo-form');
      form.elements.code.value=promo.code;
      form.elements.percent.value=promo.percent;
      form.elements.minSubtotal.value=promo.minSubtotal;
      form.elements.active.checked=promo.active;
      form.elements.expiresOn.value=promo.expiresOn||'';
      form.elements.code.focus();
    });
    const remove=document.createElement('button');
    remove.type='button';remove.className='rounded-lg border border-red-500/40 px-3 py-2 text-xs text-red-300';
    remove.textContent='Нест кардан';
    remove.addEventListener('click',async()=>{
      if(!window.confirm('Промокоди '+promo.code+'-ро нест мекунед?'))return;
      remove.disabled=true;
      try {
        await call('/api/admin/promo-codes/'+encodeURIComponent(promo.code),{method:'DELETE'});
        message('Промокод нест карда шуд.');await refresh();
      }catch(error){message(error.message,true);}
      finally{remove.disabled=false;}
    });
    buttons.append(edit,remove);article.append(info,buttons);
    return article;
  }
  async function refresh() {
    if(!active)return;
    try{
      const data=await call('/api/admin/promo-codes');
      if(!active)return;
      const root=$('admin-promo-list');
      root.replaceChildren();
      const codes=data.promoCodes||[];
      if(!codes.length){
        const empty=document.createElement('p');
        empty.className='text-xs text-slate-400';
        empty.textContent='Ҳоло промокод нест.';root.append(empty);
      }else codes.forEach(p=>root.append(card(p)));
    }catch(error){message(error.message,true);}
  }
  function start(){
    active=true;
    if(!bound){
      bound=true;
      $('admin-promo-form')?.addEventListener('submit',async event=>{
        event.preventDefault();
        const form=event.currentTarget;
        const button=form.querySelector('[type="submit"]');
        button.disabled=true;
        try{
          const code=form.elements.code.value.trim().toUpperCase();
          await call('/api/admin/promo-codes',{method:'POST',body:JSON.stringify({
            code,percent:Number(form.elements.percent.value),
            minSubtotal:Number(form.elements.minSubtotal.value),
            active:form.elements.active.checked,expiresOn:form.elements.expiresOn.value || null
          })});
          message('Промокод сабт шуд.');form.reset();
          form.elements.active.checked=true;await refresh();
        }catch(error){message(error.message,true);}
        finally{button.disabled=false;}
      });
      $('admin-promo-refresh')?.addEventListener('click',refresh);
    }
    refresh();
  }
  function stop(){
    active=false;
    $('admin-promo-list')?.replaceChildren();
    message('');
  }
  window.BurgerAdminPromos={start,stop,refresh};
})();
