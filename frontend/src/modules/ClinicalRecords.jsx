import React, {useEffect, useState} from 'react';
import {addDoc, collection, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc} from 'firebase/firestore';
import {db} from '../firebase-local.js';
import {Field, Notice, Table} from '../components.jsx';

export function PatientChart({assigned, children, label = 'Current admission'}) {
  const [stay, select] = useState('');
  const admission = assigned.find(a => a.stayId === stay);
  if (!assigned.length) return <p className="empty">No active admissions in your scope.</p>;
  return <>
    <Field label={label}>
      <select name="admission" value={admission?.stayId || ''} onChange={e=>select(e.target.value)}>
        <option value="">Choose an admitted patient</option>
        {assigned.map(a=><option key={a.stayId} value={a.stayId}>{a.patientName} · {a.patient} · {a.ward} · {a.bed}</option>)}
      </select>
    </Field>
    {admission && <React.Fragment key={stay}>{children(admission)}</React.Fragment>}
  </>;
}

function records(patient, stayId, kind) {
  return collection(db,'clinical',patient,'admissions',stayId,kind);
}

export function History({admission:{patient,stayId}, kind, headers, cells}) {
  const [rows, setRows] = useState(null);
  const [error, report] = useState(false);
  useEffect(()=>onSnapshot(query(records(patient,stayId,kind),orderBy('recordedAt','desc')),
    {includeMetadataChanges:true}, snapshot=>{
      if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites)
        setRows(snapshot.docs.map(d=>({...d.data(),id:d.id})));
    },()=>report(true)),[patient,stayId,kind]);
  if (error) return <Notice>History unavailable. Check your current access.</Notice>;
  if (!rows) return <p role="status">Loading history…</p>;
  return <Table headers={['Recorded locally','By',...headers]} empty="No entries for this admission."
    rows={rows.map((r,i)=>[<>{!i && <strong>Latest · </strong>}{r.recordedAt.toDate().toLocaleString()}</>,r.authorName,...cells(r)])}/>;
}

export function RecordForm({profile, admission, kind, parse, children, action, success}) {
  const [busy,setBusy] = useState(false);
  const [message,report] = useState('');
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = parse(Object.fromEntries(new FormData(form)));
    if (typeof fields === 'string') return report(fields);
    setBusy(true);
    report('');
    const {patient,stayId} = admission;
    try {
      await addDoc(records(patient,stayId,kind),{...fields,patient,stayId,authorUid:profile.uid,
        authorName:profile.name,recordedAt:serverTimestamp()});
      form.reset();
      report(success);
    } catch {
      report('Unable to save. Check the admission, access and connection before retrying.');
    } finally { setBusy(false); }
  }
  return <>
    <form onSubmit={save} onChange={()=>report('')}>
      {children}
      <button disabled={busy}>{busy?'Saving…':action}</button>
    </form>
    {message && <Notice>{message}</Notice>}
  </>;
}

function ReleaseReading({row,admission,doctor}) {
  const [state,set]=useState('');
  const {patient,stayId}=admission;
  const ref=doc(records(patient,stayId,'releasedObservations'),row.id);
  useEffect(()=>onSnapshot(ref,snap=>{
    if(!snap.metadata.hasPendingWrites && snap.exists()) set('Released');
  },()=>set('Unavailable')),[patient,stayId,row.id]);
  async function release(){
    set('Saving…');
    const {recordedAt,temperatureC,pulseBpm,breathsPerMin,systolic,diastolic,spo2}=row;
    try{
      await setDoc(ref,{recordedAt,temperatureC,pulseBpm,breathsPerMin,systolic,diastolic,spo2,
        releasedAt:serverTimestamp(),releasedBy:doctor.uid});
      set('Released');
    }catch{set('Unable to release');}
  }
  return state || <button type="button" onClick={release}>Release readings</button>;
}

export function VitalHistory({admission,doctor}) {
  return <>
    <h3>Vital signs history</h3>
    <History admission={admission} kind="observations"
      headers={['Temp (°C)','Pulse (bpm)','Resp. (breaths/min)','BP (mmHg)','SpO₂ (%)','Notes',...(doctor?['Share values only']:[])]}
      cells={r=>[r.temperatureC,r.pulseBpm,r.breathsPerMin,r.systolic+'/'+r.diastolic,r.spo2,r.notes || '—',
        ...(doctor?[<ReleaseReading key={r.id} row={r} admission={admission} doctor={doctor}/>]:[])]} />
  </>;
}
