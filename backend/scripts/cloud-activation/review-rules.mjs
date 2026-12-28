import {readFileSync} from 'node:fs';

// Prints a candidate for review or a separate test emulator. Never deploys.
const local = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
function replaceOnce(text, before, after) {
  if (text.split(before).length !== 2) throw Error(`Cloud rules patch could not match ${before.trim().split('\n')[0]}.`);
  return text.replace(before, () => after);
}
const metadata = `    // Readiness contains only project, schema, environment and rollout state.
    function pilotState(d) {
      return d.keys().hasOnly(['projectId','schemaVersion','environment','status'])
        && d.projectId == 'nexcare-33d19' && d.schemaVersion == 2 && d.environment == 'fictional-pilot'
        && d.status in ['staff-verification','patient-verification','patient-registration','reception-admission','ready'];
    }
    function pilotStage() {
      let d = get(/databases/$(database)/documents/nexcareMeta/readiness).data;
      return pilotState(d) ? d.status : '';
    }
    function pilotIdentity() {
      let d = get(/databases/$(database)/documents/staff/$(request.auth.uid)).data;
      return d.pilot == true && d.uid == request.auth.uid && d.email == request.auth.token.email ? d.role : '';
    }
    function verifyingStaff(expected, d) {
      return request.auth != null && pilotStage() in ['staff-verification','patient-verification','patient-registration','reception-admission'] && pilotIdentity() == expected
        && d.uid == request.auth.uid && d.email == request.auth.token.email;
    }
    function pilotReception() {
      return request.auth != null && pilotStage() == 'patient-verification' && pilotIdentity() == 'reception';
    }
    function registrationReception() {
      return request.auth != null && pilotStage() in ['patient-registration','reception-admission','ready'] && pilotIdentity() == 'reception';
    }
    function validPilotPatient(p) {
      return p is map && p.keys().hasOnly(['id','name','age','phone','gender','email'])
        && p.id == 'P-1001' && p.name is string && p.name.size() > 0 && p.name.size() <= 80
        && p.age is string && p.age.matches('^(0|[1-9][0-9]?|1[01][0-9]|120)$')
        && p.phone is string && p.phone.matches('^[0-9]{7,15}$')
        && p.gender in ['Unspecified','Female','Male','Other']
        && p.email is string && p.email.size() <= 254
        && p.email.matches('^[a-z0-9.!#$%&*+/=?^_{|}~-]+@[a-z0-9.-]+[.][a-z0-9-]+$');
    }
    function validPilotRegistry(d) {
      return d.keys().hasOnly(['patients']) && d.patients is list && d.patients.size() == 1
        && validPilotPatient(d.patients[0]);
    }
    function approvedRegistration(id, name) {
      let path = /databases/$(database)/documents/patientRegistrations/$(id);
      return exists(path) ? get(path).data.id == id && get(path).data.name == name : legacyRegistration(id,name);
    }
    function legacyRegistration(id, name) {
      let patients = get(/databases/$(database)/documents/receptionData/demo).data.patients;
      return patients is list && patients.size() == 1 && patients[0].id == id && patients[0].name == name;
    }
    match /nexcareMeta/readiness {
      allow get: if pilotState(resource.data);
    }
    // Admin SDK only. These paths have no client exceptions.
    match /cloudActivation/{id} { allow read, write: if false; }
    match /cloudActivationLimits/{id} { allow read, write: if false; }
    match /cloudPatientBindings/{id} { allow read, write: if false; }
    match /cloudActivationProofs/{id} { allow read, write: if false; }
    match /cloudRegistrationEmails/{id} { allow read, write: if false; }
    match /cloudRegistrationCounters/{id} { allow read, write: if false; }
    match /patientRegistrations/{id} { allow read: if registrationReception(); }
`;
const ownership = `    function owns(p) {
      return request.auth != null && request.auth.token.email_verified == true && role() == 'patient'
        && get(/databases/$(database)/documents/patientRoster/$(request.auth.uid)).data.uid == request.auth.uid
        && get(/databases/$(database)/documents/patientRoster/$(request.auth.uid)).data.patient == p
        && get(/databases/$(database)/documents/patientRoster/$(request.auth.uid)).data.email == request.auth.token.email
        && get(/databases/$(database)/documents/cloudPatientBindings/$(p)).data.uid == request.auth.uid;
    }
`;
const oldOwnership = `    function owns(p) {
      return request.auth != null && role() == 'patient'
        && get(/databases/$(database)/documents/patientRoster/$(request.auth.uid)).data.patient == p
        && get(/databases/$(database)/documents/patientRoster/$(request.auth.uid)).data.email == request.auth.token.email;
    }
`;
const oldRole = `    function role() {
      return get(/databases/$(database)/documents/staff/$(request.auth.uid)).data.role;
    }
`;
const cloudRole = `    function role() {
      let stage = pilotStage();
      let assigned = pilotIdentity();
      return stage == 'ready'
        || (stage in ['patient-verification','patient-registration'] && assigned == 'patient')
        || (stage == 'reception-admission' && assigned in ['reception','head-nurse','patient'])
        ? assigned : '';
    }
`;
const patch = [
  [oldRole, metadata + cloudRole],
  [`    match /wardMonitoring/{ward} {`, `    match /wardDetectorWriters/{uid} { allow read, write: if false; }
    match /wardMonitoring/{ward} {
      function detectorWriter() {
        let path = /databases/$(database)/documents/wardDetectorWriters/$(request.auth.uid);
        return request.auth != null && knownWard() && pilotStage() == 'ready'
          && request.auth.token.firebase.sign_in_provider == 'password' && exists(path)
          && get(path).data.uid == request.auth.uid && get(path).data.email == request.auth.token.email
          && get(path).data.ward == ward && get(path).data.enabled == true;
      }
      function validDetectorLease(d) {
        return d.keys().hasOnly(['mode','expiresAt','leaseId']) && d.leaseId is string
          && d.leaseId.matches('^[a-f0-9]{32}$') && d.expiresAt is timestamp
          && ((d.mode in ['recorded','live'] && d.expiresAt > request.time
            && d.expiresAt <= request.time + duration.value(20,'s'))
          || (d.mode == 'disconnected' && d.expiresAt <= request.time));
      }
      allow get: if detectorWriter();
      allow create: if detectorWriter() && validDetectorLease(request.resource.data)
        && request.resource.data.mode in ['recorded','live'];
      allow update: if detectorWriter() && validDetectorLease(request.resource.data)
        && ((resource.data.get('leaseId','') == request.resource.data.leaseId
            && resource.data.mode in ['recorded','live'])
          || (resource.data.expiresAt <= request.time && request.resource.data.mode in ['recorded','live']));`],
  [`      match /alerts/{eventId} {`, `      match /alerts/{eventId} {
        function validDetectorAlert(d) {
          let path = /databases/$(database)/documents/wardMonitoring/$(ward);
          let lease = get(path).data;
          let renewed = getAfter(path).data;
          return eventId.matches('^(clip|live)-[a-f0-9]{32}-[1-9][0-9]{0,7}$')
            && d.keys().hasOnly(['kind','source','detectedAt','acknowledgedAt','acknowledgedBy'])
            && d.kind == 'possible-fall' && d.acknowledgedAt == null && d.acknowledgedBy == null
            && d.detectedAt is timestamp && d.detectedAt >= request.time - duration.value(1,'m')
            && d.detectedAt <= request.time + duration.value(5,'s') && lease.expiresAt > request.time
            && d.source in ['recorded','live'] && d.source == lease.mode
            && renewed.leaseId == lease.leaseId && renewed.mode == lease.mode && renewed.expiresAt > lease.expiresAt
            && ((d.source == 'recorded' && eventId.matches('^clip-.*'))
              || (d.source == 'live' && eventId.matches('^live-.*')));
        }
        allow create: if detectorWriter() && validDetectorAlert(request.resource.data);`],
  [oldOwnership, ownership],
  ['      allow get: if request.auth != null && request.auth.uid == uid;','      allow get: if request.auth != null && request.auth.uid == uid\n        && (role() != \'\' || verifyingStaff(resource.data.role,resource.data) && resource.data.role != \'patient\');'],
  ['&& request.auth.uid == uid && nurse());','&& request.auth.uid == uid && (nurse() || verifyingStaff(\'nurse\',resource.data)));'],
  ['head() || (doctor() && request.auth.uid == uid);','head() || (request.auth != null && request.auth.uid == uid\n        && (doctor() || verifyingStaff(\'doctor\',resource.data)));'],
  ['pharmacist() && uid == request.auth.uid;','request.auth != null && uid == request.auth.uid\n        && (pharmacist() || verifyingStaff(\'pharmacy\',resource.data));'],
  // The one-record pilot registry can be created through Reception during patient verification.
  [`      allow get: if reception();
      allow update: if reception() && only(['patients']) && request.resource.data.patients is list
        && request.resource.data.patients.size() >= resource.data.patients.size()
        && request.resource.data.patients.size() <= 100;`, `      allow get: if reception() || pilotReception() || registrationReception();
      allow create: if pilotReception() && validPilotRegistry(request.resource.data);`],
  ["          && d.patient == patient && validId(d.id) && d.status == 'waiting'", `          && d.patient == patient && validId(d.id) && d.status == 'waiting'
          && approvedRegistration(patient,d.patientName)`],
  ["            && (!('medicines' in s) || (line in s.medicines && d.medicine == s.medicines[line].medicine && d.prescribed == s.medicines[line].prescribed))", "            && line in s.medicines && d.medicine == s.medicines[line].medicine && d.prescribed == s.medicines[line].prescribed"],
  ["            && get(stockPath(d.batch)).data.name == d.medicine", `            && get(stockPath(d.batch)).data.name == d.medicine
            && get(stockPath(d.batch)).data.expiresAt > request.time.toMillis()`],
];
process.stdout.write(patch.reduce((rules, [before, after]) => replaceOnce(rules, before, after), local));
