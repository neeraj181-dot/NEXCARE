import {execFileSync, spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {delimiter, dirname, join, resolve} from 'node:path';
import {connect} from 'node:net';

const [command, restore] = process.argv.slice(2);
const project = 'demo-nexcare3';
const root = resolve('.firebase-local');
const working = join(root,'working');
const snapshots = join(root,'snapshots');
const stamp = new Date().toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8);
const json = file => JSON.parse(readFileSync(file,'utf8'));

function validate(dir) {
  const meta = json(join(dir,'firebase-export-metadata.json'));
  if (meta.auth?.path !== 'auth_export' || meta.firestore?.path !== 'firestore_export' ||
      meta.firestore.metadata_file !== 'firestore_export/firestore_export.overall_export_metadata')
    throw Error('Missing Auth or Firestore metadata in '+dir);
  const users = json(join(dir,'auth_export','accounts.json')).users;
  json(join(dir,'auth_export','config.json'));
  if (!Array.isArray(users) || !users.length || !statSync(join(dir,meta.firestore.metadata_file)).size ||
      !readdirSync(join(dir,'firestore_export'),{recursive:true}).some(f=>/output-\d+$/.test(f) && statSync(join(dir,'firestore_export',f)).size))
    throw Error('Empty or incomplete export. Check the saved snapshots before continuing: '+dir);
}

function listening(port) {
  return new Promise(resolve=>{
    const socket=connect(port,'127.0.0.1');
    socket.once('connect',()=>{socket.destroy(); resolve(true);});
    socket.once('error',()=>resolve(false));
  });
}
async function firebase(args) {
  // Resolve the pinned CLI first. A nested npm exec exits early on Windows Ctrl+C.
  const npm=process.env.npm_execpath || join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
  const search=execFileSync(process.execPath,[npm,'exec','--yes','--prefer-offline',
    '--package=firebase-tools@15.0.0','--','node','-p','process.env.PATH'],{encoding:'utf8'});
  const cli=search.trim().split(delimiter).map(bin=>join(bin,'..','firebase-tools'))
    .find(dir=>existsSync(join(dir,'package.json')) && json(join(dir,'package.json')).version==='15.0.0');
  if(!cli) throw Error('Unable to resolve firebase-tools 15.0.0.');
  // Share the terminal so Firebase receives Ctrl+C and completes its own export.
  process.on('SIGINT',()=>{});
  const child=spawn(process.execPath,[join(cli,'lib','bin','firebase.js'),...args,'--project',project],{stdio:'inherit'});
  const code=await new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('exit',resolve);
  });
  if(code!==0) throw Error('Firebase CLI exited with code '+code+'. Check its output.');
}

mkdirSync(working,{recursive:true});
mkdirSync(snapshots,{recursive:true});
const ports = await Promise.all([9099,8080,4400].map(listening));
if(command==='start') {
  if(ports.some(Boolean)) throw Error('Auth, Firestore or the hub is already running. No services changed.');
  const latest=readdirSync(working).sort().at(-1);
  let source=latest && join(working,latest);
  if(restore) {
    if(!/^(snapshots|working)\/[\w.-]+$/.test(restore) || restore.includes('..'))
      throw Error('Specify snapshots/<folder> or working/<folder> under .firebase-local.');
    source=join(root,restore);
  }
  const target=join(working,stamp);
  const args=['emulators:start','--only','auth,firestore','--export-on-exit',target];
  if(source) {
    validate(source);
    console.log('Importing',source);
    args.push('--import',source);
  } else if(readdirSync(snapshots).length) {
    throw Error('Snapshots exist but no working export. Select one explicitly before starting.');
  } else console.log('NEW fictional baseline. Run npm run firebase:seed once when ready.');
  if(existsSync(target)) throw Error('Export destination exists.');
  console.log('Graceful shutdown will save to',target);
  await firebase(args);
  validate(target);
  console.log('Saved Auth and Firestore:',target);
} else if(command==='snapshot') {
  if(!ports.every(Boolean)) throw Error('Start the local NexCare emulators before taking a snapshot.');
  const services=await (await fetch('http://127.0.0.1:4400/emulators')).json();
  if(services.auth?.port!==9099 || services.firestore?.port!==8080)
    throw Error('Unexpected Auth or Firestore endpoints.');
  const target=join(snapshots,stamp);
  if(existsSync(target)) throw Error('Snapshot destination exists.');
  await firebase(['emulators:export',target]);
  validate(target);
  console.log('Saved Auth and Firestore snapshot:',target);
} else throw Error('Use npm run firebase:start or npm run firebase:snapshot.');
