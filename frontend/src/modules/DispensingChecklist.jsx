import React,{useEffect,useRef,useState} from 'react';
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
  if(row.voidedAt)return <div className="dispensing-line"><div><strong>{row.medicine}</strong><p>Incorrect entry cancelled. Not supplied.</p><p>{row.voidReason}</p></div><Tag tone="red">Cancelled</Tag></div>;
  return <div className="dispensing-line"><div><strong>{row.medicine}</strong><p>{row.given} of {row.prescribed} units given</p>{row.reason&&<p>{row.reason}</p>}{row.redispenseReceipt&&<small>Additional supply recorded</small>}{row.correctionReceipt&&<small>Corrected dispensing</small>}</div><div className="dispensing-badges"><Tag tone={row.given===row.prescribed?undefined:row.given===0&&!row.pending?'red':'amber'}>{status(row)}</Tag>{unavailable&&<span className="dispensing-unavailable">{unmatched?"Check inventory match":"Not available in stock"}</span>}</div></div>;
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
  const submissionLock=useRef(false),[locallyFinalized,setFinalized]=useState(false);
  const finalized=locallyFinalized||!!row.dispensingFinalizedAt;
  const [repeat,setRepeat]=useState(false),[repeatReason,setRepeatReason]=useState(''),[repeatTarget,setRepeatTarget]=useState('');
  const locked=finalized&&!repeat;
  const manuallyVerified=!row.medicines;
  const canRepeat=line=>!line.pending&&!line.voidedAt&&(line.given<line.prescribed||(manuallyVerified&&line.prescribed<1000));
  const outstanding=!!rows&&rows.some(canRepeat);
  const all=rows?mergeLines(row.medicines,rows):[];
  const [correction,setCorrection]=useState(null),[correctionConfirmed,confirmCorrection]=useState(false);
  const beginCorrection=(line)=>{setCorrection({lineId:line.id,voided:!!line.voidedAt,reason:'',mode:'',manual:false,name:'',total:'',given:'',batch:'',notGivenReason:''});confirmCorrection(false);onClearSelection?.();report('');};
  const updateCorrection=(key,value)=>{setCorrection(c=>({...c,[key]:value,...(['name','given'].includes(key)?{batch:''}:{})}));confirmCorrection(false);};
  const cancelCorrection=()=>{setCorrection(null);confirmCorrection(false);};
  async function submitCorrection(e){
    e.preventDefault();
    if(!correction||!correctionConfirmed||busy||submissionLock.current||closure!=='open'||!locked||!manuallyVerified)return;
    const c={...correction,name:correction.name.trim()},ref=doc(linesFor(row.id),c.lineId),receiptId=crypto.randomUUID();
    const priorLine=rows.find(x=>x.id===c.lineId);
    if(!priorLine)return;
    const total=Number(c.total),amount=Number(c.given);
    if(!c.voided&&!c.reason.trim()){report('Enter a reason for cancelling the incorrect entry.');return;}
    if(c.voided&&(!['given','none'].includes(c.mode)||!c.name||c.name.length>100||c.name===priorLine.medicine||rows.some(x=>x.id!==c.lineId&&!x.voidedAt&&x.medicine===c.name)||!Number.isInteger(total)||total<1||total>1000||c.given===''||!Number.isInteger(amount)||amount<0||amount>total||(c.mode==='given'&&amount===0)||(c.mode==='none'&&amount!==0)||(amount>0&&!c.batch)||(amount<total&&!c.notGivenReason.trim()))){report('Select the correct medicine, quantities and batch or reason not supplied.');return;}
    submissionLock.current=true;setBusy(true);report('');
    try{
      await runTransaction(db,async tx=>{
        const sheet=(await tx.get(doc(db,'pharmacyHandwritten',row.id))).data();
        const old=(await tx.get(ref)).data();
        if(!sheet||sheet.patient!==row.patient||sheet.stayId!==row.stayId||!sheet.dispensingFinalizedAt||sheet.medicines||!old||!!old.voidedAt!==c.voided||old.medicine!==priorLine.medicine||old.given!==priorLine.given||old.prescribed!==priorLine.prescribed||old.batch!==priorLine.batch||old.correctionReceipt!==priorLine.correctionReceipt)throw Error('Record changed');
        if(!c.voided){
          if(old.redispenseReceipt)throw Error('This medicine has multiple supply records. Reconcile separately.');
          if(old.given>0){
            const stockRef=doc(db,'inventory',old.batch),stock=(await tx.get(stockRef)).data();
            if(!stock||stock.name!==old.medicine||stock.quantity+old.given>1000000)throw Error('Stock changed');
            tx.update(stockRef,{quantity:stock.quantity+old.given,lastVoidedSheet:row.id,lastVoidedLine:c.lineId});
          }
          tx.set(doc(ref,'corrections',receiptId),{previous:old,reason:c.reason.trim(),notSupplied:true,recordedBy:profile.uid,recordedAt:serverTimestamp()});
          tx.update(ref,{voidedAt:serverTimestamp(),voidedBy:profile.uid,voidReason:c.reason.trim(),correctionReceipt:receiptId});
        }else{
          if(amount>0){
            const stockRef=doc(db,'inventory',c.batch),stock=(await tx.get(stockRef)).data();
            if(!stock||stock.name!==c.name||stock.quantity<amount||stock.expiresAt<=Date.now())throw Error('Stock changed');
            tx.update(stockRef,{quantity:stock.quantity-amount,lastHandwrittenSheet:row.id,lastHandwrittenLine:c.lineId});
          }
          tx.set(ref,{medicine:c.name,prescribed:total,given:amount,batch:amount?c.batch:'',reason:amount===total?'':c.notGivenReason.trim(),recordedBy:profile.uid,pharmacist:profile.name,recordedAt:serverTimestamp(),correctionReceipt:old.correctionReceipt});
        }
      });
      cancelCorrection();report(c.voided?'Corrected medicine submitted successfully.':'Incorrect entry cancelled. Select Enter replacement to record the correct medicine.');
    }catch(err){report(err.code==='permission-denied'?'Correction was not saved. Check the active admission and Firebase permission.':err.message==='Record changed'?'Record changed. Refresh before trying again.':err.message==='Stock changed'?'Stock changed. Check the batch.':'Correction could not be confirmed. Review saved records before retrying.');}
    finally{submissionLock.current=false;setBusy(false);confirmCorrection(false);}
  }
  function pickReplacement(name,mode,manual=false){
    if(!correction?.voided||busy||submissionLock.current||closure!=='open'||!locked||!manuallyVerified)return;
    const original=rows?.find(x=>x.id===correction.lineId);
    if(!original||(!manual&&!inventory.some(s=>s.name===name))){report('Select a medicine from the inventory on the left.');return;}
    if(!manual&&(name===original.medicine||rows.some(x=>x.id!==correction.lineId&&!x.voidedAt&&x.medicine===name))){report('Select a different medicine that has not already been recorded.');return;}
    if(mode==='given'&&!stockAvailable(name)){report('This medicine is unavailable. Use Not given on the right.');return;}
    setCorrection(c=>({...c,mode,manual,name:manual?'':name,total:'',given:mode==='none'?'0':'',batch:'',notGivenReason:manual?'Inventory match not found':mode==='none'&&!stockAvailable(name)?'Out of stock':''}));confirmCorrection(false);onClearSelection?.();report('');
  }
  function dropReplacement(e,mode){
    e.preventDefault();
    try{const item=JSON.parse(e.dataTransfer.getData('application/x-nexcare-medicine'));if(item.patientId!==row.patient){report('Select a medicine for this patient.');return;}pickReplacement(item.name,mode);}
    catch{report('Drag a medicine from the inventory on the left.');}
  }
  function correctionForm(){
    const c=correction;if(!c)return null;
    const original=rows.find(x=>x.id===c.lineId);
    if(!original)return null;
    const options=inventory.filter(s=>s.name===c.name&&s.quantity>=Number(c.given)&&s.expiresAt>Date.now());
    return <form className="stock-draft-card" onSubmit={submitCorrection}><h4>{c.voided?'Enter correct medicine':'Cancel incorrect medicine'}: {original.medicine}</h4>
      {!c.voided?<><Notice>Use only for a recording error where the incorrect medicine was not handed to the patient. If it was, notify the care team and follow the medication-error procedure instead.</Notice><label>Reason for cancellation<textarea required maxLength={300} value={c.reason} disabled={busy} onChange={e=>updateCorrection('reason',e.target.value)}/></label><label className="dispensing-check"><input type="checkbox" required checked={correctionConfirmed} disabled={busy} onChange={e=>confirmCorrection(e.target.checked)}/> I verified the medicine was not supplied and all recorded units remain in the original batch. Restore only that recorded stock.</label></>:<>
      <section className="stock-destination-panel"><h4>Replace with the correct medicine</h4>
        <div className="stock-dropzones">{['given','none'].map(mode=><section key={mode} className={'stock-destination-column '+(mode==='given'?'given-column':'not-given-column')} onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';}} onDrop={e=>dropReplacement(e,mode)}>
          <button type="button" className={'stock-drop '+(mode==='given'?'stock-drop-given':'stock-drop-not-given')} aria-label={mode==='given'?'Replacement Given drop area':'Replacement Not given drop area'} disabled={busy} onClick={()=>pickReplacement(selectedMedicine,mode)}>
            <strong>{mode==='given'?'Given':'Not given'}</strong><small>{selectedMedicine?'Click to use '+selectedMedicine:mode==='given'?'Drop available medicine here':'Drop unavailable medicine here'}</small>
          </button>
          {mode==='none'&&<button type="button" className="outline" disabled={busy} onClick={()=>pickReplacement('', 'none', true)}>Medicine not listed in inventory</button>}
          {c.mode===mode&&<div className="stock-draft-card"><div><strong>{c.name||'Unlisted medicine'}</strong><Tag tone={mode==='none'?'red':'amber'}>Awaiting submission</Tag></div>
            {c.manual&&<label>Medicine name<input required maxLength={100} value={c.name} disabled={busy} onChange={e=>updateCorrection('name',e.target.value)} placeholder="Exact prescribed name"/></label>}
            <label>Prescribed units<input required type="number" min="1" max="1000" value={c.total} disabled={busy} onChange={e=>updateCorrection('total',e.target.value)}/></label>
            <label>Units given now<input required type="number" min={mode==='none'?0:1} max={Number(c.total)||1000} value={c.given} disabled={busy||mode==='none'} onChange={e=>updateCorrection('given',e.target.value)}/></label>
            {Number(c.given)>0&&<label>Stock batch<select required value={c.batch} disabled={busy} onChange={e=>updateCorrection('batch',e.target.value)}><option value="">Select batch</option>{options.map(s=><option key={s.batch} value={s.batch}>{s.batch} - {s.quantity} available</option>)}</select></label>}
            {(mode==='none'||c.given!==''&&Number(c.given)<Number(c.total))&&<label>Reason not fully supplied<textarea required maxLength={300} value={c.notGivenReason} disabled={busy} onChange={e=>updateCorrection('notGivenReason',e.target.value)}/></label>}
          </div>}
        </section>)}</div>
      </section>
      <label className="dispensing-check"><input required type="checkbox" checked={correctionConfirmed} disabled={busy} onChange={e=>confirmCorrection(e.target.checked)}/> I verified the doctor's signed prescription and the medicine and quantities actually supplied.</label></>}
      <div className="dispensing-actions"><button type="button" className="outline" disabled={busy} onClick={cancelCorrection}>Cancel</button><button type="submit" disabled={busy||!correctionConfirmed||(c.voided&&!c.mode)}>{busy?'Saving...':c.voided?'Submit corrected medicine':'Cancel incorrect entry'}</button></div>
    </form>;
  }
  useEffect(()=>{if(locked){setDrafts([]);check(false);}},[locked]);
  const stockAvailable=name=>inventory.some(s=>s.name===name&&s.quantity>0&&s.expiresAt>Date.now());
  const fullStock=line=>inventory.some(s=>s.name===line.medicine&&s.quantity>=line.prescribed-line.given&&s.expiresAt>Date.now());
  const unavailable=line=>line.given<line.prescribed&&!stockAvailable(line.medicine);
  function beginRepeat(line){
    if(!canRepeat(line)||busy||correction||closure!=='open'||!stockAvailable(line.medicine))return;
    setDrafts([]);check(false);report('');setRepeatReason('');setRepeatTarget(line.id);setRepeat(true);
  }
  function nextId(current){
    return String(Array.from({length:30},(_,i)=>i+1).find(i=>!rows.some(r=>Number(r.id)===i)&&!current.some(d=>Number(d.lineId)===i)));
  }
  function addDraft(name,mode,line=null,manual=false){
    if(locked||submissionLock.current||closure!=='open'||busy||!rows)return;
    if(repeat&&(!line||line.id!==repeatTarget||line.pending||line.voidedAt||(!manuallyVerified&&line.given>=line.prescribed)||drafts.length)){report('Choose one outstanding medicine at a time.');return;}
    if(line?drafts.some(x=>x.lineId===line.id):name&&drafts.some(x=>x.name===name)){report('Already added to this prescription. Review its existing card.');return;}
    const prior=line?.given||0,remaining=line?line.prescribed-prior:0;
    const preset=mode==='none'?'0':line&&mode!=='partial'?String(remaining):'';
    const reason=mode==='none'?(manual?'Inventory match not found':!stockAvailable(name)?'Out of stock':''):'';
    const lineId=line?.id||nextId(drafts);
    if(lineId==='undefined'){report('Maximum 30 verified lines per sheet.');return;}
    setDrafts(old=>old.some(d=>d.lineId===lineId)?old:[...old,{id:crypto.randomUUID(),lineId,name,mode,manual,prior,existing:!!line&&!line.pending,fixed:!!line&&!(repeat&&manuallyVerified),originalTotal:line?.prescribed??null,prescribed:line?String(line.prescribed):'',given:preset,reason,batch:''}]);check(false);report('');
  }
  function chooseFromSidebar(name,mode){
    if(finalized||submissionLock.current||closure!=='open'||busy||!rows||row.medicines)return;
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
    if(!name||!Number.isInteger(total)||total<1||total>1000||(d.existing&&total<(d.originalTotal??total))||d.given===''||!Number.isInteger(amount)||amount<0||amount>total-d.prior||(d.existing&&amount===0)||(d.mode==='none'&&amount!==0)||(d.mode!=='none'&&amount===0)||((d.prior+amount<total)&&!d.reason.trim())||(amount>0&&!options.some(s=>s.batch===batch)))throw Error('Complete quantities, reason and stock batch for '+(name||'the unlisted medicine')+'.');
    return {...d,name,total,amount,batch:amount?batch:'',reason:d.prior+amount===total?'':d.reason.trim()};
  }
  async function submit(e){
    e.preventDefault();if(locked||submissionLock.current||busy||!checked||closure!=='open'||!rows||!drafts.length)return;
    let plans;
    try{plans=drafts.map(prepared);if(repeat&&(plans.length!==1||!plans[0].existing||plans[0].amount<=0||!repeatReason.trim()))throw Error('Select an outstanding quantity and enter a re-dispensing reason.');if(!repeat&&row.medicines&&all.some(line=>line.pending&&!plans.some(p=>p.lineId===line.id)))throw Error('Record all prescribed medicines as given, partly given or not given before final submission.');if(new Set(plans.map(d=>d.name)).size!==plans.length)throw Error('A medicine is repeated. Combine or remove duplicate entries.');
      for(const plan of plans)if(!plan.existing&&rows.some(r=>r.medicine===plan.name&&r.id!==plan.lineId))throw Error('Already recorded: '+plan.name+'.');
      const totals=new Map();for(const plan of plans)if(plan.amount)totals.set(plan.batch,(totals.get(plan.batch)||0)+plan.amount);
      for(const [batch,quantity] of totals)if(!inventory.some(s=>s.batch===batch&&s.quantity>=quantity))throw Error('Insufficient stock for the selected quantities.');
    }catch(err){report(err.message);return;}
    submissionLock.current=true;setBusy(true);report('');let saved=0;
    const sheetRef=doc(db,'pharmacyHandwritten',row.id);
    try {
      for(const [index,plan] of plans.entries()){
        const last=index===plans.length-1;
        await runTransaction(db,async tx=>{
          const sheet=(await tx.get(sheetRef)).data();
          if(!sheet||sheet.patient!==row.patient||sheet.stayId!==row.stayId)throw Error('Prescription changed');
          if(!!sheet.dispensingFinalizedAt!==repeat)throw Error('Already submitted');
          const ref=doc(linesFor(row.id),plan.lineId),old=(await tx.get(ref)).data();
          const target=plan.prior+plan.amount;
          const same=old&&old.medicine===plan.name&&old.prescribed===plan.total&&old.given===target&&old.batch===plan.batch&&old.reason===plan.reason&&old.recordedBy===profile.uid&&(!repeat||old.redispenseReceipt===plan.id);
          if(!same){
            if(plan.existing?(!old||old.voidedAt||old.given!==plan.prior||old.medicine!==plan.name||old.prescribed!==(plan.originalTotal??plan.total)):!!old)throw Error('Record changed');
            if(plan.amount>0){const refStock=doc(db,'inventory',plan.batch),stock=(await tx.get(refStock)).data();if(!stock||stock.name!==plan.name||stock.quantity<plan.amount||stock.expiresAt<=Date.now())throw Error('Stock changed');tx.update(refStock,{quantity:stock.quantity-plan.amount,lastHandwrittenSheet:row.id,lastHandwrittenLine:plan.lineId});}
            const record={medicine:plan.name,prescribed:plan.total,given:target,batch:plan.batch,reason:plan.reason,recordedBy:profile.uid,pharmacist:profile.name,recordedAt:serverTimestamp()};
            if(repeat){
              record.redispenseReceipt=plan.id;
              if(old.correctionReceipt)record.correctionReceipt=old.correctionReceipt;
              tx.set(doc(ref,'redispensing',plan.id),{previous:old,previousGiven:plan.prior,given:target,batch:plan.batch,reason:repeatReason.trim(),recordedBy:profile.uid,recordedAt:serverTimestamp()});
            }
            tx.set(ref,record);
          }
          // Finalize atomically with the last medicine. Keep retrying only unsaved lines.
          if(last&&!repeat)tx.update(sheetRef,{dispensingFinalizedAt:serverTimestamp(),dispensingFinalizedBy:profile.uid,dispensingFinalizedLine:plan.lineId});
        });
        saved++;setDrafts(old=>old.filter(d=>d.id!==plan.id));
      }
      setFinalized(true);setRepeat(false);setRepeatReason('');report(repeat?'Re-dispensing submitted successfully.':'Dispensing submitted successfully. The patient can now view the records.');
    }catch(err){
      if(err.message==='Already submitted'){setFinalized(true);setRepeat(false);report('Dispensing has already been submitted.');}
      else {
        const detail=err.code==='permission-denied'?'Firebase denied the save. Check the prescription and active admission.':err.message==='Stock changed'?'Stock changed or expired. Review the selected batch.':err.message==='Record changed'?'Another submission changed this medicine. Review the saved records.':err.message==='Prescription changed'?'The prescription changed. Reopen it.':'Save could not be confirmed. Check the network and saved records.';
        report(saved+' of '+plans.length+' medicines saved. '+detail+' Retry only the unsaved medicines.');
      }
    }finally{check(false);setBusy(false);submissionLock.current=false;}
  }
  function draftCard(draft){
    const total=Number(draft.prescribed),amount=Number(draft.given),options=batchOptions(draft),chosen=draft.batch||(options.length===1?options[0].batch:'');
    return <div key={draft.id} className="stock-draft-card"><div><strong>{draft.name||'Unlisted medicine'}</strong><Tag tone={draft.mode==='none'?'red':'amber'}>Awaiting submission</Tag></div>
      {draft.manual&&<label>Medicine name<input required value={draft.name} maxLength={100} disabled={busy} onChange={e=>change(draft.id,'name',e.target.value)} placeholder="Exact prescribed name"/></label>}
      <label>{repeat&&manuallyVerified?"Total units verified from prescription":"Prescribed units"}<input required type="number" min={draft.existing?(draft.originalTotal??1):1} max="1000" step="1" value={draft.prescribed} disabled={busy||draft.fixed} onChange={e=>change(draft.id,'prescribed',e.target.value)}/></label>
      <label>Units given now<input required type="number" min={draft.mode==='none'?0:1} max={Math.max(0,total-draft.prior)} step="1" value={draft.given} disabled={busy||draft.mode==='none'} onChange={e=>change(draft.id,'given',e.target.value)}/></label>
      {draft.prior>0&&<small>{draft.prior} units previously given</small>}
      {amount>0&&<label>Verified stock batch<select required value={chosen} disabled={busy} onChange={e=>change(draft.id,'batch',e.target.value)}><option value="">Select stock batch</option>{options.map(s=><option key={s.batch} value={s.batch}>{s.batch} - {s.quantity} units available</option>)}</select>{!options.length&&<small>No matching unexpired stock for this quantity.</small>}</label>}
      {(draft.mode==='none'||draft.given!==''&&draft.prior+amount<total)&&<label>Reason not fully given<textarea required maxLength={300} value={draft.reason} disabled={busy} onChange={e=>change(draft.id,'reason',e.target.value)} placeholder="Reason not given"/></label>}
      <button type="button" className="outline" disabled={busy} onClick={()=>remove(draft.id)}>Remove</button></div>;
  }
  const renderLine=line=><div key={line.id}><LineStatus row={line} unavailable={unavailable(line)} unmatched={!inventory.some(s=>s.name===line.medicine)}/>{!line.voidedAt&&(line.given<line.prescribed||(repeat&&manuallyVerified&&!line.pending&&line.prescribed<1000))&&!locked&&(!repeat||(!line.pending&&line.id===repeatTarget))&&closure==='open'&&!busy&&!drafts.some(d=>d.lineId===line.id)&&<div className="dispensing-actions">{stockAvailable(line.medicine)&&<>{line.given<line.prescribed&&<button type="button" className="outline" disabled={!fullStock(line)} onClick={()=>addDraft(line.medicine,'given',line)}>{line.pending?'Given':'Give remaining'}</button>}{(line.given<line.prescribed)&&<button type="button" className="outline" onClick={()=>addDraft(line.medicine,'partial',line)}>Partly given</button>}{repeat&&manuallyVerified&&line.prescribed<1000&&<button type="button" className="outline" onClick={()=>addDraft(line.medicine,'partial',line)}>Add more units</button>}</>}{line.pending&&<button type="button" className="outline" onClick={()=>addDraft(line.medicine,'none',line)}>Not given</button>}</div>}</div>;
  return <section className="dispensing-checklist"><h4>Dispensing checklist</h4><p className="empty">Drag the verified medicines into each box, enter the actual quantities, then submit once. Inventory changes only on submission.</p>
    {error?<Notice>Dispensing records unavailable.</Notice>:rows===null?<p>Loading records.</p>:locked?<>{all.map(line=><div key={line.id} className="dispensing-record">{renderLine(line)}{closure==='open'&&!line.pending&&(manuallyVerified||canRepeat(line))&&<div className="dispensing-record-actions" role="group" aria-label={'Actions for '+line.medicine}>
      {!line.voidedAt&&<button type="button" className="outline" disabled={!canRepeat(line)||!stockAvailable(line.medicine)||busy||!!correction} title={!stockAvailable(line.medicine)?'No available stock':!canRepeat(line)?'All prescribed units supplied':'Record additional verified units'} onClick={()=>beginRepeat(line)}>Re-dispense</button>}
      {manuallyVerified&&<button className="outline" type="button" disabled={busy||!!correction||!!line.redispenseReceipt} title={line.redispenseReceipt?'Multiple supply records require separate reconciliation':'Correct a mistaken entry'} onClick={()=>beginCorrection(line)}>{line.voidedAt?'Enter replacement':'Correct dispensing'}</button>}
      </div>}</div>)}{correctionForm()}<div className="stock-submit-footer"><p>Dispensing submitted. Original submission is locked.</p><button type="button" disabled>Dispensing submitted</button>{closure==='open'&&!outstanding&&!all.some(line=>line.voidedAt)&&<p className="empty">All recorded units supplied. A new prescription is needed for additional medicine.</p>}</div></>:closure!=='open'?<>{all.map(renderLine)}<Tag>{closure==='closed'?'Discharged - read only':'Checking admission'}</Tag></>:<form onSubmit={submit} className="dispensing-submit-form">
      {repeat&&<Notice>{manuallyVerified?'Verify the doctor’s original handwritten prescription before adding further units. The first supply remains recorded.':'Only outstanding prescribed units can be supplied again. The original submission remains locked.'}</Notice>}
      <section className="stock-destination-panel"><h4>{repeat?'Choose outstanding medicine':'Drag medicines here'}</h4><div className="stock-dropzones">{['given','none'].map(mode=><section key={mode} className={'stock-destination-column '+(mode==='given'?'given-column':'not-given-column')} onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';}} onDrop={e=>dropFromSidebar(e,mode)}>
      <button type="button" className={'stock-drop '+(mode==='given'?'stock-drop-given':'stock-drop-not-given')} aria-label={mode==='given'?'Given drop area':'Not given drop area'} disabled={repeat||busy||!!row.medicines||rows.length+drafts.length>=30} onClick={()=>chooseFromSidebar(selectedMedicine,mode)}><strong>{mode==='given'?'Given':'Not given'}</strong><small>{mode==='given'?'Drop available medicine here':'Drop unavailable medicine here'}</small></button>
      {drafts.filter(d=>mode==='given'?d.mode!=='none':d.mode==='none').map(draftCard)}
      {all.filter(line=>mode==='given'?line.given>0||line.pending:line.given===0&&!line.pending).map(renderLine)}
      </section>)}</div>{!repeat&&!row.medicines&&<button type="button" className="outline" disabled={busy||rows.length+drafts.length>=30} onClick={()=>addDraft('','none',null,true)}>Medicine not listed in inventory</button>}</section>
      <div className="stock-submit-footer"><p>{drafts.length?drafts.length+' medicine'+(drafts.length===1?'':'s')+' awaiting submission':all.length?'Dispensing records saved. No medicines awaiting submission.':'Drag a medicine to begin.'}</p>{repeat&&<><label>Reason for re-dispensing<textarea required maxLength={300} value={repeatReason} disabled={busy} onChange={e=>{setRepeatReason(e.target.value);check(false);}}/></label><button type="button" className="outline" disabled={busy} onClick={()=>{setRepeat(false);setDrafts([]);setRepeatReason('');check(false);}}>Cancel re-dispensing</button></>}{drafts.length>0&&<label className="dispensing-check"><input type="checkbox" required checked={checked} disabled={busy} onChange={e=>check(e.target.checked)}/> {repeat&&manuallyVerified?'I verified that the doctor’s signed prescription authorizes the revised total and this additional supply.':'I verified the prescription and all quantities actually supplied.'}</label>}{drafts.length>0&&<button type="submit" disabled={busy||!checked}>{busy?'Submitting…':repeat?'Submit re-dispensing':'Submit dispensing'}</button>}</div>
    </form>}{message&&<Notice>{message}</Notice>}
  </section>;
}
