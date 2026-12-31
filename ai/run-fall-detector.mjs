import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadEnv} from 'vite';

const aiDir = resolve(dirname(fileURLToPath(import.meta.url)));
const repoRoot = resolve(aiDir, '..');
const [mode = 'recorded', ...rest] = process.argv.slice(2);

const VALUE_FLAGS = new Set(['--detector-dir', '--source', '--video', '--camera-index']);
const BOOL_FLAGS = new Set(['--cloud', '--confirm-webcam', '--preview', '--flip-horizontal', '--no-flip-horizontal']);

const parsedFlags = new Map();
const unknownArgs = [];
for (let i = 0; i < rest.length; i++) {
  const token = rest[i];
  const eq = token.indexOf('=');
  if (eq > 0 && VALUE_FLAGS.has(token.slice(0, eq))) {
    parsedFlags.set(token.slice(0, eq), token.slice(eq + 1));
    continue;
  }
  if (VALUE_FLAGS.has(token)) {
    if (i + 1 >= rest.length) {
      console.error(`Missing value for ${token}.`);
      process.exit(1);
    }
    parsedFlags.set(token, rest[++i]);
    continue;
  }
  if (BOOL_FLAGS.has(token)) {
    parsedFlags.set(token, true);
    continue;
  }
  unknownArgs.push(token);
}

const hasFlag = flag => parsedFlags.get(flag) === true;
const flagValue = flag => (typeof parsedFlags.get(flag) === 'string' ? parsedFlags.get(flag) : null);

if (unknownArgs.length || (process.env.npm_lifecycle_event?.startsWith('ai:') &&
    (process.env.npm_config_confirm_webcam === 'true' || process.env.npm_config_source || process.env.npm_config_camera_index || process.env.npm_config_preview) &&
    !hasFlag('--confirm-webcam') && !flagValue('--source') && !flagValue('--camera-index') && !hasFlag('--preview'))) {
  console.error(
    'Unrecognized arguments or npm swallowed flags. When using npm, place "--" before flags, or run node directly:\n' +
    '  node ai/run-fall-detector.mjs webcam --cloud --confirm-webcam --source demo-a --camera-index 0 --preview\n' +
    '  npm run ai:cloud:webcam -- --confirm-webcam --source demo-a --camera-index 0 --preview'
  );
  process.exit(1);
}

const detectorFlag = flagValue('--detector-dir');
const detectorDir = detectorFlag ? resolve(repoRoot, detectorFlag) : aiDir;
const bridge = join(aiDir, 'fall-alert-bridge.py');
const defaultVideo = join(detectorDir, 'videos', 'Actor_falling_in_hospital_ward_aa656199.mp4');
const detectorCredentials = join(repoRoot, '.env.cloud-detector-credentials.local');

function resolvePython() {
  const candidates = [
    process.env.NEXCARE_PYTHON,
    join(detectorDir, '.venv', 'Scripts', 'python.exe'),
    join(detectorDir, '.venv', 'bin', 'python'),
    join(aiDir, '.venv', 'Scripts', 'python.exe'),
    join(aiDir, '.venv', 'bin', 'python'),
    join(repoRoot, '.venv', 'Scripts', 'python.exe'),
    join(repoRoot, '.venv', 'bin', 'python'),
    join(repoRoot, '..', 'NEXCARE3', 'Ai patient recognitation', '.venv', 'Scripts', 'python.exe'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

const python = resolvePython();
if (!existsSync(bridge)) {
  console.error('Missing bridge script:', bridge);
  process.exit(1);
}

const source = flagValue('--source') || 'demo-a';
if (!['demo-a', 'demo-b', 'demo-icu'].includes(source)) {
  console.error('Invalid --source. Use demo-a, demo-b, or demo-icu.');
  process.exit(1);
}

const args = ['-B', bridge, '--detector-dir', detectorDir, '--source', source];
let childEnv = process.env;
if (hasFlag('--cloud')) {
  const cloud = loadEnv('cloud', repoRoot, 'NEXCARE_CLOUD_');
  if (cloud.NEXCARE_CLOUD_PROJECT_ID !== 'nexcare-33d19' || !cloud.NEXCARE_CLOUD_API_KEY ||
      cloud.NEXCARE_CLOUD_PROVISIONING_VERIFIED !== 'nexcare-33d19' ||
      process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.NEXCARE_TEST) {
    console.error('Use the approved ready cloud project in a shell without emulator variables.');
    process.exit(1);
  }
  if (!existsSync(detectorCredentials)) {
    console.error('Encrypted cloud detector credential file not found:', detectorCredentials);
    process.exit(1);
  }
  args.push('--cloud');
  childEnv = {...process.env, NEXCARE_DETECTOR_WEB_KEY: cloud.NEXCARE_CLOUD_API_KEY};
}

if (mode === 'recorded') {
  const video = resolve(repoRoot, flagValue('--video') || defaultVideo);
  if (!existsSync(video)) {
    console.error('Recorded test video not found:', video);
    process.exit(1);
  }
  console.log('Running fictional recorded-video fall detector (no live camera)...');
  console.log('Detector:', detectorDir);
  console.log('Source:', source, '| Video:', video);
  args.push('--video', video);
} else if (mode === 'webcam') {
  if (!hasFlag('--confirm-webcam')) {
    const isCloud = hasFlag('--cloud');
    console.error(
      'Webcam mode is opt-in only. Confirm you are ready for a safe staged test and pass --confirm-webcam:\n' +
      (isCloud
        ? '  node ai/run-fall-detector.mjs webcam --cloud --confirm-webcam --source demo-a --camera-index 0 --preview\n' +
          '  npm run ai:cloud:webcam -- --confirm-webcam --source demo-a --camera-index 0 --preview'
        : '  node ai/run-fall-detector.mjs webcam --confirm-webcam --source demo-a --camera-index 0 --preview\n' +
          '  npm run ai:webcam -- --confirm-webcam --source demo-a --camera-index 0 --preview')
    );
    process.exit(1);
  }
  const cameraIndex = flagValue('--camera-index') ?? '0';
  const preview = hasFlag('--preview');
  console.log('Opening opt-in local webcam for staged fictional demo (Ctrl+C' + (preview ? ' or Q / Esc in preview window' : '') + ' to stop and release camera)...');
  args.push('--camera-index', cameraIndex);
  if (preview) args.push('--preview');
  if (hasFlag('--no-flip-horizontal')) args.push('--no-flip-horizontal');
  if (hasFlag('--flip-horizontal')) args.push('--flip-horizontal');
} else {
  console.error('Usage: node ai/run-fall-detector.mjs <recorded|webcam> [--cloud] [--source demo-a|demo-b|demo-icu]');
  process.exit(1);
}

const result = spawnSync(python, args, {cwd: repoRoot, stdio: 'inherit', env: childEnv});
if (result.error) {
  console.error('Failed to start Python detector (' + python + '):', result.error.message);
  console.error('Create a virtual environment in ai/.venv and install ai/requirements.txt, or set NEXCARE_PYTHON.');
}
process.exit(result.status ?? 1);
