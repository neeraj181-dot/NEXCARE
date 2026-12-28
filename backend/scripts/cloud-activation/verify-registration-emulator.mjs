import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createServer, request} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {initializeApp, deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {activationMiddleware, origin, prefix} from './service.mjs';
import {createRegisteredActivation} from './registered-activation.mjs';
import {createPatientRegistration, registrationStage} from './patient-registration.mjs';

const projectId = 'demo-nexcare3-activation';
const authHost = '127.0.0.1:39099';
const firestoreHost = '127.0.0.1:38080';
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, authHost);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, firestoreHost);
const app = initializeApp({projectId});
const db = getFirestore(app);
const auth = getAuth(app);
const marker = db.doc('nexcareMeta/readiness');
const stage = registrationStage;
const pass = randomBytes(24).toString('base64url');
const emailA = 'fictional-alpha@example.invalid';
const corrected = 'fictional-alpha-confirmed@example.invalid';
const emailB = 'fictional-bravo@example.invalid';
let time = Date.now();

async function authCall(action, payload) {
  const response = await fetch('http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:' + action + '?key=demo-local', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload), redirect:'error',
  });
  if (!response.ok) throw Object.assign(Error('Emulator action failed'), {status:response.status, code:'EMULATOR_REJECTED'});
  return response.json();
}
function signIn(email) { return authCall('signInWithPassword', {email,password:pass,returnSecureToken:true}); }
const deliveries = [];
const emailLink = {
  async send(email, continueUrl) {
    await authCall('sendOobCode', {requestType:'EMAIL_SIGNIN',email,continueUrl,canHandleCodeInApp:true});
    const response = await fetch('http://' + authHost + '/emulator/v1/projects/' + projectId + '/oobCodes');
    const {oobCodes} = await response.json();
    const sent = oobCodes.find(item => new URL(item.oobLink).searchParams.get('continueUrl') === continueUrl);
    assert(sent, 'Expected one local email code with the generated callback');
    const callback = new URL(continueUrl);
    assert.equal(callback.origin, origin);
    assert(!callback.searchParams.has('email') && !callback.searchParams.has('patient'));
    deliveries.push({email,token:callback.searchParams.get('activation'),code:sent.oobCode});
  },
  redeem:(email,oobCode) => authCall('signInWithEmailLink', {email,oobCode}),
};
const options = {db,auth,emailLink,stage,now:() => time};
const service = {...createRegisteredActivation(options), ...createPatientRegistration(options)};
const server = createServer((req,res) => void activationMiddleware(async () => service)(req,res,() => res.writeHead(404).end()));
const details = (name,email) => ({name,email,confirmEmail:email,age:'40',phone:'2025550100',gender:'Unspecified'});

function post(action, value, idToken) {
  return new Promise((resolve,reject) => {
    const headers = {Host:'localhost:5175', Origin:origin, 'Content-Type':'application/json'};
    if (idToken) headers.Authorization = 'Bearer ' + idToken;
    const req = request({host:'127.0.0.1',port:server.address().port,path:prefix + '/' + action,method:'POST',headers},res => {
      let text = '';
      res.on('data',chunk => text += chunk);
      res.on('end', () => resolve({status:res.statusCode,data:JSON.parse(text)}));
    });
    req.on('error',reject);
    req.end(JSON.stringify(value));
  });
}

async function waitForDelivery(count) {
  for (let retry = 0; retry < 100 && deliveries.length < count; retry++) await delay(50);
  assert.equal(deliveries.length,count,'Expected a simulated delivery');
  return deliveries[count - 1];
}

async function accepted(id) {
  const ref = db.doc('cloudActivation/' + id);
  let state;
  for (let i = 0; i < 100; i++) {
    state = (await ref.get()).data();
    if (state?.dispatch !== 'sending') break;
    await delay(50);
  }
  assert.equal(state?.dispatch,'accepted','Firebase acceptance should be recorded privately');
}

async function access(path, token, status) {
  const response = await fetch(`http://${firestoreHost}/v1/projects/${projectId}/databases/(default)/documents/${path}`,
    {headers:{Authorization:'Bearer ' + token}});
  assert.equal(response.status,status,path);
}

async function createAdmission(patient, patientName, token) {
  const database = `projects/${projectId}/databases/(default)`;
  const fields = data => Object.fromEntries(Object.entries(data).map(([key,value]) =>
    [key, typeof value === 'boolean' ? {booleanValue:value} : {stringValue:value}]));
  const id = 'registration-follow-up';
  const common = {id, patient, type:'Routine', time:'2026-08-23T15:30'};
  const base = (path,data) => ({update:{name:database + '/documents/' + path, fields:fields(data)}, currentDocument:{exists:false}});
  const writes = [
    {...base('stays/' + id,{...common,reference:'Fictional test',authorized:true}),
      updateTransforms:[{fieldPath:'createdAt',setToServerValue:'REQUEST_TIME'}]},
    base('placements/' + patient,{...common,patientName,status:'waiting',ward:'',room:'',bed:''}),
  ];
  const response = await fetch(`http://${firestoreHost}/v1/${database}/documents:commit`, {
    method:'POST', headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'}, body:JSON.stringify({writes}),
  });
  return response.status;
}

async function verify() {
  assert.equal((await marker.get()).exists,false,'Use a fresh isolated emulator');
  await marker.create({projectId:'nexcare-33d19',schemaVersion:2,environment:'fictional-pilot',status:stage});
  const legacy = {patients:[{id:'P-1001',name:'Earlier Fictional Pilot',email:'legacy@example.invalid'}]};
  await db.doc('receptionData/demo').create(legacy);
  const existingPatient = await auth.createUser({email:'legacy@example.invalid',password:pass,emailVerified:true});
  await db.doc('staff/' + existingPatient.uid).create({uid:existingPatient.uid,email:existingPatient.email,pilot:true,role:'patient'});
  await db.doc('patientRoster/' + existingPatient.uid).create({uid:existingPatient.uid,email:existingPatient.email,patient:'P-1001'});
  await db.doc('cloudPatientBindings/P-1001').create({uid:existingPatient.uid});
  await access('patientRoster/' + existingPatient.uid,(await signIn(existingPatient.email)).idToken,200);
  const receptionist = await auth.createUser({email:'reception@example.invalid',password:pass,emailVerified:true});
  await db.doc('staff/' + receptionist.uid).create({uid:receptionist.uid,email:receptionist.email,pilot:true,role:'reception'});
  const otherStaff = await auth.createUser({email:'doctor@example.invalid',password:pass,emailVerified:true});
  await db.doc('staff/' + otherStaff.uid).create({uid:otherStaff.uid,email:otherStaff.email,pilot:true,role:'doctor'});
  const token = (await signIn(receptionist.email)).idToken;
  const otherToken = (await signIn(otherStaff.email)).idToken;
  await access('staff/' + otherStaff.uid,otherToken,200);
  await access('receptionData/demo',token,200);

  assert.equal((await post('register',details('Alpha',emailA))).status,403);
  assert.equal((await post('register',details('Alpha',emailA),otherToken)).status,403);
  assert.equal((await post('register',{...details('Alpha',emailA),confirmEmail:emailB},token)).status,400);
  assert.equal((await post('register',details('Legacy duplicate','legacy@example.invalid'),token)).status,409);
  assert.equal((await post('register',details('Auth conflict',otherStaff.email),token)).status,409);

  const [alpha,bravo] = await Promise.all([
    post('register',details('Fictional Alpha',emailA),token), post('register',details('Fictional Bravo',emailB),token),
  ]);
  assert.equal(alpha.status,200);
  assert.equal(bravo.status,200);
  const idA = alpha.data.id, idB = bravo.data.id;
  assert.deepEqual([idA,idB].sort(),['P-1002','P-1003']);
  assert((await db.collection('placements').get()).empty,'Registration must not create an admission');
  assert.equal((await post('register',details('Duplicate',emailA),token)).status,409);
  assert.equal((await post('correctEmail',{id:idA,email:emailB,confirmEmail:emailB},token)).status,409);
  await access('patientRegistrations/' + idA,otherToken,403);
  await access('patientRegistrations/' + idA,token,200);
  const clientWrite = await fetch(`http://${firestoreHost}/v1/projects/${projectId}/databases/(default)/documents/patientRegistrations/P-9999`, {
    method:'PATCH', headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
    body:JSON.stringify({fields:{id:{stringValue:'P-9999'}}}),
  });
  assert.equal(clientWrite.status,403,'Reception cannot bypass the trusted server');

  assert.deepEqual(await post('start',{id:idA,email:emailB}),{status:200,data:{}});
  assert.deepEqual(await post('start',{id:'P-9999'}),{status:200,data:{}});
  assert.deepEqual(await post('start',{id:'P-1001'}),{status:200,data:{}});
  assert.equal((await db.doc('cloudActivation/' + idA).get()).exists,false);
  assert.deepEqual(await post('start',{id:idA}),{status:200,data:{}});
  const oldA = await waitForDelivery(1);
  assert(oldA.email === emailA);
  await accepted(idA);

  assert.equal((await post('correctEmail',{id:idA,email:corrected,confirmEmail:corrected},token)).status,200);
  assert.equal((await post('verify',{token:oldA.token,code:oldA.code})).status,400);
  assert.deepEqual(await post('start',{id:idB}),{status:200,data:{}});
  const oldB = await waitForDelivery(2);
  assert(oldB.email === emailB);
  await accepted(idB);
  time += 15 * 60_000 + 1;
  assert.equal((await post('verify',{token:oldB.token,code:oldB.code})).status,400);

  await post('start',{id:idA});
  const nextA = await waitForDelivery(3);
  assert(nextA.email === corrected);
  await accepted(idA);
  await post('start',{id:idB});
  const nextB = await waitForDelivery(4);
  assert(nextB.email === emailB);
  await accepted(idB);
  assert.equal((await post('verify',{token:nextA.token,code:nextB.code})).status,400);

  const proofA = await post('verify',{token:nextA.token,code:nextA.code});
  const proofB = await post('verify',{token:nextB.token,code:nextB.code});
  assert.equal(proofA.status,200);
  assert.equal(proofB.status,200);
  assert.equal((await post('verify',{token:nextA.token,code:nextA.code})).status,400);
  const firstFinishes = await Promise.all([1,2].map(() => post('finish',{session:proofA.data.session,password:pass})));
  assert.deepEqual(firstFinishes.map(result => result.status).sort(),[200,400]);
  assert.equal((await post('finish',{session:proofA.data.session,password:pass})).status,400);
  time += 15 * 60_000 + 1;
  assert.equal((await post('finish',{session:proofB.data.session,password:pass})).status,400);
  await post('start',{id:idB});
  const lastB = await waitForDelivery(5);
  assert(lastB.email === emailB);
  await accepted(idB);
  const recoveredB = await post('verify',{token:lastB.token,code:lastB.code});
  assert.equal(recoveredB.status,200);
  assert.equal((await post('finish',{session:recoveredB.data.session,password:pass})).status,200);

  const [userA,userB] = await Promise.all([signIn(corrected),signIn(emailB)]);
  const bindingA = (await db.doc('cloudPatientBindings/' + idA).get()).data();
  const bindingB = (await db.doc('cloudPatientBindings/' + idB).get()).data();
  assert(userA.localId === bindingA.uid && userB.localId === bindingB.uid && bindingA.uid !== bindingB.uid);
  assert.equal((await db.doc('staff/' + bindingA.uid).get()).data().role,'patient');
  assert.equal((await post('correctEmail',{id:idA,email:emailA,confirmEmail:emailA},token)).status,409);
  assert.deepEqual((await db.doc('receptionData/demo').get()).data(),legacy);
  await db.doc('patientAdmissions/' + idA).create({status:'occupied'});
  await db.doc('patientAdmissions/' + idB).create({status:'occupied'});
  await access('patientAdmissions/' + idA,userA.idToken,200);
  await access('patientAdmissions/' + idB,userB.idToken,200);
  await access('patientAdmissions/' + idB,userA.idToken,403);
  await access('patientAdmissions/' + idA,userB.idToken,403);
  await access('patientRegistrations/' + idA,userA.idToken,403);
  await access('receptionData/demo',userA.idToken,403);
  await access('patientAdmissions/' + idA,token,403);
  await access('cloudRegistrationEmails/anything',token,403);
  await access('cloudActivationProofs/anything',token,403);

  const hits = [];
  for (let i = 0; i < 21; i++) hits.push(await service.enabledAndWithinLimit());
  assert(hits.includes(true) && hits.includes(false) && hits.at(-1) === false);
  assert.equal(deliveries.length,5,'No extra messages may be dispatched');
  assert.equal(await createAdmission(idA,'Fictional Alpha',token),403,'Registration mode must not enable admissions');
  await marker.update({status:'ready'});
  assert.equal(await createAdmission(idA,'Wrong name',token),403);
  assert.equal(await createAdmission(idA,'Fictional Alpha',token),200,'An enrolled patient can later enter the normal admission workflow');
  console.log('PASS multi-patient registration, private email correction, exact recipient routing, Firebase acceptance, expiry, replay, rate limit and cross-patient isolation.');
}

try {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  await verify();
} finally {
  await new Promise(resolve => server.close(resolve));
  await db.terminate();
  await deleteApp(app);
}
