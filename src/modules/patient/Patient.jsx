import React,{useEffect,useState} from 'react';
import {collection,doc,getDocFromServer,onSnapshot,query,where} from 'firebase/firestore';
import {auth,db} from '../../firebase-local.js';
import {Panel,Table,Notice,Tag} from '../../components.jsx';

const currentRx=['Issued','Dispensed'];
const chart=(patient,stayId,kind)=>collection(db,'clinical',patient,'admissions',stayId,kind);
const local=t=>t.toDate().toLocaleString();

function Download({profile,stayId,rx}){
  const [message,set]=useState('');
  async function download(){
    set('Preparing…');
    try{
      const {savePrescription}=await import('./prescriptionPdf.js');
      const result=await getDocFromServer(doc(chart(profile.patient,stayId,'prescriptions'),rx.id));
      const fresh=result.data();
      if(auth.currentUser?.uid!==profile.uid || !currentRx.includes(fresh?.status) ||
         fresh.patient!==profile.patient || fresh.stayId!==stayId) throw Error();
      await savePrescription(profile,{...fresh,id:result.id});
      set('');
    }catch{set('Download unavailable. Check access and connection.');}
  }
  return <><button className="outline" onClick={download} disabled={message==='Preparing…'}>Download PDF</button>
    {message && <Notice>{message}</Notice>}</>;
}

function Records({profile,stayId}){
  const [orders,setOrders]=useState([]);
  const [readings,setReadings]=useState([]);
  const [error,fail]=useState(false);
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    if(!stayId) return;
    function watch(ref,update,field){
      return onSnapshot(ref,{includeMetadataChanges:true},snap=>{
        if(snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        update(snap.docs.map(d=>({...d.data(),id:d.id})).sort((a,b)=>b[field].toMillis()-a[field].toMillis()));
      },()=>fail(true));
    }
    const stopRx=watch(query(chart(profile.patient,stayId,'prescriptions'),where('status','in',currentRx)),setOrders,'issuedAt');
    const stopVitals=watch(chart(profile.patient,stayId,'releasedObservations'),setReadings,'recordedAt');
    const timer=setInterval(()=>tick(Date.now()),30000);
    return ()=>{stopRx();stopVitals();clearInterval(timer);};
  },[profile.patient,stayId]);
  if(error) return <Notice>Records unavailable. Check your current admission and connection.</Notice>;
  const times=orders.flatMap(o=>o.scheduledTimes?.length?o.scheduledTimes.map(t=>({o,t})):[{o}])
    .sort((a,b)=>(a.t?.toMillis()??Infinity)-(b.t?.toMillis()??Infinity));
  const next=times.find(x=>x.t?.toMillis()>=now);
  return <>
    <Panel title="My observations" sub="Measurements released by your treating doctor">
      <Table headers={['Recorded','Temp (°C)','Pulse (bpm)','Breaths/min','BP (mmHg)','SpO₂ (%)']}
        empty="No observations released for this admission."
        rows={readings.map(r=>[local(r.recordedAt),r.temperatureC,r.pulseBpm,r.breathsPerMin,r.systolic+'/'+r.diastolic,r.spo2])}/>
    </Panel>
    <Panel title="My lab results"><p className="empty">Laboratory results are not connected.</p></Panel>
    <Panel title="My prescriptions" sub="Fictional records · Current admission">
      <Table headers={['Medicine','Units issued','Doctor','Issued','Status','Prescription']}
        empty="No prescriptions issued for this admission."
        rows={orders.map(o=>[o.medicine,o.quantity,o.authorName,local(o.issuedAt),<Tag>{o.status}</Tag>,
          <Download key={o.id} profile={profile} stayId={stayId} rx={o}/>])}/>
    </Panel>
    <Panel title="Medicine reminders" sub={'Nurse administration · '+Intl.DateTimeFormat().resolvedOptions().timeZone}>
      <Notice>For information only. Your nurse administers medicines. Do not take them yourself. No SMS or push alerts.</Notice>
      <Table headers={['Medicine','Scheduled time','Reminder']} empty="No schedule recorded."
        rows={times.map(x=>[x.o.medicine,x.t?local(x.t):'No schedule recorded',!x.t?'—':
          x===next?<Tag>Next scheduled</Tag>:x.t.toMillis()<now?'Time passed · administration unconfirmed':'Upcoming'])}/>
    </Panel>
  </>;
}

export function Patient({profile}){
  const [stay,setStay]=useState();
  const [error,fail]=useState(false);
  useEffect(()=>onSnapshot(doc(db,'patientAdmissions',profile.patient),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites)
      setStay(snap.data()?.status==='occupied'?snap.data():null);
  },()=>fail(true)),[profile.patient]);
  if(error) return <Notice>Unable to access this admission.</Notice>;
  if(stay===undefined) return <p role="status">Checking your admission…</p>;
  return <>
    <Panel title="My admission" sub={profile.name+' · '+profile.patient}>
      <Table headers={['Status','Ward','Bed','Treating doctor']} empty="No active admission."
        rows={stay?[['Admitted',stay.ward,stay.bed,stay.doctor||'Not assigned']]:[]}/>
    </Panel>
    <Records key={stay?.stayId||'none'} profile={profile} stayId={stay?.stayId}/>
  </>;
}
