import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { activationMiddleware } from './service.mjs';
const seen = [], pending = [];
const service = { isReady: async () => true, enabledAndWithinLimit: async () => true, begin: async id => { seen.push(id); }, verify: async () => null, finish: async () => false, register: async () => ({ok:true}) };
const middleware = activationMiddleware(async () => service, { expectedOrigin: 'https://test.vercel.app', expectedHost: 'test.vercel.app', requireLocal: false, defer: p => pending.push(p) });
async function call(action, body = {}, changes = {}) { const req = Readable.from([Buffer.from(JSON.stringify(body))]); Object.assign(req, {url:'/__nexcare/cloud-activation/' + action, method:'POST', headers:{host:'test.vercel.app', origin:'https://test.vercel.app', 'content-type':'application/json', ...changes}, socket:{remoteAddress:'192.0.2.1'}}); const res = {writeHead(status) {this.status=status; return this;}, end(value) {this.body=value;}}; await middleware(req, res, () => {throw Error('unexpected next');}); return res; }
const known = await call('start', {id:'P-1'}), unknown = await call('start', {id:'P-2'}), invalid = await call('start', {id:'bad'});
assert.equal(known.status, 200); assert.equal(unknown.status, 200); assert.equal(invalid.status, 200); assert.equal(known.body, unknown.body); assert.equal(known.body, invalid.body);
await Promise.all(pending); assert.deepEqual(seen, ['P-1','P-2']);
assert.equal((await call('start', {id:'P-1'}, {origin:'https://evil.example'})).status, 403);
assert.equal((await call('start', {id:'P-1'}, {host:'evil.example'})).status, 403);
assert.equal((await call('start', {id:'P-1'}, {'content-type':'text/plain'})).status, 403);
assert.equal((await call('register', {})).status, 403);
assert.equal((await call('verify', {})).status, 400);
console.log('Mock middleware checks passed');
const { connect } = await import('./firebase.mjs');
const operator = { db: { doc: () => ({}) }, auth: {}, close: async () => {} };
const connected = await connect({projectId:'nexcare-33d19', apiKey:'fake'}, {normal:true, stage:'ready', callbackOrigin:'https://test.vercel.app'}, undefined, operator);
assert.equal(typeof connected.register, 'function'); assert.equal(typeof connected.correctEmail, 'function'); assert.equal(typeof connected.begin, 'function');
assert.equal(connected.close, operator.close);
console.log('Injected service factory checks passed');
const { hostedActivationHandler } = await import('./hosted-handler.mjs');
const hosted = hostedActivationHandler(async () => service, { origin: 'https://test.vercel.app', defer: p => pending.push(p) });
async function callHosted(url, changes = {}) {
    const req = Readable.from([Buffer.from(JSON.stringify({ id: 'P-1' }))]);
    Object.assign(req, { url, method: 'POST', socket: { remoteAddress: '192.0.2.1' }, headers: { host: 'test.vercel.app', origin: 'https://test.vercel.app', 'content-type': 'application/json', ...changes } });
    let status; const res = { writeHead(s) { status = s; return this; }, end() {} };
    await hosted(req, res); return status;

}
assert.equal(await callHosted('/__nexcare/cloud-activation/start'), 200);
assert.equal(await callHosted('/api/cloud-activation?action=start'), 200);
assert.equal(await callHosted('/api/cloud-activation?action=start&action=finish'), 404);
assert.equal(await callHosted('/__nexcare/cloud-activation/start', { origin: 'https://evil.example' }), 403);
assert.equal(await callHosted('/__nexcare/cloud-activation/start', { host: 'evil.example' }), 403);
assert.equal(await callHosted('/__nexcare/cloud-activation/nope'), 404);
await Promise.all(pending); console.log('Hosted route mock checks passed');


const {hostedIdentityConfig}=await import('./hosted-operator.mjs');
const env={VERCEL_ENV:'production',NEXCARE_HOSTED_PROJECT_ID:'nexcare-33d19',NEXCARE_GCP_PROJECT_NUMBER:'1234567890',NEXCARE_GCP_POOL_ID:'nexcare-vercel',NEXCARE_GCP_PROVIDER_ID:'vercel',NEXCARE_GCP_SERVICE_ACCOUNT_EMAIL:'nexcare-hosting@nexcare-33d19.iam.gserviceaccount.com'};
assert.equal(hostedIdentityConfig(env).projectId,'nexcare-33d19');
for(const override of [{VERCEL_ENV:'preview'},{NEXCARE_HOSTED_PROJECT_ID:'other-project'},{NEXCARE_GCP_SERVICE_ACCOUNT_EMAIL:'admin@nexcare-33d19.iam.gserviceaccount.com'},{FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'}])assert.throws(()=>hostedIdentityConfig({...env,...override}));
const {default:api}=await import('../../../api/cloud-activation.js');
const disabled=await api.fetch(new Request('https://test.vercel.app/api/cloud-activation?action=status'));
assert.equal(disabled.status,503);
console.log('Hosted identity guard and unconfigured endpoint checks passed');

const {validateHostedServerCredential}=await import('./hosted-operator.mjs');
const fakeCredential=JSON.stringify({type:'service_account',project_id:'nexcare-33d19',client_email:'nexcare-hosting@nexcare-33d19.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nMOCK-ONLY'});
assert.equal(validateHostedServerCredential(fakeCredential,env).clientEmail,env.NEXCARE_GCP_SERVICE_ACCOUNT_EMAIL);
assert.throws(()=>validateHostedServerCredential(fakeCredential.replace('nexcare-hosting@','admin@'),env));
assert.throws(()=>validateHostedServerCredential(fakeCredential,{...env,VERCEL_ENV:'preview'}));
console.log('Dedicated credential validation passed; no actual private key used.');
