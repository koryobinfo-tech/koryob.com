/* BURGER admin background controls — no direct links or customer-visible background. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const endpoint='/api/admin/background';
  const validTypes=new Set(['image/jpeg','image/png','image/webp','video/mp4','video/webm']);
  let enabled=false,currentKind=null,previewObject=null,busy=false,active=false,requestNumber=0;
  const message=(text,good=false)=>{
    const node=$('admin-background-message');
    if(node){node.textContent=text;node.style.color=good?'#b2ecc5':'#f7cfb9';}
  };
  const applyOverlay=value=>{
    const ratio=Math.max(0,Math.min(.85,Number(value)/100));
    document.documentElement.style.setProperty('--admin-overlay',ratio.toFixed(2));
    if($('admin-bg-overlay-text'))$('admin-bg-overlay-text').textContent=Math.round(ratio*100)+'%';
  };
  const applyBlur=value=>{
    const amount=Math.max(0,Math.min(24,Number(value)||0));
    document.documentElement.style.setProperty('--admin-blur',amount+'px');
    document.documentElement.style.setProperty('--admin-bg-scale',amount>0?'1.045':'1');
    if($('admin-bg-blur-text'))$('admin-bg-blur-text').textContent=amount===0?'0 px — тоза':amount+' px';
  };
  const applyFit=value=>{
    const fit=value==='contain'?'contain':'cover';
    document.documentElement.style.setProperty('--admin-fit',fit);
  };
  function element(kind,url,preview=false){
    if(!url)return null;
    const node=document.createElement(kind==='video'?'video':'img');
    if(kind==='video'){
      node.muted=true;
      node.loop=true;
      node.autoplay=true;
      node.playsInline=true;
      node.preload=preview?'metadata':'auto';
      node.disablePictureInPicture=true;
      node.setAttribute('aria-hidden','true');
    } else {
      node.alt='';
      node.setAttribute('aria-hidden','true');
      node.decoding='async';
    }
    node.src=url;
    if(kind==='video'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      node.play().catch(()=>{});
    return node;
  }
  function renderBackdrop(kind,url){
    const slot=$('admin-background-content');
    if(!slot)return;
    slot.replaceChildren();
    if(kind&&url){
      const media=element(kind,url);
      if(media)slot.append(media);
    }
  }
  function showPreview(kind,url){
    const slot=$('admin-background-preview');
    if(!slot)return;
    slot.replaceChildren();
    const media=element(kind,url,true);
    if(media)slot.append(media);
    else{
      const empty=document.createElement('div');
      empty.className='admin-bg-placeholder';
      empty.textContent='Ҳоло фон интихоб нашудааст. Акс ё видео бор кунед.';
      slot.append(empty);
    }
  }
  function revokePreview(){
    if(previewObject){URL.revokeObjectURL(previewObject);previewObject=null;}
  }
  async function json(response){
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.message||
      (response.status===401?'Барои идома аз нав ворид шавед.':'Хатои сервер ('+response.status+')'));
    return data;
  }
  async function refresh(){
    if(!active)return;
    const sequence=++requestNumber;
    try{
      const data=await json(await fetch(endpoint,{cache:'no-store',credentials:'same-origin'}));
      if(!active||sequence!==requestNumber)return;
      enabled=!!data.enabled;
      currentKind=data.kind;
      if($('admin-bg-overlay'))$('admin-bg-overlay').value=Math.round((data.overlay??0)*100);
      if($('admin-bg-blur'))$('admin-bg-blur').value=Math.round(data.blurPx??0);
      if($('admin-bg-fit'))$('admin-bg-fit').value=data.fitMode==='contain'?'contain':'cover';
      applyOverlay($('admin-bg-overlay')?.value??0);
      applyBlur($('admin-bg-blur')?.value??0);
      applyFit($('admin-bg-fit')?.value??'cover');
      const url=typeof data.url==='string'&&data.url.startsWith('/api/admin/background/media?v=')
        ?data.url:null;
      renderBackdrop(currentKind,url);
      revokePreview();
      showPreview(currentKind,url);
      if($('admin-bg-current'))$('admin-bg-current').textContent=enabled?
        'Фони сабтшуда: '+(currentKind==='video'?'Видео':'Акс'):'Ҳоло фони шахсӣ интихоб нашудааст.';
      message(enabled?'Фон дар базаи PostgreSQL нигоҳ дошта шудааст.':'Фони пешфарзи градиентӣ фаъол аст.',true);
    }catch(e){
      if(!active||sequence!==requestNumber)return;
      message('Фон бор карда нашуд: '+e.message);
    }
  }
  function chooseFile(){
    revokePreview();
    const file=$('admin-bg-input')?.files[0];
    if(!file){showPreview(currentKind,null);return;}
    const limit=file.type.startsWith('video/')?18*1024*1024:8*1024*1024;
    if(!validTypes.has(file.type)||file.size>limit||!file.size){
      $('admin-bg-input').value='';
      message('Формат ё ҳаҷм дуруст нест: акс то 8 МБ, видео то 18 МБ.');
      return;
    }
    previewObject=URL.createObjectURL(file);
    showPreview(file.type.startsWith('video/')?'video':'image',previewObject);
    if($('admin-bg-current'))$('admin-bg-current').textContent='Интихоб шуд: '+file.name;
    message('Пешнамоиш омода аст. Барои сабт «Фонро гузоштан»-ро пахш кунед.',true);
  }
  async function saveFile(event){
    event.preventDefault();
    if(busy)return;
    const file=$('admin-bg-input')?.files[0];
    if(!file){message('Аввал акс ё видеоро интихоб кунед.');return;}
    if(!validTypes.has(file.type)||
      file.size>(file.type.startsWith('video/')?18*1024*1024:8*1024*1024)){
      message('Файл калон ё формати нодуруст аст.');return;
    }
    const data=new FormData();
    data.append('background',file);
    data.append('overlay',String(Number($('admin-bg-overlay').value)/100));
    data.append('blurPx',String(Number($('admin-bg-blur').value)));
    data.append('fitMode',$('admin-bg-fit').value);
    busy=true;
    if($('admin-bg-submit'))$('admin-bg-submit').disabled=true;
    message('Фон ба база сабт мешавад…');
    try{
      await json(await fetch(endpoint,{method:'POST',credentials:'same-origin',body:data}));
      if($('admin-bg-input'))$('admin-bg-input').value='';
      await refresh();
      message('Фони нав бомуваффақият сабт шуд. Баъди Render Restart ҳам мемонад.',true);
    }catch(e){message('Сабт нашуд: '+e.message);}
    finally{busy=false;if($('admin-bg-submit'))$('admin-bg-submit').disabled=false;}
  }
  async function saveVisualSettings(){
    if(busy)return;
    busy=true;
    message('Танзимоти намоиш сабт мешаванд…');
    try{
      await json(await fetch(endpoint,{method:'PATCH',
        credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          overlay:Number($('admin-bg-overlay').value)/100,
          blurPx:Number($('admin-bg-blur').value),
          fitMode:$('admin-bg-fit').value
        })}));
      message('Тирагӣ, хирагӣ ва андозаи фон дар PostgreSQL сабт шуданд.',true);
    }catch(e){message(e.message);}
    finally{busy=false;}
  }
  async function removeBackground(){
    if(busy||!enabled)return;
    if(!confirm('Фони шахсиро пок кунем? Панел ба фони пешфарз бармегардад.'))return;
    busy=true;message('Фон нест мешавад…');
    try{
      await json(await fetch(endpoint,{method:'DELETE',credentials:'same-origin'}));
      if($('admin-bg-input'))$('admin-bg-input').value='';
      await refresh();
      message('Фони шахсӣ пок шуд. Фони пешфарз барқарор шуд.',true);
    }catch(e){message(e.message);}
    finally{busy=false;}
  }
  function start(){
    active=true;
    if(!start.bound){
      start.bound=true;
      $('admin-bg-input')?.addEventListener('change',chooseFile);
      $('admin-background-form')?.addEventListener('submit',saveFile);
      $('admin-bg-overlay')?.addEventListener('input',event=>applyOverlay(event.target.value));
      $('admin-bg-blur')?.addEventListener('input',event=>applyBlur(event.target.value));
      $('admin-bg-fit')?.addEventListener('change',event=>applyFit(event.target.value));
      $('admin-bg-opacity-save')?.addEventListener('click',saveVisualSettings);
      $('admin-bg-clear')?.addEventListener('click',removeBackground);
      document.addEventListener('visibilitychange',()=>{
        const media=$('admin-background-content')?.querySelector('video');
        if(!media)return;
        if(document.hidden)media.pause();
        else if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
          media.play().catch(()=>{});
      });
    }
    refresh();
  }
  function stop(){
    active=false;requestNumber++;
    renderBackdrop(null,null);
    revokePreview();showPreview(null,null);
    document.documentElement.style.setProperty('--admin-overlay','0');
    document.documentElement.style.setProperty('--admin-blur','0px');
    document.documentElement.style.setProperty('--admin-bg-scale','1');
    document.documentElement.style.setProperty('--admin-fit','cover');
    enabled=false;currentKind=null;
  }
  window.BurgerAdminBackground={start,stop,refresh};
})();
