import {execFileSync, spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {delimiter, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {connect} from 'node:net';
import {setTimeout as wait} from 'node:timers/promises';
import {inspectLocal, latest, ports, project, recovery, root as dataRoot} from './local-readiness.mjs';
import {checkpoint, recoverExitExport, recoverInterruptedShutdowns} from './firebase-backup.mjs';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const backendDir = resolve(scriptsDir, '..');
const repoRoot = resolve(backendDir, '..');
const firebaseJsonPath = join(backendDir, 'firebase.json');
const [command, restore] = process.argv.slice(2);
const root = resolve(dataRoot);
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
async function firebase(args,source) {
  // Resolve the pinned CLI first. A nested npm exec exits early on Windows Ctrl+C.
  const npm=process.env.npm_execpath || join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
  const search=execFileSync(process.execPath,[npm,'exec','--yes','--prefer-offline',
    '--package=firebase-tools@15.0.0','--','node','-p','process.env.PATH'],{encoding:'utf8'});
  const cli=search.trim().split(delimiter).map(bin=>join(bin,'..','firebase-tools'))
    .find(dir=>existsSync(join(dir,'package.json')) && json(join(dir,'package.json')).version==='15.0.0');
  if(!cli) throw Error('Unable to resolve firebase-tools 15.0.0.');
  // Share the terminal so Firebase receives Ctrl+C and completes its own export.
  process.on('SIGINT',()=>{});
  const child=spawn(process.execPath,[join(cli,'lib','bin','firebase.js'),...args,'--config',firebaseJsonPath,'--project',project],{stdio:'inherit'});
  let backupTimer;
  const finished=new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('exit',resolve);
  });
  if(args[0]==='emulators:start'){
    let state='offline';
    for(let i=0;i<180 && child.exitCode===null;i++){
      await wait(750);
      state=await inspectLocal(source || null);
      if(state==='ready' || (command==='new' && state==='empty')) break;
    }
    if(command==='new' && state==='empty'){
      console.log('Creating NEW fictional baseline in the verified empty demo.');
      try {
        execFileSync(process.execPath,[join(scriptsDir,'seed-firebase.mjs')],{stdio:'inherit'});
        state=await inspectLocal(null);
      }catch{state='incomplete';}
    }
    if(state==='ready') {
      const services=await (await fetch('http://127.0.0.1:'+ports.hub+'/emulators',{redirect:'error'})).json();
      writeFileSync(join(root,'session.json'),JSON.stringify({pid:services.firestore.pid,source:source||null}));
      console.log('NexCare ready. Auth and Firestore verified. Start npm run dev in terminal 2.');
      let busy=false;
      const save=async()=>{if(busy||child.exitCode!==null)return;busy=true;try{console.log('Automatic backup saved: '+await checkpoint(root,ports,inspectLocal));}catch(e){console.warn('Automatic backup pending: '+e.message);}finally{busy=false;}};
      void save();backupTimer=setInterval(save,30000);
    }
    else console.error('NexCare startup refused ('+state+'). '+recovery);
  }
  const code=await finished;
  clearInterval(backupTimer);
  if(code!==0) throw Error('Firebase CLI exited with code '+code+'. Check its output.');
}

mkdirSync(working,{recursive:true});
mkdirSync(snapshots,{recursive:true});
const occupied = await Promise.all(Object.values(ports).map(listening));
if(command==='start' || command==='new') {
  if(occupied.some(Boolean)){
    const state=await inspectLocal();
    const used=Object.values(ports).filter((_,i)=>occupied[i]).join(', ');
    if(state==='ready' && command==='start' && !restore) console.log('NexCare already running. Use the current frontend or start npm run dev once. If started manually, snapshot before stopping.');
    else {console.error('Startup refused. Local Firebase ports in use: '+used+' ('+state+'). No import performed. '+recovery);process.exitCode=1;}
    process.exit(process.exitCode||0);
  }
  const config=json(firebaseJsonPath).emulators;
  for(const [key,port] of Object.entries(ports)){
    if(key==='ui' && config.ui?.enabled && (config.ui.host??'127.0.0.1')==='127.0.0.1' && config.ui.port===port) continue;
    const service=config[key] || (key==='hub'?{host:'127.0.0.1',port:14410}:{});
    if(service.port!==port || service.host!=='127.0.0.1') throw Error('Check backend/firebase.json. Expected loopback '+key+' on '+port);
  }
  recoverInterruptedShutdowns(root, join(repoRoot, 'firebase-debug.log'));
  let source=latest();
  if(command==='new' && (source || restore || readdirSync(snapshots).length))
    throw Error('Saved data exists. Use npm run firebase:start or select a saved snapshot. Nothing changed.');
  if(restore) {
    if(!/^(snapshots|working)\/[\w.-]+$/.test(restore) || restore.includes('..'))
      throw Error('Specify snapshots/<folder> or working/<folder> under .firebase-local.');
    source=join(root,restore);
  }
  const target=join(working,stamp);
  const args=['emulators:start','--only','auth,firestore','--export-on-exit',target];
  if(source) {
    try {validate(source);}catch{throw Error('Saved export incomplete. No services started. Select an intact snapshot as described in FIREBASE-LOCAL.md.');}
    console.log('Importing',source);
    args.push('--import',source);
  } else if(readdirSync(snapshots).length) {
    throw Error('Snapshots exist but no working export. Select one explicitly before starting.');
  } else if(command!=='new') throw Error('No working export. Restore a saved export, or explicitly create a NEW fictional baseline with npm run firebase:new.');
  if(existsSync(target)) throw Error('Export destination exists.');
  console.log('Graceful shutdown will save to',target);
  try {await firebase(args,source);}
  catch(e){if(!recoverExitExport(target))throw e;}
  if(!recoverExitExport(target))throw Error('Shutdown export not verified. Latest automatic backup is retained.');
  console.log('Saved Auth and Firestore:',target);
} else if(command==='snapshot') {
  if(!occupied.every(Boolean)) throw Error('Start the local NexCare emulators before taking a snapshot.');
  const state=await inspectLocal(null);
  if(state==='incompatible' || state==='offline' || state==='empty') throw Error('Cannot snapshot this session: '+state);
  console.log('Saved Auth and Firestore snapshot:',await checkpoint(root,ports,inspectLocal,'manual'));
} else if(command==='watch') {
  const h=await (await fetch('http://127.0.0.1:'+ports.hub+'/emulators')).json();
  const pid=h.firestore.pid;
  let running=true,offline=0;process.on('SIGINT',()=>{running=false;});
  while(running){
    try{
      const current=await (await fetch('http://127.0.0.1:'+ports.hub+'/emulators',{signal:AbortSignal.timeout(3000)})).json();
      if(current.firestore?.pid!==pid)break;offline=0;
      console.log('Automatic backup saved: '+await checkpoint(root,ports,inspectLocal));
    }catch(e){console.warn('Automatic backup pending: '+e.message);if(++offline>=2)break;}
    if(running)await wait(30000);
  }
} else throw Error('Use npm run firebase:start or npm run firebase:snapshot.');
