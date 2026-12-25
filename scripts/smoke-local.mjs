import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
const base='http://127.0.0.1:3313', debug='http://127.0.0.1:9335';
const wait=async(fn,label)=>{for(let i=0;i<100;i++){try{const v=await fn();if(v)return v}catch{}await sleep(200)}throw new Error(label)};
for(const url of [base,debug]) if(await fetch(url,{signal:AbortSignal.timeout(1000)}).then(()=>true,()=>false))throw new Error('Test port is occupied');
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--config','vite.local.config.js','--host','127.0.0.1','--port','3313','--strictPort'],{stdio:'inherit',windowsHide:true});
let chrome,ws;
try{
 await wait(async()=> (await fetch(base)).ok,'Vite preview did not start');
 const dir=mkdtempSync(join(tmpdir(),'nexcare3-'));
 chrome=spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-extensions','--disable-background-networking','--no-first-run','--disable-gpu','--remote-debugging-port=9335','--remote-debugging-address=127.0.0.1','--user-data-dir='+dir,base],{stdio:'ignore',windowsHide:true});
 const tab=await wait(async()=>(await (await fetch(debug+'/json/list')).json()).find(t=>t.type==='page'),'Chrome not ready');
 ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{const tm=setTimeout(()=>reject(new Error('Socket timeout')),5000);ws.addEventListener('open',()=>{clearTimeout(tm);resolve()},{once:true})});
 let id=0;const pending=new Map();
 ws.addEventListener('message',evt=>{const v=JSON.parse(evt.data);pending.get(v.id)?.(v)});
 const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;const tm=setTimeout(()=>{pending.delete(n);reject(new Error(method+' timed out'))},12000);pending.set(n,v=>{clearTimeout(tm);pending.delete(n);v.error?reject(new Error(v.error.message)):resolve(v.result)});ws.send(JSON.stringify({id:n,method,params}))});
 const run=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description);return r.result.value};
 const has=(str)=>wait(()=>run('document.body.innerText.includes('+JSON.stringify(str)+')'),'Missing '+str);
 const click=(text)=>run('Array.from(document.querySelectorAll("button")).find(x=>x.textContent.trim()==='+JSON.stringify(text)+').click()');
 const fill=(sel,value)=>run('((e,v)=>{if(!e)throw new Error("Missing field");const p=e instanceof HTMLSelectElement?HTMLSelectElement.prototype:e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,"value").set.call(e,v);e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));})(document.querySelector('+JSON.stringify(sel)+'),'+JSON.stringify(value)+')');
 async function layout(name,w,h){await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await sleep(150);assert(await run('document.documentElement.scrollWidth<=innerWidth'),'Horizontal viewport overflow: '+name)}
 const profiles=[
   ['reception','reception','nexcare','Admission queue'],
   ['head-nurse','head-nurse','nexcare','Bed placement'],
   ['nurse','nurse-a','nexcare-a','Current assignments'],
   ['doctor','doctor-a','nexcare-dr-a','Current treating assignments'],
   ['pharmacy','pharmacist-a','nexcare-rx-a','Dispensing queue'],
   ['patient','patient-a','nexcare-pt-a','Latest released updates'],
 ];
 const checkLogin=process.argv.includes('--local-logins');
 if(checkLogin) assert.equal((await (await fetch(base+'/__nexcare/ready')).json()).state,'ready');
 await has('A clearer path');
 await layout('welcome desktop',1440,900);
 await layout('welcome phone',390,844);
 await run('document.querySelector(".welcome-cta").click()');
 await has('Choose your portal');
 const hrefs=await run('Array.from(document.querySelectorAll(".portal-card"), a=>a.getAttribute("href"))');
 assert.deepEqual(hrefs.sort(),profiles.map(p=>'#/'+p[0]+'/login').sort());
 await layout('chooser phone',390,844);
 await run('document.querySelector(".theme-toggle").click()');
 assert.equal(await run('document.querySelector(".chooser").dataset.theme'),'dark');
 for(const [role,account,password,overview] of profiles){
   await run('document.querySelector(\'.portal-card[href="#/'+role+'/login"]\').click()');
   await wait(()=>run('!!document.querySelector(".signin #email")'),'Sign-in form for '+role);
   assert.equal(await run('document.querySelector(".signin").dataset.theme'),'dark');
   if(checkLogin){
     await fill('#email',account+'@nexcare.example');
     await fill('#password',password);
     await click('Sign in');
     await has(overview);
     await run('document.querySelector(".sidebar .back").click()');
   } else {
     await run('document.querySelector(".signin header a").click()');
   }
   await has('Choose your portal');
 }
 console.log('PASS welcome, chooser, six sign-in routes, responsive widths and theme persistence'+(checkLogin?', plus six local emulator logins':''));
} finally {
 ws?.close(); chrome?.kill(); vite.kill();
}
