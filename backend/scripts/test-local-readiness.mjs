// Simulate partial and incompatible sessions without touching any real emulator.
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectLocal,project,ports} from './local-readiness.mjs';

const scratch=mkdtempSync(join(tmpdir(),'nexcare-readiness-'));
process.env.TMP=process.env.TEMP=process.env.TMPDIR=scratch;
const hub=Object.fromEntries(Object.entries(ports).map(([name,port])=>[name,{host:'127.0.0.1',port}]));
let state='wrong project';
global.fetch=async (url,options)=>{
  const {hostname,port,pathname}=new URL(url);
  assert.equal(hostname,'127.0.0.1');
  assert.equal(options.redirect,'error');
  if(state==='offline') throw Error('offline');
  if(+port===ports.hub) return Response.json(hub);
  assert(pathname.includes('/'+project+'/'));
  if(+port===ports.auth) return Response.json({users:[]});
  if(pathname.endsWith(':listCollectionIds')) return Response.json(state==='empty'?{}:{collectionIds:['stays']});
  return new Response(null,{status:404});
};
assert.equal(await inspectLocal(null),'incompatible');
writeFileSync(join(scratch,'hub-'+project+'.json'),JSON.stringify({origins:['http://127.0.0.1:'+ports.hub]}));
for(state of ['empty','incomplete','offline']) assert.equal(await inspectLocal(null),state);
state='empty';
hub.auth.port++;
assert.equal(await inspectLocal(null),'incompatible');
console.log('PASS simulated wrong project, empty, partial, offline and conflicting ports');
