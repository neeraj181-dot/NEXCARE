import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {createActivation} from './service.mjs';

// Dedicated fresh instance only. No seed imports or real Firebase endpoints.
const authHost = '127.0.0.1:29099';
const firestoreHost = '127.0.0.1:28080';
const projectId = 'demo-nexcare3-activation';
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, authHost);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, firestoreHost);
const app = initializeApp({projectId});
const db = getFirestore(app);
const auth = getAuth(app);
const id = 'P-90001';
const other = 'P-90002';
const inbox = 'activation-fiction@nexcare.example';
const password = randomBytes(24).toString('base64url');
const stay = 'pilot-stay';
const statePath = 'cloudActivation/' + id;
const root = 'http://' + firestoreHost + '/v1/projects/' + projectId + '/databases/(default)/documents/';
const identity = 'http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:';

async function post(action, payload) {
  const response = await fetch(identity + action + '?key=demo-only', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)
  });
  assert(response.ok, action + ': ' + response.status);
  return response.json();
}
const emailLink = {
  send:(email, continueUrl) => post('sendOobCode', {
    requestType:'EMAIL_SIGNIN', email, continueUrl, canHandleCodeInApp:true
  }),
  redeem:(email, oobCode) => post('signInWithEmailLink', {email,oobCode})
};
const login = async (email, password) => (await post('signInWithPassword', {
  email,password,returnSecureToken:true
})).idToken;
async function access(path, code, token, method = 'GET') {
  const response = await fetch(root + path, {
    method, headers:token ? {Authorization:'Bearer ' + token,'Content-Type':'application/json'} : {},
    body:method === 'PATCH' ? JSON.stringify({fields:{role:{stringValue:'reception'}}}) : undefined
  });
  assert.equal(response.status, code, method + ' ' + path);
  return response.json();
}
const readiness = {projectId:'nexcare-33d19',schemaVersion:2,environment:'fictional-pilot',status:'patient-verification'};
const registry = db.doc('receptionData/demo');
assert.equal((await registry.get()).exists,false,'Start a fresh dedicated emulator');
await registry.create({patients:[{id,email:inbox,name:'Fictional Pilot One'}]});
let time = Date.now();
const service = createActivation({db,auth,emailLink,patientId:id,inbox,stage:'patient-verification',now:() => time});
assert.equal(await service.enabledAndWithinLimit(),false);
await db.doc('nexcareMeta/readiness').create(readiness);
await access('nexcareMeta/readiness',200);
assert.equal(await service.enabledAndWithinLimit(),true);
await service.begin(other);
assert.equal((await db.doc(statePath).get()).exists,false);
await service.begin(id);
const getCodes = async () => (await (await fetch('http://' + authHost + '/emulator/v1/projects/' +
  projectId + '/oobCodes')).json()).oobCodes;
assert.equal((await getCodes()).length,1);
await service.begin(id);
assert.equal((await getCodes()).length,1);
const first = (await getCodes())[0];
const fromLink = email => new URL(new URL(email.oobLink).searchParams.get('continueUrl') ?? email.oobLink);
const firstToken = fromLink(first).searchParams.get('activation');
assert(firstToken && !fromLink(first).searchParams.has('patient') && !fromLink(first).searchParams.has('email'));
time += 15 * 60_000 + 1;
assert.equal(await service.verify(firstToken,first.oobCode),null);
const oneSend = createActivation({db,auth,emailLink,patientId:id,inbox,stage:'patient-verification',singleSend:true,now:() => time});
await oneSend.begin(id);
assert.equal((await getCodes()).length,1);
await service.begin(id);
const latest = (await getCodes()).find(item => item.oobCode !== first.oobCode);
const token = fromLink(latest).searchParams.get('activation');
assert.equal(await service.verify(firstToken,latest.oobCode),null);
const session = await service.verify(token,latest.oobCode);
assert(session);
assert.equal(await service.verify(token,latest.oobCode),null);
const uid = (await db.doc(statePath).get()).data().uid;
assert.equal((await db.doc('patientRoster/' + uid).get()).exists,false);
assert.equal(await service.finish('0'.repeat(64),password),false);
assert.equal(await service.finish(session,'Too-short1!'),false);
const finishes = await Promise.all([service.finish(session,password),service.finish(session,password)]);
assert.deepEqual(finishes.sort(),[false,true]);
assert.equal(await service.finish(session,password),false);
assert.equal((await db.doc('cloudPatientBindings/' + id).get()).data().uid,uid);
const user = await login(inbox,password);
await db.doc('placements/' + id).create({id:stay,patient:id,status:'occupied'});
await db.doc('patientAdmissions/' + id).create({stayId:stay,ward:'Ward A',bed:'A-101',doctor:'Fictional Doctor',status:'occupied'});
await db.doc('patientAdmissions/' + other).create({stayId:stay,status:'occupied'});
const rx = 'clinical/' + id + '/admissions/' + stay + '/prescriptions/';
await db.doc(rx + 'issued').create({status:'Issued',medicine:'Fictional item'});
await db.doc(rx + 'draft').create({status:'Draft'});
await db.doc('clinical/' + other + '/admissions/' + stay + '/prescriptions/issued').create({status:'Issued'});
assert.equal((await access('patientAdmissions/' + id,200,user)).fields.doctor.stringValue,'Fictional Doctor');
await access(rx + 'issued',200,user);
await access(rx + 'draft',403,user);
await access('patientAdmissions/' + other,403,user);
await access('clinical/' + other + '/admissions/' + stay + '/prescriptions/issued',403,user);
await access('patientAdmissions/' + id,403);
await access('receptionData/demo',403,user);
await access(statePath,403,user);
await access('cloudPatientBindings/' + id,403,user,'PATCH');
await access('staff/' + uid,403,user,'PATCH');
await access('patientRoster/' + uid,403,user,'PATCH');
await auth.updateUser(uid,{emailVerified:false});
await access('patientAdmissions/' + id,403,await login(inbox,password));
const staffEmail = 'staff-fiction@nexcare.example';
const staff = await auth.createUser({email:staffEmail,password,emailVerified:true});
await db.doc('staff/' + staff.uid).create({role:'reception',uid:staff.uid,email:staffEmail,pilot:true});
const reception = await login(staffEmail,password);
await access('receptionData/demo',200,reception);
await access('patientAdmissions/' + id,403,reception);
await access('patientRoster/' + uid,403,reception,'PATCH');
for (let i = 0; i < 20; i++) assert(await service.enabledAndWithinLimit());
assert.equal(await service.enabledAndWithinLimit(),false);
await db.doc('nexcareMeta/readiness').update({status:'ready'});
assert.equal(await service.isReady(),false);
await access('receptionData/demo',200,reception);
console.log('Passed: candidate rules, email proof and password login, released-only reads, role/UID boundaries, replay, expiry, contention and throttling.');
await db.terminate();
