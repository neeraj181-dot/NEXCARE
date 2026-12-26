import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
const patientTest=process.env.NEXCARE_TEST==='patient';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
const base='http://127.0.0.1:3313', debug='http://127.0.0.1:9335';
const wait=async(fn,label)=>{for(let i=0;i<100;i++){try{const v=await fn();if(v)return v}catch{}await sleep(200)}throw new Error(label)};
for(const url of [base,debug]) if(await fetch(url,{signal:AbortSignal.timeout(1000)}).then(()=>true,()=>false))throw new Error('Test port is occupied');
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','3313','--strictPort',...(patientTest?['--outDir','.firebase-local/test-build']:[])],{stdio:'inherit',windowsHide:true});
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
 const project = patientTest?'demo-nexcare3-test':'demo-nexcare3';
 const root = 'projects/'+project+'/databases/(default)/documents';
 const endpoint = 'http://127.0.0.1:'+(patientTest?18080:8080)+'/v1/'+root;
 async function token(role) {
   const response = await fetch('http://127.0.0.1:'+(patientTest?19099:9099)+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local-only',{
     method:'POST', headers:{'Content-Type':'application/json'},
     body:JSON.stringify({email:role+'@nexcare.example',password:role.startsWith('patient-')?'nexcare-pt-'+role.at(-1):role.startsWith('pharmacist-')?'nexcare-rx-'+role.at(-1):role.startsWith('doctor-')?'nexcare-dr-'+role.at(-1):role.startsWith('nurse-')?'nexcare-'+role.at(-1):'nexcare',returnSecureToken:true})
   });
   assert(response.ok);
   return response.json();
 }
 const reception = (await token('reception')).idToken;
 const supervisor = await token('head-nurse');
 const head = supervisor.idToken;
 const nurses = {};
 const doctors = await Promise.all(['a','b','c'].map(letter=>token('doctor-'+letter)));
 const [pharm,other]=await Promise.all(['pharmacist-a','pharmacist-b'].map(token));
 const [pa,pb]=patientTest?await Promise.all(['patient-a','patient-b'].map(token)):[];
 async function openPatient(letter,patient){
   await has('Choose your portal');
   await run('document.querySelector(\'.portal-card[href="#/patient/login"]\').click()');
   await has('assigned patient demo account');
   await fill('#email','patient-'+letter+'@nexcare.example');
   await fill('#password','nexcare-pt-'+letter);
   await click('Sign in');
   await has(patient);
 }
 async function read(path, account, expected=200) {
   const response = await fetch(endpoint+'/'+path,{headers:account?{Authorization:'Bearer '+account}:{}});
   assert.equal(response.status,expected,path);
   return (await response.json()).fields;
 }
 function patch(path,changes) {
   const fields = Object.fromEntries(Object.entries(changes).map(([k,v])=>[k,{stringValue:v}]));
   return {update:{name:root+'/'+path,fields},updateMask:{fieldPaths:Object.keys(fields)}};
 }
 async function reject(account,...writes) {
   const response = await fetch(endpoint+':commit',{method:'POST',
     headers:{Authorization:'Bearer '+account,'Content-Type':'application/json'},body:JSON.stringify({writes})});
   assert.equal(response.status,403,'Expected forbidden: '+writes.map(w=>w.update.name));
 }
 await read('wardBeds/A-103',null,403);
 await read('receptionData/demo',head,403);
 await reject(head,patch('receptionData/demo',{role:'head-nurse'}));
 for(const letter of 'ABCDEFGHIJ'){
   const n=nurses[letter]=await token('nurse-'+letter.toLowerCase());
   const profile=await read('nurseRoster/'+n.localId,n.idToken);
   assert.equal(profile.name.stringValue,'Nurse '+letter);
   assert.equal(profile.ward.stringValue,'ABDG'.includes(letter)?'Ward A':'CEH'.includes(letter)?'Ward B':'ICU');
 }
 assert.equal(new Set(Object.values(nurses).map(n=>n.localId)).size,10);
 for(const path of ['nurseAssignments','nurseRoster','receptionData/demo','placements','wardBeds','nurseRoster/'+nurses.A.localId]){
   await read(path,nurses.B.idToken,403);
 }
 await read('nurseRoster/'+nurses.B.localId,reception,403);
 await reject(nurses.B.idToken,patch('nurseRoster/'+nurses.B.localId,{ward:'ICU'}));
 console.log('PASS: 10 separate logins, roster and restricted collections');
 async function chooseStay(stayId){
   await wait(()=>run('Array.from(document.querySelectorAll("select[name=admission] option")).some(o=>o.value==='+JSON.stringify(stayId)+')'),'active admission');
   await fill('select[name=admission]',stayId);
 }
 async function vitals(patient,n){
   const stayId=(await read('placements/'+patient,head)).id.stringValue;
   const path='clinical/'+patient+'/admissions/'+stayId+'/observations';
   await menu('Nursing records');
   await chooseStay(stayId);
   await has('New observation');
   const values={temperatureC:'39.7',pulseBpm:'132',breathsPerMin:'28',systolic:'95',diastolic:'63',spo2:'101'};
   for(const [k,v] of Object.entries(values)) await fill('input[name='+k+']',v);
   assert(await run('document.querySelector("input[name=spo2]").validity.rangeOverflow'));
   await fill('input[name=spo2]','88');
   await fill('input[name=diastolic]','123');
   await click('Save vital signs');
   await has('Check the systolic');
   await fill('input[name=diastolic]','63');
   await fill('textarea[name=notes]','Fictional observation test');
   await click('Save vital signs');
   await has('Vital signs saved.');
   for(const [k,v] of Object.entries({...values,spo2:'96',pulseBpm:'89'})) await fill('input[name='+k+']',v);
   await click('Save vital signs');
   await has('Vital signs saved.');
   await reload('Nursing records');
   await chooseStay(stayId);
   await has('Fictional observation test');
   await has('95/63');
   assert.deepEqual(await run('Array.from(document.querySelectorAll("#nursing-records tbody tr"),r=>r.cells[3].innerText)'),['89','132']);
   const result=await fetch(endpoint+'/'+path,{headers:{Authorization:'Bearer '+n.idToken}});
   const [obs]=(await result.json()).documents;
   const f=obs.fields;
   assert.equal(f.authorUid.stringValue,n.localId);
   assert.equal(f.stayId.stringValue,stayId);
   assert.equal(f.patient.stringValue,patient);
   assert(f.recordedAt.timestampValue);
   const record=obs.name.slice(root.length+1);
   for(const actor of [null,head,reception,nurses.A.idToken,nurses.C.idToken]) await read(record,actor,403);
   await reject(n.idToken,patch(record,{notes:'overwrite'}));
   const {recordedAt,...fields}=f;
   const create=(changes={})=>({update:{name:root+'/'+path+'/denied',fields:{...fields,...changes}},
     updateTransforms:[{fieldPath:'recordedAt',setToServerValue:'REQUEST_TIME'}]});
   await reject(nurses.A.idToken,create({authorUid:{stringValue:nurses.A.localId},authorName:{stringValue:'Nurse A'}}));
   for(const bad of [{spo2:{integerValue:'101'}},{authorUid:{stringValue:nurses.A.localId}},
     {stayId:{stringValue:'wrong'}},{notes:{stringValue:'x'.repeat(501)}},{extra:{stringValue:'x'}}])
     await reject(n.idToken,create(bad));
   console.log('PASS: vitals, refresh, identity, bounds, immutable and private stay history');
 }
 async function doctorFlow(patient,stayId){
   const [a,b,c]=doctors;
   const path='clinical/'+patient+'/admissions/'+stayId+'/';
   const assignment='doctorAssignments/'+patient;
   const selector='select[aria-label="Treating doctor for '+patient+'"]';
   const form='document.querySelector('+JSON.stringify(selector)+').closest("form")';
   async function assign(actor){
     await login('head-nurse');
     await menu('Ward staffing');
     await has(patient);
     await fill(selector,actor.localId);
     await wait(()=>run(form+'.querySelector("input[name=confirmed]")!==null'),'doctor confirmation');
     assert(await run('!'+form+'.checkValidity()'));
     await run(form+'.querySelector("input").click()');
     await run(form+'.querySelector("button").click()');
     await wait(async()=> (await read('placements/'+patient,head)).doctorUid?.stringValue===actor.localId,'doctor saved');
     await logout();
   }
   async function open(actor){
     await run('document.querySelector(\'.portal-card[href="#/doctor/login"]\').click()');
     await has('assigned doctor demo account');
     await fill('#email',actor.email);
     await fill('#password','nexcare-dr-'+actor.email[7]);
     await click('Sign in');
     await has(actor.email);
     await menu('Clinical records');
     await chooseStay(stayId);
     await has('Fictional observation test');
   }
   await assign(a);
   await read(assignment,a.idToken);
   for(const actor of [b.idToken,c.idToken,reception,nurses.B.idToken,null]) {
     await read(assignment,actor,403);
     await read(path+'observations',actor,actor===nurses.B.idToken?200:403);
   }
   for(const collection of ['doctorAssignments','placements','receptionData/demo','nurseAssignments','doctorRoster'])
     await read(collection,a.idToken,403);
   await reject(reception,patch('placements/'+patient,{doctorUid:b.localId}));
   await reject(a.idToken,patch(assignment,{doctorUid:b.localId}));
   await reject(a.idToken,patch('staff/'+a.localId,{role:'head-nurse'}));
   await open(a);
   assert.deepEqual(await run('Array.from(document.querySelectorAll("#clinical-records tbody tr"),r=>r.cells[3].innerText)'),['89','132']);
   if(patientTest){
     await click('Release readings');
     await has('Released');
     await read(path+'observations',pb.idToken,403);
     await read(path+'releasedObservations',pa.idToken,403);
     await read('patientAdmissions/P-1002',pa.idToken,403);
     await read('patientAdmissions/P-1001',pb.idToken,403);
     await read('patientRoster/'+pb.localId,pa.idToken,403);
     await reject(pb.idToken,patch('patientRoster/'+pb.localId,{patient:'P-1001'}));
   }
   await fill('textarea[name=note]','Fictional chart review');
   await click('Save note');
   await has('Note saved.');
   await menu('Prescriptions');
   await chooseStay(stayId);
   await fill('select[name=medicine]','Demo item');
   await fill('textarea[name=instructions]','Test only');
   await click('Save draft');
   await has('Prescription draft saved.');
   await reload('Prescriptions');
   await chooseStay(stayId);
   await has('Sign and issue');
   const drafts=await (await fetch(endpoint+'/'+path+'prescriptions',{headers:{Authorization:'Bearer '+a.idToken}})).json();
   const draft=drafts.documents[0].name.slice(root.length+1);
   const id=draft.split('/').at(-1);
   const order='pharmacyOrders/'+id;
   const stock='inventory/DEMO-01';
   const count=async()=>Number((await read(stock,pharm.idToken)).quantity.integerValue);
   const before=await count();
   await read(order,pharm.idToken,404);
   if(patientTest){
     await read(draft,pb.idToken,403);
     await read(path+'notes',pb.idToken,403);
     await read(path+'prescriptions',pb.idToken,403);
     await logout();
     await openPatient('b',patient);
     await has('Doctor A');
     await has('No prescriptions issued');
     await has('95/63');
     assert.equal(await run('document.querySelectorAll(".workspace table").length'),0);
     await run('document.querySelector(\'#latest-released-updates a[href="#/patient/my-observations"]\').click()');
     await wait(()=>run('document.querySelectorAll("#my-observations tbody tr").length===1'),'one released observation on detail page');
     assert.equal(await run('document.body.innerText.includes("Fictional chart review") || document.body.innerText.includes("Fictional observation test")'),false);
     await logout();
     await open(a);
     await menu('Prescriptions');
     await chooseStay(stayId);
     await has('Sign and issue');
     await fill('input[name=scheduledTime]','2000-01-01T10:00');
     await fill('input[name=quantity]','2');
     await click('Sign and issue');
     await has('Use distinct future');
     await fill('input[name=scheduledTime]','2030-01-01T10:30');
   }
   for(const privatePath of [draft,path+'notes',path+'observations','placements','receptionData/demo','doctorAssignments','pharmacyRoster'])
     await read(privatePath,pharm.idToken,403);
   await reject(pharm.idToken,patch(draft,{status:'Issued'}));
   await reject(a.idToken,patch(draft,{status:'Issued'}));
   await fill('input[name=quantity]','0');
   assert(await run('!document.querySelector("input[name=quantity]").checkValidity()'));
   await fill('input[name=quantity]','2');
   await click('Sign and issue');
   await has('Issued · 2 units');
   const issued=await read(order,pharm.idToken);
   assert.equal(issued.issuedBy.stringValue,a.localId);
   assert.deepEqual(Object.keys(issued).sort(),['patient','id','stayId','issuer','issuedBy','issuedAt','status','medicine','instructions','quantity','batch'].sort());
   for(const actor of [null,reception,head,a.idToken,nurses.B.idToken]){
     await read(order,actor,403);
     await read(stock,actor,403);
   }
   await reject(pharm.idToken,patch(order,{instructions:'edited'}));
   await reject(pharm.idToken,patch(order,{status:'Dispensed'}));
   const debit=patch(stock,{lastOrder:id});
   debit.update.fields.quantity={integerValue:String(before-2)};
   debit.updateMask.fieldPaths.push('quantity');
   await reject(pharm.idToken,debit);
   const isolated=process.argv.includes('--isolated-stock-test');
   let emptyId;
   if(isolated){
     await fill('select[name=medicine]','Test item X');
     await fill('textarea[name=instructions]','Fictional zero-stock test');
     await click('Save draft');
     await has('Sign and issue');
     await fill('input[name=quantity]','1');
     await click('Sign and issue');
     await has('Issued · 1 units');
     const list=await (await fetch(endpoint+'/'+path+'prescriptions',{headers:{Authorization:'Bearer '+a.idToken}})).json();
     emptyId=list.documents.find(d=>d.fields.batch.stringValue==='TEST-X').name.split('/').at(-1);
   }
   await logout();
   await run('document.querySelector(\'.portal-card[href="#/pharmacy/login"]\').click()');
   await has('assigned pharmacy demo account');
   await fill('#email',pharm.email);
   await fill('#password','nexcare-rx-a');
   await click('Sign in');
   await has('Pharmacist A');
   await menu('Prescription queue');
   await has('Test only');
   if(isolated) await has('Insufficient stock');
   const row='Array.from(document.querySelectorAll("#prescription-queue tr")).find(r=>r.cells[0].innerText==='+JSON.stringify(patient)+' && r.querySelector("button"))';
   assert(await run(row+'.innerText.includes("Demo item")'));
   await run(row+'.querySelector("input").click()');
   await run(row+'.querySelector("button").click()');
   await wait(async()=> (await read(order,pharm.idToken)).status.stringValue==='Dispensed','pharmacy transaction');
   await reload('Dispensing history');
   assert.equal(await run('!!('+row+')'),false);
   const filled=await read(order,other.idToken);
   assert.equal(filled.dispensedBy.stringValue,pharm.localId);
   assert(filled.dispensedAt.timestampValue);
   const replay=target=>{
     const write=patch(target,{status:'Dispensed',dispensedBy:other.localId,pharmacist:'Pharmacist B'});
     write.updateTransforms=[{fieldPath:'dispensedAt',setToServerValue:'REQUEST_TIME'}];
     return write;
   };
   debit.update.fields.quantity.integerValue=String(before-4);
   await reject(other.idToken,replay(order),replay(draft),debit);
   if(isolated){
     const badDebit=patch('inventory/TEST-X',{lastOrder:emptyId});
     badDebit.update.fields.quantity={integerValue:'-1'};
     badDebit.updateMask.fieldPaths.push('quantity');
     await reject(other.idToken,replay('pharmacyOrders/'+emptyId),replay(path+'prescriptions/'+emptyId),badDebit);
     assert.equal((await read('inventory/TEST-X',pharm.idToken)).quantity.integerValue,'0');
     await import('./seed-firebase.mjs');
     console.log('PASS: zero stock disabled, negative debit denied, seed rerun');
   }
   assert.equal(await count(),before-2);
   await menu('Inventory');
   await reload('DEMO-01');
   assert.equal(await run('Array.from(document.querySelectorAll("#inventory tr")).find(r=>r.cells[1].innerText==="DEMO-01").cells[2].innerText'),String(before-2));
   await logout();
   await open(a);
   await menu('Prescriptions');
   await chooseStay(stayId);
   await has('Dispensed · 2 units');
   await has('Pharmacist A');
   console.log('PASS: private draft, issue, pharmacy scope, inventory debit, replay denied, refresh and doctor status');
   await logout();
   if(patientTest){
     await read(draft,pa.idToken,403);
     await read(draft,pb.idToken);
     await reject(pb.idToken,patch(draft,{status:'Draft'}));
     await openPatient('a','P-1001');
     await has('A-101');
     await has('No prescriptions issued');
     assert(!await run('document.body.innerText.includes("P-1002")'));
     await logout();
     await openPatient('b',patient);
     await has('Dispensed');
     await run('document.querySelector(\'#upcoming-medicine-reminders a[href="#/patient/medicine-reminders"]\').click()');
     await reload('Next scheduled');
     await has('No schedule recorded');
     await menu('My prescriptions');
     await has('Download PDF');
     const downloads=mkdtempSync(join(tmpdir(),'nexcare-pdf-'));
     await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
     await run('Array.from(document.querySelectorAll("#my-prescriptions tbody tr")).find(r=>r.innerText.includes("Demo item")).querySelector("button").click()');
     const file='NexCare-'+id+'.pdf';
     await wait(()=>readdirSync(downloads).includes(file),'own PDF');
     const bytes=readFileSync(join(downloads,file));
     assert(bytes.length>5000 && bytes.subarray(0,5).toString()==='%PDF-');
     console.log('PASS patient download',join(downloads,file));
     await logout();
   }
   await assign(b);
   if(patientTest){
     await openPatient('b',patient);
     await menu('My admission');
     await has('Doctor B');
     await logout();
     const backup=join(mkdtempSync(join(tmpdir(),'nexcare-stay-')),'snapshot');
     const exported=await fetch('http://127.0.0.1:14400/_admin/export',{method:'POST',
       headers:{'Content-Type':'application/json'},body:JSON.stringify({path:backup})});
     assert(exported.ok);
     console.log('Isolated restart fixture',backup);
     console.log('PASS: patient ownership, private drafts, released readings, reminders, doctor reassignment');
   }
   await read(assignment,a.idToken,403);
   const deniedNote={update:{name:root+'/'+path+'notes/denied',fields:{patient:{stringValue:patient},stayId:{stringValue:stayId},
     authorName:{stringValue:'Doctor A'},authorUid:{stringValue:a.localId},note:{stringValue:'Denied'}}},
     updateTransforms:[{fieldPath:'recordedAt',setToServerValue:'REQUEST_TIME'}]};
   await reject(a.idToken,deniedNote);
   for(const kind of ['observations','notes','prescriptions']){
     await read(path+kind,a.idToken,403);
     await read(path+kind,b.idToken);
     if(kind!=='observations') await read(path+kind,nurses.B.idToken,403);
   }
   await open(b);
   await has('Fictional chart review');
   await logout();
   console.log('PASS: clinical instruction, Doctor A vitals, note, draft reload, Doctor B reassignment and revoked access');
 }
 async function nurseView(letter,patient){
   const n=nurses[letter];
   const response=await fetch(endpoint+'/placements?pageSize=1000',{headers:{Authorization:'Bearer '+head}});
   const expected=(await response.json()).documents.map(d=>d.fields)
     .filter(f=>f.status.stringValue==='occupied' && f.nurseUid?.stringValue===n.localId).map(f=>f.patient.stringValue).sort();
   assert(expected.includes(patient));
   await has('Choose your portal');
   await run('document.querySelector(\'.portal-card[href="#/nurse/login"]\').click()');
   await has('assigned nurse demo account');
   await fill('#email',n.email);
   await fill('#password','nexcare-'+letter.toLowerCase());
   await click('Sign in');
   await has(n.email);
   const check=async()=>assert.deepEqual(await run('Array.from(document.querySelectorAll("#assigned-patients tbody tr"),r=>r.cells[1].innerText).sort()'),expected);
   await check();
   await menu('Assigned patients');
   await reload(n.email);
   await check();
   if(letter==='B') await vitals(patient,n);
   await logout();
   console.log('PASS: Nurse '+letter+' scoped patients before and after reload');
 }
 async function login(role) {
   await has('Choose your portal');
   await run('Array.from(document.querySelectorAll(".portal-card")).find(a=>a.hash==="#/'+role+'/login").click()');
   await has('Sign in with the prefilled');
   await click('Sign in');
   await has('Pending admissions');
 }
 async function logout() {
   await run('document.querySelector(".back").click()');
   await has('Choose your portal');
 }
 async function menu(label) {
   await run('Array.from(document.querySelectorAll("nav a")).find(a=>a.innerText.trim()==='+JSON.stringify(label)+').click()');
   await wait(()=>run('document.querySelector("h1")?.innerText==='+JSON.stringify(label)),label);
 }
 async function reload(text) {
   const old = await run('performance.timeOrigin');
   await call('Page.reload');
   await wait(()=>run('performance.timeOrigin!=='+old),'refresh');
   await has(text);
 }
 async function rowClick(value) {
   const row='Array.from(document.querySelectorAll("tbody tr")).find(r=>Array.from(r.cells).some(c=>c.innerText.includes('+JSON.stringify(value)+')) && r.querySelector("button"))';
   await wait(()=>run('Boolean('+row+')'),'row '+value);
   await run(row+'.querySelector("button").click()');
 }
 async function request(index) {
   const name = patientTest && index===1?'Sample Patient 02':'Fictional Queue Test '+index;
   await menu('Patient registration');
   await has('New patient');
   await fill('input[type=search]',name);
   await click('Search patient');
   await wait(()=>run('Boolean(document.querySelector(".panel .table-scroll")) || document.body.innerText.includes("No matching patients")'),'search results');
   if (await run('document.body.innerText.includes("No matching patients")')) {
     await fill('input[name=name]',name);
     await fill('input[name=age]','40');
     await fill('input[name=phone]','555-018'+index);
     await click('Register patient');
     await has('Registered P-');
   } else {
     await rowClick(name);
     await has('Patient found');
   }
   const patient = await run('document.querySelector(".panel strong").innerText.split(" · ").pop()');
   if (await run('!!document.querySelector("input[name=authorized]")')) {
     assert.equal(await run('document.querySelectorAll("[name=doctor],[name=ward],[name=bed],[name=room]").length'),0);
     await fill('select[name=type]',index===1?'Routine':'Emergency');
     await fill('textarea[name=reference]','Manual test '+index);
     await run('document.querySelector("input[name=authorized]").click()');
     await click('Send bed request to Head Nurse');
     await has('Request sent to Head Nurse');
   }
   await click('Review admission');
   await has('Waiting for bed');
   console.log('Waiting',patient);
   return patient;
 }
 async function verify(patient) {
   await rowClick(patient);
   await has('Cancel admission request');
   if (await run('!!document.querySelector("input[type=checkbox]")')) {
     await fill('form select','Ward A');
     await wait(()=>run('Array.from(document.querySelector("select[name=room]").options).some(o=>o.value==="103")'),'room options');
     await fill('select[name=room]','103');
     await run('document.querySelector("input[type=checkbox]").click()');
     await click('Verify placement');
   }
   await has('Allocate bed and admit');
 }
 async function reserve(patient) {
   await rowClick(patient);
   await wait(()=>run('!!document.querySelector(\'[data-bed-id="A-103"] .bed-tile:enabled\')'),'selectable A-103');
   await run('document.querySelector(' + JSON.stringify('[data-bed-id="A-103"] .bed-tile') + ').click()');
   await wait(()=>run('document.querySelector("select[name=bed]")?.value==="A-103" && Array.from(document.querySelectorAll("button:enabled")).some(b=>b.innerText==="Allocate bed and admit")'),'selected A-103');
   await click('Allocate bed and admit');
   await has('Admission confirmed.');
   await reload('Occupied');
   assert.equal((await read('wardBeds/A-103',head)).status.stringValue,'occupied');
   assert.equal((await read('placements/'+patient,head)).status.stringValue,'occupied');
 }
 async function rejectReservation(actor,patient,bed) {
   const q=await read('placements/'+patient,head);
   const target=await read('wardBeds/'+bed,head);
   const stay=patch('stays/'+q.id.stringValue,{bed,ward:target.ward.stringValue,assignedRoom:target.room.stringValue});
   stay.updateTransforms=[{fieldPath:'confirmedAt',setToServerValue:'REQUEST_TIME'}];
   await reject(actor,patch('placements/'+patient,{status:'occupied',bed}),
     patch('wardBeds/'+bed,{status:'occupied',patient}),stay);
 }
 async function finish(patient,letter) {
   const n=nurses[letter];
   const path='nurseAssignments/'+patient;
   const placement=await read('placements/'+patient,head);
   assert(placement.patientName.stringValue.startsWith('Fictional Queue Test') || (patientTest && patient==='P-1002'));
   for(const [actor,who,staff] of [[head,'C',supervisor],[reception,letter,null],[n.idToken,letter,n]]){
     const nurseUid=nurses[who].localId;
     const assign=patch('placements/'+patient,{nurse:'Nurse '+who,nurseUid,nurseAssignedBy:staff?.localId||supervisor.localId});
     assign.updateTransforms=[{fieldPath:'nurseAssignedAt',setToServerValue:'REQUEST_TIME'}];
     const projection=patch(path,{nurseUid,patient,patientName:placement.patientName.stringValue,ward:'Ward A',bed:'A-103',stayId:placement.id.stringValue,status:'occupied'});
     await reject(actor,assign,projection);
   }
   await logout();
   await login('reception');
   await menu('Admissions');
   await has('Confirmed admissions');
   await has(patient);
   await has('A-103');
   assert.equal(await run('Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==="Confirm admission")'),false);
   assert.equal(await run('document.querySelectorAll("input[name=nurse],select[name=nurse]").length'),0);
   await reject(reception,patch('placements/'+patient,{nurse:'Nurse A'}));
   await logout();
   await login('head-nurse');
   await menu('Ward staffing');
   await has(patient);
   const sel='select[aria-label="Receiving nurse for '+patient+'"]';
   const select='document.querySelector('+JSON.stringify(sel)+')';
   assert.deepEqual(await run('Array.from('+select+'.options,o=>o.value).filter(Boolean).sort()'),[...'ABDG'].map(k=>nurses[k].localId).sort());
   await fill(sel,n.localId);
   await wait(()=>run(select+'.value==='+JSON.stringify(n.localId)+' && !'+select+'.closest("form").querySelector("button").disabled'),'nurse selected');
   await run('document.querySelector('+JSON.stringify(sel)+').closest("form").querySelector("button").click()');
   await wait(async()=> (await read('placements/'+patient,head)).nurseUid?.stringValue===n.localId,'Head Nurse assignment saved');
   await reload(patient);
   assert.equal(await run(select+'.value'),n.localId);
   await read(path,n.idToken);
   for(const actor of [null,reception,nurses.D.idToken,nurses.C.idToken]) await read(path,actor,403);
   await reject(n.idToken,patch(path,{status:'released'}));
   await reject(reception,patch(path,{status:'released'}));
   await logout();
   await nurseView(letter,patient);
   if(letter==='B') await doctorFlow(patient,placement.id.stringValue);
   await login('reception');
   await menu('Assigned beds');
   await reload(patient);
   await rowClick(patient);
   await has('Assigned nurse (Head Nurse): Nurse '+letter);
   assert.equal((await read('wardBeds/A-103',head)).status.stringValue,'occupied');
   await click('Release bed');
   await has('Bed released');
   await read(path,n.idToken,403);
   await read('clinical/'+patient+'/admissions/'+placement.id.stringValue+'/observations',n.idToken,403);
   if(letter==='B'){
     if(patientTest) await read('clinical/'+patient+'/admissions/'+placement.id.stringValue+'/prescriptions',pb.idToken,403);
     await read('doctorAssignments/'+patient,doctors[1].idToken,403);
     await read('clinical/'+patient+'/admissions/'+placement.id.stringValue+'/observations',doctors[1].idToken,403);
   }
   await logout();
   await login('head-nurse');
   await menu('Bed allocation');
   await has('Confirm ready');
 }
 async function ready() {
   await run('document.querySelector(' + JSON.stringify('[data-bed-id="A-103"] .bed-ready-button') + ').click()');
   await wait(async()=> (await read('wardBeds/A-103',head)).status.stringValue==='ready','ward readiness');
 }
 if(patientTest && process.argv.includes('--verify-restored-patient')){
   await openPatient('b','P-1002');
   await has('Doctor B');
   await has('95/63');
   await has('Dispensed');
   await menu('Medicine reminders');
   await has('Next scheduled');
   await has('No schedule recorded');
   await menu('My prescriptions');
   await has('Dispensed');
   await has('Download PDF');
   await logout();
   await read('patientAdmissions/P-1002',pa.idToken,403);
   console.log('PASS: restored patient login, reassignment, shared vital signs, schedules, issued and dispensed records');
 } else {
 assert.equal((await read('wardBeds/A-103',head)).status.stringValue,'ready');
 await login('reception');
 const first=await request(1);
 let second=await request(2);
 await reload('Waiting for bed');
 const q = 'placements/'+first;
 const stay = 'stays/'+(await read(q,reception)).id.stringValue;
 await read(stay,head,403);
 await reject(reception,patch(q,{ward:'Ward A',room:'103',status:'verified'}));
 await logout();
 await login('head-nurse');
 await menu('Bed allocation');
 await verify(first);
 await rejectReservation(head,first,'ICU-01');
 await rejectReservation(head,first,'A-102');
 await rejectReservation(head,first,'A-101');
 await rejectReservation(reception,first,'A-103');
 await reject(head,patch(q,{status:'occupied',bed:'A-103'}));
 await reserve(first);
 assert((await read(q,head)).patientName.stringValue.startsWith('Fictional Queue Test') || (patientTest && first==='P-1002'));
 await verify(second);
 await has('No suitable ready bed');
 await click('Change verified placement');
 await fill('select[name=revisedRoom]','102');
 await fill('input[name=reason]','Fictional updated placement instruction');
 await run('document.querySelector("input[name=revisionVerified]").click()');
 await click('Save revised placement');
 await has('Updated clinical placement verified');
 assert.equal((await read('placements/'+second,head)).room.stringValue,'102');
 await click('Change verified placement');
 await fill('select[name=revisedRoom]','103');
 await fill('input[name=reason]','Fictional updated placement instruction');
 await run('document.querySelector("input[name=revisionVerified]").click()');
 await click('Save revised placement');
 await has('No suitable ready bed');
 await wait(async()=> (await read('placements/'+second,head)).room.stringValue==='103','revised placement');
 await rejectReservation(head,second,'A-103');
 await reload('Waiting for bed');
 await rowClick(second);
 await click('Cancel admission request');
 await fill('input[name=cancelReason]','Fictional cancellation test');
 await click('Confirm cancellation');
 await has('Admission request cancelled.');
 assert.equal((await read('placements/'+second,head)).status.stringValue,'cancelled');
 await logout();
 await login('reception');
 await menu('Admissions');
 await has('Fictional cancellation test');
 second=await request(2);
 await logout();
 await login('head-nurse');
 await menu('Bed allocation');
 await verify(second);
 await has('No suitable ready bed');
 await finish(first,'B');
 await rowClick(second);
 await has('No suitable ready bed');
 await rejectReservation(head,second,'A-103');
 await ready();
 await reserve(second);
 await finish(second,'A');
 await ready();
 await logout();
 console.log('PASS: local handoff, privacy, forbidden writes, stale/wrong beds, waiting, refresh, nurse assignment and readiness');
 }
} finally { ws?.close();chrome?.kill();vite.kill(); }
