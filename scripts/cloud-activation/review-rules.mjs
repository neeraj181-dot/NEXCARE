import {readFileSync} from 'node:fs';

// Prints a candidate for review or a separate test emulator. Never deploys.
const local = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
function replaceOnce(text, before, after) {
  if (text.split(before).length !== 2) throw Error('Local rules changed. Review the cloud patch before regenerating.');
  return text.replace(before, after);
}
const metadata = `    match /nexcareMeta/readiness {
      allow get: if resource.data.keys().hasOnly(['projectId','schemaVersion','environment','status'])
        && resource.data.projectId == 'nexcare-33d19'
        && resource.data.schemaVersion == 2
        && resource.data.environment == 'fictional-pilot' && resource.data.status == 'ready';
    }
    // Admin SDK only. These paths have no client exceptions.
    match /cloudActivation/{id} { allow read, write: if false; }
    match /cloudActivationLimits/{id} { allow read, write: if false; }
    match /cloudPatientBindings/{id} { allow read, write: if false; }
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
const withMetadata = replaceOnce(local, '    function role() {', metadata + '    function role() {');
process.stdout.write(replaceOnce(withMetadata, oldOwnership, ownership));
