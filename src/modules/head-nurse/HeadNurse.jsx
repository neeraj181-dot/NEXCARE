import React, {useState} from 'react';
import Allocation from './Allocation.jsx';
import {Panel, Table, Notice} from '../../components.jsx';
import {Safety} from '../shared.jsx';
import {assignStaff} from '../../placement.js';

function Assignment({request, staffId, roster, role}) {
  const doctor = role === 'doctor';
  const current = request[role+'Uid'];
  const [uid, select] = useState(current || '');
  const [busy, setBusy] = useState(false);
  const [message, report] = useState('');
  const options = roster.filter(n => doctor || n.ward === request.ward).sort((a,b) => a.name.localeCompare(b.name));
  async function save(event) {
    event.preventDefault();
    const confirmed = new FormData(event.currentTarget).has('confirmed');
    setBusy(true); report('');
    try {
      await assignStaff(request, role, uid, staffId, confirmed);
    } catch (error) {
      report(error.message || 'Unable to assign '+role+'.');
    } finally { setBusy(false); }
  }
  return <form onSubmit={save}>
    <strong>{request[role] || 'Not assigned'}</strong>
    <select aria-label={(doctor?'Treating doctor for ':'Receiving nurse for ') + request.patient} value={uid} required
      onChange={event => select(event.target.value)} disabled={busy || !options.length}>
      <option value="">{doctor?'Select treating doctor':'Select ward nurse'}</option>
      {options.map(n => <option key={n.uid} value={n.uid}>{n.name}</option>)}
    </select>
    {doctor && uid && uid !== current && <label key={uid}><span>
      <input type="checkbox" name="confirmed" required style={{width:'auto'}}/> I verified the medical team’s instruction.
    </span></label>}
    <button disabled={busy || !uid || uid === current}>{(current?'Change ':'Assign ')+role}</button>
    {message && <Notice>{message}</Notice>}
  </form>;
}
function WardStaffing({placement, staffId}) {
  const occupied = placement.requests.filter(q => q.status === 'occupied');
  return <Panel title="Ward staffing" sub="Assign a ward nurse after admission. Record the treating doctor only as instructed by the medical team.">
    <Table headers={['Patient name','Hospital ID','Ward','Bed','Receiving nurse','Treating doctor']} empty="No confirmed admissions awaiting staffing."
      rows={occupied.map(q => [q.patientName || 'Name not recorded', q.patient, q.ward, q.bed,
        <Assignment key={q.id + ':' + (q.nurseUid || '')} role="nurse" request={q} staffId={staffId} roster={placement.roster} />,
        <Assignment key={q.id + ':' + (q.doctorUid || '')} role="doctor" request={q} staffId={staffId} roster={placement.doctors} />])} />
  </Panel>;
}
export function HeadNurse({s,update,placement,staffId}) {
  return <><Allocation placement={placement} staffId={staffId}/><Safety s={s} update={update}/>
    <WardStaffing placement={placement} staffId={staffId} /></>;
}
