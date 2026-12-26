import React,{useContext,useEffect,useState} from 'react';
import {collection,doc,getDocFromServer,onSnapshot,query,where} from 'firebase/firestore';
import {auth,db} from '../../firebase-local.js';
import {Panel,Table,Notice,Tag,SectionContext} from '../../components.jsx';
import {OverviewLink} from '../OverviewAction.jsx';
import {summaryRef} from '../../discharge.js';
import {PrescriptionSheet, groupPrescriptions} from '../PrescriptionSheet.jsx';
import {PatientHandwrittenSheets} from '../HandwrittenPrescription.jsx';
import {HomeReminders,PatientDischargeProgress} from './HomeReminders.jsx';
import {DischargeMedicines,DischargeProgress} from '../DischargePlan.jsx';

const currentRx=['Issued','Dispensed'];
const chart=(patient,stayId,kind)=>collection(db,'clinical',patient,'admissions',stayId,kind);
const local=t=>t.toDate().toLocaleString();

function Download({profile,stayId,rows}){
  const [message,set]=useState('');
  async function download(){
    set('Preparing.');
    try{
      const {savePrescriptionSheet}=await import('./prescriptionPdf.js');
      const results=await Promise.all(rows.map(rx=>getDocFromServer(doc(chart(profile.patient,stayId,'prescriptions'),rx.id))));
      const fresh=results.map((result,i)=>({...result.data(),id:result.id}));
      if(auth.currentUser?.uid!==profile.uid || fresh.some((rx,i)=>!currentRx.includes(rx.status) ||
        rx.patient!==profile.patient || rx.stayId!==stayId || rx.authorUid!==rows[i].authorUid ||
        rx.sheetId!==rows[i].sheetId)) throw Error();
      await savePrescriptionSheet(profile,fresh);
      set('');
    }catch{set('Download unavailable. Check access and connection.');}
  }
  return <><button className="outline" onClick={download} disabled={message==='Preparing.'}>Download PDF</button>
    {message && <Notice>{message}</Notice>}</>;
}

function OverviewRecords({stayId,orders,readings,error,upcoming}){
  const latestReading=readings?.[0];
  const latestOrder=orders?.[0];
  const unavailable=error?'Records unavailable. Check your admission and connection.':null;
  return <div className="two">
    <Panel title="Latest released updates">
      <p className="empty">{latestReading
        ? <>Vital signs recorded {local(latestReading.recordedAt)} � BP {latestReading.systolic}/{latestReading.diastolic} mmHg</>
        : unavailable || (stayId && !readings?'Loading observations.':'No observations released for this admission.')}</p>
      <OverviewLink role="patient" page="my-observations">View observations</OverviewLink>
      <p className="empty">{latestOrder
        ? <>{latestOrder.medicine} � {latestOrder.status} � Issued {local(latestOrder.issuedAt)}</>
        : unavailable || (stayId && !orders?'Loading prescriptions.':'No prescriptions issued for this admission.')}</p>
      <OverviewLink role="patient" page="my-prescriptions">View prescriptions</OverviewLink>
    </Panel>
    <Panel title="Upcoming medicine reminders" sub={stayId?"Scheduled nurse administration":"After discharge"}>
      {upcoming.length>0?<ul>{upcoming.slice(0,3).map(({o,t})=>
        <li key={o.id+'-'+t.toMillis()}><strong>{o.medicine}</strong> � {local(t)}</li>)}</ul>
        : <p className="empty">{unavailable || (stayId && !orders?'Loading reminders.':stayId?'No upcoming medicine reminders.':'Open reminders to set personal reminders from your latest discharge plan.')}</p>}
      <OverviewLink role="patient" page="medicine-reminders">View medicine reminders</OverviewLink>
    </Panel>
  </div>;
}

function Records({profile,stayId,overview,archived=false}){
  const [orders,setOrders]=useState();
  const [readings,setReadings]=useState();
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
  const times=(orders||[]).flatMap(o=>o.scheduledTimes?.length?o.scheduledTimes.map(t=>({o,t})):[{o}])
    .sort((a,b)=>(a.t?.toMillis()??Infinity)-(b.t?.toMillis()??Infinity));
  if(overview) return <OverviewRecords stayId={stayId} orders={error?null:orders} readings={error?null:readings}
    error={error} upcoming={error?[]:times.filter(x=>x.t?.toMillis()>=now)}/>;
  if(error) return <Notice>Records unavailable. Check your current admission and connection.</Notice>;
  const next=times.find(x=>x.t?.toMillis()>=now);
  const observations=<Table headers={['Recorded','Temp (�C)','Pulse (bpm)','Breaths/min','BP (mmHg)','SpO2 (%)']}
    empty="No observations released for this admission."
    rows={(readings||[]).map(r=>[local(r.recordedAt),r.temperatureC,r.pulseBpm,r.breathsPerMin,r.systolic+'/'+r.diastolic,r.spo2])}/>;
  const prescriptions=orders?.length ? <div className="rx-sheets">
    {groupPrescriptions(orders).map(rows=><PrescriptionSheet key={rows[0].id}
      rows={rows} patientName={profile.name} footer={<Download profile={profile} stayId={stayId} rows={rows}/>}/>)}
    </div> : <p className="empty">No prescriptions issued for this admission.</p>;
  if(archived) return <><h3>Released observations</h3>{observations}
    <h3>Issued prescriptions</h3><PatientHandwrittenSheets profile={profile} stayId={stayId}/>{prescriptions}</>;
  return <>
    <Panel title="My observations" sub="Measurements released by your treating doctor">
      {observations}
    </Panel>
    <Panel title="My lab results"><p className="empty">Laboratory results are not connected.</p></Panel>
    <Panel title="My prescriptions" sub="Fictional records � Current admission">
      <PatientHandwrittenSheets profile={profile} stayId={stayId}/>{prescriptions}
    </Panel>
    <Panel title="Medicine reminders" sub={(stayId?'Nurse administration':'Personal reminders after discharge')+' | '+Intl.DateTimeFormat().resolvedOptions().timeZone}>
      {stayId?<><Notice>For information only. Your nurse administers medicines. Do not take them yourself. No SMS or push alerts.</Notice>
      <Table headers={['Medicine','Scheduled time','Reminder']} empty="No schedule recorded."
        rows={times.map(x=>[x.o.medicine,x.t?local(x.t):'No schedule recorded',!x.t?'-':
          x===next?<Tag>Next scheduled</Tag>:x.t.toMillis()<now?'Time passed � administration unconfirmed':'Upcoming'])}/></>:<HomeReminders profile={profile}/>}
    </Panel>
  </>;
}

function DischargeSummary({profile,stay}){
  const [summary,setSummary]=useState();
  const [message,report]=useState('');
  const ref=summaryRef(profile.patient,stay.id);
  useEffect(()=>onSnapshot(summaryRef(profile.patient,stay.id),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) setSummary(snap.data() ?? null);
  },()=>setSummary(null)),[profile.patient,stay.id]);
  async function download(){
    report('Preparing.');
    try{
      const fresh=(await getDocFromServer(ref)).data();
      if(auth.currentUser?.uid!==profile.uid || fresh?.patient!==profile.patient || fresh.stayId!==stay.id) throw Error();
      const {saveDischargePdf}=await import('./dischargePdf.js');
      await saveDischargePdf(profile,stay,fresh);
      report('');
    } catch {report('Discharge PDF unavailable. Check your connection and access.');}
  }
  if(summary===undefined) return <p role="status">Loading discharge summary.</p>;
  if(!summary) return <Notice>No released discharge summary is available.</Notice>;
  return <>
    <p className="empty">Fictional discharge � {local(stay.dischargedAt)} � {summary.doctor}</p>
    <DischargeProgress status="discharged"/>
    <h3>Discharge summary</h3><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{summary.summary}</p>
    <DischargeMedicines medications={summary.medications}/>
    <h3>Follow-up instructions</h3><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{summary.followUp}</p>
    <button className="outline" onClick={download} disabled={message==='Preparing.'}>Download discharge PDF</button>
    {message && <Notice>{message}</Notice>}
  </>;
}

function DischargeHistory({profile}){
  const [history,setHistory]=useState();
  const [selected,select]=useState('');
  const [error,fail]=useState(false);
  useEffect(()=>onSnapshot(collection(db,'patientDischarges',profile.patient,'stays'),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites)
      setHistory(snap.docs.map(row=>({...row.data(),id:row.id})).sort((a,b)=>b.dischargedAt.toMillis()-a.dischargedAt.toMillis()));
  },()=>fail(true)),[profile.patient]);
  const stay=history?.find(row=>row.id===selected) ?? history?.[0];
  return <Panel title="Discharge history" sub="Released records from completed admissions">
    {error ? <Notice>Discharge history unavailable.</Notice> : !history ? <p role="status">Loading discharge history.</p>
      : !stay ? <p className="empty">No completed discharge summaries.</p> : <>
        <label>Discharged admission
          <select value={stay.id} onChange={e=>select(e.target.value)}>
            {history.map(row=><option key={row.id} value={row.id}>{local(row.dischargedAt)} � {row.id}</option>)}
          </select>
        </label>
        <DischargeSummary key={stay.id} profile={profile} stay={stay}/>
        <Records key={'records-'+stay.id} profile={profile} stayId={stay.id} archived/>
      </>}
  </Panel>;
}

export function Patient({profile}){
  const section=useContext(SectionContext);
  const overview=section==='overview';
  const [stay,setStay]=useState();
  const [error,fail]=useState(false);
  useEffect(()=>onSnapshot(doc(db,'patientAdmissions',profile.patient),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites)
      setStay(snap.data()?.status==='occupied'?snap.data():null);
  },()=>fail(true)),[profile.patient]);
  if(section==='discharge-history') return <DischargeHistory profile={profile}/>;
  if(error) return <Notice>Unable to access this admission.</Notice>;
  if(stay===undefined) return <p role="status">Checking your admission.</p>;
  return <>
    <Panel title="My admission" sub={profile.name+' � '+profile.patient}>
      {overview?<>
        {stay?<div className="status-strip">
          <span>Status <b>Admitted</b></span>
          <span>Ward <b>{stay.ward || 'Not recorded'}</b></span>
          <span>Bed <b>{stay.bed || 'Not recorded'}</b></span>
          <span>Treating doctor <b>{stay.doctor || 'Not assigned'}</b></span>
        </div>:<p className="empty">No active admission. Completed stays appear in Discharge history.</p>}
        {stay&&<PatientDischargeProgress profile={profile} stay={stay}/>}
        <OverviewLink role="patient" page="my-admission" primary>View admission</OverviewLink>
        <OverviewLink role="patient" page="discharge-history" icon="history">View discharge history</OverviewLink>
      </>:<Table headers={['Status','Ward','Bed','Treating doctor']} empty="No active admission."
        rows={stay?[['Admitted',stay.ward,stay.bed,stay.doctor||'Not assigned']]:[]}/>}
    </Panel>
    <Records key={stay?.stayId||'none'} profile={profile} stayId={stay?.stayId} overview={overview}/>
  </>;
}
