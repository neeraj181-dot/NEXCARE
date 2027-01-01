import {clearDraft,draftKey,useDraftForm,useDraftState} from '../formDrafts.js';
import React,{useEffect,useState} from 'react';
import {onSnapshot} from 'firebase/firestore';
import {Field,Notice,Panel} from '../components.jsx';
import {authorizeDischarge,checklist,confirmNursingReadiness,dischargeRef,finalizeDischarge,summaryRef} from '../discharge.js';
import {PatientChart} from './ClinicalRecords.jsx';
import {DischargeMedicines,MedicinePlanEditor,DischargeProgress} from './DischargePlan.jsx';

function useProgress(patient,stayId) {
  const [progress,setProgress]=useState();
  const [error,setError]=useState(false);
  useEffect(()=>onSnapshot(dischargeRef(patient,stayId),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) setProgress(snap.data() ?? null);
  },()=>setError(true)),[patient,stayId]);
  return {progress,error};
}

export function DischargeStatus({patient,stayId}) {
  const {progress,error}=useProgress(patient,stayId);
  return error?'Status unavailable':progress===undefined?'Checking discharge status…':
    ({authorized:'Awaiting nursing readiness',ready:'Nursing readiness recorded',discharged:'Discharged'}[progress?.status] ?? 'In care');
}

function AuthorizedInstructions({patient,stayId}) {
  const [record,setRecord]=useState();
  useEffect(()=>onSnapshot(summaryRef(patient,stayId),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) setRecord(snap.data() ?? null);
  },()=>setRecord(null)),[patient,stayId]);
  if(record===undefined) return <p role="status">Loading authorized instructions…</p>;
  if(!record) return <Notice>Authorized instructions unavailable.</Notice>;
  return <details>
    <summary>Read the clinician’s discharge instructions</summary>
    <h3>Discharge summary</h3><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{record.summary}</p>
    <DischargeMedicines medications={record.medications}/>
    <h3>Follow-up instructions</h3><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{record.followUp}</p>
  </details>;
}

function Review({admission,profile,role}) {
  const {progress,error}=useProgress(admission.patient,admission.stayId);
  const [busy,setBusy]=useState(false);
  const medsKey=draftKey(profile.uid,'discharge-medicines',admission.patient,admission.stayId);
  const [medications,setMedications]=useDraftState(medsKey,[]),[noMedicines,setNoMedicines]=useState(false);
  const draft=useDraftForm(draftKey(profile.uid,'discharge',admission.patient,admission.stayId),['summary','followUp']);
  const [message,report]=useState('');
  async function save(event) {
    event.preventDefault();
    if(busy) return;
    const data=new FormData(event.currentTarget);
    setBusy(true);report('');
    try {
      if(role==='doctor'){
        if(!data.get('summary').trim() || !data.get('followUp').trim()) throw Error('Enter both clinician-written sections.');
        if(!noMedicines&&(!medications.length||medications.some(m=>['name','dose','timing','duration'].some(k=>!m[k].trim()))))throw Error('Complete every medicine instruction or explicitly confirm no home medicines.');
        await authorizeDischarge(admission,profile,data.get('summary'),data.get('followUp'),noMedicines?[]:medications.map(m=>Object.fromEntries(Object.entries(m).map(([k,v])=>[k,v.trim()]))));
      } else if(role==='nurse'){
        await confirmNursingReadiness(admission,profile.uid,Object.fromEntries(checklist.map(([key])=>[key,data.has(key)])));
      } else await finalizeDischarge(admission.request,profile.uid);
      if(role==='doctor'){draft.clear();clearDraft(medsKey);setMedications([]);}
      report(role==='head-nurse'?'Discharge confirmed. Bed now awaits cleaning.':'Discharge step recorded.');
    } catch (error) {
      report(error?.code==='permission-denied'?'The discharge step was denied. Check your assignment and the current status.':error.message);
    } finally {setBusy(false);}
  }
  if(error) return <Notice>Discharge status unavailable.</Notice>;
  if(progress===undefined) return <p role="status">Checking discharge status…</p>;
  const nurseReady=progress?.status==='ready' && progress.readyBy===admission.request?.nurseUid;
  return <>
    <DischargeProgress status={nurseReady?'ready':progress?.status==='ready'?'authorized':progress?.status}/>
    <p className="empty">{progress ? 'Doctor authorized · '+progress.authorizedAt.toDate().toLocaleString() : 'Awaiting assigned doctor authorization.'}
      {progress?.readyAt && ' · Nursing readiness recorded '+progress.readyAt.toDate().toLocaleString()}</p>
    {role==='doctor' && !progress && <form {...draft.props} onSubmit={save}>
      <Field label="Discharge summary"><textarea name="summary" required maxLength={1200} rows={4}/></Field>
      <Field label="Follow-up instructions"><textarea name="followUp" required maxLength={1000} rows={3}/></Field>
      <MedicinePlanEditor rows={medications} setRows={setMedications} noMedicines={noMedicines} setNoMedicines={setNoMedicines}/>
      <button disabled={busy}>Authorize discharge</button>
    </form>}
    {progress && (role==='doctor' || role==='nurse') &&
      <AuthorizedInstructions patient={admission.patient} stayId={admission.stayId}/>}
    {role==='nurse' && progress && progress.status!=='discharged' && progress.readyBy!==profile.uid && <form onSubmit={save}>
      <p>Complete each pending review before confirming readiness. Leave an item unchecked while it is outstanding.</p>
      {checklist.map(([key,label])=><label key={key}><span><input type="checkbox" name={key} required style={{width:'auto'}}/> {label}</span></label>)}
      <button disabled={busy}>Confirm nursing readiness</button>
    </form>}
    {role==='head-nurse' && !nurseReady && <p className="empty">Final discharge is blocked until the current assigned nurse confirms readiness.</p>}
    {role==='head-nurse' && nurseReady && <form onSubmit={save}>
      <label><span><input type="checkbox" required style={{width:'auto'}}/> Confirm the patient has left the ward. Release the bed for cleaning.</span></label>
      <button disabled={busy}>Finalize discharge</button>
    </form>}
    {message && <Notice>{message}</Notice>}
  </>;
}

export function DischargePage({assigned,profile,role}) {
  return <Panel title="Discharge" sub="Review discharge instructions and complete authorized discharge steps.">
    <PatientChart assigned={assigned} enhanced>{admission=><Review admission={admission} profile={profile} role={role}/>}</PatientChart>
  </Panel>;
}
