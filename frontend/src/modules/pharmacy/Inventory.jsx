import {draftKey,useDraftState} from '../../formDrafts.js';
import React,{useRef,useState} from 'react';
import {collection,doc,runTransaction,serverTimestamp} from 'firebase/firestore';
import {auth,db} from '../../firebase-local.js';
import {Panel,Table,Tag,Notice} from '../../components.jsx';
import {Search,Plus,PackagePlus} from 'lucide-react';
import './inventory.css';

const expiryLabel=ms=>new Date(ms-1).toISOString().slice(0,10);
const blank=()=>({name:'',batch:'',quantity:'',expiry:'',supplier:'',reference:''});

export function Inventory({inventory,profile}) {
  const [search,setSearch]=useState('');
  const [draft,setDraft]=useDraftState(draftKey(profile.uid,'inventory-receipt'),null),[existing,setExisting]=useDraftState(draftKey(profile.uid,'inventory-receipt-existing'),false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const lock=useRef(false);
  const filtered=inventory.filter(s=>[s.name,s.batch].some(x=>String(x||'').toLowerCase().includes(search.trim().toLowerCase())));
  function open(stock=null) {
    if(lock.current)return;
    setExisting(!!stock);setError('');setMessage('');
    setDraft(stock?{...blank(),name:stock.name,batch:stock.batch,expiry:expiryLabel(stock.expiresAt)}:blank());
  }
  async function save(e) {
    e.preventDefault(); if(lock.current||!draft)return;
    const name=draft.name.trim(),batch=existing?draft.batch:draft.batch.trim().toUpperCase();
    const quantity=Number(draft.quantity),expiresAt=Date.parse(draft.expiry+'T00:00:00Z')+86400000;
    const supplier=draft.supplier.trim(),reference=draft.reference.trim();
    if(!name||name.length>120||! /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(batch)||!Number.isInteger(quantity)||quantity<1||quantity>100000||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now()||!supplier||supplier.length>120||reference.length>100){setError('Enter a valid medicine, batch, future expiry, supplier and whole-unit quantity.');return;}
    lock.current=true;setBusy(true);setError('');
    try {
      if(auth.currentUser?.uid!==profile.uid)throw Error('Sign in again.');
      const stockRef=doc(db,'inventory',batch),receiptRef=doc(collection(db,'inventoryReceipts'));
      await runTransaction(db,async tx=>{
        const snapshot=await tx.get(stockRef);
        if(snapshot.exists()!==existing)throw Error(existing?'Batch no longer exists.':'This batch already exists. Use Receive stock on that row.');
        const prior=snapshot.exists()?snapshot.data():null;
        if(prior&&(prior.name!==name||prior.expiresAt!==expiresAt||prior.batch!==batch))throw Error('Batch details changed. Reopen the stock form.');
        const next=(prior?.quantity||0)+quantity;
        if(next>1000000)throw Error('Total quantity exceeds the allowed limit.');
        tx.set(receiptRef,{batch,name,quantity,expiresAt,supplier,reference,receivedBy:profile.uid,receivedAt:serverTimestamp()});
        if(prior)tx.update(stockRef,{quantity:next,lastReceipt:receiptRef.id});
        else tx.set(stockRef,{batch,name,quantity,expiresAt,lastReceipt:receiptRef.id});
      });
      setDraft(null);setMessage(quantity+' units received for '+name+' ('+batch+').');
    } catch(err){setError(err?.code==='permission-denied'?'Stock receipt not authorized. Check your pharmacy access and cloud configuration.':err?.message||'Unable to receive stock.');}
    finally{lock.current=false;setBusy(false);}
  }
  const change=(key,value)=>setDraft(d=>({...d,[key]:value}));
  return <Panel title="Inventory" sub="Manage medicine batches, stock levels and incoming deliveries.">
    <dl className="nc-metrics" aria-label="Inventory summary">
      <div><dt>Medicine batches</dt><dd>{inventory.length}</dd></div>
      <div><dt>Available batches</dt><dd>{inventory.filter(s=>s.quantity>0&&s.expiresAt>Date.now()).length}</dd></div>
      <div><dt>Out of stock / expired</dt><dd>{inventory.filter(s=>s.quantity<=0||s.expiresAt<=Date.now()).length}</dd></div>
    </dl>
    <div className="inventory-toolbar">
      <div className="rx-search inventory-search"><Search size={18}/><input aria-label="Search medicines or batches" type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search medicine or batch"/></div>
      <button type="button" onClick={()=>open()} disabled={busy}><Plus size={18}/> Add new inventory item</button>
    </div>
    {message&&<Notice>{message}</Notice>}
    {draft&&<form className="inventory-receive" onSubmit={save}>
      <h3><PackagePlus size={20}/> {existing?'Receive more stock':'Receive new batch'}</h3>
      <p>Check the delivered medicine, batch number, quantity and expiry before saving.</p>
      <div className="inventory-fields">
        <label>Medicine, strength and form<input required maxLength={120} disabled={existing||busy} value={draft.name} onChange={e=>change('name',e.target.value)} placeholder="Medicine name, strength, form"/></label>
        <label>Batch number<input required maxLength={64} disabled={existing||busy} value={draft.batch} onChange={e=>change('batch',e.target.value)}/></label>
        <label>Quantity received (units)<input required type="number" min={1} max={100000} step={1} disabled={busy} value={draft.quantity} onChange={e=>change('quantity',e.target.value)}/></label>
        <label>Expiry date<input required type="date" disabled={existing||busy} value={draft.expiry} onChange={e=>change('expiry',e.target.value)}/></label>
        <label>Supplier<input required maxLength={120} disabled={busy} value={draft.supplier} onChange={e=>change('supplier',e.target.value)}/></label>
        <label>Delivery reference (optional)<input maxLength={100} disabled={busy} value={draft.reference} onChange={e=>change('reference',e.target.value)}/></label>
      </div>
      <div className="inventory-form-actions"><button disabled={busy}>{busy?'Saving stock…':'Confirm receipt'}</button><button type="button" className="outline" disabled={busy} onClick={()=>{setDraft(null);setError('')}}>Cancel</button></div>
      {error&&<p role="alert" className="notice">{error}</p>}
    </form>}
    <Table headers={['Medicine','Batch','Quantity','Expiry (UTC)','Status','Action']} empty="No matching inventory items." rows={filtered.map(s=>[s.name,s.batch,s.quantity,expiryLabel(s.expiresAt),<Tag tone={s.expiresAt<=Date.now()||s.quantity===0?'amber':'blue'}>{s.expiresAt<=Date.now()?'Expired':s.quantity===0?'Out of stock':'Available'}</Tag>,<button type="button" className="outline" disabled={busy||s.expiresAt<=Date.now()} onClick={()=>open(s)}>Receive stock</button>])}/>
  </Panel>;
}
