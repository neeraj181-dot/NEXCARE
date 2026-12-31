import assert from 'node:assert/strict';
import {deleteApp, initializeApp} from 'firebase/app';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDocFromServer, getDocsFromServer,
  getFirestore, limit, orderBy, query, serverTimestamp, setDoc, terminate, updateDoc, where, writeBatch,
} from 'firebase/firestore';

const projectId = 'demo-nexcare-cloud-rules';
const host = '127.0.0.1';
const port = 28080;
const mode = process.argv[2];
assert(['local', 'candidate'].includes(mode), 'Specify local or candidate rules on the dedicated emulator.');
const clients = [];

function client(uid, claims = {}) {
  const app = initializeApp({projectId, apiKey:'demo-emulator-only'}, `rules-test-${clients.length}`);
  const db = getFirestore(app);
  const mockUserToken = uid === 'owner' ? 'owner' : uid ? {sub:uid, email:`${uid}@example.invalid`, email_verified:true, ...claims} : undefined;
  connectFirestoreEmulator(db, host, port, {mockUserToken});
  clients.push({app, db});
  return db;
}

const owner = client('owner');
const get = (db, path) => getDocFromServer(doc(db, path));
const set = (db, path, data) => setDoc(doc(db, path), data);
const update = (db, path, data) => updateDoc(doc(db, path), data);
const p = 'P-90001';
const other = 'P-90002';
const stay = 'fictional-stay';
const clinical = `clinical/${p}/admissions/${stay}`;
const prescription = `${clinical}/prescriptions/rx1`;
const workflow = `dischargeWorkflow/${p}/stays/${stay}`;
const summary = `${clinical}/discharge/summary`;
const history = `patientDischarges/${p}/stays/${stay}`;
const alert = 'wardMonitoring/Ward A/alerts/event1';
const readiness = 'nexcareMeta/readiness';
let assertions = 0;

async function allow(label, action) {
  try { await action(); } catch (error) { throw new Error(`${label}: expected access (${error.code})`, {cause:error}); }
  assertions++;
}

async function deny(label, action) {
  await assert.rejects(action, {code:'permission-denied'}, label);
  assertions++;
}

async function seed() {
  assert(!(await get(owner, readiness)).exists(), 'Start a fresh dedicated rules emulator.');
  const batch = writeBatch(owner);
  const profiles = {reception:'reception', head:'head-nurse', nurseA:'nurse', nurseB:'nurse',
    doctorA:'doctor', doctorB:'doctor', pharmacy:'pharmacy', patient:'patient', other:'patient'};
  for (const [uid, role] of Object.entries(profiles)) {
    const profile = {uid, email:`${uid}@example.invalid`, name:uid};
    batch.set(doc(owner, `staff/${uid}`), {...profile, role, pilot:true});
    if (role === 'nurse') batch.set(doc(owner, `nurseRoster/${uid}`), {...profile, ward:uid === 'nurseA' ? 'Ward A' : 'Ward B'});
    if (['doctor', 'pharmacy'].includes(role)) batch.set(doc(owner, `${role}Roster/${uid}`), profile);
    if (role === 'patient') {
      const id = uid === 'patient' ? p : other;
      batch.set(doc(owner, `patientRoster/${uid}`), {...profile, patient:id});
      batch.set(doc(owner, `cloudPatientBindings/${id}`), {uid});
    }
  }
  const placement = {id:stay, patient:p, patientName:'Fictional Pilot', status:'occupied', ward:'Ward A',
    bed:'A-101', nurseUid:'nurseA', doctorUid:'doctorA', doctor:'doctorA'};
  const fixtures = {
    [readiness]:{projectId:'nexcare-33d19', schemaVersion:2, environment:'fictional-pilot', status:'ready'},
    'receptionData/demo':{patients:[{id:p, name:'Fictional Pilot'}]},
    'inventory/batch1':{name:'Fictional medicine', quantity:40, expiresAt:Date.now()+86_400_000},
    'inventory/expired':{name:'Fictional medicine', quantity:40, expiresAt:Date.now()-86_400_000},
    [`placements/${p}`]:placement, [`stays/${stay}`]:{patient:p, bed:'A-101'},
    'wardBeds/A-101':{patient:p, status:'occupied', ward:'Ward A', room:'101'},
    [`patientAdmissions/${p}`]:{stayId:stay, status:'occupied'}, [`patientAdmissions/${other}`]:{stayId:stay, status:'occupied'},
    [`nurseAssignments/${p}`]:{patient:p, ward:'Ward A', nurseUid:'nurseA', stayId:stay, status:'occupied'},
    [`doctorAssignments/${p}`]:{patient:p, doctorUid:'doctorA', stayId:stay, status:'occupied'},
    [`${clinical}/notes/private`]:{note:'Fictional private note'}, [`${clinical}/observations/first`]:{pulseBpm:70},
    [alert]:{kind:'possible-fall', source:'synthetic', detectedAt:new Date(), acknowledgedAt:null, acknowledgedBy:null},
  };
  for (const [path, value] of Object.entries(fixtures)) batch.set(doc(owner, path), value);
  await batch.commit();
}

function atomic(db, changes) {
  const batch = writeBatch(db);
  for (const [operation, path, data] of changes) batch[operation](doc(db, path), data);
  return batch.commit();
}

async function verify() {
  await seed();
  const anon = client();
  const unassigned = client('unassigned');
  const reception = client('reception');
  const head = client('head');
  const nurseA = client('nurseA');
  const nurseB = client('nurseB');
  const mismatchedNurse = client('nurseA', {email:'wrong@example.invalid'});
  const doctorA = client('doctorA');
  const doctorB = client('doctorB');
  const pharmacy = client('pharmacy');
  const patient = client('patient');
  const unverified = client('patient', {email_verified:false});

  await allow('own staff profile', () => get(reception, 'staff/reception'));
  await deny('another staff profile', () => get(reception, 'staff/head'));
  await deny('client role creation', () => set(unassigned, 'staff/unassigned', {role:'head-nurse'}));
  await deny('client role modification', () => update(reception, 'staff/reception', {role:'head-nurse'}));
  await deny('client roster modification', () => update(nurseA, 'nurseRoster/nurseA', {ward:'Ward B'}));
  await allow('Reception registry', () => get(reception, 'receptionData/demo'));
  await deny('Head Nurse private registry', () => get(head, 'receptionData/demo'));
  await deny('unauthenticated registry', () => get(anon, 'receptionData/demo'));
  await deny('unmatched collection', () => get(head, 'unknown/doc'));
  await allow('assigned nurse records', () => get(nurseA, `${clinical}/observations/first`));
  await deny('cross-ward vitals', () => get(nurseB, `${clinical}/observations/first`));
  await deny('wrong roster email', () => get(mismatchedNurse, `${clinical}/observations/first`));
  await allow('assigned nurse routed query', () => getDocsFromServer(query(collection(nurseA, 'nurseAssignments'),
    where('nurseUid', '==', 'nurseA'), where('ward', '==', 'Ward A'), where('status', '==', 'occupied'))));
  await allow('assigned doctor routed query', () => getDocsFromServer(query(collection(doctorA, 'doctorAssignments'),
    where('doctorUid', '==', 'doctorA'), where('status', '==', 'occupied'))));
  await allow('patient own admission', () => get(patient, `patientAdmissions/${p}`));
  await deny('another patient admission', () => get(patient, `patientAdmissions/${other}`));
  await deny('patient private clinical note', () => get(patient, `${clinical}/notes/private`));
  await deny('patient binding write', () => set(patient, `cloudPatientBindings/${p}`, {uid:'patient'}));
  await deny('patient role roster write', () => update(patient, 'patientRoster/patient', {patient:other}));
  if (mode === 'candidate') {
    await allow('public readiness marker', () => get(anon, readiness));
    await deny('client readiness write', () => update(head, readiness, {status:'ready'}));
    await deny('unverified patient email', () => get(unverified, `patientAdmissions/${p}`));
    await update(owner, `cloudPatientBindings/${p}`, {uid:'other'});
    await deny('mismatched patient binding', () => get(patient, `patientAdmissions/${p}`));
    await update(owner, `cloudPatientBindings/${p}`, {uid:'patient'});
    await deny('cloud registry client replacement', () => update(reception, 'receptionData/demo', {patients:[{id:p,name:'Changed'}]}));
    await deny('cloud profile with wrong token email', () => get(client('reception', {email:'other@example.invalid'}), 'staff/reception'));
    await update(owner, 'staff/reception', {pilot:false});
    await deny('non-pilot staff registry', () => get(reception, 'receptionData/demo'));
    await update(owner, 'staff/reception', {pilot:true});
    await update(owner, readiness, {status:'staff-verification'});
    await allow('staff verification role', () => get(nurseA, 'staff/nurseA'));
    await allow('staff verification own roster', () => get(nurseA, 'nurseRoster/nurseA'));
    await deny('staff verification other roster', () => get(nurseA, 'nurseRoster/nurseB'));
    await deny('staff verification clinical access', () => get(nurseA, `${clinical}/observations/first`));
    await deny('staff verification patient session', () => get(patient, 'staff/patient'));
    await update(owner, readiness, {status:'patient-verification'});
    await allow('patient verification own admission', () => get(patient, `patientAdmissions/${p}`));
    await allow('patient verification receptionist registry', () => get(reception, 'receptionData/demo'));
    await allow('patient verification staff profile', () => get(nurseA, 'staff/nurseA'));
    await allow('patient verification own staff roster', () => get(nurseA, 'nurseRoster/nurseA'));
    await deny('patient verification nurse registry', () => get(nurseA, 'receptionData/demo'));
    await deny('patient verification receptionist stays', () => get(reception, `stays/${stay}`));
    await deleteDoc(doc(owner, 'receptionData/demo'));
    const fictional = {id:'P-1001',name:'Pilot Registration',age:'40',phone:'2025550100',gender:'Unspecified',email:'pilot@example.invalid'};
    await deny('nurse cannot create pilot registry', () => set(nurseA, 'receptionData/demo', {patients:[fictional]}));
    await deny('pilot registry cannot contain two people', () => set(reception, 'receptionData/demo', {patients:[fictional,fictional]}));
    await deny('pilot registry requires the exact ID', () => set(reception, 'receptionData/demo', {patients:[{...fictional,id:other}]}));
    await deny('pilot registry requires an email', () => set(reception, 'receptionData/demo', {patients:[{...fictional,email:''}]}));
    await allow('reception creates the single pilot registration', () => set(reception, 'receptionData/demo', {patients:[fictional]}));
    await deny('reception cannot replace the pilot inbox', () => set(reception, 'receptionData/demo', {patients:[{...fictional,email:'other@example.invalid'}]}));
    await deny('reception cannot delete the pilot registration', () => deleteDoc(doc(reception,'receptionData/demo')));
    await update(owner, readiness, {status:'ready'});
  } else {
    await deny('local readiness namespace', () => get(anon, readiness));
  }

  if (mode === 'candidate') {
    const ward = 'Ward A', bed = 'A-101', room = '101', patientName = 'Fictional Pilot';
    const q = `placements/${p}`, visit = `stays/${stay}`, view = `patientAdmissions/${p}`;
    const nursePath = `nurseAssignments/${p}`, doctorPath = `doctorAssignments/${p}`;
    for (const path of [q,visit,view,nursePath,doctorPath]) await deleteDoc(doc(owner,path));
    await set(owner,`patientRegistrations/${p}`,{id:p,name:patientName});
    await set(owner,`wardBeds/${bed}`,{patient:'',status:'ready',ward,room});
    const base = {id:stay,patient:p,type:'Routine',time:'2026-08-23T15:30'};
    const request = [['set',visit,{...base,reference:'Fictional authorization',authorized:true,createdAt:serverTimestamp()}],
      ['set',q,{...base,patientName,status:'waiting',ward:'',room:'',bed:''}]];
    await deny('nurse cannot open a reception request', () => atomic(nurseA,request));
    await allow('reception makes an atomic bed request', () => atomic(reception,request));
    await deny('reception cannot approve placement', () => update(reception,q,{ward,room,status:'verified'}));
    await allow('head nurse verifies placement', () => update(head,q,{ward,room,status:'verified'}));
    const patientView = {stayId:stay,ward,bed,doctor:'',status:'occupied'};
    const admit = [['update',q,{bed,status:'occupied'}],['update',`wardBeds/${bed}`,{patient:p,status:'occupied'}],
      ['update',visit,{bed,ward,assignedRoom:room,confirmedAt:serverTimestamp()}],['set',view,patientView]];
    await deny('admission without all paired documents', () => atomic(head,admit.slice(0,3)));
    await allow('head nurse completes atomic admission', () => atomic(head,admit));
    const nurseAssignment = uid => [['update',q,{nurse:uid,nurseUid:uid,nurseAssignedBy:'head',nurseAssignedAt:serverTimestamp()}],
      ['set',nursePath,{patient:p,patientName,ward,bed,nurseUid:uid,stayId:stay,status:'occupied'}]];
    await deny('head nurse cannot assign an out-of-ward nurse', () => atomic(head,nurseAssignment('nurseB')));
    await allow('head nurse assigns the ward nurse', () => atomic(head,nurseAssignment('nurseA')));
    await allow('head nurse assigns doctor and updates patient view', () => atomic(head,[
      ['update',q,{doctor:'doctorA',doctorUid:'doctorA',doctorAssignedBy:'head',doctorAssignedAt:serverTimestamp(),instructionConfirmed:true}],
      ['set',doctorPath,{patient:p,patientName,ward,bed,doctorUid:'doctorA',stayId:stay,status:'occupied'}],
      ['set',view,{...patientView,doctor:'doctorA'}],
    ]));
    const observation = uid => ({patient:p,stayId:stay,authorUid:uid,authorName:uid,recordedAt:serverTimestamp(),
      temperatureC:37,pulseBpm:70,breathsPerMin:16,systolic:120,diastolic:80,spo2:99,notes:'Fictional observation'});
    await deny('cross-ward observation write', () => set(nurseB,`${clinical}/observations/second`,observation('nurseB')));
    await allow('assigned nurse records vital signs', () => set(nurseA,`${clinical}/observations/second`,observation('nurseA')));
    await allow('assigned doctor reads recorded vital signs', () => get(doctorA,`${clinical}/observations/second`));
    await deny('unassigned doctor cannot read recorded vital signs', () => get(doctorB,`${clinical}/observations/second`));
  }

  const draft = {patient:p, stayId:stay, authorUid:'doctorA', authorName:'doctorA', recordedAt:serverTimestamp(),
    medicine:'Fictional medicine', instructions:'Fictional directions', status:'Draft'};
  await deny('unassigned doctor draft', () => set(doctorB, prescription, {...draft, authorUid:'doctorB', authorName:'doctorB'}));
  await allow('assigned doctor draft', () => set(doctorA, prescription, draft));
  await deny('patient draft read', () => get(patient, prescription));
  await deny('pharmacy draft read', () => get(pharmacy, prescription));
  const issue = {status:'Issued', quantity:4, batch:'batch1', issuedAt:serverTimestamp()};
  const order = {id:'rx1', patient:p, stayId:stay, medicine:draft.medicine, instructions:draft.instructions,
    issuedBy:'doctorA', issuer:'doctorA', ...issue};
  await deny('issuing without queue write', () => update(doctorA, prescription, issue));
  if (mode === 'candidate') {
    await deny('issuing from expired stock', () => atomic(doctorA, [
      ['update', prescription, {...issue, batch:'expired'}], ['set', 'pharmacyOrders/rx1', {...order, batch:'expired'}],
    ]));
  }
  await allow('doctor atomic issue', () => atomic(doctorA, [['update', prescription, issue], ['set', 'pharmacyOrders/rx1', order]]));
  await allow('patient issued prescription', () => get(patient, prescription));
  await allow('patient issued prescription query', () => getDocsFromServer(query(collection(patient, `${clinical}/prescriptions`),
    where('status', 'in', ['Issued', 'Dispensed']))));
  await allow('pharmacy issued queue', () => get(pharmacy, 'pharmacyOrders/rx1'));
  await deny('nurse issued prescription', () => get(nurseA, prescription));
  const dispense = {status:'Dispensed', dispensedAt:serverTimestamp(), dispensedBy:'pharmacy', pharmacist:'pharmacy'};
  const fill = [['update', 'pharmacyOrders/rx1', dispense], ['update', prescription, dispense],
    ['update', 'inventory/batch1', {quantity:36, lastOrder:'rx1'}]];
  await deny('inventory debit without dispensing', () => update(pharmacy, 'inventory/batch1', {quantity:36, lastOrder:'rx1'}));
  await allow('atomic pharmacy dispensing', () => atomic(pharmacy, fill));
  const handPath=clinical+'/handwrittenPrescriptions/receipt-check';
  const hand={patient:p, stayId:stay, authorUid:'doctorA',authorName:'doctorA',recordedAt:serverTimestamp(),status:'Signed',image:'data:image/png;base64,AAAA'};
  const shared={id:'receipt-check',patient:p,patientName:'Fictional Pilot',stayId:stay,authorUid:'doctorA',authorName:'doctorA',signedAt:serverTimestamp(),sharedAt:serverTimestamp(),status:'Needs review',image:hand.image};
  await allow('atomic handwritten send',()=>atomic(doctorA,[['set',handPath,hand],['set','pharmacyHandwritten/receipt-check',shared]]));
  await allow('author checks confirmed Pharmacy delivery',()=>get(doctorA,'pharmacyHandwritten/receipt-check'));
  await deny('other doctor cannot check delivery',()=>get(doctorB,'pharmacyHandwritten/receipt-check'));
  await deny('nurse cannot read shared sheet',()=>get(nurseA,'pharmacyHandwritten/receipt-check'));
  await deny('patient cannot read shared queue',()=>get(patient,'pharmacyHandwritten/receipt-check'));
  await deny('anonymous cannot read shared queue',()=>get(anon,'pharmacyHandwritten/receipt-check'));
  await deny('doctor cannot list pharmacy queue',()=>getDocsFromServer(collection(doctorA,'pharmacyHandwritten')));
  await deny('doctor cannot send duplicate',()=>set(doctorA,'pharmacyHandwritten/receipt-check',shared));
  await allow('pharmacist gets shared sheet',()=>get(pharmacy,'pharmacyHandwritten/receipt-check'));
  await allow('pharmacist marks review',()=>update(pharmacy,'pharmacyHandwritten/receipt-check',{status:'Reviewed',reviewedAt:serverTimestamp(),reviewedBy:'pharmacy'}));
  await allow('doctor confirms after review',()=>get(doctorA,'pharmacyHandwritten/receipt-check'));

  const expiry = (Math.floor(Date.now()/86400000)+30)*86400000;
  const data = {batch:'QA-RECEIPT',name:'Fictional test medicine',quantity:20,expiresAt:expiry,supplier:'Demo supplier',reference:'QA',receivedBy:'pharmacy',receivedAt:serverTimestamp()};
  const newStock={batch:data.batch,name:data.name,quantity:20,expiresAt:expiry,lastReceipt:'receipt1'};
  const receipt1=[['set','inventory/QA-RECEIPT',newStock],['set','inventoryReceipts/receipt1',data]];
  await deny('unauthenticated receipt',()=>atomic(anon,receipt1));
  await deny('nonpharmacist receipt',()=>atomic(nurseA,receipt1));
  await deny('standalone stock create',()=>set(pharmacy,'inventory/QA-RECEIPT',newStock));
  await deny('standalone receipt create',()=>set(pharmacy,'inventoryReceipts/receipt1',data));
  await deny('forged receiver',()=>atomic(pharmacy,[receipt1[0],['set','inventoryReceipts/receipt1',{...data,receivedBy:'doctorA'}]]));
  await deny('incorrect quantity',()=>atomic(pharmacy,[['set','inventory/QA-RECEIPT',{...newStock,quantity:21}],receipt1[1]]));
  await allow('new batch with receipt',()=>atomic(pharmacy,receipt1));
  await deny('direct increment',()=>update(pharmacy,'inventory/QA-RECEIPT',{quantity:21}));
  await deny('receipt replay',()=>atomic(pharmacy,receipt1));
  await deny('receipt edit',()=>update(pharmacy,'inventoryReceipts/receipt1',{quantity:999}));
  await deny('patient receipt read',()=>get(patient,'inventoryReceipts/receipt1'));
  await deny('anonymous receipt list',()=>getDocsFromServer(collection(anon,'inventoryReceipts')));
  await allow('pharmacist receipt read',()=>get(pharmacy,'inventoryReceipts/receipt1'));
  const nextReceipt=[['update','inventory/QA-RECEIPT',{quantity:25,lastReceipt:'receipt2'}],['set','inventoryReceipts/receipt2',{...data,quantity:5}]];
  await allow('restock existing batch',()=>atomic(pharmacy,nextReceipt));
  await deny('repeat restock',()=>atomic(pharmacy,nextReceipt));
  await deny('invalid negative receipt',()=>atomic(pharmacy,[['update','inventory/QA-RECEIPT',{quantity:24,lastReceipt:'receipt3'}],['set','inventoryReceipts/receipt3',{...data,quantity:-1}]]));
  await deny('wrong medicine receipt',()=>atomic(pharmacy,[['update','inventory/QA-RECEIPT',{quantity:30,lastReceipt:'receipt3'}],['set','inventoryReceipts/receipt3',{...data,quantity:5,name:'Different medicine'}]]));
  assert.equal((await get(pharmacy,'inventory/QA-RECEIPT')).data().quantity,25);

  await deny('repeat dispensing', () => atomic(pharmacy, fill));
  await allow('nurse dispensed prescription', () => get(nurseA, prescription));

  const authorized = {patient:p, stayId:stay, status:'authorized', authorizedBy:'doctorA', authorizedAt:serverTimestamp()};
  const dischargeSummary = {patient:p, stayId:stay, authorizedBy:'doctorA', authorizedAt:serverTimestamp(),
    doctor:'doctorA', summary:'Fictional discharge summary', followUp:'Fictional follow-up', medications:[]};
  await deny('doctor authorization without summary', () => set(doctorA, workflow, authorized));
  await allow('doctor atomic discharge authorization', () => atomic(doctorA, [['set', workflow, authorized], ['set', summary, dischargeSummary]]));
  await deny('patient discharge summary before release', () => get(patient, summary));
  const readyData = uid => ({status:'ready', readyBy:uid, readyAt:serverTimestamp(), checks:{care:true, medicines:true, handover:true}});
  await deny('cross-ward discharge readiness', () => update(nurseB, workflow, readyData('nurseB')));
  await allow('assigned nurse discharge readiness', () => update(nurseA, workflow, readyData('nurseA')));
  const discharged = {dischargedBy:'head', dischargedAt:serverTimestamp()};
  const release = [['update', workflow, {status:'discharged', ...discharged}], ['update', `placements/${p}`, {status:'released'}],
    ['update', 'wardBeds/A-101', {status:'cleaning', patient:''}], ['update', `stays/${stay}`, {released:true, ...discharged}],
    ['set', history, {dischargedAt:serverTimestamp()}], ['set', `pharmacyClosures/${p}/stays/${stay}`, {closed:true}],
    ['set', `patientAdmissions/${p}`, {status:'released'}], ['update', `nurseAssignments/${p}`, {status:'released'}],
    ['update', `doctorAssignments/${p}`, {status:'released'}]];
  await deny('incomplete Head Nurse release', () => atomic(head, release.slice(0, 4)));
  await allow('atomic Head Nurse discharge', () => atomic(head, release));
  await allow('patient released discharge summary', () => get(patient, summary));
  await deny('another patient discharge summary', () => get(client('other'), summary));
  await deny('former nurse clinical access after discharge', () => get(nurseA, `${clinical}/observations/first`));

  await deny('unauthenticated alert', () => get(anon, alert));
  await deny('cross-ward alert', () => get(nurseB, alert));
  await allow('Head Nurse alert read', () => get(head, alert));
  await allow('own-ward bounded alert list', () => getDocsFromServer(query(collection(nurseA, 'wardMonitoring/Ward A/alerts'),
    orderBy('detectedAt', 'desc'), limit(50))));
  await deny('unbounded alert list', () => getDocsFromServer(collection(nurseA, 'wardMonitoring/Ward A/alerts')));
  await deny('client originating alert', () => set(nurseA, 'wardMonitoring/Ward A/alerts/new', {kind:'possible-fall'}));
  const ack = uid => ({acknowledgedAt:serverTimestamp(), acknowledgedBy:uid});
  await deny('Head Nurse alert acknowledgement', () => update(head, alert, ack('head')));
  await deny('cross-ward alert acknowledgement', () => update(nurseB, alert, ack('nurseB')));
  await allow('own-ward alert acknowledgement', () => update(nurseA, alert, ack('nurseA')));
  await deny('repeat alert acknowledgement', () => update(nurseA, alert, ack('nurseA')));
  if (mode === 'candidate') {
    const detector = client('detector', {firebase:{sign_in_provider:'password'}});
    await set(owner,'wardDetectorWriters/detector',{uid:'detector',email:'detector@example.invalid',ward:'Ward A',enabled:true});
    const lease = {mode:'recorded',leaseId:'a'.repeat(32),expiresAt:new Date(Date.now()+15_000)};
    const wardPath = 'wardMonitoring/Ward A';
    const recordedPath = wardPath + '/alerts/clip-' + 'b'.repeat(32) + '-1';
    const recorded = {kind:'possible-fall',source:'recorded',detectedAt:serverTimestamp(),acknowledgedAt:null,acknowledgedBy:null};
    await deny('detector cannot publish without a lease', () => set(detector,recordedPath,recorded));
    await deny('detector cannot lease another ward', () => set(detector,'wardMonitoring/Ward B',lease));
    await allow('detector claims its designated ward', () => set(detector,wardPath,lease));
    await deny('active lease cannot be replaced by another process', () => set(detector,wardPath,{...lease,leaseId:'c'.repeat(32)}));
    await deny('detector cannot attach identifying fields', () => set(detector,recordedPath,{...recorded,patient:'fictional'}));
    await deny('detector cannot publish without renewing its lease atomically', () => set(detector,recordedPath,recorded));
    await allow('detector writes only alert metadata with a renewed lease', () => atomic(detector,[
      ['update',wardPath,{expiresAt:new Date(Date.now()+18_000)}], ['set',recordedPath,recorded],
    ]));
    await deny('detector cannot overwrite an existing alert', () => set(detector,recordedPath,recorded));
    await allow('assigned ward nurse sees cloud detector alert', () => get(nurseA,recordedPath));
    await deny('other ward nurse cannot see cloud detector alert', () => get(nurseB,recordedPath));
    await deny('detector cannot read clinical data', () => get(detector,'receptionData/demo'));
    await deny('detector cannot acknowledge an alert', () => update(detector,recordedPath,ack('detector')));
    await allow('assigned ward nurse acknowledges cloud detector alert', () => update(nurseA,recordedPath,ack('nurseA')));
    await deny('detector cannot publish alert with mismatched source', () => atomic(detector,[
      ['update',wardPath,{expiresAt:new Date(Date.now()+19_000)}],
      ['set',wardPath+'/alerts/live-'+'d'.repeat(32)+'-1',{...recorded,source:'live'}],
    ]));
    await allow('detector releases its ward lease cleanly on stop', () => update(detector,wardPath,{
      mode:'disconnected', leaseId:'a'.repeat(32), expiresAt:new Date(Date.now()-5_000),
    }));
    await update(owner,'wardDetectorWriters/detector',{uid:'detector',email:'detector@example.invalid',ward:'Ward A',enabled:false});
    await deny('disabled detector writer cannot claim a lease', () => set(detector,wardPath,lease));
  }
  console.log(`${mode}: ${assertions} Firestore authorization assertions passed.`);
}

try {
  await verify();
} finally {
  await Promise.all(clients.map(async ({app, db}) => { await terminate(db); await deleteApp(app); }));
}

