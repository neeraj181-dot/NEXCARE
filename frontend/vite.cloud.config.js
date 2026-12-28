import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import base from './vite.config.js';
import { cloudActivationPlugin } from '../backend/scripts/cloud-activation/firebase.mjs';

const frontendDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(frontendDir, '..');

export default defineConfig(({ command, isPreview }) => {
  if (command !== 'serve' || isPreview) throw Error('The cloud pilot runs only from its dedicated local development command.');
  const env = loadEnv('cloud', repoRoot, 'NEXCARE_CLOUD_');
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST) {
    throw Error('Unset Firebase emulator host variables before starting the cloud pilot.');
  }
  const config = {
    apiKey: env.NEXCARE_CLOUD_API_KEY,
    authDomain: env.NEXCARE_CLOUD_AUTH_DOMAIN,
    projectId: env.NEXCARE_CLOUD_PROJECT_ID,
    appId: env.NEXCARE_CLOUD_APP_ID,
  };
  if (config.projectId !== 'nexcare-33d19' || config.authDomain !== 'nexcare-33d19.firebaseapp.com'
      || !config.apiKey || !config.appId) {
    throw Error('Set the web app configuration for nexcare-33d19 in .env.cloud.local.');
  }
  const reviewed = env.NEXCARE_CLOUD_PROVISIONING_VERIFIED === config.projectId;
  const verification = env.NEXCARE_CLOUD_VERIFICATION || '';
  if (verification && (reviewed || !['staff-verification', 'patient-verification', 'patient-registration', 'reception-admission'].includes(verification))) {
    throw Error('Select one cloud verification stage, or enable the final readiness flag.');
  }
  const stage = reviewed ? 'ready' : verification;
  const registeredPatients = ['patient-registration', 'reception-admission', 'ready'].includes(stage) && env.NEXCARE_CLOUD_ACTIVATION === 'registered-patients';
  if (['patient-registration', 'reception-admission'].includes(stage) && !registeredPatients) throw Error('Select registered-patients activation for cloud registration.');
  return {
    ...base,
    cacheDir: resolve(repoRoot, 'node_modules/.vite-cloud'),
    define: { __NEXCARE_CLOUD__: JSON.stringify({ config, stage, registeredPatients }) },
    plugins: [...base.plugins, cloudActivationPlugin(config, env, stage)],
    server: {
      host: '127.0.0.1',
      port: 5175,
      strictPort: true,
      cors: false,
      headers: { 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' },
      fs: {
        deny: ['.env', '.env.*', '**/.env*', '*.{crt,pem}', '**/.git/**', '**/.firebase*/**', '**/firebase-export-*/**', '**/backend/**', '**/ai/**', '**/*.log', '**/.refact/**'],
      },
    },
  };
});
