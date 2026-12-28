import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {loadEnv} from 'vite';
import {openActivationOperator} from './operator.mjs';
import {generateStrongPassword} from '../staff-password.mjs';

const PROJECT_ID = 'nexcare-33d19';
const WARDS = Object.freeze({
  'demo-a': {ward: 'Ward A', defaultEmail: 'detector-ward-a@example.com'},
  'demo-b': {ward: 'Ward B', defaultEmail: 'detector-ward-b@example.com'},
  'demo-icu': {ward: 'ICU', defaultEmail: 'detector-icu@example.com'},
});
const READY_MARKER = Object.freeze({
  projectId: PROJECT_ID,
  schemaVersion: 2,
  environment: 'fictional-pilot',
  status: 'ready',
});

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const args = process.argv.slice(2);
const hasFlag = flag => args.includes(flag);
const argValue = name => {
  const prefix = `--${name}=`;
  const found = args.find(a => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
};

function resolveWardSpec() {
  const sourceArg = argValue('source');
  const wardArg = argValue('ward');
  let entry;
  if (sourceArg) {
    entry = WARDS[sourceArg];
    if (!entry) throw Error(`Unsupported --source="${sourceArg}". Use demo-a, demo-b, or demo-icu.`);
  } else if (wardArg) {
    entry = Object.values(WARDS).find(w => w.ward === wardArg);
    if (!entry) throw Error(`Unsupported --ward="${wardArg}". Use "Ward A", "Ward B", or "ICU".`);
  } else {
    entry = WARDS['demo-a'];
  }
  const email = (argValue('email') || entry.defaultEmail).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw Error(`Invalid detector email: ${email}`);
  }
  return {ward: entry.ward, email};
}

function windowsProtection(value, decrypt = false) {
  const operation = decrypt
    ? '$bytes = [Convert]::FromBase64String($inputText); $bytes = [Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, $scope); [Console]::Write([Text.Encoding]::UTF8.GetString($bytes))'
    : '$bytes = [Text.Encoding]::UTF8.GetBytes($inputText); $bytes = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, $scope); [Console]::Write([Convert]::ToBase64String($bytes))';
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Security',
    '$inputText = [Console]::In.ReadToEnd()',
    '$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser',
    operation,
  ].join('; ')], {input: value, encoding: 'utf8', timeout: 15000, windowsHide: true});
  if (result.status !== 0 || !result.stdout) throw Error('Windows credential protection failed.');
  return result.stdout;
}

function loadOrCreateHandoff(handoffPath, ward, email) {
  let accounts = [];
  if (existsSync(handoffPath)) {
    const state = JSON.parse(windowsProtection(readFileSync(handoffPath, 'utf8'), true));
    if (state.projectId !== PROJECT_ID || !Array.isArray(state.accounts)) {
      throw Error('Existing detector handoff file has an unexpected format.');
    }
    accounts = state.accounts;
  }
  const existing = accounts.find(a => a.email === email || a.ward === ward);
  if (existing) {
    if (existing.email !== email || existing.ward !== ward || !/^nexcare-detector-[0-9a-f-]{36}$/.test(existing.uid)) {
      throw Error(`Existing detector handoff entry conflicts with ${ward} (${email}).`);
    }
    return existing;
  }
  const usedPasswords = new Set(accounts.map(a => a.password));
  const record = {
    ward,
    email,
    uid: `nexcare-detector-${randomUUID()}`,
    password: generateStrongPassword(usedPasswords),
  };
  const updated = [...accounts, record];
  writeFileSync(handoffPath, windowsProtection(JSON.stringify({projectId: PROJECT_ID, accounts: updated})), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return record;
}

function printPlan({ward, email}, handoffPath) {
  console.log('=== Proposed Cloud Detector Identity Plan (DRY RUN - nexcare-33d19 untouched) ===');
  console.log(`Project:          ${PROJECT_ID}`);
  console.log(`Target ward:      ${ward}`);
  console.log(`Auth email:       ${email} (Email/Password, emailVerified: true, NO IAM grants)`);
  console.log(`Writer mapping:   wardDetectorWriters/{uid} -> { uid, email, ward: "${ward}", enabled: true }`);
  console.log('Staff/clinical:   NO staff/{uid}, NO nurseRoster, NO doctorRoster, NO patientRoster, NO clinical access');
  console.log(`Encrypted handoff:${handoffPath} (Windows CurrentUser DPAPI)`);
}

async function provisionDetector({ward, email}, handoffPath) {
  if (process.platform !== 'win32') throw Error('Cloud detector handoff requires this Windows workstation.');
  if (argValue('confirm-project') !== PROJECT_ID || process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST) {
    throw Error('Detector provisioning requires --confirm-project=nexcare-33d19 and a cloud-only shell.');
  }
  const cloudEnv = loadEnv('cloud', repoRoot, 'NEXCARE_CLOUD_');
  const cliLib = argValue('cli-lib') || cloudEnv.NEXCARE_CLOUD_ACTIVATION_FIREBASE_CLI_LIB || undefined;
  const {db, auth, close} = await openActivationOperator(PROJECT_ID, cliLib);
  try {
    const marker = (await db.doc('nexcareMeta/readiness').get()).data();
    if (!isDeepStrictEqual(marker, READY_MARKER)) {
      throw Error('Cloud project nexcareMeta/readiness must be in "ready" status before provisioning a detector writer.');
    }

    // Verify active cloud Firestore rules include wardDetectorWriters before creating the identity.
    if (cliLib) {
      const cli = createRequire(join(cliLib, 'bin', 'firebase.js'));
      const {listAllReleases, getRulesetContent} = cli('../gcp/rules');
      const releases = await listAllReleases(PROJECT_ID);
      const release = releases.find(r => r.name === `projects/${PROJECT_ID}/releases/cloud.firestore`);
      const [source] = await getRulesetContent(release.rulesetName);
      if (!source?.content?.includes('match /wardDetectorWriters/{uid}')) {
        throw Error('Deploy the reviewed detector Firestore rules before provisioning a ward detector identity.');
      }
    }

    const {users} = await auth.getUsers([{email}]);
    const handoffExists = existsSync(handoffPath);
    if (users.length && !handoffExists) {
      throw Error(`Auth account ${email} already exists without a local detector handoff.`);
    }

    const record = loadOrCreateHandoff(handoffPath, ward, email);
    const existingAuth = users[0];
    if (existingAuth && existingAuth.uid !== record.uid) {
      throw Error(`Auth email ${email} is owned by an unrelated UID.`);
    }

    // Ensure no collision with staff or patient collections.
    for (const col of ['staff', 'nurseRoster', 'doctorRoster', 'pharmacyRoster', 'patientRoster']) {
      const snap = await db.doc(`${col}/${record.uid}`).get();
      if (snap.exists) throw Error(`UID ${record.uid} already exists in ${col}.`);
      const byEmail = await db.collection(col).where('email', '==', email).limit(1).get();
      if (!byEmail.empty) throw Error(`Email ${email} already exists in ${col}.`);
    }

    if (!existingAuth) {
      await auth.createUser({
        uid: record.uid,
        email: record.email,
        password: record.password,
        displayName: `NexCare Detector (${record.ward})`,
        emailVerified: true,
        disabled: true,
      });
    } else if (!existingAuth.emailVerified || !existingAuth.providerData.some(p => p.providerId === 'password')) {
      throw Error(`Reserved detector Auth account ${record.uid} has an unexpected state.`);
    }

    const writerRef = db.doc(`wardDetectorWriters/${record.uid}`);
    const writerData = {uid: record.uid, email: record.email, ward: record.ward, enabled: true};
    const writerSnap = await writerRef.get();
    if (!writerSnap.exists) {
      await writerRef.create(writerData);
    } else if (!isDeepStrictEqual(writerSnap.data(), writerData)) {
      throw Error(`Existing wardDetectorWriters/${record.uid} differs from expected ward/email mapping.`);
    }

    if (!existingAuth || existingAuth.disabled) {
      await auth.updateUser(record.uid, {disabled: false});
    }

    const verifiedUser = await auth.getUser(record.uid);
    const verifiedWriter = (await writerRef.get()).data();
    if (verifiedUser.disabled || !verifiedUser.emailVerified || verifiedUser.email !== record.email ||
        !isDeepStrictEqual(verifiedWriter, writerData)) {
      throw Error('Post-provisioning verification failed for detector writer.');
    }

    console.log(`Provisioned cloud detector writer for ${record.ward}:`);
    console.log(` - Email: ${record.email}`);
    console.log(` - UID:   ${record.uid}`);
    console.log(` - Doc:   wardDetectorWriters/${record.uid} (enabled: true)`);
    console.log(` - Handoff (Windows-encrypted): ${handoffPath}`);
  } finally {
    await close();
  }
}

const spec = resolveWardSpec();
const handoffPath = resolve(repoRoot, argValue('handoff') || '.env.cloud-detector-credentials.local');
if (hasFlag('--plan')) {
  printPlan(spec, handoffPath);
} else {
  await provisionDetector(spec, handoffPath);
}
