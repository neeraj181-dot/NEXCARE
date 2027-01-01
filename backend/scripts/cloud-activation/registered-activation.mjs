import {randomBytes} from 'node:crypto';
import {activationRateLimit, origin} from './service.mjs';
import {digest, normalReady, normalizeEmail, validEmail, validId} from './patient-registration.mjs';

const lifetime = 15 * 60_000;
const hour = 60 * 60_000;
const proof = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const secret = () => randomBytes(32).toString('hex');

export function createRegisteredActivation({db, auth, emailLink, stage, now = Date.now}, callbackOrigin = origin) {
  const ref = path => db.doc(path);
  const marker = ref('nexcareMeta/readiness');
  const registration = id => ref('patientRegistrations/' + id);
  const activation = id => ref('cloudActivation/' + id);
  const binding = id => ref('cloudPatientBindings/' + id);
  const proofRef = hash => ref('cloudActivationProofs/' + hash);

  function matches(record, id, email) {
    return record?.id === id && record.activated === false && typeof email === 'string' &&
      record.email === email && email === normalizeEmail(email) && validEmail(email);
  }

  async function locate(value, kind) {
    if (!proof(value)) return null;
    const hash = digest(value);
    const index = (await proofRef(hash).get()).data();
    return index?.kind === kind && validId(index.patient) ? {hash, id:index.patient} : null;
  }

  async function begin(id) {
    if (!validId(id)) return;
    const token = secret();
    const link = digest(token);
    const attempt = await db.runTransaction(async tx => {
      const [pilot, patient, prior, bound, roster] = await Promise.all([
        tx.get(marker), tx.get(registration(id)), tx.get(activation(id)), tx.get(binding(id)),
        tx.get(db.collection('patientRoster').where('patient', '==', id).limit(1)),
      ]);
      const old = prior.data();
      const email = patient.data()?.email;
      const time = now();
      if (!normalReady(pilot.data(), stage) || !matches(patient.data(), id, email) || bound.exists || !roster.empty ||
          ['finishing', 'complete'].includes(old?.phase) || old?.expires > time) return null;
      const claim = (await tx.get(ref('cloudRegistrationEmails/' + digest(email)))).data();
      if (claim?.patient !== id) return null;
      const windowStart = old?.windowStart > time - hour ? old.windowStart : time;
      const count = windowStart === old?.windowStart ? old.count : 0;
      if (count >= 3) return null;
      const uid = old?.email === email && typeof old.uid === 'string' ? old.uid : 'nexcare-patient-' + secret();
      for (const previousProof of [old?.link, old?.session]) {
        if (proof(previousProof)) tx.delete(proofRef(previousProof));
      }
      tx.set(activation(id), {uid, email, link, phase:'pending', expires:time + lifetime,
        dispatch:'sending', dispatchUntil:time + 60_000, windowStart, count:count + 1});
      tx.create(proofRef(link), {patient:id, kind:'link'});
      return {uid, email};
    });
    if (!attempt) return;
    const result = await dispatch(id, link, token, attempt);
    await db.runTransaction(async tx => {
      const saved = (await tx.get(activation(id))).data();
      if (saved?.link === link && saved.dispatch === 'sending') {
        tx.update(activation(id), {...result, dispatchUntil:0});
      }
    });
  }

  async function dispatch(id, link, token, {uid, email}) {
    try {
      let account;
      try { account = await auth.getUser(uid); }
      catch (error) {
        if (error.code !== 'auth/user-not-found') throw error;
        account = await auth.createUser({uid, email});
      }
      if (account.disabled || normalizeEmail(account.email) !== email) return {dispatch:'account-conflict'};
      const [pilot, patient, current] = await Promise.all([marker.get(), registration(id).get(), activation(id).get()]);
      if (!normalReady(pilot.data(), stage) || !matches(patient.data(), id, email) || current.data()?.link !== link ||
          current.data()?.dispatchUntil < now() + 10_000) return {dispatch:'cancelled'};
      const callback = new URL(callbackOrigin);
      callback.searchParams.set('activation', token);
      callback.hash = '/patient/activate';
      await emailLink.send(email, callback.href);
      return {dispatch:'accepted', dispatchAt:now()};
    } catch (error) {
      const code = typeof error.code === 'string' && /^(?:auth\/)?[A-Za-z0-9_-]{1,80}$/.test(error.code) ? error.code : 'UNKNOWN';
      const conflict = ['auth/email-already-exists', 'auth/uid-already-exists'].includes(code);
      return {dispatch:conflict ? 'account-conflict' : Number.isInteger(error.status) ? 'rejected' : 'unknown', dispatchCode:code,
        ...(Number.isInteger(error.status) ? {dispatchHttp:error.status} : {}), dispatchAt:now()};
    }
  }

  async function verify(token, code) {
    if (typeof code !== 'string' || !code || code.length > 512) return null;
    const found = await locate(token, 'link');
    if (!found) return null;
    const {hash, id} = found;
    const [pilot, patient, current] = await Promise.all([marker.get(), registration(id).get(), activation(id).get()]);
    const active = current.data();
    if (!normalReady(pilot.data(), stage) || !matches(patient.data(), id, active?.email) ||
        active.phase !== 'pending' || active.link !== hash || active.expires <= now() ||
        !['accepted', 'unknown', 'sending'].includes(active.dispatch)) return null;
    const redeemed = await emailLink.redeem(active.email, code);
    const identity = await auth.verifyIdToken(redeemed.idToken, true);
    if (identity.uid !== active.uid || identity.email_verified !== true || normalizeEmail(identity.email) !== active.email) return null;
    const session = secret();
    const sessionHash = digest(session);
    return db.runTransaction(async tx => {
      const [pilot, patient, attempt, index] = await Promise.all([
        tx.get(marker), tx.get(registration(id)), tx.get(activation(id)), tx.get(proofRef(hash)),
      ]);
      const current = attempt.data();
      if (!normalReady(pilot.data(), stage) || !matches(patient.data(), id, active.email) ||
          index.data()?.patient !== id || current?.phase !== 'pending' || current.link !== hash ||
          current.uid !== active.uid || current.expires <= now()) return null;
      tx.delete(index.ref);
      tx.create(proofRef(sessionHash), {patient:id, kind:'session'});
      tx.update(attempt.ref, {phase:'verified', session:sessionHash, expires:now() + lifetime, dispatch:'accepted'});
      return session;
    });
  }

  async function finish(session, password) {
    if (typeof password !== 'string' || password.length < 15 || password.length > 128) return false;
    const found = await locate(session, 'session');
    if (!found) return false;
    const {id, hash} = found;
    const attempt = await db.runTransaction(async tx => {
      const [pilot, patient, current, index, bound, roster] = await Promise.all([
        tx.get(marker), tx.get(registration(id)), tx.get(activation(id)), tx.get(proofRef(hash)), tx.get(binding(id)),
        tx.get(db.collection('patientRoster').where('patient', '==', id).limit(1)),
      ]);
      const active = current.data();
      if (!normalReady(pilot.data(), stage) || !matches(patient.data(), id, active?.email) || bound.exists || !roster.empty ||
          index.data()?.patient !== id || active.phase !== 'verified' || active.session !== hash || active.expires <= now()) return null;
      if ((await tx.get(ref('staff/' + active.uid))).exists) return null;
      tx.delete(index.ref);
      tx.update(current.ref, {phase:'finishing'});
      return {uid:active.uid, email:active.email};
    });
    if (!attempt) return false;
    const {uid, email} = attempt;
    const account = await auth.getUser(uid);
    if (account.disabled || !account.emailVerified || normalizeEmail(account.email) !== email) return false;
    await auth.updateUser(uid, {password});
    // An uncertain Auth/Firestore handoff stays locked for operator review.
    return db.runTransaction(async tx => {
      const [pilot, patient, current, bound, claim] = await Promise.all([
        tx.get(marker), tx.get(registration(id)), tx.get(activation(id)), tx.get(binding(id)),
        tx.get(ref('cloudRegistrationEmails/' + digest(email))),
      ]);
      const active = current.data();
      if (!normalReady(pilot.data(), stage) || !matches(patient.data(), id, email) || bound.exists || claim.data()?.patient !== id ||
          active?.phase !== 'finishing' || active.uid !== uid || active.session !== hash) return false;
      tx.create(ref('staff/' + uid), {uid, email, role:'patient', pilot:true});
      tx.create(ref('patientRoster/' + uid), {uid, patient:id, email, name:patient.data().name});
      tx.create(binding(id), {uid});
      tx.update(patient.ref, {activated:true});
      tx.set(current.ref, {uid, phase:'complete', dispatch:active.dispatch});
      return true;
    });
  }

  const ready = data => normalReady(data, stage);
  return {begin, verify, finish, isReady:async () => ready((await marker.get()).data()),
    enabledAndWithinLimit:() => activationRateLimit(db, now, ready)};
}
