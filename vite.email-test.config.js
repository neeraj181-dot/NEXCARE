import {defineConfig, loadEnv} from 'vite';
import base from './vite.config.js';
import {emailTestSettings, installEmailTest} from './scripts/email-test.mjs';

export default defineConfig(({command}) => {
  if (command !== 'serve') throw Error('The email delivery test is a local development server.');
  const settings = emailTestSettings(loadEnv('email-test', process.cwd(), 'NEXCARE_EMAIL_TEST_'));
  return {
    ...base,
    cacheDir:'node_modules/.vite-email-test',
    server:{host:'127.0.0.1', port:5174, strictPort:true, cors:false,
      fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/.firebase*/**','**/firebase-export-*/**','**/scripts/**','**/*.log','**/.refact/**']}},
    plugins:[...base.plugins, {name:'nexcare-email-test', configureServer(server) {installEmailTest(server, settings);}}],
  };
});
