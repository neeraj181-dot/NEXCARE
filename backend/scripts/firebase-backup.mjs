import {cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {basename,dirname,join,resolve} from 'node:path';
const json=file=>JSON.parse(readFileSync(file,'utf8'));
export function validateExport(dir){
  const meta=json(join(dir,'firebase-export-metadata.json'));
  if(meta.auth?.path!=='auth_export'||meta.firestore?.path!=='firestore_export'||meta.firestore.metadata_file!=='firestore_export/firestore_export.overall_export_metadata')throw Error('Missing Auth or Firestore export metadata');
  if(!json(join(dir,'auth_export','accounts.json')).users?.length)throw Error('Missing Auth accounts');
  json(join(dir,'auth_export','config.json'));
  if(!statSync(join(dir,meta.firestore.metadata_file)).size||!readdirSync(join(dir,'firestore_export'),{recursive:true}).some(f=>/output-\d+$/.test(f)&&statSync(join(dir,'firestore_export',f)).size))throw Error('Firestore export incomplete');
  return true;
}
export function newestExport(root){
  const candidates=[];
  for(const part of ['working','snapshots']){
    const dir=join(root,part);if(!existsSync(dir))continue;
    for(const name of readdirSync(dir)){
      const path=join(dir,name);
      try{validateExport(path);candidates.push({path,time:statSync(join(path,'firebase-export-metadata.json')).mtimeMs})}catch{}
    }
  }
  return candidates.sort((a,b)=>b.time-a.time||b.path.localeCompare(a.path))[0]?.path;
}
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
export function copyVerifiedExport(source,target){
  validateExport(source);
  if(existsSync(target))throw Error('Backup destination already exists: '+target);
  mkdirSync(dirname(target),{recursive:true});
  cpSync(source,target,{recursive:true,force:false,errorOnExist:true,preserveTimestamps:true});
  for(const file of readdirSync(source,{recursive:true})){
    const path=join(source,file);
    if(statSync(path).isFile()&&hash(path)!==hash(join(target,file)))throw Error('Backup verification failed');
  }
  validateExport(target);
}
// Only recover the exact source named by the emulator's failed rename to our unique target.
export function recoverRename(target,message,workspace=process.cwd()){
  const match=String(message).match(/rename '([^']+)' -> '([^']+)'/i);
  if(!match||resolve(match[2])!==resolve(target)||dirname(resolve(match[1]))!==resolve(workspace)||!/^firebase-export-\d+[\w-]+$/.test(basename(match[1])))return false;
  copyVerifiedExport(resolve(match[1]),target);return true;
}
export function recoverExitExport(target,log='firebase-debug.log'){
  if(existsSync(target)){validateExport(target);return true}
  if(!existsSync(log))return false;
  const lines=readFileSync(log,'utf8').split(/\r?\n/).reverse();
  for(const line of lines){
    if(line.includes('Export failed:')&&line.includes('rename')&&recoverRename(target,line))return true;
  }
  return false;
}
export function uniqueExport(root,kind='auto'){
  return join(root,'snapshots',new Date().toISOString().replaceAll(':','-')+'-'+kind+'-'+randomUUID().slice(0,8));
}
export async function checkpoint(root,ports,inspect,kind='auto'){
  if(await inspect(null)!=='ready')throw Error('The verified local emulator is not ready');
  const target=resolve(uniqueExport(root,kind));
  mkdirSync(dirname(target),{recursive:true});
  const result=await fetch('http://127.0.0.1:'+ports.hub+'/_admin/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:target,initiatedBy:'nexcare-local-backup'}),redirect:'error',signal:AbortSignal.timeout(120000)});
  if(!result.ok){
    const msg=(await result.json()).message;
    if(!recoverRename(target,msg))throw Error('Export failed: '+msg);
    console.log('Windows rename blocked; copied and verified the original export.');
  }
  validateExport(target);return target;
}


export function recoverInterruptedShutdowns(root,log='firebase-debug.log'){
  if(!existsSync(log))return;
  const working=resolve(root,'working');
  for(const line of readFileSync(log,'utf8').split(/\r?\n/)){
    if(!line.includes('Export failed:')||!line.includes('rename'))continue;
    const match=line.match(/rename '([^']+)' -> '([^']+)'/i);
    if(!match)continue;
    const target=resolve(match[2]);
    if(dirname(target)!==working||existsSync(target)||!/^\d{4}-\d{2}-\d{2}T[\w.-]+$/.test(basename(target)))continue;
    try{if(recoverRename(target,line))console.log('Recovered interrupted shutdown export: '+target);}catch(e){console.warn('Kept incomplete shutdown export for manual recovery: '+e.message);}
  }
}
