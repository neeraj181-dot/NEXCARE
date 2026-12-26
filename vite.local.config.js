import base from './vite.config.js';
import {installPatientAccounts} from './scripts/patient-accounts.mjs';
import {inspectLocal, recovery, test} from './scripts/local-readiness.mjs';

function install(server) {
  installPatientAccounts(server);
  // The readiness route only returns a fixed state.
  server.middlewares.use('/__nexcare/ready', async (req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(req.method!=='GET' || !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
       !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host||'') ||
       (req.headers.origin && req.headers.origin!=='http://'+req.headers.host)){
      res.writeHead(403).end();
      return;
    }
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({state:await inspectLocal()}));
  });
}

export default {
  ...base,
  define:{
    __NEXCARE_LOCAL_CHECK__:true,__NEXCARE_TEST__:test,
    // Local emulator seed identities only; never imported by the cloud or production config.
    __NEXCARE_DEMO_LOGIN__:JSON.stringify({
      reception:['reception@nexcare.example','nexcare'],
      'head-nurse':['head-nurse@nexcare.example','nexcare'],
      nurse:['nurse-a@nexcare.example','nexcare-a'],
      doctor:['doctor-a@nexcare.example','nexcare-dr-a'],
      pharmacy:['pharmacist-a@nexcare.example','nexcare-rx-a'],
      patient:['patient-a@nexcare.example','nexcare-pt-a']
    })
  },
  server:{...base.server,port:test?15173:5173,cors:false,
    fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/.firebase*/**','**/firebase-export-*/**','**/scripts/**','**/*.log','**/.refact/**']}},
  plugins:[...base.plugins,{
    name:'nexcare-local-check',
    async configureServer(server){
      const state=await inspectLocal();
      if(state!=='ready') console.error('NexCare sign-in blocked ('+state+'). '+recovery);
      else console.log('NexCare local Auth and Firestore verified.');
      install(server);
    },
    configurePreviewServer:install
  }]
};
