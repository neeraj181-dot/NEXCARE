import {draftKey,useDraftForm} from '../../formDrafts.js';
import React,{useEffect,useState} from 'react';
import {collection,doc,onSnapshot,orderBy,query,runTransaction,serverTimestamp,where} from 'firebase/firestore';
import {db} from '../../firebase-local.js';
import {Field,Notice,Table} from '../../components.jsx';

function watch(ref,read,set,fail) {
  return onSnapshot(ref,{includeMetadataChanges:true},snapshot=>{
    if(!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) set(read(snapshot));
  },()=>fail(true));
}

function Administration({root,order,profile}) {
  const [history,setHistory]=useState();
  const [unavailable,fail]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,report]=useState('');
  const draft=useDraftForm(draftKey(profile.uid,'administration',...root,order.id),['units']);
  const total=doc(db,...root,'medicationAdministration',order.id);

  useEffect(()=>watch(query(collection(total,'entries'),orderBy('recordedAt','desc')),
    snapshot=>snapshot.docs.map(row=>row.data()),setHistory,fail),[total.path]);

  if(unavailable) return <Notice>Administration history unavailable.</Notice>;
  if(!history) return <p role="status">Checking administration history…</p>;
  const remaining=order.quantity-history.reduce((count,row)=>count+row.units,0);

  async function save(event) {
    event.preventDefault();
    if(busy) return;
    const form=event.currentTarget;
    const data=new FormData(form);
    const units=Number(data.get('units'));
    if(!Number.isInteger(units) || units<1 || !data.has('given')) return;
    setBusy(true);report('');
    const entry=doc(collection(total,'entries'));
    try {
      await runTransaction(db,async tx=>{
        const current=(await tx.get(doc(db,...root,'prescriptions',order.id))).data();
        const before=(await tx.get(total)).data()?.units ?? 0;
        if(current?.status!=='Dispensed' || before+units>current.quantity)
          throw Error('The order or remaining quantity changed.');
        tx.set(entry,{units,recordedBy:profile.uid,recordedAt:serverTimestamp()});
        tx.set(total,{units:before+units,lastEntry:entry.id});
      });
      draft.clear();form.reset();
      report('Medication administration recorded.');
    } catch {
      report('Administration could not be recorded. Check the active assignment and remaining units.');
    } finally {setBusy(false);}
  }

  return <section>
    <h4>{order.medicine}</h4>
    <p className="empty">{order.quantity} dispensed · {remaining} unrecorded units</p>
    <p>{order.instructions}</p>
    {remaining>0 && <form {...draft.props} onSubmit={save}>
      <Field label="Units actually given"><input type="number" name="units" min={1} max={remaining} step={1} required/></Field>
      <label><span><input type="checkbox" name="given" required style={{width:'auto'}}/> Confirm these units were administered.</span></label>
      <button disabled={busy}>Record administration</button>
    </form>}
    {message && <Notice>{message}</Notice>}
    <Table headers={['Recorded time','Units given']} empty="No administrations recorded for this order."
      rows={history.map(row=>[row.recordedAt.toDate().toLocaleString(),row.units])}/>
  </section>;
}

export default function MedicationAdministration({admission,profile}) {
  const [orders,setOrders]=useState();
  const [error,fail]=useState(false);
  const root=['clinical',admission.patient,'admissions',admission.stayId];
  useEffect(()=>watch(query(collection(db,...root,'prescriptions'),where('status','==','Dispensed')),
    snapshot=>snapshot.docs.map(row=>({...row.data(),id:row.id})),setOrders,fail),[admission.patient,admission.stayId]);
  return <>
    <h3>Medication administration</h3>
    {error ? <Notice>Dispensed orders unavailable.</Notice> : !orders ? <p role="status">Checking dispensed orders…</p>
      : !orders.length ? <p className="empty">No dispensed prescriptions for this admission.</p>
      : orders.map(order=><Administration key={order.id} root={root} order={order} profile={profile}/>)}
  </>;
}
