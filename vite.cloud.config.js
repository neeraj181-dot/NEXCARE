import {defineConfig, loadEnv} from 'vite';
import base from './vite.config.js';

export default defineConfig(({command, isPreview}) => {
  if (command !== 'serve' || isPreview) throw Error('The cloud pilot runs only from its dedicated local development command.');
  const env = loadEnv('cloud', process.cwd(), 'NEXCARE_CLOUD_');
  const config = {
    apiKey:env.NEXCARE_CLOUD_API_KEY,
    authDomain:env.NEXCARE_CLOUD_AUTH_DOMAIN,
    projectId:env.NEXCARE_CLOUD_PROJECT_ID,
    appId:env.NEXCARE_CLOUD_APP_ID,
  };
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(config.projectId ?? '') || config.projectId.startsWith('demo-')
      || config.authDomain !== `${config.projectId}.firebaseapp.com`
      || !config.apiKey || !config.appId) {
    throw Error('Set the web app configuration for your approved pilot project in .env.cloud.local.');
  }
  return {
    ...base,
    cacheDir:'node_modules/.vite-cloud',
    define:{__NEXCARE_CLOUD__:JSON.stringify({config, reviewed:env.NEXCARE_CLOUD_PROVISIONING_VERIFIED === config.projectId})},
    server:{host:'127.0.0.1', port:5175, strictPort:true, cors:false,
      fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/.firebase*/**','**/firebase-export-*/**','**/scripts/**','**/*.log','**/.refact/**']}},
  };
});
