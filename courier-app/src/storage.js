import {Capacitor} from '@capacitor/core';
import {SecureStorage} from '@aparajita/capacitor-secure-storage';
const KEY='burger.courier.session.v1';
export async function readSession(){
  if(Capacitor.isNativePlatform())return await SecureStorage.get(KEY);
  try{return JSON.parse(sessionStorage.getItem(KEY)||'null');}catch{return null;}
}
export async function writeSession(value){
  if(Capacitor.isNativePlatform())return SecureStorage.set(KEY,value);
  sessionStorage.setItem(KEY,JSON.stringify(value));
}
export async function deleteSession(){
  if(Capacitor.isNativePlatform())return SecureStorage.remove(KEY);
  sessionStorage.removeItem(KEY);
}
