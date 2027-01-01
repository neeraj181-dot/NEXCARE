import {draftKey,useDraftState} from '../../formDrafts.js';
import React, {useContext, useEffect, useState} from 'react';
import {doc, onSnapshot} from 'firebase/firestore';
import Allocation from './Allocation.jsx';
import {Panel, Table, Tag, Notice, SectionContext} from '../../components.jsx';
import {db} from '../../firebase-local.js';
import {MONITORED_WARDS as WARDS, watchWardAlerts} from '../../wardAlertFeed.js';
import {OverviewCard, OverviewLink} from '../OverviewCard.jsx';
import {assignStaff} from '../../placement.js';
import {DischargePage} from '../Discharge.jsx';

const sourceLabels = {recorded:'Recorded footage (test)', live:'Live camera', synthetic:'Simulated event'};

function useHeadNurseSafety(staffId) {
  const [wards,setWards]=useState({});
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    setWards({});
    if(!staffId)return;
    let active=true;
    const update=(ward,details)=>{if(active)setWards(old=>({...old,[ward]:{...old[ward],...details}}));};
    const stopAlerts=watchWardAlerts((ward,feed)=>update(ward,{feedStatus:feed.status,alerts:feed.rows}));
    const stops=WARDS.map(ward=>{
      let confirmed=false;
      return onSnapshot(doc(db,'wardMonitoring',ward),{includeMetadataChanges:true},snap=>{
        if(snap.metadata.hasPendingWrites)return;
        if(snap.metadata.fromCache){update(ward,{leaseStatus:confirmed?'unavailable':'checking',lease:null});return;}
        confirmed=true;
        update(ward,{leaseStatus:'ready',lease:snap.data()??null});
      },()=>update(ward,{leaseStatus:'unavailable',lease:null}));
    });
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>{active=false;stopAlerts();stops.forEach(stop=>stop());clearInterval(timer);};
  },[staffId]);
  const availableWards=WARDS.filter(ward=>wards[ward]?.feedStatus==='ready');
  const failedWards=WARDS.filter(ward=>wards[ward]?.feedStatus==='unavailable');
  const checkingWards=WARDS.filter(ward=>!['ready','unavailable'].includes(wards[ward]?.feedStatus));
  const items=availableWards.flatMap(ward=>wards[ward].alerts||[]).sort((a,b)=>(b.detectedAt?.toMillis?.()||0)-(a.detectedAt?.toMillis?.()||0));
  const pending=items.filter(a=>!a.acknowledgedAt).length;
  const activeWards=WARDS.filter(ward=>wards[ward]?.leaseStatus==='ready'&&wards[ward]?.lease?.expiresAt?.toMillis?.()>now);
  return {wards,items,pending,activeWards,availableWards,failedWards,checkingWards,now};
}

function HeadNurseSafety({safety}) {
  const {wards, items, availableWards, failedWards, checkingWards, now} = safety;
  const pending = items.filter(alert=>!alert.acknowledgedAt);
  const acknowledged = items.filter(alert=>alert.acknowledgedAt);
  const unavailable = failedWards.length===WARDS.length;
  function wardState(ward) {
    const data=wards[ward], lease=data?.lease;
    if(data?.leaseStatus==='unavailable') return ['Monitoring status unavailable','unknown'];
    if(data?.leaseStatus!=='ready') return ['Checking connection','unknown'];
    if(lease?.expiresAt?.toMillis?.()>now) return [lease.mode==='live'?'Live camera':'Recorded replay','active'];
    return ['Disconnected','offline'];
  }
  const row=alert=>[alert.ward,sourceLabels[alert.source] ?? 'Unknown source',
    alert.detectedAt?.toDate?.().toLocaleString() || 'Not recorded',
    <Tag tone={alert.acknowledgedAt?'blue':'amber'}>{alert.acknowledgedAt?'Acknowledged':'Awaiting ward verification'}</Tag>];
  return <Panel id="safety-alerts" title="Ward safety alerts" sub="Monitoring and incident review across Ward A, Ward B and ICU">
    <div className="nc-head-safety-wards" aria-label="Ward monitoring status">
      {WARDS.map(ward=>{const [label,tone]=wardState(ward);return <div key={ward}>
        <strong>{ward}</strong><span className={'nc-ward-state nc-ward-state--'+tone}><i aria-hidden="true"/>{label}</span><small className="nc-feed-status">{wards[ward]?.feedStatus==='ready'?'Alert feed connected':wards[ward]?.feedStatus==='unavailable'?'Alert feed unavailable':'Checking alert feed…'}</small>
      </div>})}
    </div>
    {unavailable ? <Notice>All ward alert feeds are unavailable. Check the connection or refresh to reconnect.</Notice>
      : <>
        {failedWards.length>0&&<Notice>Alert feed unavailable for {failedWards.join(', ')}. Other connected wards remain visible.</Notice>}
        {checkingWards.length>0&&<p role="status" className="empty">Checking {checkingWards.join(', ')} alert feed…</p>}
        {availableWards.length>0&&<>
        <section className="nc-head-alert-section"><h3>Active safety alerts <Tag tone={pending.length?'amber':'blue'}>{pending.length} awaiting acknowledgement{availableWards.length<WARDS.length?' (available wards)':''}</Tag></h3>
          <Table headers={['Ward','Detection source','Detected at','Status']} rows={pending.map(row)} empty="No unacknowledged alerts in the available ward feed."/>
        </section>
        <section className="nc-head-alert-section"><h3>Acknowledged alerts <Tag>{acknowledged.length} recorded</Tag></h3>
          <Table headers={['Ward','Detection source','Detected at','Status']} rows={acknowledged.map(row)} empty="No acknowledged alerts in the available ward feed."/>
        </section>
        </>}
      </>}
    <p className="nc-safety-note">Academic prototype · Possible-fall alerts require ward nursing staff verification and are not clinically validated.</p>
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
  const sub = safety.failedWards.length===WARDS.length?'Ward alerts unavailable':safety.availableWards.length<WARDS.length?'Alert coverage: '+safety.availableWards.length+' of '+WARDS.length+' wards':safety.activeWards.length?'Active wards: '+safety.activeWards.join(', '):'All ward alert feeds connected';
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
        metrics={[["Unacknowledged ward alerts", safety.availableWards.length===WARDS.length?safety.pending:safety.availableWards.length?safety.pending+' (partial)':safety.checkingWards.length?'Checking…':'Unavailable']]}
        message={'Possible falls require ward nurse verification.'}>
        <OverviewLink role="head-nurse" page="safety-alerts">View safety alerts</OverviewLink>
      </OverviewCard>
    </div>
  </>;
}

export function HeadNurse({placement, staffId}) {
  const section = useContext(SectionContext);
  const overview = section === 'overview';
  const safety = useHeadNurseSafety(staffId);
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
