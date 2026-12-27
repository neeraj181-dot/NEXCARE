import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
const base='http://127.0.0.1:3313', debug='http://127.0.0.1:9335';
const wait=async(fn,label)=>{for(let i=0;i<100;i++){try{const v=await fn();if(v)return v}catch{}await sleep(200)}throw new Error(label)};
for(const url of [base,debug]) if(await fetch(url,{signal:AbortSignal.timeout(1000)}).then(()=>true,()=>false))throw new Error('Test port is occupied');
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--config','frontend/vite.local.config.js','--host','127.0.0.1','--port','3313','--strictPort'],{stdio:'inherit',windowsHide:true});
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
 const go=async(role,label)=>{await run('location.hash='+JSON.stringify('/'+role));await has(label+' workspace')};
 async function layout(name,w,h){await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await sleep(150);assert(await run('document.documentElement.scrollWidth<=innerWidth'),'Horizontal viewport overflow: '+name)}
 await has('Choose your portal');assert.equal(await run('document.querySelectorAll(".portal-card").length'),8);
 await layout('landing phone',390,844);await layout('landing desktop',1440,1000);
 const shot=await call('Page.captureScreenshot',{format:'png'});writeFileSync(join(dir,'landing.png'),Buffer.from(shot.data,'base64'));console.log('Landing screenshot: '+join(dir,'landing.png'));
 for(const [id,label] of [['reception','Reception'],['nurse','Nurse'],['doctor','Doctor'],['head-nurse','Head nurse'],['lab','Laboratory'],['pharmacy','Pharmacy'],['patient','Patient'],['admin','Administrator']]){await go(id,label);await layout(id+' phone',390,844);await layout(id+' desktop',1440,1000)}
 async function menu(name){
   await run('Array.from(document.querySelectorAll("nav a")).find(x=>x.textContent.trim()==='+JSON.stringify(name)+').click()');
   await wait(()=>run('document.querySelector("h1").textContent.trim()==='+JSON.stringify(name)),'Menu did not open '+name);
   assert.equal(await run('document.querySelectorAll(".panel").length'),1,'Menu should show only its own panel');
   assert.equal(await run('document.querySelector("nav a[aria-current=page]").textContent.trim()'),name);
 }
 for(const [id,label] of [['reception','Reception'],['nurse','Nurse'],['doctor','Doctor'],['head-nurse','Head nurse'],['lab','Laboratory'],['pharmacy','Pharmacy'],['patient','Patient'],['admin','Administrator']]){
   await go(id,label);
   const menus=await run('Array.from(document.querySelectorAll("nav a")).slice(1).map(x=>x.textContent.trim())');
   for(const name of menus){await menu(name)}
   console.log('Menu pages verified: '+id);
 }
 async function overview(counts) {
   await go('reception','Reception');
   assert.deepEqual(await run('Array.from(document.querySelectorAll(".stats strong"), el=>Number(el.textContent))'),counts);
   assert.equal(await run('document.querySelectorAll("form").length'),0);
 }
 async function register() {
   await fill('input[name=name]','Sample Patient 03');
   await fill('input[name=age]','50');
   await fill('input[name=phone]','555-0103');
   await click('Register patient');
 }
 async function search(id) {
   await fill('input[name=id]',id);
   await click('Search patient');
   await has('Patient found');
 }
 async function instruction(ward) {
   await fill('input[name=doctor]','Dr Sample');
   await fill('select[name=ward]',ward);
   await fill('textarea[name=instruction]','Sample inpatient admission order');
   await click('Record instruction');
   await has('Admission pending');
   await click('Continue to bed assignment');
   await has('Sample inpatient admission order');
 }
 async function admit(bed) {
   await fill('select[name=bed]',bed);
   await click('Confirm admission');
   await has('Patient admitted to '+bed);
 }
 await overview([0,4,1]);
 await layout('Reception phone',390,844);
 await menu('Patient registration');
 await register();
 await has('Registered P-1003');
 await layout('Admission instruction phone',390,844);
 await instruction('Ward A');
 await layout('Ready bed selection phone',390,844);
 assert.deepEqual(await run('Array.from(document.querySelectorAll("select[name=bed] option"),o=>o.value)'),['','A-102','A-103']);
 // Simulate a stale option for an occupied bed and one outside the requested ward.
 for (const id of ['A-101','B-101']) {
   await run('document.querySelector("select[name=bed]").add(new Option("Stale bed",'+JSON.stringify(id)+',true,true))');
   await click('Confirm admission');
   await has('Assignment unavailable');
   await overview([1,4,1]);
   await menu('Assign bed');
 }
 await overview([1,4,1]);
 await menu('Assign bed');
 await admit('A-102');
 await overview([0,3,2]);
 await menu('Patient registration');
 await register();
 await has('Possible duplicate');
 await has('Already admitted');
 await click('Find another patient');
 await search('p-1002');
 await instruction('Ward B');
 await admit('B-101');
 await overview([0,2,3]);
 await menu('Patient registration');
 await click('Create emergency ID');
 await has('Temporary ID P-1004');
 await instruction('ICU');
 await admit('ICU-01');
 await overview([0,1,4]);
 await menu('Patient registration');
 await click('Create emergency ID');
 await instruction('Ward B');
 await has('No ready beds');
 assert(await run('document.querySelector("form button").disabled'));
 await menu('Assigned beds');
 await run('Array.from(document.querySelectorAll("tbody tr")).find(row=>row.cells[0].textContent==="B-101").querySelector("button").click()');
 await has('Awaiting readiness');
 await overview([1,1,3]);
 await menu('Assign bed');
 await has('No ready beds');
 await menu('Assigned beds');
 await click('Confirm ready');
 await overview([1,2,3]);
 await menu('Assign bed');
 await admit('B-101');
 await overview([0,1,4]);
 await menu('Assigned beds');
 await has('Sample Patient 03');
 await run('document.querySelector("details summary").click()');
 await has('Dr Sample');
 await has('Sample inpatient admission order');
 await layout('Assigned beds phone',390,844);
 await layout('Reception desktop',1440,1000);
 await go('nurse','Nurse');await has('Sample Patient 03');await has('Possible fall');await click('Acknowledge');await has('ward check not recorded');
 await go('lab','Laboratory');await fill('select[name=patient]','P-1001');await fill('input[name=test]','Sample panel');await fill('input[name=result]','Sample result');await click('Save pending result');await has('Pending');await click('Reviewer view');await click('Verify & release');await has('Released');
 await go('doctor','Doctor');await has('Sample result');await fill('select[name=patient]','P-1001');await fill('input[name=medicine]','Sample medication');await fill('input[name=instructions]','Fictional instructions');await click('Add sample prescription');
 await go('pharmacy','Pharmacy');await has('Fictional instructions');await click('Dispense 1 test unit');await has('Dispensed');
 await go('patient','Patient');await has('Sample result');await has('Fictional instructions');
 console.log('All eight portal layouts and frontend-only sample handoff actions passed.');
}finally{if(ws)ws.close();if(chrome)chrome.kill();vite.kill()}
