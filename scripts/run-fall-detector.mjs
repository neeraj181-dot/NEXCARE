import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const detectorDir = join(root, 'Ai patient recognitation');
const python = join(detectorDir, '.venv', 'Scripts', 'python.exe');
const bridge = join(root, 'scripts', 'fall-alert-bridge.py');
const defaultVideo = join(detectorDir, 'videos', 'Actor_falling_in_hospital_ward_aa656199.mp4');

const [mode = 'recorded', ...rest] = process.argv.slice(2);
const hasFlag = flag => rest.includes(flag);
const flagValue = flag => {
  const idx = rest.indexOf(flag);
  return idx >= 0 && idx + 1 < rest.length ? rest[idx + 1] : null;
};

if (!existsSync(python)) {
  console.error('Missing copied detector Python environment:', python);
  process.exit(1);
}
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

if (mode === 'recorded') {
  const video = resolve(root, flagValue('--video') || defaultVideo);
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
    console.error(
      'Webcam mode is opt-in only. Confirm you are ready for a safe staged test and pass --confirm-webcam:\n' +
      '  npm run ai:webcam -- --confirm-webcam --source demo-a --camera-index 0'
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
  console.error('Usage: node scripts/run-fall-detector.mjs <recorded|webcam> [--source demo-a|demo-b|demo-icu]');
  process.exit(1);
}

const result = spawnSync(python, args, {cwd: root, stdio: 'inherit'});
process.exit(result.status ?? 1);
