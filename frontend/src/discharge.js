import {doc, runTransaction, serverTimestamp} from 'firebase/firestore';
import {db} from './firebase-local.js';

export const dischargeRef = (patient,stayId) => doc(db,'dischargeWorkflow',patient,'stays',stayId);
export const summaryRef = (patient,stayId) => doc(db,'clinical',patient,'admissions',stayId,'discharge','summary');
export const checklist = [
  ['care','Outstanding nursing care reviewed and resolved'],
  ['medicines','Outstanding medicines and prescriptions reviewed with the care team'],
  ['handover','Departure arrangements and clinician instructions reviewed'],
];

export function authorizeDischarge({patient,stayId}, profile, summary, followUp, medications) {
  return runTransaction(db, async tx => {
    const ref=dischargeRef(patient,stayId);
    if ((await tx.get(ref)).exists()) throw Error('Discharge has already been authorized.');
    const authorization={patient,stayId,authorizedBy:profile.uid,authorizedAt:serverTimestamp()};
    tx.set(ref,{...authorization,status:'authorized'});
    tx.set(summaryRef(patient,stayId),{...authorization,doctor:profile.name,summary:summary.trim(),followUp:followUp.trim(),medications});
  });
}

export function confirmNursingReadiness({patient,stayId}, uid, checks) {
  return runTransaction(db, async tx => {
    const ref=dischargeRef(patient,stayId);
    const d=(await tx.get(ref)).data();
    if (d?.patient!==patient || !['authorized','ready'].includes(d.status) ||
        d.readyBy===uid || checklist.some(([key])=>checks[key]!==true)) throw Error('Review all remaining tasks and check the current status.');
    tx.update(ref,{status:'ready',readyBy:uid,readyAt:serverTimestamp(),checks});
  });
}

export function finalizeDischarge(request, uid) {
  return runTransaction(db, async tx => {
    const {patient,id}=request;
    const placement=doc(db,'placements',patient);
    const current=(await tx.get(placement)).data();
    const flow=dischargeRef(patient,id);
    const d=(await tx.get(flow)).data();
    if (current?.id!==id || current.status!=='occupied' || current.bed!==request.bed ||
        d?.status!=='ready' || d.patient!==patient || d.readyBy!==current.nurseUid)
      throw Error('Discharge is no longer ready. Check the current stay and nursing assignment.');
    const bedRef=doc(db,'wardBeds',current.bed);
    const bed=(await tx.get(bedRef)).data();
    if (bed?.patient!==patient || bed.status!=='occupied') throw Error('Bed occupancy has changed.');
    const dischargedAt=serverTimestamp();
    tx.update(flow,{status:'discharged',dischargedAt,dischargedBy:uid});
    tx.update(placement,{status:'released'});
    tx.update(doc(db,'stays',id),{released:true,dischargedAt,dischargedBy:uid});
    tx.update(bedRef,{status:'cleaning',patient:''});
    for (const role of ['nurse','doctor']) {
      if (current[role+'Uid']) tx.update(doc(db,role+'Assignments',patient),{status:'released'});
    }
    tx.set(doc(db,'patientAdmissions',patient),{status:'released'});
    tx.set(doc(db,'patientDischarges',patient,'stays',id),{dischargedAt});
    tx.set(doc(db,'pharmacyClosures',patient,'stays',id),{closed:true});
  });
}
