// Node only. The browser receives one state, never emulator data or admin headers.
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

export const test=process.env.NEXCARE_TEST==='patient';
export const project=test?'demo-nexcare3-test':'demo-nexcare3';
export const ports=test?{auth:19099,firestore:18080,hub:14400}:{auth:9099,firestore:8080,hub:14410,ui:14000};
export const root=test?'.firebase-test':'.firebase-local';
const origin=key=>'http://127.0.0.1:'+ports[key];
const json=file=>JSON.parse(readFileSync(file,'utf8'));
export function latest() {
  const dir=join(root,'working');
  const name=existsSync(dir) && readdirSync(dir).sort().at(-1);
  return name && join(dir,name);
}

async function request(service,path,method='GET') {
  const headers=service==='hub'?{}:{Authorization:'Bearer owner','Content-Type':'application/json'};
  const result=await fetch(origin(service)+path,{method,headers,redirect:'error',signal:AbortSignal.timeout(3000),
    body:method==='POST'?'{}':undefined});
  if(result.status===404) return null;
  if(!result.ok) throw Error('Local service unavailable');
  return result.json();
}

export async function inspectLocal(source) {
  try {
    const services=await request('hub','/emulators');
    if(!services || Object.entries(ports).some(([key,port])=>services[key]?.port!==port ||
      services[key].host!=='127.0.0.1' || services[key].listen?.some(x=>!['127.0.0.1','::1'].includes(x.address))))
      return 'incompatible';
    const locator=join(tmpdir(),'hub-'+project+'.json');
    if(!existsSync(locator) || !json(locator).origins.includes(origin('hub'))) return 'incompatible';
    const base='/v1/projects/'+project+'/databases/(default)/documents';
    const [auth,registry,bed]=await Promise.all([
      request('auth','/identitytoolkit.googleapis.com/v1/projects/'+project+'/accounts:batchGet?maxResults=-1'),
      request('firestore',base+'/receptionData/demo'),
      request('firestore',base+'/wardBeds?pageSize=1')
    ]);
    if(!auth || auth.nextPageToken) return 'incompatible';
    const accounts=auth.users||[];
    if(!accounts.length && !registry && !bed?.documents?.length) {
      const roots=await request('firestore',base+':listCollectionIds','POST');
      return roots && !roots.collectionIds?.length && !roots.nextPageToken ? 'empty':'incomplete';
    }
    const reception=accounts.find(u=>u.email==='reception@nexcare.example');
    if(!reception || reception.disabled || !registry?.fields?.patients?.arrayValue?.values?.length ||
       !bed?.documents?.length) return 'incomplete';
    if(source===undefined) {
      const active=join(root,'session.json');
      const saved=existsSync(active) && json(active);
      source=saved && saved.pid===services.firestore.pid ? saved.source : latest();
    }
    if(source){
      const expected=json(join(source,'auth_export','accounts.json')).users;
      if(!expected?.length || !expected.every(s=>accounts.some(a=>s.localId===a.localId && a.email===s.email)))
        return 'incompatible';
    }
    const required={reception:'reception','head-nurse':'head-nurse'};
    for(const [prefix,letters] of [['doctor','abc'],['patient','ab'],['nurse','abcdefghij'],['pharmacist','ab']]){
      for(const letter of letters) required[prefix+'-'+letter]=prefix==='pharmacist'?'pharmacy':prefix;
    }
    const roles=await request('firestore',base+'/staff?pageSize=1000');
    for(const [id,role] of Object.entries(required)){
      const account=accounts.find(a=>a.email===id+'@nexcare.example');
      if(!account || account.disabled || !roles?.documents?.some(row=>row.name.endsWith('/'+account.localId)
         && row.fields?.role?.stringValue===role)) return 'incomplete';
    }
    const doctors=await request('firestore',base+'/doctorRoster?pageSize=1000');
    for(const letter of 'abc'){
      const account=accounts.find(a=>a.email==='doctor-'+letter+'@nexcare.example');
      if(!doctors?.documents?.some(d=>d.name.endsWith('/'+account.localId) &&
        d.fields?.uid?.stringValue===account.localId && d.fields?.email?.stringValue===account.email)) return 'incomplete';
    }
    return 'ready';
  }catch {return 'offline';}
}

export const recovery='Keep existing data. Check the Firebase terminal and snapshot any unsaved records. Stop only the conflicting session with Ctrl+C, then use npm run firebase:start. See FIREBASE-LOCAL.md for restore steps.';
