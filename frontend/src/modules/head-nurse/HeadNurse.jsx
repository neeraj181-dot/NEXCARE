import {draftKey,useDraftState} from '../../formDrafts.js';
import React, {useContext, useEffect, useState} from 'react';
import {collection, doc, getDocFromServer, limit, onSnapshot, orderBy, query} from 'firebase/firestore';
import Allocation from './Allocation.jsx';
import {Panel, Table, Tag, Notice, SectionContext} from '../../components.jsx';
import {cloudMode, db} from '../../firebase-local.js';
import {OverviewCard, OverviewLink} from '../OverviewCard.jsx';
import {assignStaff} from '../../placement.js';
import {DischargePage} from '../Discharge.jsx';

const WARDS = ['Ward A', 'Ward B', 'ICU'];
const sourceLabels = {recorded:'Recorded test', live:'Live camera test', synthetic:'Synthetic test'};

function useHeadNurseSafety() {
  const [wards, setWards] = useState({});
  const [denied, setDenied] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (cloudMode) return;
    let active = true;
    const stops = [];
    let timer;
    getDocFromServer(doc(db, 'wardMonitoring', WARDS[0])).then(() => {
      if (!active) return;
      for (const ward of WARDS) {
        stops.push(onSnapshot(doc(db, 'wardMonitoring', ward), {includeMetadataChanges:true}, snap => {
          if (!active || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
          setWards(old => ({...old, [ward]: {...old[ward], lease: snap.data() ?? null, leaseDenied: false}}));
        }, err => {
          if (active) setWards(old => ({...old, [ward]: {...old[ward], leaseDenied: err?.code === 'permission-denied', leaseError: true}}));
        }));
        stops.push(onSnapshot(query(collection(db, 'wardMonitoring', ward, 'alerts'), orderBy('detectedAt', 'desc'), limit(50)), {includeMetadataChanges:true}, snap => {
          if (!active || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
          const rows = snap.docs.map(row => ({...row.data(), id: row.id, ward}));
          setWards(old => ({...old, [ward]: {...old[ward], alerts: rows, feedDenied: false, feedError: false}}));
        }, err => {
          if (active) setWards(old => ({...old, [ward]: {...old[ward], feedDenied: err?.code === 'permission-denied', feedError: true}}));
        }));
      }
      timer = setInterval(() => setNow(Date.now()), 1000);
    }, err => {
      if (!active) return;
      if (err?.code === 'permission-denied') setDenied(true);
      else setWards({[WARDS[0]]: {feedError: true}});
    });
    return () => { active = false; stops.forEach(stop => stop()); if (timer) clearInterval(timer); };
  }, []);

  const items = WARDS.flatMap(ward => wards[ward]?.alerts || [])
    .sort((a, b) => (b.detectedAt?.toMillis?.() || 0) - (a.detectedAt?.toMillis?.() || 0));
  const pending = items.filter(a => !a.acknowledgedAt).length;
  const activeWards = WARDS.filter(ward => wards[ward]?.lease?.expiresAt?.toMillis?.() > now);
  const allDenied = denied || WARDS.every(ward => wards[ward]?.feedDenied);
  const loaded = cloudMode || allDenied || WARDS.some(ward => wards[ward]?.alerts !== undefined || wards[ward]?.feedError);
  return {wards, items, pending, activeWards, denied: allDenied, loaded, now};
}

function HeadNurseSafety({safety}) {
  const {wards, items, activeWards, denied, loaded, now} = safety;
  const statusLabel = cloudMode
    ? 'Monitoring disconnected in cloud pilot'
    : activeWards.length
      ? 'Active demo monitoring: ' + activeWards.join(', ')
      : 'Monitoring disconnected';
  return <Panel id="safety-alerts" title="Ward safety alerts" sub="Local demonstration · Ward-scoped possible-fall alerts (Ward A, Ward B, ICU)">
    <div className="status-strip" role="status">
      <span>{statusLabel}</span>
      {!cloudMode && WARDS.map(ward => {
        const lease = wards[ward]?.lease;
        const active = lease?.expiresAt?.toMillis?.() > now;
        return <span key={ward}>{ward}: <b>{active ? (lease.mode === 'live' ? 'Live camera test' : 'Recorded replay') : 'Disconnected'}</b></span>;
      })}
    </div>
    <Notice>Fictional local demo only. Possible-fall alerts require human verification by ward nursing staff and do not represent clinical accuracy or live hospital readiness.</Notice>
    {cloudMode ? <p className="empty">Local detector bridge is not connected to the cloud pilot.</p>
      : denied ? <p className="empty">Ward alert overview requires updated Firestore rules on this emulator session; ward nurses remain connected to their assigned ward.</p>
      : !loaded ? <p className="empty">Checking ward alerts…</p>
      : !items.length ? <p className="empty">No possible-fall alerts recorded across Ward A, Ward B, or ICU.</p>
      : items.map(alert => <div className="status-strip" key={alert.ward + ':' + alert.id}>
        <span><b>Possible fall</b> · {sourceLabels[alert.source] ?? 'Unknown source'}</span>
        <span><b>{alert.ward}</b></span>
        <span><time dateTime={alert.detectedAt.toDate().toISOString()}>{alert.detectedAt.toDate().toLocaleString()}</time></span>
        <span><Tag tone={alert.acknowledgedAt ? 'blue' : 'amber'}>{alert.acknowledgedAt ? 'Acknowledged' : 'Needs ward nurse verification'}</Tag></span>
      </div>)}
  </Panel>;
}

function Assignment({request, staffId, roster, role}) {
  const doctor = role === 'doctor';
  const current = request[role+'Uid'] || '';
  const [selection, select] = useDraftState(draftKey(staffId,'staff-assign',request.id,role),null);
  const [verified,setVerified]=useState(false);
  const [busy, setBusy] = useState(false);
  const [message, report] = useState('');
  const options = roster.filter(n => doctor || n.ward === request.ward).sort((a,b) => a.name.localeCompare(b.name));
  const draft = selection?.base === current ? selection : null;
  const uid = draft?.uid ?? current;
  const changed = uid !== current && options.some(profile => profile.uid === uid);
  const confirmed = verified;
  async function save(event) {
    event.preventDefault();
    if (busy || !changed || (doctor && !confirmed)) return;
    setBusy(true); report('');
    try {
      const name = await assignStaff(request, role, uid, staffId, confirmed);
      select(null);setVerified(false);
      report('Assignment saved for '+name+'.');
    } catch (error) {
      report(error.code === 'permission-denied'
        ? 'Assignment was denied. Check your Head Nurse access and the latest placement.'
        : error.message || 'Unable to assign '+role+'.');
    } finally { setBusy(false); }
  }
  return <form onSubmit={save}>
    <strong>{request[role] || 'Not assigned'}</strong>
    <select aria-label={(doctor?'Treating doctor for ':'Receiving nurse for ') + request.patient}
      value={options.some(profile => profile.uid === uid) ? uid : ''} required
      onChange={event => {select({base:current,uid:event.target.value});setVerified(false);report('');}}
      disabled={busy || !options.length}>
      <option value="">{!options.length ? 'No eligible '+role+'s' : doctor?'Select treating doctor':'Select ward nurse'}</option>
      {options.map(n => <option key={n.uid} value={n.uid}>{n.name}</option>)}
    </select>
    {doctor && changed && <label><span>
      <input type="checkbox" name="confirmed" required checked={confirmed} disabled={busy}
        onChange={event=>setVerified(event.target.checked)} style={{width:'auto'}}/> I verified the medical team’s instruction.
    </span></label>}
    <button type="submit" disabled={busy || !changed || (doctor && !confirmed)}>
      {busy?'Saving…':(current?'Change ':'Assign ')+role}
    </button>
    {message && <Notice>{message}</Notice>}
  </form>;
}
function WardStaffing({placement, staffId}) {
  const occupied = placement.requests.filter(q => q.status === 'occupied');
  return <Panel title="Ward staffing" sub="Assign a ward nurse after admission. Record the treating doctor only as instructed by the medical team.">
    <Table headers={['Patient name','Hospital ID','Ward','Bed','Receiving nurse','Treating doctor']} empty="No confirmed admissions awaiting staffing."
      rows={occupied.map(q => [q.patientName || 'Name not recorded', q.patient, q.ward, q.bed,
        <Assignment key={q.id + ':nurse'} role="nurse" request={q} staffId={staffId} roster={placement.roster} />,
        <Assignment key={q.id + ':doctor'} role="doctor" request={q} staffId={staffId} roster={placement.doctors} />])} />
  </Panel>;
}
function Overview({placement, safety}) {
  const {requests, beds} = placement;
  const pending = requests.filter(q => ['waiting','verified','reserved'].includes(q.status));
  const active = requests.filter(q => q.status === 'occupied');
  const sub = cloudMode ? 'Monitoring disconnected'
    : safety.activeWards.length ? 'Active demo: ' + safety.activeWards.join(', ') : 'Monitoring disconnected';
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
      <OverviewCard title="Ward safety" sub={sub}
        metrics={[["Unacknowledged ward alerts", safety.pending]]}
        message={safety.denied ? 'Ward alerts available to assigned ward nurses.' : 'Fictional local demo · Human verification required.'}>
        <OverviewLink role="head-nurse" page="safety-alerts">View safety alerts</OverviewLink>
      </OverviewCard>
    </div>
  </>;
}

export function HeadNurse({placement, staffId}) {
  const section = useContext(SectionContext);
  const overview = section === 'overview';
  const safety = useHeadNurseSafety();
  return <>
    {overview && <Overview placement={placement} safety={safety} />}
    {/* Keep the bed review selection when returning from the overview. */}
    <SectionContext.Provider value={overview ? null : section}>
      <Allocation placement={placement} staffId={staffId}/>
      <HeadNurseSafety safety={safety}/>
      <WardStaffing placement={placement} staffId={staffId} />
      {section === 'discharge' && <DischargePage role="head-nurse" profile={{uid:staffId}}
        assigned={placement.requests.filter(q=>q.status==='occupied').map(q=>({...q,stayId:q.id,request:q}))}/>}
    </SectionContext.Provider>
  </>;
}
