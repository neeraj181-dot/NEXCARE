import {Readable} from 'node:stream';
import {waitUntil} from '@vercel/functions';
import {connect} from '../backend/scripts/cloud-activation/firebase.mjs';
import {hostedActivationHandler} from '../backend/scripts/cloud-activation/hosted-handler.mjs';
import {openHostedOperator} from '../backend/scripts/cloud-activation/hosted-operator.mjs';

const origin=process.env.NEXCARE_HOSTED_ORIGIN;
let service;
function load(){
  if(!service)service=Promise.resolve().then(()=>{
    if(process.env.NEXCARE_HOSTED_PROVISIONING_VERIFIED!=='nexcare-33d19'||!process.env.NEXCARE_HOSTED_API_KEY)throw Error('Hosted activation is not configured.');
    return connect({projectId:'nexcare-33d19',apiKey:process.env.NEXCARE_HOSTED_API_KEY},{normal:true,stage:'ready',callbackOrigin:origin},undefined,openHostedOperator());
  }).catch(error=>{service=undefined;throw error;});
  return service;
}

const unavailable=()=>Response.json({error:'Service unavailable.'},{status:503,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});

async function handle(request){
  if(!origin)return unavailable();
  let handler;
  try{handler=hostedActivationHandler(load,{origin,defer:promise=>waitUntil(promise)});}catch{return unavailable();}
  const body=request.body?Readable.fromWeb(request.body):Readable.from([]);
  const url=new URL(request.url);
  Object.assign(body,{url:url.pathname+url.search,method:request.method,headers:Object.fromEntries(request.headers),socket:{remoteAddress:null}});
  let status,headers={},data;
  const response={writeHead(s,h={}){status=s;headers=h;return this;},end(value){data=value;return this;}};
  try{
    await handler(body,response);
    return new Response(data??null,{status:status||500,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer',...headers}});
  }catch{return unavailable();}
}
export default {fetch:handle};
