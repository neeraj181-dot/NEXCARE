import {getVercelOidcToken} from '@vercel/oidc';
import {ExternalAccountClient, GoogleAuth} from 'google-auth-library';
import {initializeApp, getApps, cert} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {getAuth} from 'firebase-admin/auth';
import {Firestore} from '@google-cloud/firestore';

const projectId='nexcare-33d19';

export function hostedIdentityConfig(env=process.env) {
  if(env.VERCEL_ENV!=='production'||env.NEXCARE_HOSTED_PROJECT_ID!==projectId||env.FIREBASE_AUTH_EMULATOR_HOST||env.FIRESTORE_EMULATOR_HOST)throw Error('Hosted activation requires the production NexCare deployment.');
  const number=env.NEXCARE_GCP_PROJECT_NUMBER;
  const pool=env.NEXCARE_GCP_POOL_ID;
  const provider=env.NEXCARE_GCP_PROVIDER_ID;
  const serviceEmail=env.NEXCARE_GCP_SERVICE_ACCOUNT_EMAIL;
  if(!/^\d{6,20}$/.test(number||'')||!/^[-a-z0-9]{4,32}$/.test(pool||'')||!/^[-a-z0-9]{4,32}$/.test(provider||'')||serviceEmail!=='nexcare-hosting@nexcare-33d19.iam.gserviceaccount.com')throw Error('Dedicated workload identity is not configured.');
  const audience='//iam.googleapis.com/projects/'+number+'/locations/global/workloadIdentityPools/'+pool+'/providers/'+provider;
  return {projectId,audience,serviceEmail};
}

export function validateHostedServerCredential(raw,env=process.env) {
  if(env.VERCEL_ENV!=='production'||env.NEXCARE_HOSTED_PROJECT_ID!==projectId||env.FIREBASE_AUTH_EMULATOR_HOST||env.FIRESTORE_EMULATOR_HOST)throw Error('Hosted activation requires production.');
  let key;
  try { key=JSON.parse(raw); } catch { throw Error('Invalid hosted server credential.'); }
  if(key?.type!=='service_account'||key.project_id!==projectId||key.client_email!=='nexcare-hosting@nexcare-33d19.iam.gserviceaccount.com'||typeof key.private_key!=='string'||!key.private_key.startsWith('-----BEGIN PRIVATE KEY-----'))throw Error('The dedicated NexCare hosting credential is required.');
  return {projectId,clientEmail:key.client_email,privateKey:key.private_key};
}

export function openHostedOperator(){
  // Spark-compatible alternative only when the owner explicitly provisions a dedicated
  // server-side credential. No local ADC/user tokens and no private build-time config.
  if(process.env.NEXCARE_HOSTED_AUTH_MODE==='service-account'){
    const credential=validateHostedServerCredential(process.env.NEXCARE_FIREBASE_ADMIN_CREDENTIAL);
    const name='nexcare-hosted-activation-key';
    const app=getApps().find(a=>a.name===name)||initializeApp({projectId,credential:cert(credential)},name);
    return {db:getFirestore(app),auth:getAuth(app),close:async()=>{}};
  }
  if(process.env.NEXCARE_HOSTED_AUTH_MODE!=='oidc')throw Error('Hosted identity mode is not configured.');

  const {audience,serviceEmail}=hostedIdentityConfig();
  const client=ExternalAccountClient.fromJSON({
    type:'external_account',
    audience,subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
    token_url:'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url:'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+serviceEmail+':generateAccessToken',
    subject_token_supplier:{getSubjectToken:()=>getVercelOidcToken({audience:'https:'+audience})},
    scopes:['https://www.googleapis.com/auth/cloud-platform'],
  });
  if(!client)throw Error('Unable to initialize hosted identity.');
  const appName='nexcare-hosted-activation';
  const app=getApps().find(a=>a.name===appName)||initializeApp({projectId,credential:{async getAccessToken(){
    const {token}=await client.getAccessToken();
    const expires=Math.floor(((client.credentials.expiry_date||0)-Date.now())/1000);
    if(!token||expires<=0)throw Error('Hosted access token unavailable.');
    return {access_token:token,expires_in:expires};
  }}},appName);
  const db=new Firestore({projectId,auth:new GoogleAuth({projectId,authClient:client})});
  return {db,auth:getAuth(app),close:async()=>{}};
}
