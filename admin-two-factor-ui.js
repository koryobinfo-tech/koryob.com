// Admin two-factor enrollment UI. Secrets never go to localStorage or external URLs.
(function(){
'use strict';
const $=id=>document.getElementById(id);
let active=false,bound=false;
const note=(text,bad=false)=>{
  const el=$('admin-2fa-message');
  if(el){el.textContent=text;el.className='text-xs mt-3 '+(bad?'text-red-300':'text-emerald-300');}
};
const call=async(path,body)=>{
  const response=await fetch(path,{method:body?'POST':'GET',cache:'no-store',
    credentials:'same-origin',headers:{Accept:'application/json',
      ...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(payload.message||'Сервер дастрас нест.');
  return payload;
};
const mask=()=>{
  $('admin-2fa-secret').textContent='';
  $('admin-2fa-uri').textContent='';
  $('admin-2fa-recovery').replaceChildren();
  $('admin-2fa-confirm-form').classList.add('hidden');
};
const refresh=async()=>{
  if(!active)return;
  try{
    const data=await call('/api/admin/2fa/status');
    if(!active)return;
    $('admin-2fa-state').textContent=data.enabled?'2FA фаъол аст':'2FA ҳоло фаъол нест';
    $('admin-2fa-setup-form').classList.toggle('hidden',Boolean(data.enabled));
    $('admin-2fa-disable-form').classList.toggle('hidden',!data.enabled);
    $('admin-2fa-setup-form').querySelector('button').disabled=!data.available;
    $('admin-2fa-config').textContent=data.available?'':'Барои фаъол кардан ADMIN_2FA_ENCRYPTION_KEY (калиди 64-аломатии hex)-ро дар муҳити сервер муайян кунед.';
  }catch(e){note(e.message,true);}
};
const handle=async(form,callback)=>{
  const button=form.querySelector('button[type=submit]');
  button.disabled=true;
  try{await callback();}
  catch(e){note(e.message,true);}
  finally{button.disabled=false;}
};
function start(){
  active=true;
  if(!bound){
    bound=true;
    $('admin-2fa-setup-form').addEventListener('submit',event=>{
      event.preventDefault();
      handle(event.currentTarget,async()=>{
        const form=event.currentTarget;
        const result=await call('/api/admin/2fa/setup',{password:form.elements.password.value});
        form.reset();
        $('admin-2fa-secret').textContent=result.secret;
        $('admin-2fa-uri').textContent=result.otpauthUrl;
        $('admin-2fa-confirm-form').classList.remove('hidden');
        note('Калидро ба Google Authenticator ё Microsoft Authenticator илова кунед. Дар 10 дақиқа рамзи 6-рақамаро тасдиқ кунед.');
      });
    });
    $('admin-2fa-confirm-form').addEventListener('submit',event=>{
      event.preventDefault();
      handle(event.currentTarget,async()=>{
        const code=event.currentTarget.elements.code.value;
        const result=await call('/api/admin/2fa/confirm',{code});
        const root=$('admin-2fa-recovery');
        root.replaceChildren();
        const title=document.createElement('p');
        title.textContent='Рамзҳои эҳтиётиро фақат ҳозир сабт кунед. Ҳар рамз як бор истифода мешавад.';
        root.append(title);
        const pre=document.createElement('pre');
        pre.className='whitespace-pre-wrap select-text p-3 rounded-xl border border-amber-500/30 bg-slate-950 text-amber-200';
        pre.textContent=result.recoveryCodes.join('\n');
        root.append(pre);
        $('admin-2fa-secret').textContent='';
        $('admin-2fa-uri').textContent='';
        $('admin-2fa-confirm-form').classList.add('hidden');
        event.currentTarget.reset();
        await refresh();
        note('2FA фаъол шуд. Ҳангоми воридшавии оянда рамзи иловагӣ талаб мешавад.');
      });
    });
    $('admin-2fa-disable-form').addEventListener('submit',event=>{
      event.preventDefault();
      handle(event.currentTarget,async()=>{
        const form=event.currentTarget;
        if(!window.confirm('Муҳофизати 2FA-ро ғайрифаъол мекунед?'))return;
        await call('/api/admin/2fa/disable',{
          password:form.elements.password.value,code:form.elements.code.value
        });
        form.reset();mask();await refresh();
        note('2FA ғайрифаъол карда шуд.');
      });
    });
  }
  refresh();
}
function stop(){
  active=false;mask();
  $('admin-2fa-setup-form')?.reset();
  $('admin-2fa-disable-form')?.reset();
  note('');
}
window.BurgerAdmin2FA={start,stop};
})();
