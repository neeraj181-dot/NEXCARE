import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db, receptionRef, cloudRegisteredPatients } from './firebase-local.js';
import { suitable } from './bed-matching.js';

const requestRef = patient => doc(db, 'placements', patient);
const bedRef = bed => doc(db, 'wardBeds', bed);
const stayRef = id => doc(db, 'stays', id);
const patientView = patient => doc(db,'patientAdmissions',patient);

function check(condition) {
  if (!condition) throw Error('The request or bed has changed. Check the latest status and try again.');
}

export function sendRequest({ id, patient, type, time, reference }) {
  return runTransaction(db, async tx => {
    const ref = requestRef(patient);
    const current = await tx.get(ref);
    const registered = cloudRegisteredPatients ? (await tx.get(doc(db, 'patientRegistrations', patient))).data() : null;
    const patientRecord = registered ?? (await tx.get(receptionRef)).data()?.patients.find(p => p.id === patient);
    check(patientRecord && typeof patientRecord.name === 'string' && patientRecord.name.trim().length > 0);
    check(!current.exists() || ['released','cancelled'].includes(current.data().status));
    tx.set(stayRef(id), { id, patient, type, time, reference, authorized: true, createdAt: serverTimestamp() });
    tx.set(ref, { id, patient, patientName: patientRecord.name.trim(), type, time, status: 'waiting', ward: '', room: '', bed: '' });
  });
}

export function verifyPlacement(request, ward, room) {
  return runTransaction(db, async tx => {
    const ref = requestRef(request.patient);
    const current = (await tx.get(ref)).data();
    check(current?.id === request.id && current.status === 'waiting' && ward &&
      (!current.ward || current.ward === ward) && (!current.room || current.room === room));
    tx.update(ref, { ward, room, status: 'verified' });
  });
}

export function cancelRequest(request, reason, staffId) {
  return runTransaction(db, async tx => {
    const ref = requestRef(request.patient);
    const current = (await tx.get(ref)).data();
    check(current?.id === request.id && ['waiting','verified'].includes(current.status) && !current.bed && reason.trim());
    const audit = {cancelledBy:staffId,cancelledAt:serverTimestamp(),cancellationReason:reason.trim()};
    tx.update(stayRef(current.id), {cancelled:true,...audit});
    tx.update(ref, {status:'cancelled',...audit});
  });
}

export function revisePlacement(request, ward, room, reason, staffId) {
  return runTransaction(db, async tx => {
    const ref = requestRef(request.patient);
    const current = (await tx.get(ref)).data();
    check(current?.id === request.id && current.status === 'verified' && !current.bed &&
      current.ward === request.ward && current.room === request.room &&
      ward && (ward !== current.ward || room !== current.room) && reason.trim());
    tx.update(ref, { ward, room, previousWard: current.ward, previousRoom: current.room,
      placementRevisionReason: reason.trim(), placementRevisedBy: staffId, placementRevisedAt: serverTimestamp() });
  });
}

// Head Nurse completes admission atomically. The bed and placement are re-read before writing.
export function allocateAndAdmit(request, bedId = request.bed) {
  return runTransaction(db, async tx => {
    const ref = requestRef(request.patient);
    const target = bedRef(bedId);
    const current = (await tx.get(ref)).data();
    const bed = (await tx.get(target)).data();
    check(current?.id === request.id && bed?.id === bedId && current.status === request.status &&
      current.ward === request.ward && current.room === request.room &&
      (current.placementRevisedAt
        ? !!request.placementRevisedAt && current.placementRevisedAt.isEqual(request.placementRevisedAt)
        : !request.placementRevisedAt));
    const ready = current.status === 'verified' && suitable(bed,current);
    const legacyReservation = current.status === 'reserved' && current.bed === bedId &&
      bed.status === 'reserved' && bed.patient === current.patient &&
      bed.ward === current.ward && (!current.room || bed.room === current.room);
    check(ready || legacyReservation);
    tx.update(stayRef(current.id), {bed:bedId, ward:bed.ward, assignedRoom:bed.room, confirmedAt:serverTimestamp()});
    tx.update(target, {status:'occupied',patient:current.patient});
    tx.update(ref, {status:'occupied',bed:bedId});
    tx.set(patientView(current.patient),{stayId:current.id,ward:bed.ward,bed:bedId,doctor:'',status:'occupied'});
  });
}

export function markReady(bed) {
  return runTransaction(db, async tx => {
    const ref = bedRef(bed.id);
    check((await tx.get(ref)).data()?.status === 'cleaning');
    tx.update(ref, { status: 'ready' });
  });
}

export function assignStaff(request, role, uid, staffId, confirmed = false) {
  if (role !== 'nurse' && role !== 'doctor') throw Error('Select a staffing role.');
  if (role === 'doctor' && !confirmed) throw Error('Confirm the medical team’s instruction first.');
  const uidKey = role+'Uid';
  return runTransaction(db, async tx => {
    const ref = requestRef(request.patient);
    const current = (await tx.get(ref)).data();
    check(current?.id === request.id && current.status === 'occupied' && current.bed &&
      (current[uidKey] || '') === (request[uidKey] || ''));
    if (!uid || uid === current[uidKey]) throw Error('Choose a different '+role+' to save an assignment.');
    const profile = (await tx.get(doc(db, role+'Roster', uid))).data();
    if (profile?.uid !== uid || (role === 'nurse' && profile.ward !== current.ward)) {
      throw Error(role === 'nurse' ? 'Choose a nurse from the admitted ward.' : 'Choose a doctor from the roster.');
    }
    const bed = (await tx.get(bedRef(current.bed))).data();
    check(bed?.status === 'occupied' && bed.patient === current.patient && bed.ward === current.ward);
    tx.update(ref, { [role]: profile.name, [uidKey]:uid, [role+'AssignedBy']:staffId,
      [role+'AssignedAt']:serverTimestamp(), ...(role === 'doctor' ? {instructionConfirmed:true} : {}) });
    if(role==='doctor') tx.set(patientView(current.patient),{stayId:current.id,ward:current.ward,
      bed:current.bed,doctor:profile.name,status:'occupied'});
    tx.set(doc(db,role+'Assignments',current.patient), {
      patient: current.patient, patientName: current.patientName ?? current.patient, ward: current.ward,
      bed: current.bed, [uidKey]:uid, stayId: current.id, status: 'occupied'
    });
    return profile.name;
  });
}
