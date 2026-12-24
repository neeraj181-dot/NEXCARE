import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase-local.js';

const requestRef = patient => doc(db, 'placements', patient);
const bedRef = bed => doc(db, 'wardBeds', bed);
const stayRef = id => doc(db, 'stays', id);

function check(condition) {
  if (!condition) throw Error('The request or bed has changed. Check the latest status and try again.');
}

export function sendRequest({ id, patient, type, time, reference }) {
  return runTransaction(db, async tx => {
    const ref = requestRef(patient);
    const current = await tx.get(ref);
    check(!current.exists() || current.data().status === 'released');
    tx.set(stayRef(id), { id, patient, type, time, reference, authorized: true, createdAt: serverTimestamp() });
    tx.set(ref, { id, patient, type, time, status: 'waiting', ward: '', room: '', bed: '' });
  });
}

export function suitable(bed, request) {
  return bed.status === 'ready' && !bed.patient && bed.ward === request.ward &&
    (!request.room || bed.room === request.room);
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

// Both documents are re-read on every transaction retry.
export function changePlacement(request, next, bedId = request.bed) {
  return runTransaction(db, async tx => {
    const ref = requestRef(request.patient);
    const target = bedRef(bedId);
    const current = (await tx.get(ref)).data();
    const bed = (await tx.get(target)).data();
    check(current?.id === request.id && bed && current.status === request.status);
    if (next === 'reserved') {
      check(current.status === 'verified' && suitable(bed, current));
      tx.update(ref, { status: next, bed: bedId });
      tx.update(target, { status: next, patient: request.patient });
      return;
    }
    check(bed.patient === current.patient && current.bed === bedId && bed.status === current.status);
    const stay = stayRef(current.id);
    if (next === 'occupied') {
      check(current.status === 'reserved');
      tx.update(stay, { bed: bedId, ward: bed.ward, assignedRoom: bed.room, confirmedAt: serverTimestamp() });
      tx.update(target, { status: next });
    } else {
      check(next === 'released' && current.status === 'occupied');
      tx.update(stay, { released: true });
      tx.update(target, { status: 'cleaning', patient: '' });
    }
    tx.update(ref, { status: next });
  });
}

export function markReady(bed) {
  return runTransaction(db, async tx => {
    const ref = bedRef(bed.id);
    check((await tx.get(ref)).data()?.status === 'cleaning');
    tx.update(ref, { status: 'ready' });
  });
}

export function recordHandover(order, handover) {
  return runTransaction(db, async tx => {
    const ref = stayRef(order.id);
    const current = (await tx.get(ref)).data();
    check(current?.bed && !current.released && !current.handover);
    tx.update(ref, { handover });
  });
}
