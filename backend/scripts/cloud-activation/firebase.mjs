import {activationMiddleware, createActivation, validId} from './service.mjs';
import {openActivationOperator} from './operator.mjs';
import {createPatientRegistration, registrationStage} from './patient-registration.mjs';
import {createRegisteredActivation} from './registered-activation.mjs';

export function cloudActivationPlugin(config, env, stage) {
  const normal = [registrationStage, 'reception-admission', 'ready'].includes(stage) && env.NEXCARE_CLOUD_ACTIVATION === 'registered-patients';
  const pilot = ['patient-verification', 'ready'].includes(stage) && env.NEXCARE_CLOUD_ACTIVATION === 'fictional-pilot';
  let service;
  let load;
  if (normal || pilot) {
    const patientId = env.NEXCARE_CLOUD_ACTIVATION_PATIENT_ID?.trim();
    const inbox = env.NEXCARE_CLOUD_ACTIVATION_INBOX?.trim().toLowerCase();
    if (pilot && (!validId(patientId) || !inbox || inbox.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inbox))) {
      throw Error('Set the one fictional patient ID and approved inbox in the ignored cloud settings.');
    }
    if (stage === 'patient-verification' && patientId !== 'P-1001') {
      throw Error('The one-record Reception pilot must use P-1001.');
    }
    load = () => service ??= connect(config, {normal, patientId, inbox, stage}, env.NEXCARE_CLOUD_ACTIVATION_FIREBASE_CLI_LIB).catch(error => {
      service = undefined;
      throw error;
    });
  }
  return {
    name:'nexcare-cloud-activation',
    configureServer(server) {
      server.middlewares.use(activationMiddleware(load));
      server.httpServer?.once('close', () => { void service?.then(active => active.close()).catch(() => {}); });
    }
  };
}

export async function connect(config, {normal, patientId, inbox, stage, callbackOrigin}, cliDirectory, operator = null) {
  const {db, auth, close} = operator || await openActivationOperator(config.projectId, cliDirectory);
  const call = async (action, payload) => {
    const url = new URL('https://identitytoolkit.googleapis.com/v1/accounts:' + action);
    url.searchParams.set('key', config.apiKey);
    const response = await fetch(url, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload),
      redirect:'error', signal:AbortSignal.timeout(10_000)
    });
    if (!response.ok) {
      const {error} = await response.json().catch(() => ({}));
      const code = /^[A-Z][A-Z0-9_]{1,79}(?=\s*:|$)/.exec(error?.message ?? '')?.[0] ?? 'FIREBASE_ERROR';
      throw Object.assign(Error('Firebase email action failed'), {code,status:response.status});
    }
    return response.json();
  };
  const emailLink = {
    send:(email, continueUrl) => call('sendOobCode', {
      requestType:'EMAIL_SIGNIN', email, continueUrl, canHandleCodeInApp:true
    }),
    redeem:(email, oobCode) => call('signInWithEmailLink', {email, oobCode})
  };
  if (normal) return {close, ...createRegisteredActivation({db, auth, emailLink, stage}, callbackOrigin), ...createPatientRegistration({db, auth, stage})};
  return {close, ...createActivation({db, auth, emailLink, patientId, inbox, stage, singleSend:stage === 'patient-verification'})};
}
