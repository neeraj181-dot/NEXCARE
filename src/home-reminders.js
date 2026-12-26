import {useEffect,useState} from 'react';
import {collection,doc,onSnapshot,addDoc,deleteDoc,serverTimestamp,Timestamp} from 'firebase/firestore';
import {db} from './firebase-local.js';
import {summaryRef} from './discharge.js';
const day=86400000;
export const timeValue=t=>typeof t?.toMillis==='function'?t.toMillis():0;
export const reminderRows=(patient,stay)=>collection(db,'patientReminders',patient,'stays',stay,'items');
export function useHomeReminders(profile,enabled){
 const patient=enabled?profile?.patient:null;
 const [history,setHistory]=useState(null),[record,setRecord]=useState(null),[items,setItems]=useState(null),[error,fail]=useState(false);
 useEffect(()=>{setHistory(null);fail(false);if(!patient)return;
 return onSnapshot(collection(db,'patientDischarges',patient,'stays'),{includeMetadataChanges:true},s=>{
 if(!s.metadata.fromCache&&!s.metadata.hasPendingWrites){const latest=s.docs.map(d=>({...d.data(),id:d.id})).sort((a,b)=>timeValue(b.dischargedAt)-timeValue(a.dischargedAt))[0]||null;setHistory({patient,latest});}
 },()=>fail(true));},[patient]);
 const stay=history?.patient===patient?history.latest:null;
 useEffect(()=>{setRecord(null);setItems(null);if(!patient||!stay)return;
 let active=true;
 const a=onSnapshot(summaryRef(patient,stay.id),{includeMetadataChanges:true},s=>{if(active&&!s.metadata.fromCache&&!s.metadata.hasPendingWrites)setRecord({id:stay.id,data:s.data()||null});},()=>active&&fail(true));
 const b=onSnapshot(reminderRows(patient,stay.id),{includeMetadataChanges:true},s=>{if(active&&!s.metadata.fromCache&&!s.metadata.hasPendingWrites)setItems({id:stay.id,data:s.docs.map(d=>({...d.data(),id:d.id}))});},()=>active&&fail(true));
 return()=>{active=false;a();b();};},[patient,stay?.id]);
 const meds=record?.id===stay?.id?record?.data?.medications:undefined;
 const rows=items&&stay&&items.id===stay.id?items.data:[];
 return {stay,meds,rows,error,ready:!!(patient&&history?.patient===patient&&(!stay||(record?.id===stay.id&&items?.id===stay.id))),record:record?.id===stay?.id?record?.data:null};
}
export async function addHomeReminder(patient,stay,medicineIndex,start,end,repeat){
 if(!Number.isInteger(medicineIndex)||!Number.isFinite(start)||!Number.isFinite(end)||start<=Date.now()||end<start||end-start>365*day)throw Error('Choose a future reminder and valid end date.');
 await addDoc(reminderRows(patient,stay),{medicineIndex,startAt:Timestamp.fromMillis(start),endAt:Timestamp.fromMillis(end),repeat,createdAt:serverTimestamp()});
}
export const removeHomeReminder=(patient,stay,id)=>deleteDoc(doc(reminderRows(patient,stay),id));
export function nextOccurrence(row,now){
 const start=timeValue(row.startAt),end=timeValue(row.endAt);
 if(!start||end<start)return null;
 const next=row.repeat==='daily'&&now>start?start+Math.ceil((now-start)/day)*day:start;
 return next>=now&&next<=end?next:null;
}
export function recentOccurrence(row,now){
 const start=timeValue(row.startAt),end=timeValue(row.endAt);
 if(!start||now<start)return null;
 const last=row.repeat==='daily'?start+Math.floor((now-start)/day)*day:start;
 return last<=end&&now-last<15*60000?last:null;
}

