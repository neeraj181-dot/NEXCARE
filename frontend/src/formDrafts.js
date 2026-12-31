import {useCallback,useLayoutEffect,useRef,useState} from 'react';

// Fictional academic prototype: tab-scoped drafts only. Never store passwords,
// activation tokens, authorization checkboxes or completed clinical actions.
const prefix='nexcare.draft.v1.';
const lifetime=2*60*60*1000;
export function draftKey(uid,...parts){return uid?prefix+encodeURIComponent(uid)+'.'+parts.map(p=>encodeURIComponent(String(p??''))).join('.'):'';}
export function readDraft(key,fallback){
  if(!key)return fallback;
  try {const raw=sessionStorage.getItem(key);if(!raw)return fallback;const record=JSON.parse(raw);
    if(!record||Date.now()-record.time>lifetime){sessionStorage.removeItem(key);return fallback;}
    return record.value??fallback;
  }catch{return fallback;}
}
export function writeDraft(key,value){
  if(!key)return;
  try{if(value===null||value===undefined)sessionStorage.removeItem(key);else sessionStorage.setItem(key,JSON.stringify({time:Date.now(),value}));}catch{}
}
export function clearDraft(key){writeDraft(key,null);}
export function clearUserDrafts(uid){
  if(!uid)return;try{const start=prefix+encodeURIComponent(uid)+'.';for(let i=sessionStorage.length-1;i>=0;i--){const k=sessionStorage.key(i);if(k?.startsWith(start))sessionStorage.removeItem(k);}}catch{}
}
export function useDraftState(key,initial){
  const fallback=useRef(initial).current, init=()=>typeof fallback==='function'?fallback():fallback;
  const [entry,setEntry]=useState(()=>({key,value:readDraft(key,init())}));
  const current=useRef(entry);
  useLayoutEffect(()=>{if(current.current.key!==key){const next={key,value:readDraft(key,init())};current.current=next;setEntry(next);}},[key]);
  const set=useCallback(value=>{
    const old=current.current.key===key?current.current.value:readDraft(key,init());
    const next={key,value:typeof value==='function'?value(old):value};current.current=next;writeDraft(key,next.value);setEntry(next);
  },[key]);
  return [entry.key===key?entry.value:readDraft(key,init()),set];
}
// For explicitly selected uncontrolled inputs. Form reset/clear only after confirmed save.
// Stable callback keeps restoration scoped to each mounted form, not each render.
export function useDraftForm(key,names){
  const fields=names.join('|');
  const wanted=fields.split('|');
  const collect=form=>{
    const counts={};return Array.from(form.elements).filter(el=>wanted.includes(el.name)&&['INPUT','TEXTAREA','SELECT'].includes(el.tagName)&&!['password','checkbox','radio','hidden','file','submit','button'].includes(el.type)).map(el=>{const i=counts[el.name]||0;counts[el.name]=i+1;return [el,el.name+':'+i]});
  };
  const ref=useCallback(form=>{
    if(!form||!key)return;
    const data=readDraft(key,{});
    for(const [el,id] of collect(form))if(typeof data[id]==='string'&&(el.tagName!=='SELECT'||Array.from(el.options).some(o=>o.value===data[id])))el.value=data[id];
  },[key,fields]);
  const onChangeCapture=event=>{
    const form=event.currentTarget;if(!key)return;
    const values={};for(const [el,id] of collect(form))values[id]=el.value;
    writeDraft(key,values);
  };
  return {props:{ref,onChangeCapture},clear:()=>clearDraft(key)};
}
