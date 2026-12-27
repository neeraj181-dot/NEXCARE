import assert from 'node:assert/strict';
import {eligibleBeds} from '../../frontend/src/bed-matching.js';

const ward = {status:'verified',ward:'Ward A',room:''};
const bed = (id, room, options={}) => ({id,room,ward:'Ward A',status:'ready',patient:'',...options});
const fixtures = [
  bed('A-12','12'), bed('A-2B','2'), bed('A-2A','2'),
  bed('ICU-1','1',{ward:'ICU'}),
  ...['occupied','reserved','cleaning','maintenance','unknown'].map(status=>bed(status,'1',{status})),
  bed('stale','1',{patient:'P-1001'}), bed('undocumented',''), bed('missing','1',{patient:undefined}),
];
const ids = (request,beds=fixtures) => eligibleBeds(beds,request).map(b => b.id);
assert.deepEqual(ids(ward), ['A-2A','A-2B','A-12']);
assert.deepEqual(ids(ward,[...fixtures].reverse()), ids(ward));
assert.deepEqual(ids({...ward,room:'12'}), ['A-12']);
assert.deepEqual(ids({...ward,room:'1'}), []);
assert.deepEqual(ids({...ward,status:'waiting'}), []);
assert.deepEqual(ids({...ward,ward:'ICU'}), ['ICU-1']);
console.log('PASS deterministic room and bed order, exact room, no cross-ward or unverified choices, and unavailable bed exclusions.');
