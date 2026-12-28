import {createHash} from 'node:crypto';

export const registrationStage = 'patient-registration';
export const validId = id => typeof id === 'string' && /^P-[0-9]{1,15}$/.test(id);
export const digest = value => createHash('sha256').update(value).digest('hex');
export const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
export function validEmail(email) {
  if (email.length > 254) return false;
  const [mailbox, domain, ...extra] = email.split('@');
  return !extra.length && /^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]{1,64}$/.test(mailbox) &&
    !mailbox.startsWith('.') && !mailbox.endsWith('.') && !mailbox.includes('..') &&
    Boolean(domain?.includes('.') && domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)));
}
export const normalReady = (data, stage) => [registrationStage, 'reception-admission', 'ready'].includes(stage) &&
  data?.projectId === 'nexcare-33d19' && data.schemaVersion === 2 && data.environment === 'fictional-pilot' && data.status === stage;

export class RegistrationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function confirmedEmail(body) {
  const email = normalizeEmail(body?.email);
  if (!validEmail(email) || email !== normalizeEmail(body?.confirmEmail)) {
    throw new RegistrationError(400, 'Enter the same valid email address twice.');
  }
  return email;
}

async function authAccount(auth, email) {
  try { return await auth.getUserByEmail(email); }
  catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
    return null;
  }
}

const collision = () => new RegistrationError(409, 'That email is already registered or linked to an account.');

export function createPatientRegistration({db, auth, stage, now = Date.now}) {
  const ref = path => db.doc(path);
  const marker = ref('nexcareMeta/readiness');
  const legacy = ref('receptionData/demo');
  const counter = ref('cloudRegistrationCounters/patients');
  const emailClaim = email => ref('cloudRegistrationEmails/' + digest(email));

  async function identity(token) {
    try { return await auth.verifyIdToken(token, true); }
    catch { throw new RegistrationError(403, 'Sign in with the Reception account.'); }
  }

  async function authorize(tx, actor) {
    const [pilot, profile] = await Promise.all([tx.get(marker), tx.get(ref('staff/' + actor.uid))]);
    const staff = profile.data();
    if (!normalReady(pilot.data(), stage) || staff?.role !== 'reception' || staff.pilot !== true ||
        staff.uid !== actor.uid || actor.email_verified !== true || !actor.email || staff.email !== actor.email) {
      throw new RegistrationError(403, 'Reception registration is unavailable for this account.');
    }
  }

  async function register(token, body) {
    const actor = await identity(token);
    const email = confirmedEmail(body);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const age = typeof body.age === 'string' ? body.age : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const gender = body.gender;
    if (!name || name.length > 80 || !/^(0|[1-9][0-9]?|1[01][0-9]|120)$/.test(age) ||
        !/^\+?[\d ()-]{7,24}$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, '')) ||
        !['Unspecified', 'Female', 'Male', 'Other'].includes(gender)) {
      throw new RegistrationError(400, 'Check the patient name, age, contact phone and gender.');
    }
    return db.runTransaction(async tx => {
      await authorize(tx, actor);
      const [claim, registry, sequence] = await Promise.all([tx.get(emailClaim(email)), tx.get(legacy), tx.get(counter)]);
      const previous = registry.data()?.patients ?? [];
      if (claim.exists || previous.some(patient => normalizeEmail(patient.email) === email) || await authAccount(auth, email)) throw collision();
      const largest = previous.reduce((max, patient) => validId(patient.id) ? Math.max(max, Number(patient.id.slice(2))) : max, 1000);
      const id = 'P-' + (Math.max(largest, sequence.data()?.lastId ?? 1000) + 1);
      if (!validId(id)) throw new RegistrationError(409, 'The Hospital ID range is unavailable.');
      tx.create(ref('patientRegistrations/' + id), {id, name, age, phone, gender, email, activated:false});
      tx.create(emailClaim(email), {patient:id});
      tx.set(counter, {lastId:Number(id.slice(2))});
      return {id};
    });
  }

  async function correctEmail(token, body) {
    const actor = await identity(token);
    const id = body?.id;
    if (!validId(id)) throw new RegistrationError(400, 'Select a registered patient.');
    const email = confirmedEmail(body);
    const patientRef = ref('patientRegistrations/' + id);
    const activationRef = ref('cloudActivation/' + id);
    return db.runTransaction(async tx => {
      await authorize(tx, actor);
      const [patient, state, binding, claim, registry] = await Promise.all([
        tx.get(patientRef), tx.get(activationRef), tx.get(ref('cloudPatientBindings/' + id)), tx.get(emailClaim(email)), tx.get(legacy),
      ]);
      const current = patient.data();
      const attempt = state.data();
      if (!current || current.id !== id) throw new RegistrationError(404, 'No editable registration was found.');
      if (current.activated || binding.exists || ['finishing', 'complete'].includes(attempt?.phase)) {
        throw new RegistrationError(409, 'Email changes are closed for this activation.');
      }
      if (attempt?.dispatch === 'sending' && attempt.dispatchUntil > now()) {
        throw new RegistrationError(409, 'Wait for the current activation request before correcting the email.');
      }
      if (current.email === email) return {id};
      if (claim.exists || (registry.data()?.patients ?? []).some(patient => normalizeEmail(patient.email) === email) ||
          await authAccount(auth, email)) throw collision();
      const oldClaim = await tx.get(emailClaim(current.email));
      if (oldClaim.data()?.patient !== id) throw new RegistrationError(409, 'The registration email needs operator review.');
      tx.update(patientRef, {email});
      tx.delete(oldClaim.ref);
      tx.create(emailClaim(email), {patient:id});
      if (attempt) {
        for (const proof of [attempt.link, attempt.session]) {
          if (typeof proof === 'string' && /^[a-f0-9]{64}$/.test(proof)) tx.delete(ref('cloudActivationProofs/' + proof));
        }
        tx.set(activationRef, {phase:'superseded', revisedAt:now()});
      }
      return {id};
    });
  }

  return {register, correctEmail};
}
