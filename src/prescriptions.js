import {doc, runTransaction, serverTimestamp} from 'firebase/firestore';
import {db} from './firebase-local.js';
import {demoMedicines} from './demoMedicines.js';

const chart = ({patient,stayId,id}) => doc(db,'clinical',patient,'admissions',stayId,'prescriptions',id);
const order = id => doc(db,'pharmacyOrders',id);

export function issuePrescription(rx, quantity, profile, scheduledTimes=[], patientName) {
  return runTransaction(db, async tx=>{
    const ref = chart(rx);
    const draft = (await tx.get(ref)).data();
    const item = demoMedicines.find(m=>m.name===draft?.medicine);
    if (!item || draft.status!=='Draft' || draft.authorUid!==profile.uid ||
        !Number.isInteger(quantity) || quantity<1 || quantity>100) throw Error('Invalid draft');
    const issue = {status:'Issued',quantity,batch:item.batch,issuedAt:serverTimestamp()};
    tx.update(ref,{...issue,scheduledTimes});
    tx.set(order(rx.id),{...issue,id:rx.id,patient:draft.patient,stayId:draft.stayId,
      medicine:draft.medicine,instructions:draft.instructions,issuedBy:profile.uid,issuer:profile.name,...(patientName?{patientName}:{})});
  });
}

export function dispensePrescription(rx, profile) {
  return runTransaction(db, async tx=>{
    const ref = order(rx.id);
    const current = (await tx.get(ref)).data();
    if (current?.status!=='Issued' || current.batch!==rx.batch || current.quantity!==rx.quantity)
      throw Error('Order changed');
    const stockRef = doc(db,'inventory',current.batch);
    const stock = (await tx.get(stockRef)).data();
    if (stock?.name!==current.medicine || !Number.isInteger(current.quantity) || current.quantity<1 ||
        stock.quantity<current.quantity || stock.expiresAt<=Date.now()) throw Error('Stock unavailable');
    const audit = {status:'Dispensed',dispensedAt:serverTimestamp(),dispensedBy:profile.uid,pharmacist:profile.name};
    tx.update(stockRef,{quantity:stock.quantity-current.quantity,lastOrder:current.id});
    tx.update(ref,audit);
    // The pharmacist can apply only the matching audit fields without reading the chart.
    tx.update(chart(current),audit);
  });
}
