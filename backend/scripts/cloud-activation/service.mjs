import {createHash, randomBytes} from 'node:crypto';
import {RegistrationError} from './patient-registration.mjs';

export const origin = 'http://localhost:5175';
export const prefix = '/__nexcare/cloud-activation';
export const failure = 'This activation link could not be used. Request a new link and try again.';
const lifetime = 15 * 60_000;
const hash = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('hex');
const proof = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const normalize = email => typeof email === 'string' ? email.trim().toLowerCase() : '';
export const validId = id => typeof id === 'string' && /^P-[0-9]{1,15}$/.test(id);
export const ready = (state, stage = 'ready') => ['patient-verification', 'ready'].includes(stage) &&
  state?.projectId === 'nexcare-33d19' && state.schemaVersion === 2 && state.environment === 'fictional-pilot' && state.status === stage;

// Durable shared request limit. Contains no patient IDs or IP addresses.
export function activationRateLimit(db, now, permits) {
  const marker = db.doc('nexcareMeta/readiness');
  const limit = db.doc('cloudActivationLimits/pilot');
  return db.runTransaction(async tx => {
    if (!permits((await tx.get(marker)).data())) return false;
    const old = (await tx.get(limit)).data();
    const time = now();
    const count = old?.resetAt > time ? old.count : 0;
    if (count >= 20) return false;
    tx.set(limit, {count:count + 1, resetAt:count ? old.resetAt : time + 60_000});
    return true;
  });
}

export function createActivation({db, auth, emailLink, patientId, inbox, stage = 'ready', singleSend = false, now = Date.now}) {
  const ref = path => db.doc(path);
  const registry = ref('receptionData/demo');
  const activation = ref('cloudActivation/' + patientId);
  const binding = ref('cloudPatientBindings/' + patientId);
  const readiness = ref('nexcareMeta/readiness');
  const existing = db.collection('patientRoster').where('patient', '==', patientId).limit(1);

  function registration(snapshot) {
    const patients = snapshot.data()?.patients;
    if (!Array.isArray(patients)) return null;
    const matches = patients.filter(p => p?.id === patientId);
    const patient = matches[0];
    if (matches.length !== 1 || patient.temporary || typeof patient.name !== 'string' ||
        patient.name.length > 80 || normalize(patient.email) !== inbox ||
        patients.filter(p => normalize(p?.email) === inbox).length !== 1) return null;
    return patient;
  }

  const enabledAndWithinLimit = () => activationRateLimit(db, now, data => ready(data,stage));

  async function begin(id) {
    if (id !== patientId) return;
    const token = secret();
    const uid = await db.runTransaction(async tx => {
      const [state, people, bound, roster, pilot] = await Promise.all([
        tx.get(activation), tx.get(registry), tx.get(binding), tx.get(existing), tx.get(readiness)
      ]);
      const old = state.data();
      if (!ready(pilot.data(),stage) || !registration(people) || bound.exists || !roster.empty || (singleSend && old) ||
          old?.phase === 'finishing' || old?.phase === 'complete' || old?.expires > now()) return null;
      const uid = old?.uid ?? 'nexcare-pilot-' + secret();
      tx.set(activation, {uid, phase:'pending', link:hash(token), expires:now() + lifetime});
      return uid;
    });
    if (!uid) return;
    let account;
    try {
      account = await auth.getUser(uid);
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
      // A collision on email must fail. Never adopt a pre-existing account by email.
      account = await auth.createUser({uid, email:inbox});
    }
    if (account.disabled || normalize(account.email) !== inbox) return;
    const callback = new URL(origin);
    callback.searchParams.set('activation', token);
    callback.hash = '/patient/activate';
    await emailLink.send(inbox, callback.href);
  }

  async function verify(token, code) {
    if (!proof(token) || typeof code !== 'string' || !code || code.length > 512) return null;
    const matches = state => state?.phase === 'pending' && state.expires > now() && state.link === hash(token);
    const state = (await activation.get()).data();
    if (!matches(state) || !registration(await registry.get())) return null;
    const result = await emailLink.redeem(inbox, code);
    const identity = await auth.verifyIdToken(result.idToken, true);
    if (identity.uid !== state.uid || identity.email_verified !== true || normalize(identity.email) !== inbox) return null;
    const session = secret();
    return db.runTransaction(async tx => {
      const [current, people, pilot] = await Promise.all([tx.get(activation), tx.get(registry), tx.get(readiness)]);
      if (!ready(pilot.data(),stage) || !matches(current.data()) || !registration(people)) return null;
      tx.set(activation, {uid:state.uid, phase:'verified', session:hash(session), expires:now() + lifetime});
      return session;
    });
  }

  async function finish(session, password) {
    if (!proof(session) || typeof password !== 'string' || password.length < 15 || password.length > 128) return false;
    const lock = hash(secret());
    const uid = await db.runTransaction(async tx => {
      const [current, people, bound, roster, pilot] = await Promise.all([
        tx.get(activation), tx.get(registry), tx.get(binding), tx.get(existing), tx.get(readiness)
      ]);
      const state = current.data();
      if (!ready(pilot.data(),stage) || !registration(people) || bound.exists || !roster.empty || state?.phase !== 'verified' ||
          state.expires <= now() || state.session !== hash(session)) return null;
      const role = await tx.get(ref('staff/' + state.uid));
      if (role.exists) return null;
      tx.set(activation, {uid:state.uid, phase:'finishing', lock});
      return state.uid;
    });
    if (!uid) return false;

    const account = await auth.getUser(uid);
    if (account.disabled || !account.emailVerified || normalize(account.email) !== inbox) return false;
    await auth.updateUser(uid, {password});
    // Auth and Firestore cannot commit together. An ambiguous failure stays locked
    // for review. It never publishes a roster or retries a password change in parallel.
    return db.runTransaction(async tx => {
      const [current, people, roster, pilot] = await Promise.all([
        tx.get(activation), tx.get(registry), tx.get(existing), tx.get(readiness)
      ]);
      const state = current.data();
      const patient = registration(people);
      if (!patient || !roster.empty || !ready(pilot.data(),stage) || state?.phase !== 'finishing' ||
          state.uid !== uid || state.lock !== lock) return false;
      tx.create(ref('staff/' + uid), {uid, email:inbox, role:'patient', pilot:true});
      tx.create(ref('patientRoster/' + uid), {uid, patient:patientId, email:inbox, name:patient.name});
      tx.create(binding, {uid});
      tx.set(activation, {uid, phase:'complete'});
      return true;
    });
  }

  const isReady = async () => ready((await readiness.get()).data(),stage);
  return {isReady, enabledAndWithinLimit, begin, verify, finish};
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw Error('Request too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function activationMiddleware(load, { expectedOrigin = origin, expectedHost = 'localhost:5175', requireLocal = true, defer = promise => void promise } = {}) {
  return async (req, res, next) => {
    if (!req.url?.startsWith(prefix + '/')) return next();
    const action = req.url.slice(prefix.length + 1);
    const reply = (status, data = {}) => res.writeHead(status, {
      'Content-Type':'application/json', 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer'
    }).end(JSON.stringify(data));
    const local = ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if ((requireLocal && !local) || req.headers.host !== expectedHost) return reply(403);
    if (req.method === 'GET' && action === 'status') {
      const enabled = load ? await load().then(service => service.isReady()).catch(() => false) : false;
      return reply(200, {enabled});
    }
    const registrationAction = action === 'register' || action === 'correctEmail';
    if (req.method !== 'POST' || req.headers.origin !== expectedOrigin || req.headers['content-type'] !== 'application/json' ||
        (!registrationAction && !['start','verify','finish'].includes(action))) return reply(403);
    if (!load) return reply(503, {error:'Cloud activation is unavailable.'});
    try {
      const body = await readBody(req);
      const activation = await load();
      if (registrationAction) {
        const bearer = /^Bearer ([^\s]+)$/.exec(req.headers.authorization ?? '')?.[1];
        if (!bearer || typeof activation[action] !== 'function') return reply(403, {error:'Reception registration is unavailable.'});
        return reply(200, await activation[action](bearer, body));
      }
      const allowed = await activation.enabledAndWithinLimit();
      if (action === 'start') {
        // Same response and timing irrespective of registration or delivery eligibility.
        if (allowed && validId(body?.id) && Object.keys(body).length === 1) defer(activation.begin(body.id).catch(() => {}));
        reply(200);
        return;
      }
      if (!allowed) return reply(400, {error:failure});
      if (action === 'verify') {
        const session = await activation.verify(body?.token, body?.code);
        if (session) return reply(200, {session});
      } else if (await activation.finish(body?.session, body?.password)) return reply(200);
    } catch (error) {
      if (action === 'start') return reply(200);
      if (registrationAction) {
        const safe = error instanceof RegistrationError;
        return reply(safe ? error.status : 503, {error:safe ? error.message : 'The registration service is unavailable.'});
      }
    }
    return reply(400, {error:failure});
  };
}
