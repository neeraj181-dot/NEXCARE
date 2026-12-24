// Explicit local emulator-only trusted provisioning; never connect to cloud.
import {initial} from '../src/data.js';
const project='demo-nexcare3';
const api='http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts';
const docs='http://127.0.0.1:8080/v1/projects/'+project+'/databases/(default)/documents';
const headers={'Content-Type':'application/json'};
async function json(url,opts={}){
  const response=await fetch(url,{...opts,signal:AbortSignal.timeout(8000)});
  const data=await response.json();
  if(!response.ok){const e=new Error(data.error?.message||response.statusText);e.status=response.status;throw e;}
  return data;
}
async function provisionStaff(role) {
  const body = JSON.stringify({email: role+'@nexcare.example', password:'nexcare', returnSecureToken:true});
  const options = {method:'POST',headers,body};
  let account;
  try {
    account = await json(api+':signUp?key=demo-local-only',options);
  } catch (error) {
    if (error.message !== 'EMAIL_EXISTS') throw error;
    account = await json(api+':signInWithPassword?key=demo-local-only',options);
  }
  await provision('staff/'+account.localId,{role});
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
  for (const a of orders.filter(a=>!a.bed && !a.released)) migrate(a,'waiting');
  create('migrations/placements-v1',{complete:true});
  await json(docs+':commit',{method:'POST',headers:localHeaders,body:JSON.stringify({writes})});
}
await migratePlacements();
