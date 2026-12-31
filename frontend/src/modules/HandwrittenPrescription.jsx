import {clearDraft,draftKey,readDraft,useDraftState,writeDraft} from '../formDrafts.js';
import React,{useEffect,useRef,useState} from 'react';
import {collection,doc,getDocFromServer,onSnapshot,query,serverTimestamp,where,writeBatch,setDoc} from 'firebase/firestore';
import {Undo2,Trash2,PenLine,CheckCircle2} from 'lucide-react';
import {auth,db} from '../firebase-local.js';
import {Notice} from '../components.jsx';
import {SheetHeader,PrescriptionSignature} from './PrescriptionSheet.jsx';
import {PatientDispensingStatus} from './DispensingChecklist.jsx';
import './prescription-sheet.css';
const source=(patient,stay)=>collection(db,'clinical',patient,'admissions',stay,'handwrittenPrescriptions');
const validImage=image=>typeof image==='string'&&image.startsWith('data:image/png;base64,');
function pharmacyReviewRecord(row){return {id:row.id,patient:row.patient,patientName:row.patientName,stayId:row.stayId,authorUid:row.authorUid,authorName:row.authorName,signedAt:row.recordedAt,sharedAt:serverTimestamp(),status:'Needs review',image:row.image,...(row.medicines?{medicines:row.medicines}:{})};}
export function HandwritingPad({profile,admission}){
  const key=draftKey(profile.uid,'handwritten',admission.patient,admission.stayId);
  const ref=useRef(null), strokes=useRef(readDraft(key,[])), active=useRef(null);
  const [count,setCount]=useState(()=>strokes.current.length),[busy,setBusy]=useState(false),[message,report]=useState('');
  const [open,setOpen]=useDraftState(draftKey(profile.uid,'handwritten-open',admission.patient,admission.stayId),()=>strokes.current.length>0);
  function paint(){
    const canvas=ref.current;if(!canvas)return;
    const c=canvas.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,canvas.width,canvas.height);
    c.strokeStyle='#162235';c.fillStyle='#162235';c.lineWidth=3.2;c.lineCap='round';c.lineJoin='round';
    for(const points of strokes.current){
      if(!points.length)continue;
      if(points.length===1){c.beginPath();c.arc(points[0].x,points[0].y,1.6,0,Math.PI*2);c.fill();continue;}
      c.beginPath();c.moveTo(points[0].x,points[0].y);for(const pt of points.slice(1))c.lineTo(pt.x,pt.y);c.stroke();
    }
  }
  useEffect(()=>{if(open)paint()},[open]);
  useEffect(()=>{const flush=()=>{if(strokes.current.length)writeDraft(key,strokes.current);};window.addEventListener('pagehide',flush);return()=>window.removeEventListener('pagehide',flush);},[key]);
  function point(e){const b=ref.current.getBoundingClientRect(),canvas=ref.current;return {x:Math.max(0,Math.min(canvas.width,(e.clientX-b.left)*canvas.width/b.width)),y:Math.max(0,Math.min(canvas.height,(e.clientY-b.top)*canvas.height/b.height))};}
  function down(e){if(busy||active.current!==null||e.button!==0)return;e.preventDefault();active.current=e.pointerId;strokes.current.push([point(e)]);try{ref.current.setPointerCapture(e.pointerId)}catch{}paint();setCount(strokes.current.length);report('');}
  function move(e){if(active.current!==e.pointerId)return;e.preventDefault();strokes.current[strokes.current.length-1].push(point(e));paint();}
  function up(e){if(active.current!==e.pointerId)return;active.current=null;writeDraft(key,strokes.current);try{ref.current.releasePointerCapture(e.pointerId)}catch{};}
  function clear(){clearDraft(key);strokes.current=[];active.current=null;setCount(0);paint();report('');}
  async function save(){
    if(busy||count===0||active.current!==null)return;
    const image=ref.current.toDataURL('image/png');
    if(image.length>350000){report('This handwritten sheet is too large. Clear unused marks or split it into two sheets.');return;}
    setBusy(true);report('');
    try{
      const ref=doc(source(admission.patient,admission.stayId)), signedAt=serverTimestamp(), batch=writeBatch(db);
      const signed={patient:admission.patient,stayId:admission.stayId,authorUid:profile.uid,authorName:profile.name,recordedAt:signedAt,status:'Signed',image};
      batch.set(ref,signed);
      batch.set(doc(db,'pharmacyHandwritten',ref.id),pharmacyReviewRecord({...signed,id:ref.id,patientName:admission.patientName}));
      await batch.commit();clear();setOpen(false);report('Signed prescription saved, released to the patient, and sent for Pharmacy review.');
    }
    catch{report('Unable to save the handwritten sheet. Check access and connection. Your drawing is still here.');}
    finally{setBusy(false);}
  }
  if(!open) return <section className="rx-paper handwriting-launcher">
    <div><h3>Write a prescription</h3><p className="empty">Open a fresh sheet. Saved prescriptions remain below.</p></div>
    <button type="button" onClick={()=>{report('');setOpen(true);}}><PenLine size={17}/> Add another prescription</button>
    {message&&<Notice>{message}</Notice>}
  </section>;
  return <section className="rx-paper handwriting-editor">
    <SheetHeader patientName={admission.patientName} patientId={admission.patient} doctor={profile.name} date={new Date().toLocaleDateString()} title="Handwritten prescription"/>
    <div className="rx-body">
      <div className="handwriting-controls"><p><PenLine size={17}/> Use your mouse, touchscreen or pen.</p><div>
        <button type="button" className="outline" disabled={busy||!count} onClick={()=>{strokes.current.pop();writeDraft(key,strokes.current);setCount(strokes.current.length);paint();}}><Undo2 size={17}/> Undo</button>
        <button type="button" className="outline" disabled={busy||!count} onClick={clear}><Trash2 size={17}/> Clear</button>
        <button type="button" className="outline" disabled={busy||count>0} onClick={()=>setOpen(false)}>Close blank sheet</button>
      </div></div>
      <div className="rx-writing-stationery"><div className="rx-writing-heading"><span className="rx-symbol">℞</span><span>Medicines and instructions</span></div><canvas ref={ref} width={1000} height={1100} className="handwriting-canvas" aria-label="Handwriting area for prescription"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}/></div>
      <p className="empty">Review your writing before saving. The signed sheet is sent to Pharmacy, where the pharmacist records the medicines supplied.</p>
    </div>
    <PrescriptionSignature doctor={profile.name}/><footer className="rx-footer"><p>Signed under your logged-in doctor account.</p><button type="button" disabled={busy||!count} onClick={save}>{busy?'Saving…':'Save and sign handwritten sheet'}</button></footer>
    {message&&<Notice>{message}</Notice>}
  </section>;
}
function useSheets(patient,stay,patientView){
  const [rows,setRows]=useState(null),[error,setError]=useState(false);
  useEffect(()=>{
    if(!patient||!stay){setRows([]);return;}
    setRows(null);setError(false);
    const col=source(patient,stay);
    return onSnapshot(patientView?query(col,where('status','==','Signed')):col,{includeMetadataChanges:true},snap=>{
      if(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites)setRows(snap.docs.map(x=>({...x.data(),id:x.id})).sort((a,b)=>b.recordedAt.toMillis()-a.recordedAt.toMillis()));
    },()=>setError(true));
  },[patient,stay,patientView]);return {rows,error};
}
function WrittenSheet({row,patientName,footer}){
  if(!validImage(row.image))return <Notice>Handwritten sheet unavailable.</Notice>;
  return <article className="rx-paper rx-saved"><SheetHeader patientName={patientName} patientId={row.patient} doctor={row.authorName}
    date={row.recordedAt.toDate().toLocaleString()} title="Signed handwritten prescription"/>
    <div className="rx-body"><img className="handwritten-result" src={row.image} alt="Doctor's handwritten prescription sheet"/>{row.medicines&&<section className="doctor-medicine-list"><h4>Prescribed medicines</h4>{Object.entries(row.medicines).map(([key,m])=><div className="dispensing-line" key={key}><strong>{m.medicine}</strong><span>{m.prescribed} units</span></div>)}</section>}</div>
    <PrescriptionSignature doctor={row.authorName} signed date={row.recordedAt.toDate().toLocaleString()}/><footer className="rx-footer"><p>For information only; not a dispensing order.</p>{footer}</footer>
  </article>;
}
function ShareForReview({row,patientName}){
  const [state,setState]=useState('checking'),[message,report]=useState(''),[busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  const owned=auth.currentUser?.uid===row.authorUid;
  const sentDoc=doc(db,'pharmacyHandwritten',row.id);
  function isSent(snap){
    if(!snap.exists())return false;
    const d=snap.data();
    return d.authorUid===row.authorUid&&d.patient===row.patient&&d.stayId===row.stayId&&['Needs review','Reviewed'].includes(d.status);
  }
  useEffect(()=>{
    let active=true;setState('checking');report('');
    if(!owned)return;
    getDocFromServer(doc(db,'pharmacyHandwritten',row.id)).then(snapshot=>{
      if(active)setState(isSent(snapshot)?'sent':'unsent');
    },error=>{if(active)setState(error?.code==='permission-denied'?'unconfirmed':'offline');});
    return()=>{active=false};
  },[owned,row.id,row.patient,row.stayId,row.authorUid]);
  if(!owned)return null;
  async function share(){
    if(inFlight.current||state==='sent'||state==='checking'||state==='offline')return;
    inFlight.current=true;setBusy(true);report('');
    try{
      await setDoc(sentDoc,pharmacyReviewRecord({...row,patientName}));
      setState('sent');report('Prescription successfully sent to Pharmacy for review.');
    }catch{
      try{const snapshot=await getDocFromServer(sentDoc);if(isSent(snapshot)){setState('sent');report('Prescription already sent to Pharmacy.');}else report('Unable to send. Please try again.');}
      catch{report('Could not confirm that Pharmacy received this sheet. Check your connection and access.');}
    }finally{inFlight.current=false;setBusy(false);}
  }
  async function retry(){
    setState('checking');report('');
    try{const snap=await getDocFromServer(sentDoc);setState(isSent(snap)?'sent':'unsent')}
    catch(error){setState(error?.code==='permission-denied'?'unconfirmed':'offline');}
  }
  return <div className="rx-review-status">
    <button type="button" className="outline" disabled={busy||['checking','sent','offline'].includes(state)} onClick={share}>
      {state==='sent'?<><CheckCircle2 size={17}/> Sent to Pharmacy</>:state==='checking'?'Checking delivery…':busy?'Sending…':'Send to Pharmacy review'}
    </button>
    {state==='sent'&&<p className="rx-sent-confirmation" role="status">{message||'Successfully sent for Pharmacy review. No further action needed.'}</p>}
    {state==='offline'&&<><p role="status">Delivery status unavailable. Reconnect to check.</p><button type="button" className="outline" onClick={retry}>Check again</button></>}
    {state==='unconfirmed'&&<small>Delivery not confirmed yet.</small>}
    {state!=='sent'&&message&&<Notice>{message}</Notice>}
  </div>;
}

export function DoctorHandwrittenSheets({admission}){
  const {rows,error}=useSheets(admission.patient,admission.stayId,false);
  return <div className="rx-sheets"><h3>Saved handwritten prescriptions</h3>{error?<Notice>Handwritten history unavailable.</Notice>:rows===null?<p>Loading sheets…</p>:!rows.length?<p className="empty">No handwritten prescriptions saved yet.</p>:rows.map(row=><WrittenSheet key={row.id} row={row} patientName={admission.patientName} footer={<ShareForReview row={row} patientName={admission.patientName}/>}/>)}</div>;
}
function HandwrittenDownload({row,rows,profile,stayId}){
  const [message,report]=useState('');
  async function download(){
    report('Preparing.');
    try{
      const chosen=rows || [row];
      const results=await Promise.all(chosen.map(item=>getDocFromServer(doc(source(profile.patient,stayId),item.id))));
      const fresh=results.map(result=>({...result.data(),id:result.id}));
      if(auth.currentUser?.uid!==profile.uid || fresh.some(item=>item.patient!==profile.patient||item.stayId!==stayId||item.status!=='Signed'||!validImage(item.image)))throw Error();
      const {saveHandwrittenPrescriptionHistory}=await import('./patient/prescriptionPdf.js');await saveHandwrittenPrescriptionHistory(profile,fresh);report('');
    }catch{report('Download unavailable. Check access and connection.');}
  }
  return <><button type="button" className="outline" onClick={download} disabled={message==='Preparing.'}>{rows?'Download all prescriptions (PDF)':'Download handwritten PDF'}</button>{message&&<Notice>{message}</Notice>}</>;
}
export function PatientHandwrittenSheets({profile,stayId}){
  const {rows,error}=useSheets(profile.patient,stayId,true);
  if(error) return <Notice>Handwritten prescription history unavailable.</Notice>;
  if(!rows) return <p role="status">Loading signed prescriptions…</p>;
  if(!rows.length) return <p className="empty">No signed handwritten prescriptions for this admission.</p>;
  return <div className="rx-sheets"><div><HandwrittenDownload rows={rows} profile={profile} stayId={stayId}/></div>{rows.map(row=><WrittenSheet key={row.id} row={row} patientName={profile.name}
    footer={<><PatientDispensingStatus sheetId={row.id} medicines={row.medicines}/><HandwrittenDownload row={row} profile={profile} stayId={stayId}/></>}/>)}</div>;
}
