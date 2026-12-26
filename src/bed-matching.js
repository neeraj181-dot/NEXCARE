const roomOrder = new Intl.Collator('en', {numeric:true});

export function isReadyBed(bed) {
  return typeof bed?.id === 'string' && bed.id.trim() !== '' &&
    typeof bed.ward === 'string' && bed.ward.trim() !== '' &&
    typeof bed.room === 'string' && bed.room.trim() !== '' &&
    bed.status === 'ready' && bed.patient === '';
}

export function suitable(bed, request) {
  return request?.status === 'verified' && typeof request.room === 'string' &&
    isReadyBed(bed) && bed.ward === request.ward &&
    (!request.room || bed.room === request.room);
}

export function eligibleBeds(beds, request) {
  return beds.filter(bed => suitable(bed,request)).sort((a,b) =>
    roomOrder.compare(a.room,b.room) || roomOrder.compare(a.id,b.id) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
