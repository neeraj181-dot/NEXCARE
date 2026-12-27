import {createHmac} from 'node:crypto';
import {pathToFileURL} from 'node:url';
// User-supplied secret only for freshly provisioned local fictional accounts.
export function demoPassword(email) {
  const secret = process.env.NEXCARE_SEED_SECRET;
  if (!secret || secret.length < 16) throw new Error('Set a private NEXCARE_SEED_SECRET of at least 16 characters before creating the fictional demo accounts. Do not reseed an existing export with a different secret.');
  const address = String(email).trim().toLowerCase();
  if (!/^[a-z0-9-]+@nexcare\\.example$/.test(address)) throw new Error('Only fictional local NexCare demo emails are supported.');
  return createHmac('sha256', secret).update(address).digest('base64url');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(demoPassword(process.argv[2] || ''));
}
