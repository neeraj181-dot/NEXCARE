import {draftKey,useDraftForm,useDraftState} from '../formDrafts.js';
import React, {useEffect, useId, useRef, useState} from 'react';
import {UserRound, Search, ChevronDown, ChevronRight, Check} from 'lucide-react';
import {addDoc, collection, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc} from 'firebase/firestore';
import {auth,db} from '../firebase-local.js';
import {Field, Notice, Table} from '../components.jsx';

export function PatientPicker({assigned,admission,label,onSelect,pending=false}) {
  const [open,setOpen]=useState(false);
  const [search,setSearch]=useState('');
  const trigger=useRef(null), input=useRef(null), root=useRef(null);
  const listId=useId();
  const queryText=search.trim().toLowerCase();
  const matches=assigned.filter(a=>[a.patientName,a.patient,a.ward,a.bed,a.contextLabel,a.contextDetail].some(value=>String(value??'').toLowerCase().includes(queryText)));
  useEffect(()=>{
    if(!open) return;
    input.current?.focus();
    function outside(event){if(!root.current?.contains(event.target))setOpen(false);}
    document.addEventListener('pointerdown',outside);
    return ()=>document.removeEventListener('pointerdown',outside);
  },[open]);
  function close(){setOpen(false);setSearch('');trigger.current?.focus();}
  function choose(id){onSelect(id);close();}
  return <div className="nc-patient-picker" ref={root} onKeyDown={event=>{if(event.key==='Escape'&&open){event.stopPropagation();close();}}}>
    <div className="nc-patient-picker-label"><span>{label}</span><small>{assigned.length} {pending?'pending':'assigned'}</small></div>
    <button ref={trigger} type="button" className="outline nc-patient-trigger" aria-expanded={open} aria-controls={listId}
      onClick={()=>{setSearch('');setOpen(previous=>!previous);}}>
      <span className="nc-patient-avatar"><UserRound size={20} aria-hidden="true"/></span>
      <span className="nc-patient-trigger-copy"><strong>{admission?.patientName||admission?.patient||(pending?'Choose a pending admission':'Choose an admitted patient')}</strong>
        <small>{admission?[admission.patient,admission.contextLabel||admission.ward,admission.contextDetail||admission.bed].filter(Boolean).join(' · '):'Search by name, hospital ID, ward or bed'}</small></span>
      <ChevronDown size={18} className={open?'nc-picker-chevron open':'nc-picker-chevron'} aria-hidden="true"/>
    </button>
    {open&&<div className="nc-patient-options" id={listId}>
      <label className="nc-patient-search"><span>{pending?'Find pending admission':'Find assigned patient'}</span><div className="nc-patient-search-field"><Search size={17} aria-hidden="true"/><input ref={input} type="search" value={search}
        placeholder={pending?'Name, hospital ID or admission type':'Name, hospital ID, ward or bed'} onChange={event=>setSearch(event.target.value)}/></div></label>
      <div className="nc-patient-option-list" aria-label={pending?'Pending admissions':'Assigned patients'}>
        {matches.map(a=><button type="button" className="outline nc-patient-option" key={a.stayId} data-stay-id={a.stayId}
          aria-pressed={a.stayId===admission?.stayId} onClick={()=>choose(a.stayId)}>
          <span className="nc-patient-avatar"><UserRound size={17} aria-hidden="true"/></span>
          <span className="nc-patient-option-copy"><strong>{a.patientName||a.patient}</strong><small>{a.patient}</small></span>
          <span className="nc-patient-location"><strong>{a.contextLabel||a.ward||'Ward not recorded'}</strong><small>{a.contextDetail||a.bed||'Bed not recorded'}</small></span>
          {a.stayId===admission?.stayId?<Check size={17} aria-hidden="true"/>:<ChevronRight size={17} aria-hidden="true"/>}
        </button>)}
        {!matches.length&&<p className="empty" role="status">{pending?'No pending admissions match your search.':'No assigned patients match your search.'}</p>}
      </div>
    </div>}
  </div>;
}


export function PatientChart({assigned, children, label = 'Current admission', enhanced = false}) {
  const [stay, select] = useDraftState(draftKey(auth.currentUser?.uid,'patient-picker',location.hash), '');
  const admission = assigned.find(a => a.stayId === stay);
  if (!assigned.length) return <p className="empty">No active admissions in your scope.</p>;
  return <>
    {enhanced ? <PatientPicker assigned={assigned} admission={admission} label={label} onSelect={select}/> : <Field label={label}>
      <select name="admission" value={admission?.stayId || ''} onChange={e=>select(e.target.value)}>
        <option value="">Choose an admitted patient</option>
        {assigned.map(a=><option key={a.stayId} value={a.stayId}>{a.patientName} · {a.patient} · {a.ward} · {a.bed}</option>)}
      </select>
    </Field> }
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

export function RecordForm({profile, admission, kind, parse, children, action, success, savingLabel = 'Saving.', onSaved, onClose}) {
  const [busy,setBusy] = useState(false);
  const [message,report] = useState('');
  const draft=useDraftForm(draftKey(profile.uid,'clinical',admission.patient,admission.stayId,kind),['temperatureC','pulseBpm','breathsPerMin','systolic','diastolic','spo2','notes','note','diagnosis','plan','result','test','value','unit']);
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = parse(Object.fromEntries(new FormData(form)));
    if (typeof fields === 'string') return report(fields);
    setBusy(true);
    report('');
    const {patient,stayId} = admission;
    let persisted=false;
    try {
      await addDoc(records(patient,stayId,kind),{...fields,patient,stayId,authorUid:profile.uid,
        authorName:profile.name,recordedAt:serverTimestamp()});
      persisted=true; draft.clear();
      if (!onSaved) { form.reset(); report(success); }
    } catch {
      report('Unable to save. Check the admission, access and connection before retrying.');
    } finally { setBusy(false); }
    if (persisted && onSaved) onSaved();
  }
  return <>
    <form {...draft.props} onSubmit={save} onChange={()=>report('')} aria-busy={busy}>
      {children}
      {onClose ? <div className="nursing-observation-actions">
        <button type="submit" disabled={busy} aria-busy={busy}>{busy&&onSaved&&<span className="nc-save-spinner" aria-hidden="true"/>}{busy?savingLabel:action}</button>
        <button type="button" className="outline" disabled={busy} onClick={onClose}>Close</button>
      </div> : <button type="submit" disabled={busy} aria-busy={busy}>{busy&&onSaved&&<span className="nc-save-spinner" aria-hidden="true"/>}{busy?savingLabel:action}</button>}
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
