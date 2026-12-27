import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {activationMiddleware, createActivation, validId} from './service.mjs';

export function cloudActivationPlugin(config, env, reviewed) {
  const enabled = reviewed && env.NEXCARE_CLOUD_ACTIVATION === 'fictional-pilot';
  let service;
  let load;
  if (enabled) {
    const patientId = env.NEXCARE_CLOUD_ACTIVATION_PATIENT_ID?.trim();
    const inbox = env.NEXCARE_CLOUD_ACTIVATION_INBOX?.trim().toLowerCase();
    if (!validId(patientId) || !inbox || inbox.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inbox)) {
      throw Error('Set the one fictional patient ID and approved inbox in the ignored cloud settings.');
    }
    if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST) {
      throw Error('Unset Firebase emulator variables before starting the separate cloud activation server.');
    }
    load = () => service ??= connect(config, patientId, inbox).catch(error => {
      service = undefined;
      throw error;
    });
  }
  return {
    name:'nexcare-cloud-activation',
    configureServer(server) {
      server.middlewares.use(activationMiddleware(load));
    }
  };
}

async function connect(config, patientId, inbox) {
  const require = createRequire(fileURLToPath(new URL('./package.json', import.meta.url)));
  const {initializeApp, applicationDefault} = require('firebase-admin/app');
  const {getFirestore} = require('firebase-admin/firestore');
  const {getAuth} = require('firebase-admin/auth');
  const app = initializeApp({projectId:config.projectId, credential:applicationDefault()}, 'nexcare-patient-activation');
  const call = async (action, payload) => {
    const url = new URL('https://identitytoolkit.googleapis.com/v1/accounts:' + action);
    url.searchParams.set('key', config.apiKey);
    const response = await fetch(url, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload),
      redirect:'error', signal:AbortSignal.timeout(10_000)
    });
    if (!response.ok) throw Error('Firebase email action failed');
    return response.json();
  };
  const emailLink = {
    send:(email, continueUrl) => call('sendOobCode', {
      requestType:'EMAIL_SIGNIN', email, continueUrl, canHandleCodeInApp:true
    }),
    redeem:(email, oobCode) => call('signInWithEmailLink', {email, oobCode})
  };
  return createActivation({db:getFirestore(app), auth:getAuth(app), emailLink, patientId, inbox});
}
