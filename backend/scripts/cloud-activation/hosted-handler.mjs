import { activationMiddleware } from './service.mjs';

const prefix = '/__nexcare/cloud-activation/';
const actions = new Set(['status', 'start', 'verify', 'finish', 'register', 'correctEmail']);

export function hostedActivationHandler(load, { origin, defer }) {
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.origin !== origin || url.port || !url.hostname.endsWith('.vercel.app')) throw new Error('Hosted origin must be an exact HTTPS Vercel origin.');
    if (typeof load !== 'function' || typeof defer !== 'function') throw new Error('Hosted activation is not configured.');
    const middleware = activationMiddleware(load, { expectedOrigin: origin, expectedHost: url.host, requireLocal: false, defer });
    return async (req, res) => {
        let incoming;
        try { incoming = new URL(req.url, origin); } catch { res.writeHead(400).end(); return; }
        if (incoming.origin !== origin) { res.writeHead(400).end(); return; }
        let action;
        if (incoming.pathname.startsWith(prefix) && !incoming.search) action = incoming.pathname.slice(prefix.length);
        else if (incoming.pathname === '/api/cloud-activation' && incoming.searchParams.size === 1) action = incoming.searchParams.get('action');
        if (!actions.has(action)) { res.writeHead(404).end(); return; }
        req.url = prefix + action;
        return middleware(req, res, () => res.writeHead(404).end());
        
    }
}