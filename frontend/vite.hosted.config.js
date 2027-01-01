import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import base from './vite.config.js';

const repoRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

export default defineConfig(({ command }) => {
    if (command !== 'build') throw new Error('Hosted configuration is build-only.');
    const config = { apiKey: process.env.NEXCARE_HOSTED_API_KEY, authDomain: process.env.NEXCARE_HOSTED_AUTH_DOMAIN, projectId: process.env.NEXCARE_HOSTED_PROJECT_ID, appId: process.env.NEXCARE_HOSTED_APP_ID };
    const origin = process.env.NEXCARE_HOSTED_ORIGIN;
    let url;
    try { url = new URL(origin); } catch { throw new Error('Set NEXCARE_HOSTED_ORIGIN to an HTTPS Vercel origin.'); }
    if (url.protocol !== 'https:' || url.origin !== origin || url.port || !url.hostname.endsWith('.vercel.app')) throw new Error('Use the exact approved Vercel HTTPS origin without a path.');
    if (config.projectId !== 'nexcare-33d19' || config.authDomain !== 'nexcare-33d19.firebaseapp.com' || !config.apiKey || !config.appId || process.env.NEXCARE_HOSTED_PROVISIONING_VERIFIED !== config.projectId) throw new Error('Set the reviewed NexCare public web configuration and readiness flag.');
    if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Unset Firebase emulator host variables for the hosted build.');
    return { ...base, cacheDir: resolve(repoRoot, 'tmp/vite-hosted'), define: { __NEXCARE_CLOUD__: JSON.stringify({ config, stage: 'ready', registeredPatients: true, hostedOrigin: origin }) } };
});