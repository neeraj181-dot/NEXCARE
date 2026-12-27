import React,{useContext,useEffect,useRef,useState} from 'react';
import {collection,doc,getDocFromServer,onSnapshot,serverTimestamp,updateDoc} from 'firebase/firestore';
import {auth,db} from '../../firebase-local.js';
import {readPharmacySession,writePharmacySession} from '../../pharmacySession.js';
import {Panel,Table,Tag,Notice,SectionContext} from '../../components.jsx';
import {dispensePrescription} from '../../prescriptions.js';
import '../prescription-sheet.css';
import {SheetHeader} from '../PrescriptionSheet.jsx';
import {DispensingChecklist,InventorySidebar} from '../DispensingChecklist.jsx';
import {Search,ArrowLeft,FileText,UserRound,ChevronRight} from 'lucide-react';

function Dispense({order,stock,profile}) {
  const [busy,setBusy]=useState(false);
  const [error,report]=useState('');
  const [closure,setClosure]=useState('checking');
  useEffect(()=>onSnapshot(doc(db,'pharmacyClosures',order.patient,'stays',order.stayId),
    {includeMetadataChanges:true},snap=>{
      setClosure(snap.metadata.fromCache?'checking':snap.exists()?'closed':'open');
    },()=>setClosure('unavailable')),[order.patient,order.stayId]);
  async function submit(event) {
    event.preventDefault();
    if(busy || closure!=='open') return;
    setBusy(true);
    report('');
    try {
      await dispensePrescription(order,profile);
    } catch {
      report('Unable to dispense. Check admission status, stock and order status.');
    } finally {setBusy(false);}
  }
  if(closure==='closed') return <Tag>Stay discharged · Order retained</Tag>;
  if(closure!=='open') return <Tag>{closure==='checking'?'Checking admission…':'Admission status unavailable'}</Tag>;
  if (!stock || stock.quantity<order.quantity || stock.expiresAt<=Date.now())
    return <Tag tone="amber">{stock?.expiresAt<=Date.now()?'Expired':'Insufficient stock'}</Tag>;
  return <form onSubmit={submit}>
    <label><span><input type="checkbox" required style={{width:'auto'}}/> Verified {order.quantity} units · {stock.batch}</span></label>
    <button className="outline" disabled={busy}>{busy?'Saving…':'Dispense'}</button>
    {error && <Notice>{error}</Notice>}
  </form>;
}

function PatientPrescriptionDialog({patient,onDismiss,children,sidebar,staffUid}){
  const dialog=useRef(null),stack=useRef(null);
  const scrollKey="scroll."+patient.patient;
  useEffect(()=>{const prior=readPharmacySession(staffUid,scrollKey,0);if(!prior)return;const timer=setTimeout(()=>{if(stack.current)stack.current.scrollTop=prior;},160);return()=>clearTimeout(timer)},[staffUid,scrollKey]);
  useEffect(()=>{const modal=dialog.current;if(!modal.open)modal.showModal();},[]);
  return <dialog ref={dialog} className="pharmacy-prescription-dialog" onClose={onDismiss} aria-label={'Prescriptions for '+(patient.name||patient.patient)}>
    <header className="pharmacy-dialog-header"><div><h3>{patient.name||patient.patient}</h3><p>{patient.patient} · Latest prescription first</p></div>
      <button type="button" className="outline" onClick={()=>dialog.current.close()}><ArrowLeft size={17}/> Close prescriptions</button>
    </header>
    <div className={"pharmacy-dialog-content"+(sidebar?" pharmacy-dialog-split":"")}>{sidebar}<div ref={stack} className="pharmacy-sheet-stack" onScroll={e=>writePharmacySession(staffUid,scrollKey,e.currentTarget.scrollTop)}>{children}</div></div>
  </dialog>;
}
function PatientPrescriptions({profile,orders,inventory}){
  const [rows,setRows]=useState(null),[error,setError]=useState(false),[search,setSearch]=useState(()=>readPharmacySession(profile.uid,'search','')),[selected,setSelected]=useState(()=>readPharmacySession(profile.uid,'patient',''));
  function select(id){setSelected(id);writePharmacySession(profile.uid,'patient',id||null);}
  useEffect(()=>writePharmacySession(profile.uid,'search',search),[profile.uid,search]);
  const [selectedMedicine,setSelectedMedicine]=useState('');
  useEffect(()=>onSnapshot(collection(db,'pharmacyHandwritten'),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites)setRows(snap.docs.map(d=>({...d.data(),id:d.id})));
  },()=>setError(true)),[]);
  const patients=new Map();
  for(const item of [...(rows||[]),...orders]){
    const old=patients.get(item.patient);
    const latest=Math.max(old?.latest||0,item.signedAt?.toMillis?.()||item.issuedAt?.toMillis?.()||0);
    patients.set(item.patient,{patient:item.patient,name:item.patientName||old?.name||'',count:(old?.count||0)+1,latest,
      reviews:(old?.reviews||0)+(item.status==='Needs review'?1:0),
      dispensing:(old?.dispensing||0)+(item.status==='Issued'?1:0)});
  }
  const term=search.trim().toLowerCase();
  const matches=[...patients.values()].filter(q=>!term||q.patient.toLowerCase().includes(term)||q.name.toLowerCase().includes(term))
    .sort((a,b)=>b.latest-a.latest||a.patient.localeCompare(b.patient));
  const patient=patients.get(selected);
  const handwritten=(rows||[]).filter(o=>o.patient===selected).sort((a,b)=>b.signedAt.toMillis()-a.signedAt.toMillis()||b.id.localeCompare(a.id));
  const medicines=orders.filter(o=>o.patient===selected).sort((a,b)=>b.issuedAt.toMillis()-a.issuedAt.toMillis());
  if(error)return <Notice>Prescription records unavailable. Check Pharmacy access.</Notice>;
  return <div className="pharmacy-patient">
    <section className="pharmacy-inbox">
      <div className="pharmacy-inbox-head"><div><h2>Incoming prescriptions</h2><p>Choose a patient to review prescriptions sent by their doctor.</p></div></div>
      <div className="rx-search pharmacy-inbox-search"><Search size={20} aria-hidden="true"/><input type="search" aria-label="Search by patient name or hospital ID" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search by patient name or hospital ID" /></div>
      {rows===null ? <p role="status">Loading prescriptions.</p> :
        <div className="pharmacy-inbox-grid">{matches.length ? matches.map(item=><button type="button" className="pharmacy-patient-card" key={item.patient} onClick={()=>{setSelectedMedicine("");select(item.patient);}} aria-label={'View prescriptions for '+(item.name||item.patient)+' '+item.patient}>
          <div className="pharmacy-card-top"><span className="pharmacy-card-icon"><UserRound size={23} aria-hidden="true"/></span><span className="pharmacy-card-id">{item.patient}</span></div>
          <strong>{item.name||item.patient}</strong>
          <p>{item.count} prescription record{item.count===1?'':'s'}</p>
          <div className="pharmacy-card-status">{item.reviews>0&&<Tag tone="amber">{item.reviews} needs review</Tag>}{item.dispensing>0&&<Tag>{item.dispensing} awaiting dispensing</Tag>}{!item.reviews&&!item.dispensing&&<Tag>Reviewed / processed</Tag>}</div>
          <div className="pharmacy-card-bottom"><span>{item.latest?new Date(item.latest).toLocaleString():'Date unavailable'}</span><span>View prescriptions <ChevronRight size={16} aria-hidden="true"/></span></div>
        </button>) : <p className="empty">{term?'No matching patient with a signed prescription.':'No prescriptions have been sent to Pharmacy yet.'}</p>}</div>}
    </section>
    {patient && <PatientPrescriptionDialog key={patient.patient} patient={patient} staffUid={profile.uid} onDismiss={()=>{setSelectedMedicine('');select('');}} sidebar={handwritten.length>0?<InventorySidebar patientId={patient.patient} inventory={inventory} selected={selectedMedicine} onSelect={setSelectedMedicine}/>:null}>
      {handwritten.length>0 && <section className="rx-sheets">
        <div className="pharmacy-selected"><h3>Handwritten prescription sheets</h3><PharmacyHistoryDownload profile={profile} patient={patient} rows={handwritten}/></div>
        {handwritten.map((row,i)=><HandwrittenOrder key={row.id} row={row} profile={profile} patient={patient} latest={i===0} inventory={inventory} selectedMedicine={selectedMedicine} onClearSelection={()=>setSelectedMedicine("")}/>)}
      </section>}
      {medicines.length>0 && <section className="rx-sheets"><h3>Structured medication orders</h3>
        <Table headers={['Sent','Doctor','Medicine','Instructions','Units','Status / action']}
          rows={medicines.map(o=>[o.issuedAt.toDate().toLocaleString(),o.issuer,o.medicine,o.instructions,o.quantity,
            o.status==='Issued'
              ? <Dispense key={o.id} order={o} profile={profile} stock={inventory.find(s=>s.batch===o.batch)}/>
              : <div className="rx-issued-meta"><Tag>{o.status}</Tag>{o.dispensedAt && <span>{o.pharmacist} · {o.dispensedAt.toDate().toLocaleString()}</span>}</div>])}/>
      </section>}
    </PatientPrescriptionDialog>}
  </div>;
}
function PharmacyHistoryDownload({profile,patient,rows}){
  const [message,report]=useState('');const [busy,setBusy]=useState(false);
  async function download(){if(busy)return;setBusy(true);report('');
    try{const snaps=await Promise.all(rows.map(row=>getDocFromServer(doc(db,'pharmacyHandwritten',row.id))));
      const fresh=snaps.map(s=>({...s.data(),id:s.id}));if(auth.currentUser?.uid!==profile.uid||fresh.some(row=>row.patient!==patient.patient||!['Needs review','Reviewed'].includes(row.status)))throw Error();
      const {savePharmacyHandwrittenHistory}=await import('../patient/prescriptionPdf.js');await savePharmacyHandwrittenHistory(profile,patient,fresh);
    }catch{report('Unable to download. Check access and connection.');}finally{setBusy(false);}
  }
  return <div><button type="button" className="outline" disabled={busy} onClick={download}><FileText size={17}/> Download prescriptions (PDF)</button>{message&&<Notice>{message}</Notice>}</div>;
}
function HandwrittenOrder({row,profile,patient,latest,inventory,selectedMedicine,onClearSelection}){
  const [busy,setBusy]=useState(false),[message,report]=useState('');
  async function review(){if(busy)return;setBusy(true);report('');try{await updateDoc(doc(db,'pharmacyHandwritten',row.id),{status:'Reviewed',reviewedBy:profile.uid,reviewedAt:serverTimestamp()});}catch{report('Unable to mark reviewed. Check access and connection.');}finally{setBusy(false);}}
  return <article className="rx-paper pharmacy-sheet">
    <SheetHeader patientName={patient.name||patient.patient} patientId={patient.patient} doctor={row.authorName} date={row.signedAt.toDate().toLocaleString()} title="Signed handwritten prescription"/>
    <div className="rx-body"><div className="rx-status">{latest&&<Tag>Latest prescription</Tag>}<Tag>{row.status}</Tag></div>
      {typeof row.image==='string'&&row.image.startsWith('data:image/png;base64,')?<img className="handwritten-result" src={row.image} alt="Signed handwritten prescription"/>:<Notice>Prescription image unavailable.</Notice>}
      {row.status==='Needs review'&&<button type="button" disabled={busy} onClick={review}>Mark reviewed</button>}{message&&<Notice>{message}</Notice>}
    <DispensingChecklist row={row} profile={profile} inventory={inventory} selectedMedicine={selectedMedicine} onClearSelection={onClearSelection}/></div><footer className="rx-footer"><p>Record only medicines verified against this signed sheet. Do not duplicate separately issued structured orders.</p></footer>
  </article>;
}

export function Pharmacy({profile,orders,inventory}) {
  const section=useContext(SectionContext);
  if(section==='overview'||section==='patient-prescriptions') return <PatientPrescriptions profile={profile} orders={orders} inventory={inventory}/>;
  return <>
    <Panel title="Inventory" sub="Fictional stock · Confirmed dispensing only">
      <Table headers={['Medicine','Batch','Quantity','Expiry (UTC)']}
        rows={inventory.map(s=>[s.name,s.batch,s.quantity,new Date(s.expiresAt-1).toISOString().slice(0,10)])}/>
    </Panel>
  </>;
}
