import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import base from './vite.config.js';
import { emailTestSettings, installEmailTest } from '../backend/scripts/email-test.mjs';

const frontendDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(frontendDir, '..');

export default defineConfig(({ command }) => {
  if (command !== 'serve') throw Error('The email delivery test is a local development server.');
  const settings = emailTestSettings(loadEnv('email-test', repoRoot, 'NEXCARE_EMAIL_TEST_'));
  return {
    ...base,
    cacheDir: resolve(repoRoot, 'node_modules/.vite-email-test'),
    server: {
      host: '127.0.0.1',
      port: 5174,
      strictPort: true,
      cors: false,
      fs: {
        deny: ['.env', '.env.*', '**/.env*', '*.{crt,pem}', '**/.git/**', '**/.firebase*/**', '**/firebase-export-*/**', '**/backend/**', '**/ai/**', '**/*.log', '**/.refact/**'],
      },
    },
    plugins: [...base.plugins, { name: 'nexcare-email-test', configureServer(server) { installEmailTest(server, settings); } }],
  };
});
