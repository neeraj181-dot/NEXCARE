import {clearDraft,draftKey,useDraftState} from '../formDrafts.js';
import React,{useEffect,useState} from 'react';
import {collection,doc,onSnapshot,orderBy,query,serverTimestamp,writeBatch} from 'firebase/firestore';
import {Plus,X} from 'lucide-react';
import {db} from '../firebase-local.js';
import {demoMedicines} from '../demoMedicines.js';
import {Notice,Tag} from '../components.jsx';
import './prescription-sheet.css';

const records=a=>collection(db,'clinical',a.patient,'admissions',a.stayId,'prescriptions');
const local=t=>t?.toDate?.().toLocaleString() || '';

export function prescriptionStatusLabel(rx){
  if(rx.status==='Issued')return 'Sent to Pharmacy';
  if(rx.status==='Dispensed' && rx.dispensedQuantity!=null && rx.quantity!=null && rx.dispensedQuantity<rx.quantity)return 'Partially dispensed';
  return rx.status || 'Draft';
}

export function prescriptionStatusTone(label){
  if(label==='Draft' || label==='Sending' || label==='Partially dispensed')return 'amber';
  return 'blue';
}

export function catalogMatch(name){
  const trimmed=typeof name==='string'?name.trim():'';
  if(!trimmed)return {exact:null,suggested:null};
  const exact=demoMedicines.find(m=>m.name===trimmed) || null;
  const suggested=exact ? null : (demoMedicines.find(m=>m.name.toLowerCase()===trimmed.toLowerCase()) || null);
  return {exact,suggested};
}

export function groupPrescriptions(rows){
  const groups=new Map();
  for(const row of rows || []){
    const key=row.sheetId ? row.authorUid+'/'+row.stayId+'/'+row.sheetId : row.id;
    groups.set(key,[...(groups.get(key)||[]),row]);
  }
  return [...groups.values()];
}

export function useDoctorPrescriptions(admission){
  const [rows,setRows]=useState(null),[error,setError]=useState(false);
  useEffect(()=>{
    setRows(null);setError(false);
    return onSnapshot(query(records(admission),orderBy('recordedAt','desc')),{includeMetadataChanges:true},snap=>{
      if(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites){
        setRows(snap.docs.map(d=>({...d.data(),id:d.id})));
        setError(false);
      }
    },()=>setError(true));
  },[admission.patient,admission.stayId]);
  return {rows,error};
}

export function SheetHeader({patientName,patientId,doctor,date,title}){
  return <header className="rx-header rx-letterhead">
    <div className="rx-brand"><img src="/nexcare-wordmark.svg" alt="NexCare"/><div className="rx-letterhead-caption"><strong>INPATIENT CARE</strong><span>Academic prototype · Fictional records</span></div></div>
    <div className="rx-title-line"><h3>{title}</h3><span className="rx-document-label">PRESCRIPTION</span></div>
    <div className="rx-meta rx-letterhead-meta">
      <div><span>PATIENT NAME</span><strong>{patientName}</strong><small>Hospital ID: {patientId}</small></div>
      <div><span>PRESCRIBING DOCTOR</span><strong>{doctor}</strong><small>Inpatient care</small></div>
      <div><span>DATE / TIME</span><strong>{date||'Not recorded'}</strong></div>
    </div>
  </header>;
}

export function PrescriptionSignature({doctor,signed=false,date}){
  return <div className="rx-signature-strip">
    <div><strong>{signed?'Signed prescription':'Prescriber confirmation'}</strong><span>Academic training record — not valid for medical use.</span></div>
    <div className="rx-signature-name"><strong>{doctor}</strong><span>{signed?'Electronically recorded':'Signature recorded on save'}</span>{date&&<small>{date}</small>}</div>
  </div>;
}

export function PrescriptionSheet({rows,patientName,renderAction,footer}){
  const first=rows[0];if(!first)return null;
  const draft=rows.every(r=>r.status==='Draft');
  return <article className="rx-paper rx-saved">
    <SheetHeader patientName={patientName} patientId={first.patient} doctor={first.authorName}
      date={local(first.recordedAt || first.issuedAt)} title={draft?'Draft prescription':'Inpatient prescription'}/>
    <div className="rx-body"><h4 className="rx-mark">℞ <span>Medicine orders</span></h4>
      {rows.map((rx,i)=>{
        const label=prescriptionStatusLabel(rx);
        return <div className="rx-saved-row" key={rx.id}>
          <div><p className="rx-line-index">Item {i+1}</p><h4>{rx.medicine}</h4><p className="rx-instructions">{rx.instructions}</p>
          <div className="rx-status"><Tag tone={prescriptionStatusTone(label)}>{label}</Tag>{rx.quantity!=null && <span>Units ordered: {rx.quantity}</span>}{rx.issuedAt && <span>Sent {local(rx.issuedAt)}</span>}</div></div>
          {renderAction && <div className="rx-order-action">{renderAction(rx)}</div>}
        </div>;
      })}
    </div>
    <footer className="rx-footer"><p>{draft?'Draft only. Review and click Sign & Send to Pharmacy to issue.':'Electronically recorded by '+first.authorName+'. Issued orders are visible to Pharmacy and the patient.'}</p>{footer}</footer>
  </article>;
}

const emptyMedicine=()=>({id:crypto.randomUUID(),medicine:'',instructions:'',quantity:''});

export function PrescriptionComposer({profile,admission,onDraftSaved}){
  const draft=draftKey(profile.uid,'structured-prescription',admission.patient,admission.stayId);
  const [rows,setRows]=useDraftState(draft,()=>[emptyMedicine()]);
  const [busy,setBusy]=useState(false);
  const [message,report]=useState('');
  function setField(id,field,value){setRows(old=>old.map(row=>row.id===id?{...row,[field]:value}:row));report('');}
  async function save(e){
    e.preventDefault();if(busy)return;
    const prepared=rows.map(row=>{
      const quantity=row.quantity===''?null:Number(row.quantity);
      return {medicine:row.medicine.trim(),instructions:row.instructions.trim(),quantity};
    });
    if(prepared.some(row=>!row.medicine || row.medicine.length>100 || !row.instructions || row.instructions.length>300)){
      report('Enter a medicine name and instructions for each item.');return;
    }
    if(prepared.some(row=>row.quantity===null || !Number.isInteger(row.quantity) || row.quantity<1 || row.quantity>100)){
      report('Enter a whole required quantity between 1 and 100 units for each item.');return;
    }
    setBusy(true);report('');
    try {
      const ref=records(admission);const sheetId=doc(ref).id;const batch=writeBatch(db);
      const savedQuantities={};
      for(const row of prepared){
        const itemRef=doc(ref);
        batch.set(itemRef,{sheetId,patient:admission.patient,stayId:admission.stayId,
          authorUid:profile.uid,authorName:profile.name,recordedAt:serverTimestamp(),medicine:row.medicine,
          instructions:row.instructions,status:'Draft'});
        savedQuantities[itemRef.id]=row.quantity;
      }
      await batch.commit();
      onDraftSaved?.(savedQuantities);
      setRows([emptyMedicine()]);clearDraft(draft);
      report('Saved as draft. Review the order below and click Sign & Send to Pharmacy.');
    }catch{report('Unable to save the draft. Check your treating doctor assignment and connection; no partial draft was saved.');}
    finally{setBusy(false);}
  }
  return <div className="rx-composer rx-typed-composer">
    <form className="rx-paper rx-editor" onSubmit={save}>
      <SheetHeader patientName={admission.patientName} patientId={admission.patient} doctor={profile.name}
        date={new Date().toLocaleDateString()} title="New structured Pharmacy order"/>
      <div className="rx-body"><h4 className="rx-mark">℞ <span>Prescribed medicines</span></h4>
        <p className="empty">Step 1: Enter the supported catalog medicine, dosage instructions, and required quantity, then save as draft. Step 2: Review and Sign &amp; Send to Pharmacy.</p>
        {rows.map((row,i)=>{
          const match=catalogMatch(row.medicine);
          return <section className="rx-editor-row" key={row.id}>
            <div className="rx-editor-heading"><strong>Medicine {i+1}</strong>{rows.length>1 && <button type="button" className="outline" disabled={busy} aria-label={'Remove medicine '+(i+1)} onClick={()=>setRows(old=>old.filter(m=>m.id!==row.id))}><X size={17}/> Remove</button>}</div>
            <label>Medicine name<input name="medicine" type="text" autoComplete="off" list="nexcare-medicine-catalog" required maxLength={100} value={row.medicine} disabled={busy} onChange={e=>setField(row.id,'medicine',e.target.value)} placeholder="Select or type exact catalog medicine name"/></label>
            {row.medicine.trim() && (match.exact
              ? <small className="rx-catalog-status rx-catalog-ok">Matched Pharmacy catalog · Batch {match.exact.batch}</small>
              : <small className="rx-catalog-status rx-catalog-warn">Not matched to Pharmacy catalog{match.suggested ? ' (exact name: "'+match.suggested.name+'")' : ''}. Can be saved as draft, but cannot be sent to Pharmacy without an exact catalog match.</small>)}
            <label>Required quantity (units, 1–100)<input name="quantity" type="number" min="1" max="100" step="1" required value={row.quantity} disabled={busy} onChange={e=>setField(row.id,'quantity',e.target.value)} placeholder="Enter required whole units"/></label>
            <label>Dosage and instructions<textarea name="instructions" rows={4} required maxLength={300} value={row.instructions}
              disabled={busy} onChange={e=>setField(row.id,'instructions',e.target.value)} placeholder="Write the prescribed dose, route, frequency, duration and directions"/></label>
            <small className="rx-char-count">{row.instructions.length}/300</small>
          </section>;
        })}
        <datalist id="nexcare-medicine-catalog">{demoMedicines.map(m=><option key={m.batch} value={m.name}/>)}</datalist>
        <button type="button" className="outline rx-add-row" disabled={busy||rows.length>=8} onClick={()=>setRows(old=>[...old,emptyMedicine()])}><Plus size={17} aria-hidden="true"/> Add another medicine</button>
      </div>
      <footer className="rx-footer"><div><strong>{rows.length} medicine{rows.length===1?'':'s'}</strong><p>Drafts are private until you Sign &amp; Send to Pharmacy.</p></div>
        <button type="submit" disabled={busy}>{busy?'Saving draft…':'Save as draft'}</button>
      </footer>
      {message&&<Notice>{message}</Notice>}
    </form>
  </div>;
}

export function DoctorPrescriptionHistory({admission,rows,error,renderAction}){
  const [fallbackRows,setFallbackRows]=useState(null),[fallbackError,setFallbackError]=useState(false);
  const controlled=rows!==undefined;
  useEffect(()=>{
    if(controlled)return;
    return onSnapshot(query(records(admission),orderBy('recordedAt','desc')),{includeMetadataChanges:true},snap=>{
      if(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites){setFallbackRows(snap.docs.map(doc=>({...doc.data(),id:doc.id})));setFallbackError(false);}
    },()=>setFallbackError(true));
  },[controlled,admission.patient,admission.stayId]);
  const list=controlled?rows:fallbackRows;
  const hasError=controlled?error:fallbackError;
  return <div className="rx-sheets"><h3>Saved prescription sheets</h3>{hasError?<Notice>Prescription history unavailable. Check access.</Notice>:list===null?<p>Loading prescription sheets…</p>:!list.length?<p className="empty">No structured prescriptions recorded for this admission.</p>:groupPrescriptions(list).map(group=><PrescriptionSheet key={group[0].id} rows={group} patientName={admission.patientName} renderAction={renderAction}/>)}</div>;
}
