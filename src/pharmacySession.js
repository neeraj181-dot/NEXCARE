import {cloudMode} from './firebase-local.js';
// Only fictional local data is retained within the same signed-in browser tab.
// Cloud patient data and clinical drafts are never written here.
const prefix='nexcare.pharmacy.session.';
export function readPharmacySession(uid,key,fallback){
  if(cloudMode||!uid)return fallback;
  try{const value=sessionStorage.getItem(prefix+uid+'.'+key);return value===null?fallback:JSON.parse(value);}catch{return fallback;}
}
export function writePharmacySession(uid,key,value){
  if(cloudMode||!uid)return;
  try{if(value===null)sessionStorage.removeItem(prefix+uid+'.'+key);else sessionStorage.setItem(prefix+uid+'.'+key,JSON.stringify(value));}catch{}
}
export function clearPharmacySession(uid){
  if(cloudMode||!uid)return;try{const keys=[];for(let i=0;i<sessionStorage.length;i++){const key=sessionStorage.key(i);if(key?.startsWith(prefix+uid+'.'))keys.push(key);}keys.forEach(key=>sessionStorage.removeItem(key));}catch{}
}
