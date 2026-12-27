import {demoPassword} from './local-demo-password.mjs';
// Explicit local emulator-only trusted provisioning; never connect to cloud.
import {initial} from '../../frontend/src/data.js';
import {demoMedicines,demoStockQuantity} from '../../frontend/src/demoMedicines.js';
const isolated=process.env.NEXCARE_TEST==='patient';
const project=isolated?'demo-nexcare3-test':'demo-nexcare3';
const api='http://127.0.0.1:'+(isolated?19099:9099)+'/identitytoolkit.googleapis.com/v1/accounts';
const docs='http://127.0.0.1:'+(isolated?18080:8080)+'/v1/projects/'+project+'/databases/(default)/documents';
const headers={'Content-Type':'application/json'};
async function json(url,opts={}){
  const response=await fetch(url,{...opts,signal:AbortSignal.timeout(8000)});
  const data=await response.json();
  if(!response.ok){const e=new Error(data.error?.message||response.statusText);e.status=response.status;throw e;}
  return data;
}
async function provisionStaff(role, email = role+'@nexcare.example', password = demoPassword(email)) {
  const body = JSON.stringify({email, password, returnSecureToken:true});
  const options = {method:'POST',headers,body};
  let account;
  try {
    account = await json(api+':signUp?key=demo-local-only',options);
  } catch (error) {
    if (error.message !== 'EMAIL_EXISTS') throw error;
    account = await json(api+':signInWithPassword?key=demo-local-only',options);
  }
  await provision('staff/'+account.localId,{role});
  return account.localId;
}
function value(v){
  if(Array.isArray(v))return {arrayValue:{values:v.map(value)}};
  if(typeof v==='boolean')return {booleanValue:v};
  if(typeof v==='number')return {integerValue:String(v)};
  if(v&&typeof v==='object')return {mapValue:{fields:fields(v)}};
  return {stringValue:String(v??'')};
}
function fields(data){return Object.fromEntries(Object.entries(data).map(([k,v])=>[k,value(v)]))}
async function provision(path,data){
  try{await json(docs+'/'+path+'?currentDocument.exists=false',{method:'PATCH',headers:{...headers,Authorization:'Bearer owner'},body:JSON.stringify({fields:fields(data)})})}
  catch(e){if(e.status!==409&&e.status!==412&&!/already exists|precondition/i.test(e.message))throw e;}
}
await provisionStaff('reception');
await provisionStaff('head-nurse');
await provision('receptionData/demo',{patients:initial.patients,beds:[...initial.beds,{id:'ICU-01',ward:'ICU',nurse:'Nurse C',patient:'',ready:true}],admissions:[]});

const examples = [
  ['Mira Vale', 32],
  ['Arun Vale', 58],
  ['Leena Brook', 46],
  ['Kiran Reed', 27],
  ['Tara Finch', 71],
];

async function seedPatients() {
  const url = docs + '/receptionData/demo';
  const localHeaders = { ...headers, Authorization: 'Bearer owner' };
  for (let attempt = 0; attempt < 5; attempt++) {
    const snapshot = await json(url, {headers: localHeaders});
    const patients = snapshot.fields.patients.arrayValue.values ?? [];
    const records = patients.map(p => p.mapValue.fields);
    const ids = new Set(records.map(p => p.id.stringValue));
    const phones = new Set(records.map(p => (p.phone?.stringValue || '').replace(/\D/g, '')));
    const additions = [];
    let id = 1001;
    let suffix = 101;
    for (const [label, age] of examples) {
      const name = label + ' (Demo)';
      if (records.some(p => p.name.stringValue === name)) continue;
      while (ids.has('P-' + id)) id++;
      while (phones.has('5550' + suffix)) suffix++;
      if (suffix > 199 || patients.length + additions.length >= 100) {
        throw Error('Insufficient demo phone numbers or Reception capacity.');
      }
      additions.push({name, age: String(age), id: 'P-' + id++, phone: '555-0' + suffix++});
    }
    if (!additions.length) return [];
    // Preserve the original Firestore values and retry if another writer changed the document.
    const values = [...patients, ...additions.map(value)];
    const write = {
      update: {name: snapshot.name, fields: {patients: {arrayValue: {values}}}},
      updateMask: {fieldPaths: ['patients']},
      currentDocument: {updateTime: snapshot.updateTime}
    };
    try {
      await json(docs + ':commit', {
        method: 'POST', headers: localHeaders,
        body: JSON.stringify({writes: [write]})
      });
      return additions;
    } catch (error) {
      if (![409, 412].includes(error.status) && !/precondition|stored version/i.test(error.message)) throw error;
    }
  }
  throw Error('Reception data changed repeatedly. Run the seed again.');
}

const added = await seedPatients();
console.log('Local Reception fixture ready. Added patients:', added);

// Copy only current stays and pending instructions. The original document remains intact.
async function migratePlacements() {
  const localHeaders = { ...headers, Authorization: 'Bearer owner' };
  try {
    await json(docs+'/migrations/placements-v1',{headers:localHeaders});
    return;
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  const source = await json(docs+'/receptionData/demo',{headers:localHeaders});
  const root = source.name.split('/receptionData/')[0];
  const writes = [{verify:source.name,currentDocument:{updateTime:source.updateTime}}];
  function create(path, data) {
    writes.push({update:{name:root+'/'+path, fields:fields(data)},currentDocument:{exists:false}});
  }
  function rows(key) {
    return (source.fields[key].arrayValue.values || []).map(row =>
      Object.fromEntries(Object.entries(row.mapValue.fields).map(([k,v])=>[k,Object.values(v)[0]])));
  }
  const orders = rows('admissions');
  const active = new Set();
  function migrate(order, status, bed = '') {
    if (active.has(order.patient)) throw Error('Conflicting active stays for '+order.patient);
    active.add(order.patient);
    const {id,patient,type='Routine',time='',ward='',room=''} = order;
    create('placements/'+patient,{id,patient,type,time,ward,room:String(room),bed,status});
    const legacy = source.fields.admissions.arrayValue.values?.find(row=>row.mapValue.fields.id.stringValue===id);
    const privateFields = legacy ? {...legacy.mapValue.fields} : fields(order);
    if (!bed) delete privateFields.bed;
    writes.push({update:{name:root+'/stays/'+id,fields:privateFields},currentDocument:{exists:false}});
  }
  for (const b of rows('beds')) {
    const blocked = b.available === false || (b.status && !['ready','available'].includes(b.status.toLowerCase()));
    const status = b.patient ? 'occupied' : blocked ? 'blocked' : b.ready === false ? 'cleaning' : 'ready';
    const room = String(b.room || b.id.split('-').pop());
    create('wardBeds/'+b.id,{id:b.id,ward:b.ward,room,nurse:b.nurse || '',patient:b.patient || '',status});
    if (b.patient) {
      const stay = orders.find(a=>a.bed===b.id && a.patient===b.patient && !a.released);
      migrate(stay || {id:'existing-'+b.id, patient:b.patient, bed:b.id, ward:b.ward,
        assignedRoom:room, type:'Existing stay', time:''},'occupied',b.id);
    }
  }
  for (const a of orders.filter(a=>!a.bed && !a.released && !a.cancelled)) migrate(a,'waiting');
  create('migrations/placements-v1',{complete:true});
  await json(docs+':commit',{method:'POST',headers:localHeaders,body:JSON.stringify({writes})});
}
await migratePlacements();

// Backfill minimal patient labels for local placement records without sharing contact data.
async function seedPlacementNames() {
  const localHeaders={...headers,Authorization:'Bearer owner'};
  const source=await json(docs+'/receptionData/demo',{headers:localHeaders});
  const names=new Map((source.fields.patients.arrayValue.values||[]).map(p=>[p.mapValue.fields.id.stringValue,p.mapValue.fields.name.stringValue]));
  const placements=await json(docs+'/placements?pageSize=1000',{headers:localHeaders});
  for(const row of placements.documents||[]){
    const name=names.get(row.fields.patient.stringValue)?.trim();
    if(!name||name.length>80||row.fields.patientName?.stringValue===name)continue;
    try {
      await json(docs+':commit',{method:'POST',headers:localHeaders,body:JSON.stringify({writes:[
        {update:{name:row.name,fields:{patientName:{stringValue:name}}},updateMask:{fieldPaths:['patientName']},currentDocument:{updateTime:row.updateTime}}
      ]})});
    } catch(e){if(![409,412].includes(e.status)&&!/precondition/i.test(e.message))throw e;}
  }
}
await seedPlacementNames();

const roster = [];
const localHeaders = {...headers, Authorization: 'Bearer owner'};
for (const [ward, letters] of [['Ward A','ABDG'], ['Ward B','CEH'], ['ICU','FIJ']]) {
  for (const letter of letters) {
    const suffix = letter.toLowerCase();
    const email = 'nurse-' + suffix + '@nexcare.example';
    const uid = await provisionStaff('nurse', email);
    const nurse = {uid, name: 'Nurse ' + letter, email, ward};
    const staff = await json(docs+'/staff/'+uid, {headers:localHeaders});
    if (staff.fields.role.stringValue !== 'nurse') throw Error('Conflicting staff role for '+email);
    await provision('nurseRoster/'+uid, nurse);
    const saved = await json(docs+'/nurseRoster/'+uid, {headers:localHeaders});
    if (Object.entries(nurse).some(([key,v]) => saved.fields[key]?.stringValue !== v)) {
      throw Error('Conflicting local nurse profile for '+email);
    }
    roster.push(nurse);
  }
}

// Only active placement assignments grant access. Bed defaults are not assignments.
async function migrateNurses() {
  const root = 'projects/'+project+'/databases/(default)/documents/';
  const {documents = []} = await json(docs+'/placements?pageSize=1000', {headers:localHeaders});
  const writes = [];
  for (const row of documents) {
    const f = row.fields;
    if (f.status.stringValue !== 'occupied' || !f.nurse?.stringValue) continue;
    const ward = f.ward.stringValue;
    const name = f.nurse.stringValue === 'Nurse ICU' ? 'Nurse F' : f.nurse.stringValue;
    const nurse = roster.find(n => n.name === name && n.ward === ward);
    if (!nurse) throw Error('Review unmatched assignment on '+row.name);
    if (f.nurseUid?.stringValue === nurse.uid) continue;
    const patient = f.patient.stringValue;
    const bed = f.bed.stringValue;
    const current = await json(docs+'/wardBeds/'+bed, {headers:localHeaders});
    if (current.fields.patient.stringValue !== patient || current.fields.status.stringValue !== 'occupied' ||
        current.fields.ward.stringValue !== ward) throw Error('Inconsistent occupancy for '+bed);
    const assignment = {patient, patientName:f.patientName.stringValue, ward, bed,
      nurseUid:nurse.uid, stayId:f.id.stringValue, status:'occupied'};
    writes.push(
      {verify:current.name, currentDocument:{updateTime:current.updateTime}},
      {update:{name:row.name,fields:fields({nurse:name,nurseUid:nurse.uid})},
        updateMask:{fieldPaths:['nurse','nurseUid']},currentDocument:{updateTime:row.updateTime}},
      {update:{name:root+'nurseAssignments/'+patient,fields:fields(assignment)}}
    );
  }
  if (writes.length) await json(docs+':commit',{method:'POST',headers:localHeaders,body:JSON.stringify({writes})});
  console.log('Nurse accounts:', roster.length, 'Active assignments migrated:', writes.length / 3);
}
await migrateNurses();

for (const letter of 'ABC') {
  const suffix = letter.toLowerCase();
  const email = 'doctor-'+suffix+'@nexcare.example';
  const uid = await provisionStaff('doctor',email);
  const profile = {uid,email,name:'Doctor '+letter};
  const staff = await json(docs+'/staff/'+uid,{headers:localHeaders});
  if (staff.fields.role.stringValue !== 'doctor') throw Error('Conflicting staff role for '+email);
  await provision('doctorRoster/'+uid,profile);
  const saved = await json(docs+'/doctorRoster/'+uid,{headers:localHeaders});
  if (Object.entries(profile).some(([key,v])=>saved.fields[key]?.stringValue !== v))
    throw Error('Conflicting doctor profile for '+email);
}
console.log('Doctor accounts: 3');

for (const letter of 'AB') {
  const suffix = letter.toLowerCase();
  const email = 'pharmacist-'+suffix+'@nexcare.example';
  const uid = await provisionStaff('pharmacy',email);
  const profile = {uid,email,name:'Pharmacist '+letter};
  const staff = await json(docs+'/staff/'+uid,{headers:localHeaders});
  if (staff.fields.role.stringValue !== 'pharmacy') throw Error('Conflicting role for '+email);
  await provision('pharmacyRoster/'+uid,profile);
  const saved = await json(docs+'/pharmacyRoster/'+uid,{headers:localHeaders});
  if (Object.entries(profile).some(([key,v])=>saved.fields[key]?.stringValue !== v))
    throw Error('Conflicting pharmacist profile for '+email);
}
for (const item of demoMedicines) {
  await provision('inventory/'+item.batch,{...item,quantity:demoStockQuantity(item.batch),
    expiresAt:Date.parse('2030-07-01T00:00:00Z')});
}
console.log('Pharmacist accounts: 2. Existing inventory preserved.');

// Only link verified seed identities. Never infer ownership from an entered ID.
const registry = await json(docs+'/receptionData/demo',{headers:localHeaders});
const existing = await json(docs+'/placements?pageSize=1000',{headers:localHeaders});
for (const [suffix,patient,name] of [['a','P-1001','Sample Patient 01'],['b','P-1002','Sample Patient 02']]) {
  const record=registry.fields.patients.arrayValue.values.filter(p=>p.mapValue.fields.id.stringValue===patient);
  if(record.length!==1 || record[0].mapValue.fields.name.stringValue!==name)
    throw Error('Cannot verify demo patient '+patient);
  const email='patient-'+suffix+'@nexcare.example';
  const body=JSON.stringify({email,password:demoPassword(email),returnSecureToken:true});
  let uid;
  try {
    uid=(await json(api+':signUp?key=demo-local-only',{method:'POST',headers,body})).localId;
    await provision('patientRoster/'+uid,{uid,email,patient,name});
  } catch(error) {
    if(error.message!=='EMAIL_EXISTS') throw error;
    uid=(await json(api+':signInWithPassword?key=demo-local-only',{method:'POST',headers,body})).localId;
  }
  const saved=await json(docs+'/patientRoster/'+uid,{headers:localHeaders});
  if(Object.entries({uid,email,patient,name}).some(([k,v])=>saved.fields[k]?.stringValue!==v))
    throw Error('Conflicting patient profile for '+email);
  await provision('staff/'+uid,{role:'patient'});
  if((await json(docs+'/staff/'+uid,{headers:localHeaders})).fields.role.stringValue!=='patient')
    throw Error('Conflicting role for '+email);
  const placement=existing.documents?.find(row=>row.fields.patient.stringValue===patient);
  if(placement?.fields.status.stringValue==='occupied'){
    const q=placement.fields;
    await provision('patientAdmissions/'+patient,{stayId:q.id.stringValue,ward:q.ward.stringValue,
      bed:q.bed.stringValue,doctor:q.doctor?.stringValue || '',status:'occupied'});
  }
}
console.log('Linked fictional patient accounts: 2');
