import React,{useEffect,useState} from "react";
import {Capacitor,registerPlugin} from "@capacitor/core";
import {api} from "../api.js";
import {t} from "../../../mobile-shared/i18n.js";
import {Alert,Button,Field} from "./UI.jsx";

const prefix="/api/mobile/auth/telegram";
export function useTelegramConfig(){
 const [config,setConfig]=useState(null);
 useEffect(()=>{let alive=true;api(prefix+"/config",{retryRead:false,timeoutMs:8000}).then(v=>{if(alive)setConfig(v)}).catch(()=>{});return()=>{alive=false}},[]);
 return config;
}
const safeUrl=value=>typeof value==="string"&&/^https:\/\/t\.me\/KoryobVerifyBot\?start=[A-Za-z0-9_-]{43}$/.test(value);
const plugin=registerPlugin("TfsTelegramLink");
const openBot=async url=>{
 if(!safeUrl(url))throw Error("INVALID_URL");
 if(Capacitor.isNativePlatform())await plugin.open({url});
 else window.open(url,"_blank","noopener,noreferrer");
};
export function TelegramOtpPanel({token,cancel}){
 const linking=!!token;
 const [phone,setPhone]=useState("+992");
 const [challenge,setChallenge]=useState(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [done,setDone]=useState(false);
 const headers=token?{Authorization:"Bearer "+token}:{};
 const route=linking?"link":"recovery";
 async function start(event){
  event.preventDefault();if(busy)return;
  const form=event.currentTarget,fields=new FormData(form);
  setBusy(true);setError("");
  try{
   const result=await api(prefix+"/"+route+"/start",{method:"POST",headers,data:linking?{password:String(fields.get("password")||"")}:{phone:phone.trim().replace(/[\s()-]/g,"")}});
   if(!safeUrl(result.telegramUrl)||typeof result.challengeSecret!=="string"||typeof result.challengeId!=="string")throw Error();
   form.reset();setChallenge(result);
   try{await openBot(result.telegramUrl)}catch{setError(t("Telegram-ро дастӣ кушоед."))}
  }catch{setError(t("Дархости рамз иҷро нашуд. Баъдтар кӯшиш кунед."))}
  finally{setBusy(false)}
 }
 async function confirm(event){
  event.preventDefault();if(busy||!challenge)return;
  const form=event.currentTarget,fields=new FormData(form),password=String(fields.get("password")||""),code=String(fields.get("code")||"");
  if(!/^\d{6}$/.test(code)||!password||(!linking&&(password.length<12||password!==fields.get("confirm")))){setError(t("Рамз ва паролро дуруст ворид кунед."));return}
  setBusy(true);setError("");
  try{
   const result=await api(prefix+"/"+route+"/"+(linking?"verify":"confirm"),{method:"POST",headers,data:{challengeId:challenge.challengeId,challengeSecret:challenge.challengeSecret,code,password,...(!linking?{phone:phone.trim().replace(/[\s()-]/g,"")}:{})}});
   if(linking?result.linked!==true:result.success!==true)throw Error();
   form.reset();setChallenge(null);setDone(true);
  }catch{form.reset();setError(t("Тасдиқ иҷро нашуд. Рамзро санҷед ё аз нав оғоз кунед."))}
  finally{setBusy(false)}
 }
 return <section className="section auth-panel">
   <h2>{t(linking?"Пайваст кардани Telegram":"Паролро фаромӯш кардед?")}</h2>
   {done?<p role="status">{t(linking?"Telegram пайваст шуд.":"Парол иваз шуд. Аз нав ворид шавед.")}</p>:!challenge?<form onSubmit={start}>
     <p className="hint">{t(linking?"Рақами аккаунти худро дар Telegram тасдиқ кунед.":"Танҳо аккаунти қаблан ба Telegram пайвастшуда барқарор мешавад.")}</p>
     {linking?<Field label={t("Пароли ҷорӣ")} name="password" type="password" autoComplete="current-password" maxLength={128} required/>:<Field label={t("Рақами телефон")} type="tel" value={phone} onChange={e=>setPhone(e.target.value)} maxLength={25} autoComplete="tel" required/>}
     <Button type="submit" wide disabled={busy}>{t("Гирифтани рамз дар Telegram")}</Button>
   </form>:<>
     <Button secondary wide disabled={busy} onClick={()=>openBot(challenge.telegramUrl).catch(()=>setError(t("Telegram-ро дастӣ кушоед.")))}>{t("Кушодани Telegram")}</Button>
     {!Capacitor.isNativePlatform()&&safeUrl(challenge.telegramUrl)&&<a href={challenge.telegramUrl} target="_blank" rel="noopener noreferrer">{t("Кушодани Telegram")}</a>}
     <form onSubmit={confirm}>
       <Field label={t("Рамзи 6-рақама")} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required/>
       <p className="hint">{t("Рамз 5 дақиқа эътибор дорад. Онро ба касе надиҳед.")}</p>
       <Field label={t(linking?"Пароли ҷорӣ":"Пароли нав")} name="password" type="password" autoComplete={linking?"current-password":"new-password"} minLength={linking?1:12} maxLength={128} required/>
       {!linking&&<Field label={t("Паролро такрор кунед")} name="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/>}
       <Button type="submit" wide disabled={busy}>{t(linking?"Тасдиқ кардан":"Иваз кардани парол")}</Button>
     </form>
     <Button secondary wide disabled={busy} onClick={()=>{setChallenge(null);setError("")}}>{t("Аз нав оғоз кардан")}</Button>
   </>}
   <Alert>{error}</Alert>
   <Button secondary wide disabled={busy} onClick={cancel}>{t("Баргашт")}</Button>
 </section>;
}
