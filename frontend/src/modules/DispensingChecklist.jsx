import React,{useEffect,useState} from 'react';
import {collection,doc,onSnapshot,runTransaction,serverTimestamp} from 'firebase/firestore';
import {db} from '../firebase-local.js';
import {readPharmacySession,writePharmacySession} from '../pharmacySession.js';
import {Notice,Tag} from '../components.jsx';

const linesFor=sheetId=>collection(db,'pharmacyHandwritten',sheetId,'dispensing');
function useLines(sheetId){
  const [rows,setRows]=useState(null),[error,fail]=useState(false);
  useEffect(()=>{setRows(null);fail(false);return onSnapshot(linesFor(sheetId),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites)setRows(snap.docs.map(d=>({...d.data(),id:d.id})).sort((a,b)=>Number(a.id)-Number(b.id)));
  },()=>fail(true));},[sheetId]);
  return {rows,error};
}
const status=row=>row.pending?'Pending':row.given===row.prescribed?'Given':row.given>0?'Partially given':'Not given';
const mergeLines=(medicines,rows)=>medicines?Object.entries(medicines).map(([id,m])=>rows.find(r=>r.id===id)||{...m,id,given:0,pending:true}):rows;
function LineStatus({row,unavailable=false,unmatched=false}){
  return <div className="dispensing-line"><div><strong>{row.medicine}</strong><p>{row.given} of {row.prescribed} units given</p>{row.reason&&<p>{row.reason}</p>}</div><div className="dispensing-badges"><Tag tone={row.given===row.prescribed?undefined:row.given===0&&!row.pending?'red':'amber'}>{status(row)}</Tag>{unavailable&&<span className="dispensing-unavailable">{unmatched?"Check inventory match":"Not available in stock"}</span>}</div></div>;
}
export function PatientDispensingStatus({sheetId,medicines}){
  const {rows,error}=useLines(sheetId);
  const lines=rows?mergeLines(medicines,rows):[];
  return <section className="dispensing-checklist patient-dispensing"><h4>Medicines received from Pharmacy</h4>{error?<Notice>Dispensing records unavailable.</Notice>:rows===null?<p>Checking Pharmacy records.</p>:lines.length?lines.map(row=><LineStatus key={row.id} row={row}/>):<p className="empty">No medicines recorded by Pharmacy yet.</p>}<p className="empty">This records supply, not medicine administration. Follow your care team's instructions.</p></section>;
}
export function InventorySidebar({patientId,inventory,selected,onSelect}){
  const [search,setSearch]=useState('');
  const names=[...new Set(inventory.map(s=>s.name))].sort((a,b)=>a.localeCompare(b));
  const items=names.map(name=>({name,available:inventory.filter(s=>s.name===name&&s.expiresAt>Date.now()&&s.quantity>0).reduce((n,s)=>n+s.quantity,0)})).filter(m=>m.name.toLowerCase().includes(search.trim().toLowerCase()));
  function card(m){return <button type="button" draggable className={'stock-picker-card'+(m.available?'':' stock-picker-unavailable')+(selected===m.name?' stock-picker-selected':'')} key={m.name} aria-pressed={selected===m.name} onClick={()=>onSelect(m.name)} onDragStart={e=>{onSelect(m.name);e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-nexcare-medicine',JSON.stringify({patientId,name:m.name}));}}><strong>{m.name}</strong><span>{m.available?m.available+' units available':'Not available'}</span></button>}
  return <aside className="stock-picker pharmacy-stock-sidebar"><header><div><h4>Inventory medicines</h4><p className="empty">Drag a card to the correct box below a prescription.</p></div></header>
    <input type="search" aria-label="Search inventory medicines" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search medicines"/>
    <div className="stock-picker-columns"><section><h5>Available medicines</h5>{items.filter(m=>m.available>0).map(card)}{!items.some(m=>m.available>0)&&<p className="empty">No available matches.</p>}</section><section><h5>Unavailable medicines</h5>{items.filter(m=>!m.available).map(card)}{!items.some(m=>!m.available)&&<p className="empty">No unavailable matches.</p>}</section></div>
    <p className="empty">You can also click a card, then click its destination.</p>
  </aside>;
}

export function DispensingChecklist({row,profile,inventory,selectedMedicine,onClearSelection}){
  const {rows,error}=useLines(row.id);
  const draftKey='draft.'+row.id;
  const [drafts,setDrafts]=useState(()=>{const saved=readPharmacySession(profile.uid,draftKey,[]);return Array.isArray(saved)?saved.filter(x=>x&&typeof x.id==='string'&&typeof x.lineId==='string'&&typeof x.name==='string'&&['given','none','partial'].includes(x.mode)).slice(0,30):[];}),[checked,check]=useState(false),[busy,setBusy]=useState(false),[message,report]=useState(''),[closure,setClosure]=useState('checking');
  useEffect(()=>writePharmacySession(profile.uid,draftKey,drafts.length?drafts:null),[profile.uid,draftKey,drafts]);
  useEffect(()=>onSnapshot(doc(db,'pharmacyClosures',row.patient,'stays',row.stayId),{includeMetadataChanges:true},s=>setClosure(s.metadata.fromCache?'checking':s.exists()?'closed':'open'),()=>setClosure('unavailable')),[row.patient,row.stayId]);
  const all=rows?mergeLines(row.medicines,rows):[];
  const stockAvailable=name=>inventory.some(s=>s.name===name&&s.quantity>0&&s.expiresAt>Date.now());
  const fullStock=line=>inventory.some(s=>s.name===line.medicine&&s.quantity>=line.prescribed-line.given&&s.expiresAt>Date.now());
  const unavailable=line=>line.given<line.prescribed&&!stockAvailable(line.medicine);
  function nextId(current){
    return String(Array.from({length:30},(_,i)=>i+1).find(i=>!rows.some(r=>Number(r.id)===i)&&!current.some(d=>Number(d.lineId)===i)));
  }
  function addDraft(name,mode,line=null,manual=false){
    if(closure!=='open'||busy||!rows)return;
    if(line?drafts.some(x=>x.lineId===line.id):name&&drafts.some(x=>x.name===name)){report('Already added to this prescription. Review its existing card.');return;}
    const prior=line?.given||0,remaining=line?line.prescribed-prior:0;
    const preset=mode==='none'?'0':line&&mode!=='partial'?String(remaining):'';
    const reason=mode==='none'?(manual?'Inventory match not found':!stockAvailable(name)?'Out of stock':''):'';
    const lineId=line?.id||nextId(drafts);
    if(lineId==='undefined'){report('Maximum 30 verified lines per sheet.');return;}
    setDrafts(old=>old.some(d=>d.lineId===lineId)?old:[...old,{id:crypto.randomUUID(),lineId,name,mode,manual,prior,existing:!!line&&!line.pending,fixed:!!line,prescribed:line?String(line.prescribed):'',given:preset,reason,batch:''}]);check(false);report('');
  }
  function chooseFromSidebar(name,mode){
    if(closure!=='open'||busy||!rows||row.medicines)return;
    if(!inventory.some(s=>s.name===name)){report('Select a medicine from the inventory on the left.');return;}
    if(mode==='given'&&!stockAvailable(name)){report('This medicine is unavailable. Use Not given on the right.');return;}
    if(rows.some(r=>r.medicine===name)){report('Already recorded. Use Give remaining for outstanding units.');return;}
    addDraft(name,mode);onClearSelection?.();
  }
  function dropFromSidebar(e,mode){
    e.preventDefault();try{const item=JSON.parse(e.dataTransfer.getData('application/x-nexcare-medicine'));if(item.patientId===row.patient)chooseFromSidebar(item.name,mode);else report('Select a medicine for this patient.');}catch{report('Drag a medicine from the inventory list.');}
  }
  function change(id,key,value){setDrafts(old=>old.map(d=>{if(d.id!==id)return d;const next={...d,[key]:value};if(key==='prescribed'&&d.mode==='given')next.given=value;if(key==='prescribed'||key==='given'||key==='name')next.batch='';return next;}));check(false);}
  function remove(id){setDrafts(old=>old.filter(d=>d.id!==id));check(false);}
  function batchOptions(d){const amount=Number(d.given);return inventory.filter(s=>s.name===d.name.trim()&&s.quantity>=amount&&s.expiresAt>Date.now());}
  function prepared(d){
    const name=d.name.trim(),total=Number(d.prescribed),amount=Number(d.given),options=batchOptions(d),batch=d.batch||(options.length===1?options[0].batch:'');
    if(!name||!Number.isInteger(total)||total<1||total>1000||d.given===''||!Number.isInteger(amount)||amount<0||amount>total-d.prior||(d.existing&&amount===0)||(d.mode==='none'&&amount!==0)||(d.mode!=='none'&&amount===0)||((d.prior+amount<total)&&!d.reason.trim())||(amount>0&&!options.some(s=>s.batch===batch)))throw Error('Complete quantities, reason and stock batch for '+(name||'the unlisted medicine')+'.');
    return {...d,name,total,amount,batch:amount?batch:'',reason:d.prior+amount===total?'':d.reason.trim()};
  }
  async function submit(e){
    e.preventDefault();if(busy||!checked||closure!=='open'||!rows||!drafts.length)return;
    let plans;
    try{plans=drafts.map(prepared);if(new Set(plans.map(d=>d.name)).size!==plans.length)throw Error('A medicine is repeated. Combine or remove duplicate entries.');
      for(const plan of plans)if(!plan.existing&&rows.some(r=>r.medicine===plan.name&&r.id!==plan.lineId))throw Error('Already recorded: '+plan.name+'.');
      const totals=new Map();for(const plan of plans)if(plan.amount)totals.set(plan.batch,(totals.get(plan.batch)||0)+plan.amount);
      for(const [batch,quantity] of totals)if(!inventory.some(s=>s.batch===batch&&s.quantity>=quantity))throw Error('Insufficient stock for the selected quantities.');
    }catch(err){report(err.message);return;}
    setBusy(true);report('');let saved=0;
    for(const plan of plans){
      try{
        await runTransaction(db,async tx=>{
          const ref=doc(linesFor(row.id),plan.lineId),old=(await tx.get(ref)).data();
          const target=plan.prior+plan.amount;
          if(old&&old.medicine===plan.name&&old.prescribed===plan.total&&old.given===target&&old.batch===plan.batch&&old.reason===plan.reason&&old.recordedBy===profile.uid)return;
          if(plan.existing?(!old||old.given!==plan.prior||old.medicine!==plan.name||old.prescribed!==plan.total):!!old)throw Error('Record changed');
          if(plan.amount>0){const refStock=doc(db,'inventory',plan.batch),stock=(await tx.get(refStock)).data();if(!stock||stock.name!==plan.name||stock.quantity<plan.amount||stock.expiresAt<=Date.now())throw Error('Stock changed');tx.update(refStock,{quantity:stock.quantity-plan.amount,lastHandwrittenSheet:row.id,lastHandwrittenLine:plan.lineId});}
          tx.set(ref,{medicine:plan.name,prescribed:plan.total,given:target,batch:plan.batch,reason:plan.reason,recordedBy:profile.uid,pharmacist:profile.name,recordedAt:serverTimestamp()});
        });
        saved++;setDrafts(old=>old.filter(d=>d.id!==plan.id));
      }catch{report(saved+' of '+plans.length+' medicines saved. Check remaining quantity, stock or admission status, then submit the unsaved medicines.');check(false);setBusy(false);return;}
    }
    check(false);setBusy(false);report('Submitted '+saved+' medicine record'+(saved===1?'':'s')+'. The patient can now view them.');
  }
  function draftCard(draft){
    const total=Number(draft.prescribed),amount=Number(draft.given),options=batchOptions(draft),chosen=draft.batch||(options.length===1?options[0].batch:'');
    return <div key={draft.id} className="stock-draft-card"><div><strong>{draft.name||'Unlisted medicine'}</strong><Tag tone={draft.mode==='none'?'red':'amber'}>Awaiting submission</Tag></div>
      {draft.manual&&<label>Medicine name<input required value={draft.name} maxLength={100} disabled={busy} onChange={e=>change(draft.id,'name',e.target.value)} placeholder="Exact prescribed name"/></label>}
      <label>Prescribed units<input required type="number" min="1" max="1000" step="1" value={draft.prescribed} disabled={busy||draft.fixed} onChange={e=>change(draft.id,'prescribed',e.target.value)}/></label>
      <label>Units given now<input required type="number" min={draft.mode==='none'?0:1} max={Math.max(0,total-draft.prior)} step="1" value={draft.given} disabled={busy||draft.mode==='none'} onChange={e=>change(draft.id,'given',e.target.value)}/></label>
      {draft.prior>0&&<small>{draft.prior} units previously given</small>}
      {amount>0&&<label>Verified stock batch<select required value={chosen} disabled={busy} onChange={e=>change(draft.id,'batch',e.target.value)}><option value="">Select stock batch</option>{options.map(s=><option key={s.batch} value={s.batch}>{s.batch} - {s.quantity} units available</option>)}</select>{!options.length&&<small>No matching unexpired stock for this quantity.</small>}</label>}
      {(draft.mode==='none'||draft.given!==''&&draft.prior+amount<total)&&<label>Reason not fully given<textarea required maxLength={300} value={draft.reason} disabled={busy} onChange={e=>change(draft.id,'reason',e.target.value)} placeholder="Reason not given"/></label>}
      <button type="button" className="outline" disabled={busy} onClick={()=>remove(draft.id)}>Remove</button></div>;
  }
  const renderLine=line=><div key={line.id}><LineStatus row={line} unavailable={unavailable(line)} unmatched={!inventory.some(s=>s.name===line.medicine)}/>{line.given<line.prescribed&&closure==='open'&&!busy&&!drafts.some(d=>d.lineId===line.id)&&<div className="dispensing-actions">{stockAvailable(line.medicine)&&<><button type="button" className="outline" disabled={!fullStock(line)} onClick={()=>addDraft(line.medicine,'given',line)}>{line.pending?'Given':'Give remaining'}</button><button type="button" className="outline" onClick={()=>addDraft(line.medicine,'partial',line)}>Partly given</button></>}{line.pending&&<button type="button" className="outline" onClick={()=>addDraft(line.medicine,'none',line)}>Not given</button>}</div>}</div>;
  return <section className="dispensing-checklist"><h4>Dispensing checklist</h4><p className="empty">Drag the verified medicines into each box, enter the actual quantities, then submit once. Inventory changes only on submission.</p>
    {error?<Notice>Dispensing records unavailable.</Notice>:rows===null?<p>Loading records.</p>:closure!=='open'?<>{all.map(renderLine)}<Tag>{closure==='closed'?'Discharged - read only':'Checking admission'}</Tag></>:<form onSubmit={submit} className="dispensing-submit-form">
      <section className="stock-destination-panel"><h4>Drag medicines here</h4><div className="stock-dropzones">{['given','none'].map(mode=><section key={mode} className={'stock-destination-column '+(mode==='given'?'given-column':'not-given-column')} onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';}} onDrop={e=>dropFromSidebar(e,mode)}>
      <button type="button" className={'stock-drop '+(mode==='given'?'stock-drop-given':'stock-drop-not-given')} aria-label={mode==='given'?'Given drop area':'Not given drop area'} disabled={busy||!!row.medicines||rows.length+drafts.length>=30} onClick={()=>chooseFromSidebar(selectedMedicine,mode)}><strong>{mode==='given'?'Given':'Not given'}</strong><small>{mode==='given'?'Drop available medicine here':'Drop unavailable medicine here'}</small></button>
      {drafts.filter(d=>mode==='given'?d.mode!=='none':d.mode==='none').map(draftCard)}
      {all.filter(line=>mode==='given'?line.given>0||line.pending:line.given===0&&!line.pending).map(renderLine)}
      </section>)}</div>{!row.medicines&&<button type="button" className="outline" disabled={busy||rows.length+drafts.length>=30} onClick={()=>addDraft('','none',null,true)}>Medicine not listed in inventory</button>}</section>
      <div className="stock-submit-footer"><p>{drafts.length?drafts.length+' medicine'+(drafts.length===1?'':'s')+' awaiting submission':all.length?'Dispensing records saved. No medicines awaiting submission.':'Drag a medicine to begin.'}</p>{drafts.length>0&&<label className="dispensing-check"><input type="checkbox" required checked={checked} disabled={busy} onChange={e=>check(e.target.checked)}/> I verified the prescription and all quantities actually supplied.</label>}{drafts.length>0&&<button type="submit" disabled={busy||!checked}>{busy?'Submitting…':'Submit dispensing'}</button>}</div>
    </form>}{message&&<Notice>{message}</Notice>}
  </section>;
}
