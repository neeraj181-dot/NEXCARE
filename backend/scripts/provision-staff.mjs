import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGACY_TO_CURRENT_EMAIL, ROSTER_COLLECTION_BY_ROLE, STAFF_ACCOUNTS, STAFF_LEGACY_ONLY_EMAILS } from './staff-directory.mjs';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptsDir, '../..');

const args = process.argv.slice(2);
const argValue = name => {
  const prefix = `--${name}=`;
  const found = args.find(a => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
};

const target = argValue('target') || 'emulator';
const isolated = process.env.NEXCARE_TEST === 'patient';
const project = isolated ? 'demo-nexcare3-test' : 'demo-nexcare3';
const authPort = isolated ? 19099 : 9099;
const firestorePort = isolated ? 18080 : 8080;
const authRoot = `http://127.0.0.1:${authPort}/identitytoolkit.googleapis.com/v1`;
const dbPath = `projects/${project}/databases/(default)`;
const docsRoot = `http://127.0.0.1:${firestorePort}/v1/${dbPath}/documents`;
const ownerHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer owner' };

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*_+-';
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS;

function pick(charset) {
  return charset[randomInt(charset.length)];
}

function generateStrongPassword(used) {
  for (;;) {
    const chars = [
      pick(UPPER), pick(UPPER), pick(UPPER),
      pick(LOWER), pick(LOWER), pick(LOWER),
      pick(DIGITS), pick(DIGITS), pick(DIGITS),
      pick(SYMBOLS), pick(SYMBOLS), pick(SYMBOLS),
    ];
    while (chars.length < 20) chars.push(pick(ALL_CHARS));
    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    const candidate = chars.join('');
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
}

function fsValue(v) {
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return { integerValue: String(v) };
  return { stringValue: String(v ?? '') };
}

function fsFields(obj) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fsValue(v)]));
}

function unpackFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, Object.values(v)[0]]));
}

async function request(url, method = 'GET', body, privileged = true) {
  const headers = privileged ? ownerHeaders : { 'Content-Type': 'application/json' };
  const res = await fetch(url, {
    method,
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const err = new Error(data?.error?.message || res.statusText || 'Firebase request failed');
    err.status = res.status;
    throw err;
  }
  return data;
}

async function listAuthUsers() {
  const users = [];
  let pageToken = '';
  for (;;) {
    const suffix = pageToken ? `&nextPageToken=${encodeURIComponent(pageToken)}` : '';
    const page = await request(`${authRoot}/projects/${project}/accounts:batchGet?maxResults=500${suffix}`);
    users.push(...(page.users || []));
    if (!page.nextPageToken) break;
    pageToken = page.nextPageToken;
  }
  return users;
}

async function listCollection(name) {
  const rows = [];
  let pageToken = '';
  for (;;) {
    const suffix = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const page = await request(`${docsRoot}/${name}?pageSize=500${suffix}`);
    for (const doc of page.documents || []) {
      rows.push({
        id: doc.name.split('/').pop(),
        name: doc.name,
        data: unpackFields(doc.fields),
      });
    }
    if (!page.nextPageToken) break;
    pageToken = page.nextPageToken;
  }
  return rows;
}

function writeCredentialsHandoff(filePath, targetLabel, records) {
  const absPath = resolve(filePath);
  mkdirSync(dirname(absPath), { recursive: true });
  const lines = [
    '# NexCare Initial Staff Credentials (PRIVATE - DO NOT COMMIT OR SHARE)',
    `# Target: ${targetLabel}`,
    `# Generated: ${new Date().toISOString()}`,
    '# Store in your password manager and instruct each staff member to rotate on first use.',
    '',
  ];
  for (const r of records) {
    lines.push(
      `[${r.role}] ${r.name}${r.ward ? ` (${r.ward})` : ''}`,
      `Email:    ${r.email}`,
      `Username: ${r.username}`,
      `Password: ${r.password}`,
      `UID:      ${r.uid}`,
      ''
    );
  }
  writeFileSync(absPath, lines.join('\n'), { encoding: 'utf8', mode: 0o600 });
  return absPath;
}

function printCloudPlan() {
  console.log('=== Proposed Cloud Staff Provisioning Plan (DRY RUN - nexcare-33d19 untouched) ===');
  console.log('Authentication: Firebase Auth (Email/Password via Admin SDK, emailVerified: true, NO verification emails sent)');
  console.log('Cloud login method: Email + unique strong initial password (passwords generated locally into .env.cloud-staff-credentials.local only)');
  console.log('Patient separation: patient* accounts and patientRoster untouched; reception registration + patient email-link activation stay independent.');
  console.log('Planned staff accounts (9 total, strictly 1 receptionist):');
  for (const s of STAFF_ACCOUNTS) {
    const rosterCol = ROSTER_COLLECTION_BY_ROLE[s.role];
    const collections = rosterCol ? `staff/{uid} + ${rosterCol}/{uid}` : 'staff/{uid}';
    console.log(` - ${s.role.padEnd(10)} | ${s.name.padEnd(18)} | ${s.email.padEnd(32)} | ${s.ward || '-'.padEnd(6)} | ${collections}`);
  }
}

async function provisionEmulator() {
  const defaultOut = join(repoRoot, isolated ? '.firebase-test/.env.staff-credentials.local' : '.env.staff-credentials.local');
  const outPath = argValue('out') || defaultOut;

  const [authUsers, staffDocs, nurseDocs, doctorDocs, pharmacyDocs, placements, nurseAssignments, doctorAssignments] = await Promise.all([
    listAuthUsers(),
    listCollection('staff'),
    listCollection('nurseRoster'),
    listCollection('doctorRoster'),
    listCollection('pharmacyRoster'),
    listCollection('placements'),
    listCollection('nurseAssignments'),
    listCollection('doctorAssignments'),
  ]);

  const byEmail = new Map(authUsers.filter(u => u.email).map(u => [u.email.toLowerCase(), u]));
  const staffMap = new Map(staffDocs.map(d => [d.id, d.data]));
  const nurseMap = new Map(nurseDocs.map(d => [d.id, d.data]));

  const referencedUids = new Set();
  for (const row of [...placements, ...nurseAssignments, ...doctorAssignments]) {
    if (row.data.nurseUid) referencedUids.add(row.data.nurseUid);
    if (row.data.doctorUid) referencedUids.add(row.data.doctorUid);
  }
  const clinicalBefore = JSON.stringify({ placements, nurseAssignments, doctorAssignments });

  // Enforce single receptionist invariant before provisioning
  const receptionStaffUids = new Set(
    staffDocs
      .filter(d => d.data.role === 'reception')
      .map(d => d.id)
  );
  const anjaliExisting = byEmail.get('anjali.reception@example.com') || byEmail.get('reception@nexcare.example');
  for (const uid of receptionStaffUids) {
    const authUser = authUsers.find(u => u.localId === uid);
    if (!authUser?.disabled && anjaliExisting && uid !== anjaliExisting.localId) {
      throw new Error(`Multiple active receptionist accounts detected (${uid} vs ${anjaliExisting.localId}). Resolve duplicates before provisioning.`);
    }
  }

  const usedPasswords = new Set();
  const handoffRecords = [];
  const writes = [];
  const provisionedUids = new Set();

  for (const spec of STAFF_ACCOUNTS) {
    const currentMatch = byEmail.get(spec.email);
    const legacyMatch = spec.legacyEmail ? byEmail.get(spec.legacyEmail) : null;
    if (currentMatch && legacyMatch && currentMatch.localId !== legacyMatch.localId) {
      throw new Error(`Conflicting Auth UIDs for ${spec.email} and ${spec.legacyEmail}`);
    }
    const existing = currentMatch || legacyMatch;
    const password = generateStrongPassword(usedPasswords);
    let uid;

    if (existing) {
      uid = existing.localId;
      const existingRole = staffMap.get(uid)?.role;
      if (existingRole && existingRole !== spec.role) {
        throw new Error(`Role conflict on UID ${uid}: expected ${spec.role}, found ${existingRole}`);
      }
      if (spec.role === 'nurse') {
        const existingWard = nurseMap.get(uid)?.ward;
        if (existingWard && existingWard !== spec.ward) {
          throw new Error(`Ward assignment conflict on UID ${uid}: expected ${spec.ward}, found ${existingWard}`);
        }
      }
      await request(`${authRoot}/projects/${project}/accounts:update`, 'POST', {
        localId: uid,
        email: spec.email,
        password,
        displayName: spec.name,
        emailVerified: true,
        disableUser: false,
      });
    } else {
      const created = await request(`${authRoot}/projects/${project}/accounts`, 'POST', {
        email: spec.email,
        password,
        displayName: spec.name,
        emailVerified: true,
        disabled: false,
      });
      uid = created.localId;
    }

    if (!uid) throw new Error(`Missing Auth UID for ${spec.email}`);
    provisionedUids.add(uid);

    const staffDoc = {
      uid,
      role: spec.role,
      name: spec.name,
      username: spec.username,
      email: spec.email,
      ...(spec.ward ? { ward: spec.ward } : {}),
    };
    writes.push({
      update: { name: `${dbPath}/documents/staff/${uid}`, fields: fsFields(staffDoc) },
    });

    const rosterCollection = ROSTER_COLLECTION_BY_ROLE[spec.role];
    if (rosterCollection) {
      const rosterDoc = {
        uid,
        name: spec.name,
        username: spec.username,
        email: spec.email,
        ...(spec.ward ? { ward: spec.ward } : {}),
      };
      writes.push({
        update: { name: `${dbPath}/documents/${rosterCollection}/${uid}`, fields: fsFields(rosterDoc) },
      });
    }

    handoffRecords.push({ ...spec, uid, password });
  }

  // Safely disable legacy unmapped demo staff Auth accounts without breaking active clinical assignments
  for (const legacyEmail of STAFF_LEGACY_ONLY_EMAILS) {
    const legacyUser = byEmail.get(legacyEmail);
    if (!legacyUser || provisionedUids.has(legacyUser.localId)) continue;
    await request(`${authRoot}/projects/${project}/accounts:update`, 'POST', {
      localId: legacyUser.localId,
      disableUser: true,
    });
    const uid = legacyUser.localId;
    if (!referencedUids.has(uid)) {
      const legacyRole = staffMap.get(uid)?.role;
      const legacyCol = ROSTER_COLLECTION_BY_ROLE[legacyRole];
      if (staffMap.has(uid)) writes.push({ delete: `${dbPath}/documents/staff/${uid}` });
      if (legacyCol && (nurseMap.has(uid) || doctorDocs.some(d => d.id === uid) || pharmacyDocs.some(d => d.id === uid))) {
        writes.push({ delete: `${dbPath}/documents/${legacyCol}/${uid}` });
      }
    }
  }

  if (writes.length) {
    await request(`${docsRoot}:commit`, 'POST', { writes });
  }

  // Post-provisioning verification (non-secret)
  const [postAuthUsers, postStaff, postPlacements, postNurseAssignments, postDoctorAssignments] = await Promise.all([
    listAuthUsers(),
    listCollection('staff'),
    listCollection('placements'),
    listCollection('nurseAssignments'),
    listCollection('doctorAssignments'),
  ]);
  const clinicalAfter = JSON.stringify({
    placements: postPlacements,
    nurseAssignments: postNurseAssignments,
    doctorAssignments: postDoctorAssignments,
  });
  if (clinicalBefore !== clinicalAfter) {
    throw new Error('Clinical assignments changed unexpectedly during provisioning.');
  }
  const activeReception = postStaff.filter(s => {
    if (s.data.role !== 'reception') return false;
    const u = postAuthUsers.find(a => a.localId === s.id);
    return u && !u.disabled;
  });
  if (activeReception.length !== 1) {
    throw new Error(`Expected exactly 1 enabled receptionist, found ${activeReception.length}`);
  }

  const savedHandoff = writeCredentialsHandoff(outPath, `${project} (127.0.0.1:${authPort}/${firestorePort})`, handoffRecords);
  console.log(`Provisioned ${handoffRecords.length} staff accounts on ${project}:`);
  for (const r of handoffRecords) {
    console.log(` - ${r.role.padEnd(10)} | ${r.name.padEnd(18)} | ${r.username.padEnd(18)} | ${r.email.padEnd(30)} | uid=${r.uid}${r.ward ? ` | ward=${r.ward}` : ''}`);
  }
  console.log(`Private initial credentials written to: ${savedHandoff}`);
  console.log('Clinical assignments preserved unchanged. No passwords printed or stored in Firestore.');
}

if (target === 'cloud-plan') {
  printCloudPlan();
} else if (target === 'emulator') {
  await provisionEmulator();
} else {
  throw new Error(`Unsupported --target="${target}". Use --target=emulator or --target=cloud-plan (cloud writes require separate explicit approval).`);
}
