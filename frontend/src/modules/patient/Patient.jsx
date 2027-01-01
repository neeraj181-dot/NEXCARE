import React,{useContext,useEffect,useState} from 'react';
import {collection,doc,getDocFromServer,onSnapshot,query,where} from 'firebase/firestore';
import {auth,db} from '../../firebase-local.js';
import {Panel,Table,Notice,SectionContext} from '../../components.jsx';
import {OverviewLink} from '../OverviewAction.jsx';
import {LAB_RESULTS_ENABLED} from '../../features.js';
import {dischargeRef,summaryRef} from '../../discharge.js';
import {PrescriptionSheet, groupPrescriptions} from '../PrescriptionSheet.jsx';
import {PatientHandwrittenSheets} from '../HandwrittenPrescription.jsx';
import {DischargeMedicines,DischargeProgress} from '../DischargePlan.jsx';

const currentRx=['Issued','Dispensed'];
const chart=(patient,stayId,kind)=>collection(db,'clinical',patient,'admissions',stayId,kind);
const local=t=>t.toDate().toLocaleString();

function watchRows(ref,update,fail,field){
  return onSnapshot(ref,{includeMetadataChanges:true},snap=>{
    if(snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
    update(snap.docs.map(row=>({...row.data(),id:row.id})).sort((a,b)=>b[field].toMillis()-a[field].toMillis()));
  },()=>fail(true));
}

function useIssuedOrders(patient,stayId){
  const [orders,setOrders]=useState();
  const [error,fail]=useState(false);
  useEffect(()=>{
    if(!stayId) return;
    return watchRows(query(chart(patient,stayId,'prescriptions'),where('status','in',currentRx)),setOrders,fail,'issuedAt');
  },[patient,stayId]);
  return {orders,error};
}

function Download({profile,stayId,rows}){
  const [message,set]=useState('');
  async function download(){
    set('Preparing…');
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
  return <><button className="outline" onClick={download} disabled={message==='Preparing…'}>Download PDF</button>
    {message && <Notice>{message}</Notice>}</>;
}

function OverviewRecords({stayId,orders,readings,error}){
  const latestReading=readings?.[0];
  const latestOrder=orders?.[0];
  const unavailable=error?'Records unavailable. Check your admission and connection.':null;
  return <Panel title="Latest released updates">
      <p className="empty">{latestReading
        ? <>Vital signs recorded {local(latestReading.recordedAt)} · BP {latestReading.systolic}/{latestReading.diastolic} mmHg</>
        : unavailable || (stayId && !readings?'Loading observations…':'No observations released for this admission.')}</p>
      <OverviewLink role="patient" page="my-observations">View observations</OverviewLink>
      <p className="empty">{latestOrder
        ? <>{latestOrder.medicine} · {latestOrder.status} · Issued {local(latestOrder.issuedAt)}</>
        : unavailable || (stayId && !orders?'Loading prescriptions…':'No prescriptions issued for this admission.')}</p>
      <OverviewLink role="patient" page="my-prescriptions">View prescriptions</OverviewLink>
    </Panel>;
}

function Records({profile,stayId,section}){
  const overview=section==='overview';
  const observationsPage=section==='my-observations';
  const needsOrders=overview;
  const {orders,error:ordersError}=useIssuedOrders(profile.patient,needsOrders?stayId:null);
  const [readings,setReadings]=useState();
  const [error,fail]=useState(false);
  useEffect(()=>{
    if(!stayId) return;
    const stopVitals=(overview || observationsPage)
      ? watchRows(chart(profile.patient,stayId,'releasedObservations'),setReadings,fail,'recordedAt') : undefined;
    return stopVitals;
  },[profile.patient,stayId,overview,observationsPage]);
  const unavailable=error || ordersError;
  if(overview) return <OverviewRecords stayId={stayId} orders={unavailable?null:orders} readings={unavailable?null:readings}
    error={unavailable}/>;
  if(unavailable) return <Notice>Records unavailable. Check your current admission and connection.</Notice>;
  const observations=<Table headers={['Recorded','Temp (°C)','Pulse (bpm)','Breaths/min','BP (mmHg)','SpO₂ (%)']}
    empty="No observations released for this admission."
    rows={(readings||[]).map(r=>[local(r.recordedAt),r.temperatureC,r.pulseBpm,r.breathsPerMin,r.systolic+'/'+r.diastolic,r.spo2])}/>;
  return <>
    <Panel title="My observations" sub="Measurements released by your treating doctor">
      {observations}
    </Panel>
    {LAB_RESULTS_ENABLED && <Panel title="My lab results"><p className="empty">Laboratory results are not connected.</p></Panel>}
  </>;
}

function StayPrescriptions({profile,stayId}){
  const {orders,error}=useIssuedOrders(profile.patient,stayId);
  return <>
    <PatientHandwrittenSheets profile={profile} stayId={stayId}/>
    {error ? <Notice>Issued prescriptions are unavailable.</Notice>
      : !orders ? <p role="status">Loading issued prescriptions…</p>
      : !orders.length ? <p className="empty">No structured prescriptions issued for this admission.</p>
      : <div className="rx-sheets">
        {groupPrescriptions(orders).map(rows=><PrescriptionSheet key={rows[0].id}
          rows={rows} patientName={profile.name} footer={<Download profile={profile} stayId={stayId} rows={rows}/>}/>)}
      </div>}
  </>;
}

function MyPrescriptions({profile,activeStayId}){
  const {history:completed,error}=useCompletedStays(profile.patient);
  const history=error?undefined:completed;
  const [selected,select]=useState('');
  const stayId=selected && (selected===activeStayId || history?.some(stay=>stay.id===selected))
    ? selected : activeStayId || history?.[0]?.id;
  return <Panel title="My prescriptions" sub="Signed and issued prescriptions by admission">
    {error && <Notice>Completed admissions are unavailable.</Notice>}
    {!history && !error && <p role="status">Loading completed admissions…</p>}
    {stayId && <>
      <label>Admission
        <select value={stayId} onChange={event=>select(event.target.value)}>
          {activeStayId && <option value={activeStayId}>Current admission</option>}
          {history?.filter(stay=>stay.id!==activeStayId).map(stay=><option key={stay.id} value={stay.id}>
            Discharged {local(stay.dischargedAt)} · {stay.id}
          </option>)}
        </select>
      </label>
      <StayPrescriptions key={stayId} profile={profile} stayId={stayId}/>
    </>}
    {history && !error && !stayId && <p className="empty">No current or completed admissions.</p>}
  </Panel>;
}

function PatientDischargeProgress({profile,stay}){
 const [state,setState]=useState();
 useEffect(()=>{setState(undefined);if(!stay)return;return onSnapshot(dischargeRef(profile.patient,stay.stayId),{includeMetadataChanges:true},s=>{if(!s.metadata.fromCache&&!s.metadata.hasPendingWrites)setState(s.data()?.status||null);},()=>setState(null));},[profile.patient,stay?.stayId]);
 return <DischargeProgress status={state}/>;
}

function DischargeSummary({profile,stay}){
  const [summary,setSummary]=useState();
  const [message,report]=useState('');
  const ref=summaryRef(profile.patient,stay.id);
  useEffect(()=>onSnapshot(summaryRef(profile.patient,stay.id),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) setSummary(snap.data() ?? null);
  },()=>setSummary(null)),[profile.patient,stay.id]);
  async function download(){
    report('Preparing…');
    try{
      const fresh=(await getDocFromServer(ref)).data();
      if(auth.currentUser?.uid!==profile.uid || fresh?.patient!==profile.patient || fresh.stayId!==stay.id) throw Error();
      const {saveDischargePdf}=await import('./dischargePdf.js');
      await saveDischargePdf(profile,stay,fresh);
      report('');
    } catch {report('Discharge PDF unavailable. Check your connection and access.');}
  }
  if(summary===undefined) return <p role="status">Loading discharge summary…</p>;
  if(!summary) return <Notice>No released discharge summary is available.</Notice>;
  return <>
    <p className="empty">Discharged · {local(stay.dischargedAt)} · {summary.doctor}</p>
    <DischargeProgress status="discharged"/>
    <h3>Discharge summary</h3><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{summary.summary}</p>
    <DischargeMedicines medications={summary.medications}/>
    <h3>Follow-up instructions</h3><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{summary.followUp}</p>
    <button className="outline" onClick={download} disabled={message==='Preparing…'}>Download discharge PDF</button>
    {message && <Notice>{message}</Notice>}
  </>;
}

function useCompletedStays(patient){
  const [history,setHistory]=useState();
  const [error,fail]=useState(false);
  useEffect(()=>watchRows(collection(db,'patientDischarges',patient,'stays'),setHistory,fail,'dischargedAt'),[patient]);
  return {history,error};
}

function DischargeHistory({profile}){
  const {history,error}=useCompletedStays(profile.patient);
  const [selected,select]=useState('');
  const stay=history?.find(row=>row.id===selected) ?? history?.[0];
  return <Panel title="Discharge history" sub="Released records from completed admissions">
    {error ? <Notice>Discharge history unavailable.</Notice> : !history ? <p role="status">Loading discharge history…</p>
      : !stay ? <p className="empty">No completed discharge summaries.</p> : <>
        <label>Discharged admission
          <select value={stay.id} onChange={e=>select(e.target.value)}>
            {history.map(row=><option key={row.id} value={row.id}>{local(row.dischargedAt)} · {row.id}</option>)}
          </select>
        </label>
        <DischargeSummary key={stay.id} profile={profile} stay={stay}/>
      </>}
  </Panel>;
}

export function Patient({profile}){
  const section=useContext(SectionContext);
  const overview=section==='overview';
  const [admission,setAdmission]=useState();
  const stay=admission?.status==='occupied'?admission:null;
  const [error,fail]=useState(false);
  useEffect(()=>onSnapshot(doc(db,'patientAdmissions',profile.patient),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites)
      setAdmission(snap.data() ?? null);
  },()=>fail(true)),[profile.patient]);
  if(section==='discharge-history') return <DischargeHistory key={profile.patient} profile={profile}/>;
  if(error) return <Notice>Unable to access this admission.</Notice>;
  if(admission===undefined) return <p role="status">Checking your admission…</p>;
  if(section==='my-prescriptions') return <MyPrescriptions key={profile.patient} profile={profile}
    activeStayId={stay?.stayId}/>;
  return <>
    <Panel title="My admission" sub={profile.name+' · '+profile.patient}>
      {overview?<>
        {stay?<dl className="nc-metrics nc-admission-metrics" aria-label="Admission details">
          <div><dt>Admission status</dt><dd><span className="nc-admitted">Admitted</span></dd></div>
          <div><dt>Ward</dt><dd>{stay.ward || 'Not recorded'}</dd></div>
          <div><dt>Bed</dt><dd>{stay.bed || 'Not recorded'}</dd></div>
          <div><dt>Treating doctor</dt><dd>{stay.doctor || 'Not assigned'}</dd></div>
        </dl>:<p className="empty">No active admission. Completed stays appear in Discharge history.</p>}
        {stay&&<PatientDischargeProgress profile={profile} stay={stay}/>}
        <div className="overview-actions">
          <OverviewLink role="patient" page="my-admission" primary>View admission</OverviewLink>
          <OverviewLink role="patient" page="discharge-history" icon="history">View discharge history</OverviewLink>
        </div>
      </>:<Table headers={['Status','Ward','Bed','Treating doctor']} empty="No active admission."
        rows={stay?[['Admitted',stay.ward,stay.bed,stay.doctor||'Not assigned']]:[]}/>}
    </Panel>
    {['overview','my-observations',...(LAB_RESULTS_ENABLED?['my-lab-results']:[])].includes(section) &&
      <Records key={section+':'+(stay?.stayId||'none')} profile={profile} stayId={stay?.stayId} section={section}/>}
  </>;
}
