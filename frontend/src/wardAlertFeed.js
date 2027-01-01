import {collection,limit,onSnapshot,orderBy,query} from 'firebase/firestore';
import {db} from './firebase-local.js';

export const MONITORED_WARDS=['Ward A','Ward B','ICU'];

// Subscribe independently. One unavailable ward must not block healthy wards.
export function watchWardAlerts(onWard) {
  let active=true;
  const stops=MONITORED_WARDS.map(ward=>{
    let confirmed=false;
    const ref=query(collection(db,'wardMonitoring',ward,'alerts'),orderBy('detectedAt','desc'),limit(50));
    return onSnapshot(ref,{includeMetadataChanges:true},snap=>{
      if(!active||snap.metadata.hasPendingWrites)return;
      if(snap.metadata.fromCache){
        onWard(ward,{status:confirmed?'unavailable':'checking',rows:[]});
        return;
      }
      confirmed=true;
      onWard(ward,{status:'ready',rows:snap.docs.map(row=>({...row.data(),id:row.id,ward}))});
    },()=>{if(active)onWard(ward,{status:'unavailable',rows:[]});});
  });
  return ()=>{active=false;stops.forEach(stop=>stop());};
}
