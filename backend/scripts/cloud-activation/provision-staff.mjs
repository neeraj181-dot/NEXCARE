import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {applicationDefault, deleteApp, initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {ROSTER_COLLECTION_BY_ROLE, STAFF_ACCOUNTS} from '../staff-directory.mjs';
import {generateStrongPassword} from '../staff-password.mjs';

const projectId = 'nexcare-33d19';
export const STAFF_VERIFICATION_MARKER = Object.freeze({
  projectId, schemaVersion:2, environment:'fictional-pilot', status:'staff-verification',
});

class CloudProvisioningError extends Error {
  name = 'CloudProvisioningError';
}

function windowsProtection(value, decrypt = false) {
  const operation = decrypt
    ? '$bytes = [Convert]::FromBase64String($inputText); $bytes = [Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, $scope); [Console]::Write([Text.Encoding]::UTF8.GetString($bytes))'
    : '$bytes = [Text.Encoding]::UTF8.GetBytes($inputText); $bytes = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, $scope); [Console]::Write([Convert]::ToBase64String($bytes))';
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
    "$ErrorActionPreference = 'Stop'", 'Add-Type -AssemblyName System.Security',
    '$inputText = [Console]::In.ReadToEnd()', '$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser', operation,
  ].join('; ')], {input:value, encoding:'utf8', timeout:15000, windowsHide:true});
  if (result.status !== 0 || !result.stdout) throw new CloudProvisioningError('Windows credential protection failed.');
  return result.stdout;
}

export function readCloudStaffHandoff(path) {
  const state = JSON.parse(windowsProtection(readFileSync(path, 'utf8'), true));
  if (state.projectId !== projectId || state.accounts?.length !== STAFF_ACCOUNTS.length ||
      new Set(state.accounts.map(row => row.uid)).size !== STAFF_ACCOUNTS.length ||
      new Set(state.accounts.map(row => row.password)).size !== STAFF_ACCOUNTS.length ||
      !STAFF_ACCOUNTS.every(({email}, i) => state.accounts[i]?.email === email &&
        /^nexcare-staff-[0-9a-f-]{36}$/.test(state.accounts[i].uid) && /^[\x21-\x7e]{20}$/.test(state.accounts[i].password))) {
    throw new CloudProvisioningError('The private handoff does not match the current fictional staff directory.');
  }
  return state.accounts;
}

function journal(path) {
  if (existsSync(path)) return readCloudStaffHandoff(path);
  const used = new Set();
  const accounts = STAFF_ACCOUNTS.map(({email}) => ({email, uid:`nexcare-staff-${randomUUID()}`, password:generateStrongPassword(used)}));
  const encrypted = windowsProtection(JSON.stringify({projectId, accounts}));
  writeFileSync(path, encrypted, {flag:'wx', mode:0o600});
  return accounts;
}

export async function provisionCloudStaff(repoRoot, operator) {
  if (process.platform !== 'win32') throw new CloudProvisioningError('Cloud staff handoff requires this Windows workstation.');
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST ||
      (operator && (operator.app.options.projectId !== projectId || operator.db.projectId !== projectId))) {
    throw new CloudProvisioningError('Staff provisioning requires a cloud-only connection to the approved project.');
  }
  const app = operator?.app ?? initializeApp({projectId, credential:applicationDefault()}, 'nexcare-staff-provisioning');
  const db = operator?.db ?? getFirestore(app);
  const auth = getAuth(app);
  try {
    const marker = db.doc('nexcareMeta/readiness');
    if (!isDeepStrictEqual((await marker.get()).data(), STAFF_VERIFICATION_MARKER)) {
      throw new CloudProvisioningError('Set the approved and deployed staff-verification marker before provisioning.');
    }
    const handoffPath = join(repoRoot, '.env.cloud-staff-credentials.local');
    const emails = STAFF_ACCOUNTS.map(({email}) => ({email}));
    const {users} = await auth.getUsers(emails);
    if (users.length && !existsSync(handoffPath)) throw new CloudProvisioningError('A staff email already exists. Review the collision before provisioning.');
    const credentials = journal(handoffPath);
    const planned = new Map(credentials.map(row => [row.email,row.uid]));
    if (users.some(user => planned.get(user.email) !== user.uid)) throw new CloudProvisioningError('A staff email is owned by an unrelated Auth UID.');
    const reception = await db.collection('staff').where('role','==','reception').get();
    const receptionist = STAFF_ACCOUNTS.findIndex(spec => spec.role === 'reception');
    if (reception.docs.some(doc => doc.id !== credentials[receptionist].uid)) throw new CloudProvisioningError('Another receptionist role already exists.');

    const existing = new Map(users.map(user => [user.uid,user]));
    for (const [index, spec] of STAFF_ACCOUNTS.entries()) {
      const {uid, email, password} = credentials[index];
      const account = existing.get(uid);
      if (account && (!account.emailVerified || account.displayName !== spec.name ||
        !account.providerData.some(provider => provider.providerId === 'password'))) {
        throw new CloudProvisioningError('A reserved Auth account has an unexpected state.');
      }
      if (!account) await auth.createUser({uid, email, password, displayName:spec.name, emailVerified:true, disabled:true});
    }

    const batch = db.batch();
    for (const [index, spec] of STAFF_ACCOUNTS.entries()) {
      const {uid, email} = credentials[index];
      const profile = {uid, email, name:spec.name, username:spec.username, ...(spec.ward ? {ward:spec.ward} : {})};
      const roster = ROSTER_COLLECTION_BY_ROLE[spec.role];
      const documents = [[`staff/${uid}`, {...profile, role:spec.role, pilot:true}]];
      if (roster) documents.push([`${roster}/${uid}`, profile]);
      for (const [path, data] of documents) {
        const ref = db.doc(path);
        const snapshot = await ref.get();
        if (!snapshot.exists && existing.get(uid)?.disabled === false) throw new CloudProvisioningError('An enabled account is missing its trusted profile.');
        if (!snapshot.exists) batch.create(ref, data);
        else if (!isDeepStrictEqual(snapshot.data(), data)) throw new CloudProvisioningError('An existing staff or roster document differs from the approved directory.');
      }
    }
    await batch.commit();
    if (!isDeepStrictEqual((await marker.get()).data(), STAFF_VERIFICATION_MARKER)) throw new CloudProvisioningError('Staff verification closed during provisioning.');
    for (const {uid} of credentials) {
      if (existing.get(uid)?.disabled !== false) await auth.updateUser(uid, {disabled:false});
    }
    const verified = await auth.getUsers(emails);
    if (verified.users.length !== credentials.length || verified.users.some(user =>
      user.disabled || !user.emailVerified || planned.get(user.email) !== user.uid)) throw new CloudProvisioningError('Staff verification did not match the provisioned directory.');
    console.log(`Provisioned ${credentials.length} fictional cloud staff identities. Windows-encrypted handoff saved locally.`);
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
}
