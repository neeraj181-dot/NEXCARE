import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {isAbsolute, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(fileURLToPath(new URL('./package.json', import.meta.url)));

export async function openActivationOperator(projectId, cliDirectory) {
  if (projectId !== 'nexcare-33d19' || process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST) {
    throw Error('Activation needs a cloud-only operator connection to NexCare.');
  }
  const {initializeApp, applicationDefault, deleteApp} = require('firebase-admin/app');
  const {getFirestore} = require('firebase-admin/firestore');
  const {getAuth} = require('firebase-admin/auth');
  const appName = 'nexcare-patient-activation-' + randomUUID();
  const operator = (app, db) => ({app, db, auth:getAuth(app), async close() {
    await db.terminate();
    await deleteApp(app);
  }});
  if (!cliDirectory) {
    const app = initializeApp({projectId, credential:applicationDefault()}, appName);
    return operator(app,getFirestore(app));
  }

  if (!isAbsolute(cliDirectory)) throw Error('Use the absolute lib path of the installed Firebase CLI.');
  const cli = createRequire(join(cliDirectory, 'bin', 'firebase.js'));
  const cliAuth = cli('../auth');
  const {requireAuth} = cli('../requireAuth');
  const account = cliAuth.getGlobalDefaultAccount();
  if (!account?.tokens?.refresh_token) throw Error('Sign in to the existing Firebase CLI operator account.');
  const options = {project:projectId};
  cliAuth.setActiveAccount(options, account);
  await requireAuth(options, true);
  const getAccessToken = () => cliAuth.getAccessToken(account.tokens.refresh_token, options.authScopes);

  const {Firestore} = require('@google-cloud/firestore');
  const {GoogleAuth, OAuth2Client} = require('google-auth-library');
  const client = new OAuth2Client();
  client.refreshHandler = async () => {
    const token = await getAccessToken();
    return {access_token:token.access_token, expiry_date:token.expires_at};
  };
  client.setCredentials(await client.refreshHandler());
  const app = initializeApp({projectId, credential:{getAccessToken:async () => {
    const token = await getAccessToken();
    return {access_token:token.access_token, expires_in:Math.floor((token.expires_at-Date.now())/1000)};
  }}}, appName);
  const db = new Firestore({projectId, auth:new GoogleAuth({projectId, authClient:client})});
  return operator(app,db);
}
