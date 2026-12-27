import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import base from './vite.config.js';
import { installPatientAccounts } from '../backend/scripts/patient-accounts.mjs';
import { inspectLocal, recovery, test } from '../backend/scripts/local-readiness.mjs';

const frontendDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(frontendDir, '..');

function install(server) {
  installPatientAccounts(server);
  // The readiness route only returns a fixed state.
  server.middlewares.use('/__nexcare/ready', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
       !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') ||
       (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ state: await inspectLocal() }));
  });
}

export default {
  ...base,
  cacheDir: resolve(repoRoot, test ? 'node_modules/.vite-test' : 'node_modules/.vite'),
  define: {
    __NEXCARE_LOCAL_CHECK__: true,
    __NEXCARE_TEST__: test,
  },
  server: {
    ...base.server,
    port: test ? 15173 : 5173,
    cors: false,
    fs: {
      deny: ['.env', '.env.*', '**/.env*', '*.{crt,pem}', '**/.git/**', '**/.firebase*/**', '**/firebase-export-*/**', '**/backend/**', '**/ai/**', '**/*.log', '**/.refact/**'],
    },
  },
  plugins: [
    ...base.plugins,
    {
      name: 'nexcare-local-check',
      async configureServer(server) {
        const state = await inspectLocal();
        if (state !== 'ready') console.error('NexCare sign-in blocked (' + state + '). ' + recovery);
        else console.log('NexCare local Auth and Firestore verified.');
        install(server);
      },
      configurePreviewServer: install,
    },
  ],
};
