import {randomUUID} from 'node:crypto';
import {initializeApp} from 'firebase/app';
import {getAuth, sendSignInLinkToEmail} from 'firebase/auth';

const path = '/email-activation-test/';
const origin = 'http://localhost:5174';
const testId = 'DEMO-EMAIL-01';
const generic = {message:'If the test request is eligible, an activation link will be sent to the configured test inbox.'};
const retry = {error:'This link could not be used. Request a new link from the test page.'};

function reply(res, status, data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer'});
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw Error('Expected JSON');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 2048) throw Error('Request too large');
  }
  return JSON.parse(body);
}

export function emailTestSettings(env) {
  const inbox = env.NEXCARE_EMAIL_TEST_INBOX?.trim().toLowerCase();
  const config = {
    apiKey:env.NEXCARE_EMAIL_TEST_API_KEY?.trim(),
    authDomain:env.NEXCARE_EMAIL_TEST_AUTH_DOMAIN?.trim(),
    projectId:env.NEXCARE_EMAIL_TEST_PROJECT_ID?.trim(),
    appId:env.NEXCARE_EMAIL_TEST_APP_ID?.trim(),
  };
  if (!inbox || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inbox) || Object.values(config).some(value => !value)
      || config.projectId.startsWith('demo-') || config.authDomain !== `${config.projectId}.firebaseapp.com`) {
    throw Error('Complete the ignored .env.email-test.local file before starting the email test.');
  }
  return {config, inbox};
}

export function installEmailTest(server, {config, inbox}, sendLink) {
  const send = sendLink ?? ((address, settings) => {
    const auth = getAuth(initializeApp(config, 'nexcare-email-test-sender'));
    return sendSignInLinkToEmail(auth, address, settings);
  });
  let lastSend = 0;
  let pending;

  server.middlewares.use(async (req, res, next) => {
    const pathname = (req.url ?? '').split('?')[0];
    if (pathname !== '/' && !pathname.startsWith(path)) return next();
    const local = ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if (!local || req.headers.host !== 'localhost:5174' || (req.headers.origin && req.headers.origin !== origin)) {
      return reply(res, 403, {error:'Open the email test at http://localhost:5174.'});
    }
    if (pathname === '/' && req.method === 'GET') return res.writeHead(302, {Location:path}).end();
    if (pathname === path && req.method === 'GET') {
      const html = await server.transformIndexHtml(path, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>NexCare email delivery test</title></head>
<body><div id="email-test"></div><script type="module" src="/src/EmailDeliveryTest.jsx"></script></body></html>`);
      res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
      return res.end(html);
    }
    if (pathname === `${path}settings` && req.method === 'GET') return reply(res, 200, {config, testId});
    if (req.method !== 'POST' || req.headers.origin !== origin) return reply(res, 403, retry);
    try {
      const body = await readJson(req);
      if (pathname === `${path}request`) {
        const now = Date.now();
        if (body.id !== testId || now - lastSend < 60_000) return reply(res, 200, generic);
        lastSend = now;
        const nonce = randomUUID();
        const callback = new URL(path, origin);
        callback.searchParams.set('test', nonce);
        // Only the operator's preconfigured inbox can receive a link.
        await send(inbox, {url:callback.href, handleCodeInApp:true});
        pending = {nonce, expiresAt:now + 15 * 60_000};
        return reply(res, 200, generic);
      }
      if (pathname === `${path}authorize` && pending && Date.now() < pending.expiresAt
          && body.nonce === pending.nonce && typeof body.email === 'string' && body.email.trim().toLowerCase() === inbox) {
        return reply(res, 200, {ok:true});
      }
      return reply(res, 400, retry);
    } catch {
      return reply(res, 400, retry);
    }
  });
}
