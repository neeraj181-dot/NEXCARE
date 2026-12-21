import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const detector = join(dirname(fileURLToPath(import.meta.url)), 'Ai patient recognitation');
const validId = (value) => typeof value === 'string' && /^[\w:.-]{1,150}$/.test(value);

function runSample(patientId, cameraId, port) {
  return new Promise((resolve, reject) => {
    execFile(join(detector, '.venv', 'Scripts', 'python.exe'), [
      'main.py', '--headless', '--device', 'cpu', '--source', 'dataset/ur_fall_rgb/fall-04-cam0.mp4',
      '--api-url', 'http://127.0.0.1:' + port, '--patient-id', patientId, '--camera-id', cameraId,
    ], { cwd: detector, timeout: 120000, windowsHide: true }, (error, _stdout, stderr) => {
      if (error || stderr.includes('Failed to deliver fall alert')) reject(error || new Error(stderr));
      else resolve();
    });
  });
}


const route = '/api/ai/fall-alerts';
const sampleRoute = '/api/ai/fall-sample';

function createMiddleware() {
  const events = new Map();
  let sample = null;
  return async (req, res, next) => {
    const path = req.url?.split('?')[0];
    if (path !== route && path !== sampleRoute) return next();
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
      return reply(403, { error: 'Local requests only' });
    }
    if (path === route && req.method === 'GET') return reply(200, { events: [...events.values()] });
    if (req.method !== 'POST') return reply(405, { error: 'Use GET or POST' });
    const key = process.env.NEXCARE_AI_KEY;
    if (path === route && key && req.headers['x-nexcare-ai-key'] !== key) return reply(401, { error: 'Invalid detector key' });
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
      return reply(415, { error: 'Use application/json' });
    }
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk.toString();
        if (body.length > 8192) {
          reply(413, { error: 'Payload too large' });
          return;
        }
      }
      const {
        eventKey, alertId, patientId, patientName, cameraId, confidence, detectedAt,
        observedBed, recognizedBedNumber, bedAssociationConfidence, bedAssociationUncertain,
        assignedNurseId, assignedNurseName, fallReason,
      } = JSON.parse(body);
      if (path === sampleRoute) {
        if (!validId(patientId) || !validId(cameraId)) return reply(400, { error: 'Invalid patient or camera ID' });
        if (sample) return reply(409, { error: 'A detector test is already running.' });
        sample = { patientId, cameraId: 'TEST-' + randomUUID(), count: 0 };
        try {
          await runSample(patientId, sample.cameraId, req.socket.localPort);
          return reply(200, { count: sample.count });
        } catch (error) {
          console.error('NexCare detector test failed:', error.message);
          return reply(503, { error: 'The detector could not finish. Check the Python environment and model files.' });
        } finally {
          sample = null;
        }
      }
      const time = typeof detectedAt === 'string' ? Date.parse(detectedAt) : NaN;
      if (![eventKey, patientId, cameraId].every(validId) || !Number.isFinite(confidence) ||
          confidence < 0 || confidence > 1 || !Number.isFinite(time)) {
        return reply(400, { error: 'Invalid fall event' });
      }
      if (sample?.patientId === patientId && sample.cameraId === cameraId) {
        sample.count++;
        return reply(201, { received: true, sample: true });
      }
      if (events.has(eventKey)) return reply(200, { received: true, duplicate: true });
      if (events.size >= 500) events.delete(events.keys().next().value);
      const event = {
        eventKey, patientId, cameraId, confidence, detectedAt: new Date(time).toISOString(),
        ...(typeof alertId === 'string' ? { alertId } : {}),
        ...(typeof patientName === 'string' ? { patientName } : {}),
        ...(typeof recognizedBedNumber === 'string' ? { recognizedBedNumber } : {}),
        ...(Number.isFinite(bedAssociationConfidence) ? { bedAssociationConfidence } : {}),
        ...(typeof bedAssociationUncertain === 'boolean' ? { bedAssociationUncertain } : {}),
        ...(typeof assignedNurseId === 'string' ? { assignedNurseId } : {}),
        ...(typeof assignedNurseName === 'string' ? { assignedNurseName } : {}),
        ...(typeof fallReason === 'string' ? { fallReason } : {}),
      };
      if (typeof observedBed === 'string' && /^(?:[A-Z0-9]{1,8}-)?[0-9]{1,5}[A-Z]?$/.test(observedBed)) {
        event.observedBed = observedBed;
      }
      events.set(eventKey, event);
      return reply(201, { received: true });
    } catch {
      return reply(400, { error: 'Invalid JSON payload' });
    }
  };
}

export function fallBridge() {
  return {
    name: 'nexcare-fall-bridge',
    configureServer(server) { server.middlewares.use(createMiddleware()); },
    configurePreviewServer(server) { server.middlewares.use(createMiddleware()); },
  };
}
