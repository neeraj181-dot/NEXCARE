import React,{useEffect,useState} from 'react';
import {collection,doc,onSnapshot,orderBy,query,serverTimestamp,writeBatch} from 'firebase/firestore';
import {Plus,X} from 'lucide-react';
import {db} from '../firebase-local.js';
import {demoMedicines} from '../demoMedicines.js';
import {Notice,Tag} from '../components.jsx';
import './prescription-sheet.css';

const records=a=>collection(db,'clinical',a.patient,'admissions',a.stayId,'prescriptions');
const local=t=>t?.toDate?.().toLocaleString() || '';
export function groupPrescriptions(rows){
  const groups=new Map();
  for(const row of rows || []){
    const key=row.sheetId ? row.authorUid+'/'+row.stayId+'/'+row.sheetId : row.id;
    groups.set(key,[...(groups.get(key)||[]),row]);
  }
  return [...groups.values()];
}
export function SheetHeader({patientName,patientId,doctor,date,title}){
  return <header className="rx-header">
    <div className="rx-brand"><img src="/nexcare-wordmark.svg" alt="NexCare"/><span>INPATIENT CARE · FICTIONAL TRAINING RECORD</span></div>
    <h3>{title}</h3>
    <div className="rx-meta">
      <div><span>Patient</span><strong>{patientName}</strong><small>Hospital ID: {patientId}</small></div>
      <div><span>Prescribing doctor</span><strong>{doctor}</strong><small>{date}</small></div>
    </div>
  </header>;
}
export function PrescriptionSheet({rows,patientName,renderAction,footer}){
  const first=rows[0];if(!first)return null;
  const draft=rows.every(r=>r.status==='Draft');
  return <article className="rx-paper rx-saved">
    <SheetHeader patientName={patientName} patientId={first.patient} doctor={first.authorName}
      date={local(first.recordedAt || first.issuedAt)} title={draft?'Draft prescription':'Inpatient prescription'}/>
    <div className="rx-body"><h4 className="rx-mark">℞ <span>Medicine orders</span></h4>
      {rows.map((rx,i)=><div className="rx-saved-row" key={rx.id}>
        <div><p className="rx-line-index">Item {i+1}</p><h4>{rx.medicine}</h4><p className="rx-instructions">{rx.instructions}</p>
        <div className="rx-status"><Tag>{rx.status}</Tag>{rx.quantity!=null && <span>Units issued: {rx.quantity}</span>}{rx.issuedAt && <span>Issued {local(rx.issuedAt)}</span>}</div></div>
        {renderAction && <div className="rx-order-action">{renderAction(rx)}</div>}
      </div>)}
    </div>
    <footer className="rx-footer"><p>{draft?'Draft only. Not issued to patient or Pharmacy.':'Electronically recorded by '+first.authorName+'. Only issued orders are visible to the patient.'}</p>{footer}</footer>
  </article>;
}
const emptyMedicine=()=>({id:crypto.randomUUID(),medicine:'',instructions:''});
export function PrescriptionComposer({profile,admission}){
  const [rows,setRows]=useState(()=>[emptyMedicine()]);
  const [busy,setBusy]=useState(false);
  const [message,report]=useState('');
  function setField(id,field,value){setRows(old=>old.map(row=>row.id===id?{...row,[field]:value}:row));report('');}
  async function save(e){
    e.preventDefault();if(busy)return;
    const prepared=rows.map(row=>({medicine:row.medicine.trim(),instructions:row.instructions.trim()}));
    if(prepared.some(row=>!row.medicine || row.medicine.length>100 || !row.instructions || row.instructions.length>300)){
      report('Enter a medicine name and instructions for each item.');return;
    }
    setBusy(true);report('');
    try {
      const ref=records(admission);const sheetId=doc(ref).id;const batch=writeBatch(db);
      for(const row of prepared)batch.set(doc(ref),{sheetId,patient:admission.patient,stayId:admission.stayId,
        authorUid:profile.uid,authorName:profile.name,recordedAt:serverTimestamp(),medicine:row.medicine,
        instructions:row.instructions,status:'Draft'});
      await batch.commit();setRows([emptyMedicine()]);report('Prescription sheet saved as draft. Review and sign each catalog-matched medicine below.');
    }catch{report('Unable to save the sheet. Check the admission and connection; no partial draft was saved.');}
    finally{setBusy(false);}
  }
  return <div className="rx-composer rx-typed-composer">
    <form className="rx-paper rx-editor" onSubmit={save}>
      <SheetHeader patientName={admission.patientName} patientId={admission.patient} doctor={profile.name}
        date={new Date().toLocaleDateString()} title="Prescription sheet"/>
      <div className="rx-body"><h4 className="rx-mark">℞ <span>Prescribed medicines</span></h4>
        <p className="empty">Type the medicine name and the doctor's instructions. Medicines not in the local pharmacy catalog can be drafted, but cannot be issued until matched to inventory.</p>
        {rows.map((row,i)=><section className="rx-editor-row" key={row.id}>
          <div className="rx-editor-heading"><strong>Medicine {i+1}</strong>{rows.length>1 && <button type="button" className="outline" disabled={busy} aria-label={'Remove medicine '+(i+1)} onClick={()=>setRows(old=>old.filter(m=>m.id!==row.id))}><X size={17}/> Remove</button>}</div>
          <label>Medicine name<input name="medicine" type="text" autoComplete="off" list="nexcare-medicine-catalog" required maxLength={100} value={row.medicine} disabled={busy} onChange={e=>setField(row.id,'medicine',e.target.value)} placeholder="Type medicine name"/></label>
          <label>Dosage and instructions<textarea name="instructions" rows={6} required maxLength={300} value={row.instructions}
            disabled={busy} onChange={e=>setField(row.id,'instructions',e.target.value)} placeholder="Write the prescribed dose, route, frequency, duration and directions"/></label>
          <small className="rx-char-count">{row.instructions.length}/300</small>
        </section>)}
        <datalist id="nexcare-medicine-catalog">{demoMedicines.map(m=><option key={m.batch} value={m.name}/>)}</datalist>
        <button type="button" className="outline rx-add-row" disabled={busy||rows.length>=8} onClick={()=>setRows(old=>[...old,emptyMedicine()])}><Plus size={17} aria-hidden="true"/> Add another medicine</button>
      </div>
      <footer className="rx-footer"><div><strong>{rows.length} medicine{rows.length===1?'':'s'}</strong><p>Save draft first. Review, sign and issue below.</p></div>
        <button type="submit" disabled={busy}>{busy?'Saving…':'Save prescription sheet'}</button>
      </footer>
      {message&&<Notice>{message}</Notice>}
    </form>
  </div>;
}
export function DoctorPrescriptionHistory({admission,renderAction}){
  const [rows,setRows]=useState(null),[error,setError]=useState(false);
  useEffect(()=>onSnapshot(query(records(admission),orderBy('recordedAt','desc')),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites){setRows(snap.docs.map(doc=>({...doc.data(),id:doc.id})));setError(false);}
  },()=>setError(true)),[admission.patient,admission.stayId]);
  return <div className="rx-sheets"><h3>Saved prescription sheets</h3>{error?<Notice>Prescription history unavailable. Check access.</Notice>:rows===null?<p>Loading prescription sheets…</p>:!rows.length?<p className="empty">No prescriptions recorded for this admission.</p>:groupPrescriptions(rows).map(group=><PrescriptionSheet key={group[0].id} rows={group} patientName={admission.patientName} renderAction={renderAction}/>)}</div>;
}
