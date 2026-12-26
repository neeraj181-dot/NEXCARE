import React, {useContext, useState} from 'react';
import Allocation from './Allocation.jsx';
import {Panel, Table, Notice, SectionContext} from '../../components.jsx';
import {Safety} from '../shared.jsx';
import {OverviewCard, OverviewLink} from '../OverviewCard.jsx';
import {assignStaff} from '../../placement.js';
import {DischargePage} from '../Discharge.jsx';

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
function Overview({placement, alerts}) {
  const {requests, beds} = placement;
  const pending = requests.filter(q => ['waiting','verified','reserved'].includes(q.status));
  const active = requests.filter(q => q.status === 'occupied');
  return <>
    <OverviewCard title="Bed placement"
      metrics={[
        ['Pending requests', pending.length],
        ['Awaiting verification', pending.filter(q => q.status === 'waiting').length],
        ['Reserved', pending.filter(q => q.status === 'reserved').length],
        ['Ready beds', beds.filter(b => b.status === 'ready').length],
      ]} message={!pending.length && 'No pending placement requests.'}>
      <OverviewLink role="head-nurse" page="bed-allocation" primary>Open bed allocation</OverviewLink>
    </OverviewCard>
    <div className="two">
      <OverviewCard title="Staffing needs" metrics={[
        ['Active admissions', active.length],
        ['Need a receiving nurse', active.filter(q => !q.nurseUid).length],
        ['Need a treating doctor', active.filter(q => !q.doctorUid).length],
      ]} message={!active.length && 'No confirmed admissions in the staffing queue.'}>
        <OverviewLink role="head-nurse" page="ward-staffing">View ward staffing</OverviewLink>
      </OverviewCard>
      <OverviewCard title="Ward safety" sub="Monitoring disconnected"
        metrics={[["Unacknowledged sample alerts", alerts.filter(a => !a.ack).length]]}>
        <OverviewLink role="head-nurse" page="safety-alerts">View sample safety alerts</OverviewLink>
      </OverviewCard>
    </div>
  </>;
}

export function HeadNurse({s,update,placement,staffId}) {
  const section = useContext(SectionContext);
  const overview = section === 'overview';
  return <>
    {overview && <Overview placement={placement} alerts={s.alerts} />}
    {/* Keep the bed review selection when returning from the overview. */}
    <SectionContext.Provider value={overview ? null : section}>
      <Allocation placement={placement} staffId={staffId}/><Safety s={s} update={update}/>
      <WardStaffing placement={placement} staffId={staffId} />
      {section === 'discharge' && <DischargePage role="head-nurse" profile={{uid:staffId}}
        assigned={placement.requests.filter(q=>q.status==='occupied').map(q=>({...q,stayId:q.id,request:q}))}/>}
    </SectionContext.Provider>
  </>;
}
