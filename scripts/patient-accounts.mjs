import { createHash, randomBytes } from 'node:crypto';
import { inspectLocal, ports, project } from './local-readiness.mjs';

const authBase = 'http://127.0.0.1:' + ports.auth + '/identitytoolkit.googleapis.com/v1';
const database = 'projects/' + project + '/databases/(default)';
const docs = 'http://127.0.0.1:' + ports.firestore + '/v1/' + database + '/documents';
const windowMs = 15 * 60_000;
const cooldownMs = 60_000;
const generic = 'This activation link could not be used. Request a new link and try again.';
const validId = id => typeof id === 'string' && /^P-[0-9]{1,15}$/.test(id);
const validSecret = secret => typeof secret === 'string' && /^[a-f0-9]{64}$/.test(secret);
const validPassword = password => typeof password === 'string' && password.length <= 128;
const emailOf = value => value?.trim?.().toLowerCase() || '';
const secret = () => randomBytes(32).toString('hex');
const digest = value => createHash('sha256').update(value).digest('hex');

async function request(url, method = 'GET', body, privileged = true) {
  const headers = { 'Content-Type': 'application/json' };
  if (privileged) headers.Authorization = 'Bearer owner';
  const response = await fetch(url, {
    method, headers, redirect: 'error', signal: AbortSignal.timeout(5000),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (response.status === 404 && method === 'GET') return null;
  if (!response.ok) throw Object.assign(new Error('Local Firebase request failed'), { status: response.status });
  return response.json();
}

function auth(path, body, privileged = false) {
  const root = privileged ? '/projects/' + project + '/accounts' : '/accounts';
  return request(authBase + root + path + (privileged ? '' : '?key=demo-local-only'), 'POST', body, privileged);
}

function unpack(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.stringValue]));
}

function write(path, data, precondition = { exists: false }) {
  const fields = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, { stringValue: String(value) }]));
  return { update: { name: database + '/documents/' + path, fields }, currentDocument: precondition };
}

const commit = writes => request(docs + ':commit', 'POST', { writes });
const activatePath = id => 'patientActivation/' + id;
const version = doc => doc ? { updateTime: doc.updateTime } : { exists: false };

async function registered(id) {
  const registry = await request(docs + '/receptionData/demo');
  const patients = (registry?.fields?.patients?.arrayValue?.values || []).map(row => ({
    ...unpack(row.mapValue?.fields), temporary: row.mapValue?.fields?.temporary?.booleanValue
  }));
  const matches = patients.filter(patient => patient.id === id);
  if (matches.length !== 1 || matches[0].temporary) return null;
  const patient = matches[0];
  const email = emailOf(patient.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      patients.filter(row => emailOf(row.email) === email).length !== 1) return null;
  return { email, name: patient.name, registry };
}

async function roster(id) {
  const result = await request(docs + ':runQuery', 'POST', { structuredQuery: {
    from: [{ collectionId: 'patientRoster' }], limit: 2,
    where: { fieldFilter: { field: { fieldPath: 'patient' }, op: 'EQUAL', value: { stringValue: id } } }
  } });
  return result.filter(row => row.document).map(row => unpack(row.document.fields));
}

async function begin(id, origin) {
  const [patient, existing, prior] = await Promise.all([
    registered(id), roster(id), request(docs + '/' + activatePath(id))
  ]);
  const old = unpack(prior?.fields);
  if (!patient || existing.length || old.phase === 'complete' || Number(old.nextRequest) > Date.now()) return;
  if (old.phase === 'finishing' && Number(old.lockUntil) > Date.now()) return;

  const { email } = patient;
  const uid = old.email === email ? old.uid : 'nexcare-patient-' + secret();
  const token = secret();
  const draft = { email, uid, phase: 'preparing', nextRequest: Date.now() + cooldownMs };
  await commit([write(activatePath(id), draft, version(prior))]);

  const lookup = (await auth(':lookup', { localId: [uid] }, true)).users?.[0];
  if (!lookup) await auth('', { localId: uid, email }, true);
  else if (lookup.email !== email || lookup.disabled) return;

  const callback = new URL('/', origin);
  callback.searchParams.set('patient', id);
  callback.searchParams.set('activation', token);
  callback.hash = '/patient/activate';
  // The emulator keeps this link in its out-of-band queue. The request response never includes it.
  const link = await auth(':sendOobCode', {
    requestType: 'EMAIL_SIGNIN', email, continueUrl: callback.href, canHandleCodeInApp: true,
    returnOobLink: true
  }, true);
  if (!link.oobCode) throw Error('Missing emulator link');

  const reserved = await request(docs + '/' + activatePath(id));
  if (unpack(reserved?.fields).phase !== 'preparing' ||
      unpack(reserved?.fields).nextRequest !== String(draft.nextRequest)) return;
  await commit([write(activatePath(id), {
    ...draft, phase: 'pending', token: digest(token), code: digest(link.oobCode),
    expires: Date.now() + windowMs
  }, version(reserved))]);
}

async function verify(id, token, code) {
  if (!validSecret(token) || typeof code !== 'string' || !code.length || code.length > 512) return null;
  const [doc, patient] = await Promise.all([request(docs + '/' + activatePath(id)), registered(id)]);
  const pending = unpack(doc?.fields);
  if (!patient || pending.phase !== 'pending' || Number(pending.expires) <= Date.now() ||
      pending.email !== patient.email || pending.token !== digest(token) || pending.code !== digest(code)) return null;

  const result = await auth(':signInWithEmailLink', { email: patient.email, oobCode: code });
  if (result.localId !== pending.uid || result.email !== patient.email || !result.idToken) return null;
  const account = (await auth(':lookup', { idToken: result.idToken })).users?.[0];
  if (account?.email !== patient.email || account?.localId !== pending.uid || !account.emailVerified) return null;

  const session = secret();
  await commit([write(activatePath(id), {
    email: pending.email, uid: pending.uid, phase: 'verified', session: digest(session),
    nextRequest: Date.now() + cooldownMs, expires: Date.now() + windowMs
  }, version(doc))]);
  return session;
}

async function finish(id, session, password) {
  if (!validSecret(session) || !validPassword(password) || password.length < 8) return false;
  const [doc, patient, existing] = await Promise.all([
    request(docs + '/' + activatePath(id)), registered(id), roster(id)
  ]);
  const stage = unpack(doc?.fields);
  const activeLock = stage.phase === 'finishing' && Number(stage.lockUntil) > Date.now();
  if (!patient || existing.length || activeLock || !['verified', 'finishing'].includes(stage.phase) ||
      Number(stage.expires) <= Date.now() || stage.session !== digest(session) || stage.email !== patient.email) return false;

  const { uid, email } = stage;
  const path = activatePath(id);
  const lock = secret();
  await commit([write(path, { ...stage, phase: 'finishing', lock, lockUntil: Date.now() + 60_000 }, version(doc))]);
  const locked = await request(docs + '/' + path);
  if (unpack(locked?.fields).lock !== lock) return false;

  try {
    await auth(':update', { localId: uid, password }, true);
    await commit([
      { verify: patient.registry.name, currentDocument: version(patient.registry) },
      write('staff/' + uid, { role: 'patient' }),
      write('patientRoster/' + uid, { uid, email, patient: id, name: patient.name }),
      write(path, { phase: 'complete', uid }, version(locked))
    ]);
    return true;
  } catch (error) {
    // If setting the password succeeded but publication failed, the verified session can retry.
    const { lock: ignored, lockUntil: ignoredUntil, ...retry } = stage;
    await commit([write(path, { ...retry, phase: 'verified' }, version(locked))]).catch(() => {});
    throw error;
  }
}

async function resolveLogin(id, password) {
  if (!validPassword(password) || !password.length) return null;
  const rows = await roster(id);
  const profile = rows.length === 1 ? rows[0] : null;
  const result = await auth(':signInWithPassword', {
    email: profile?.email || 'unavailable-' + digest(id).slice(0, 24) + '@nexcare.invalid',
    password, returnSecureToken: true
  });
  return profile && result.localId === profile.uid && result.email === profile.email ? profile.email : null;
}

async function jsonBody(req) {
  req.setEncoding('utf8');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > 4096) throw Error('Request too large');
  }
  return JSON.parse(body);
}

export function installPatientAccounts(server) {
  let remaining = 45;
  let resetAt = 0;
  server.middlewares.use('/__nexcare/patient', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    const reply = (status, data) => res.writeHead(status).end(JSON.stringify(data));
    const origin = 'http://' + req.headers.host;
    if (req.method !== 'POST' || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
        !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') ||
        req.headers.origin !== origin || req.headers['content-type'] !== 'application/json' ||
        Number(req.headers['content-length']) > 4096) return reply(403, {});
    const action = req.url;
    if (!['/start', '/verify', '/finish', '/login'].includes(action)) return reply(404, {});
    const failure = action === '/login' ? 'Sign-in failed. Check your patient ID or email and password.' : generic;
    if (Date.now() >= resetAt) { remaining = 45; resetAt = Date.now() + 60_000; }
    if (--remaining < 0) return reply(429, { error: 'Too many requests. Try again shortly.' });
    if (await inspectLocal() !== 'ready') return reply(503, { error: 'Local Firebase is unavailable. Check the Firebase terminal and restart the saved session.' });

    try {
      const { id, token, code, session, password } = await jsonBody(req);
      if (action === '/start') {
        // Acknowledge before any record lookup so the request cannot disclose registration status.
        reply(200, {});
        if (validId(id)) void begin(id, origin).catch(() => {});
        return;
      }
      if (!validId(id)) return reply(400, { error: failure });
      if (action === '/verify') {
        const session = await verify(id, token, code);
        if (session) return reply(200, { session });
      } else if (action === '/finish') {
        if (await finish(id, session, password)) return reply(200, {});
      } else {
        const email = await resolveLogin(id, password);
        if (email) return reply(200, { email });
      }
    } catch {
      // Auth, matching and Firestore failures share a response. Do not log patient inputs or secrets.
    }
    return reply(400, { error: failure });
  });
}

