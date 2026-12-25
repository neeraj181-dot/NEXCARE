import React, { useState } from 'react';
import { BedDouble } from 'lucide-react';
import { Field, Notice, Panel, Table } from '../../components.jsx';
import { field } from '../shared.jsx';
import { verifyPlacement, revisePlacement, cancelRequest, suitable, allocateAndAdmit, markReady } from '../../placement.js';

function Review({ request, beds, save, busy, selectedBed, selectBed, staffId }) {
  const [ward, setWard] = useState(request.ward);
  const [revising,setRevising] = useState(false);
  const [newRoom,setNewRoom] = useState(request.room || '');
  const rooms = beds.filter(b => b.ward === ward).map(b => b.room);
  const available = beds.filter(b => suitable(b, request));

  function verify(event) {
    event.preventDefault();
    const room = field(event).room || request.room;
    save(() => verifyPlacement(request, ward, room));
  }

  if (request.status === 'waiting') return <form onSubmit={verify}>
    <h3>Verify clinical placement · {request.patient}</h3>
    <p className="empty">Check the manual clinical instruction with the ward team. Leave this request waiting if placement is unclear.</p>
    <Field label="Ward or ICU specified by clinical staff">
      <select required value={ward} disabled={!!request.ward} onChange={e => setWard(e.target.value)}>
        <option value="">Select documented placement</option>
        {[...new Set([...beds.map(b => b.ward), request.ward].filter(Boolean))].map(w => <option key={w}>{w}</option>)}
      </select>
    </Field>
    <Field label="Room restriction from instruction">
      <select name="room" key={ward} disabled={!!request.room || !ward} defaultValue={request.room}>
        <option value="">No room restriction</option>
        {[...new Set([...rooms, request.room].filter(Boolean))].map(r => <option key={r}>{r}</option>)}
      </select>
    </Field>
    <label><span><input type="checkbox" style={{width:'auto'}} required /> I verified this placement against the clinical instruction.</span></label>
    <button type="submit" disabled={busy}>Verify placement</button>
  </form>;

  if (revising && request.status === 'verified') return <form className="notice" onSubmit={async e => {
    e.preventDefault();
    const data = field(e);
    const ok = await save(() => revisePlacement(request,ward,newRoom,data.reason,staffId), 'Updated clinical placement verified. Select a suitable available bed.');
    if(ok){setRevising(false);selectBed('');}
  }}>
    <h3>Revise placement for {request.patientName || request.patient}</h3>
    <p>A different ward or room requires updated clinical authorization. No allocated bed will be changed.</p>
    <Field label="New documented ward"><select name="revisedWard" required value={ward} onChange={e=>{setWard(e.target.value);setNewRoom('');}}>
      {[...new Set(beds.map(b=>b.ward))].map(w=><option key={w}>{w}</option>)}
    </select></Field>
    <Field label="New room restriction"><select name="revisedRoom" value={newRoom} onChange={e=>setNewRoom(e.target.value)}>
      <option value="">No room restriction</option>{[...new Set(beds.filter(b=>b.ward===ward).map(b=>b.room))].map(r=><option key={r}>{r}</option>)}
    </select></Field>
    <Field label="Reason for revised placement"><input name="reason" required maxLength={300}/></Field>
    <label><span><input type="checkbox" name="revisionVerified" required style={{width:'auto'}}/> I verified the updated clinical placement instruction.</span></label>
    <div className="placement-actions"><button disabled={busy || (ward===request.ward && newRoom===request.room)}>Save revised placement</button>
      <button type="button" className="outline" onClick={()=>setRevising(false)}>Keep current placement</button></div>
  </form>;

  if (request.status === 'reserved') return <><Notice>Bed {request.bed} was reserved under the previous workflow.</Notice>
    <button disabled={busy} onClick={() => save(() => allocateAndAdmit(request, request.bed), 'Admission confirmed.')}>Confirm admission</button></>;
  return <form onSubmit={e => {
    e.preventDefault();
    const bed = field(e).bed;
    save(() => allocateAndAdmit(request, bed), 'Admission confirmed. The bed is now occupied. Assign a nurse in Ward staffing.');
  }}>
    <h3>{request.patient} · {request.ward} {request.room && '· Room ' + request.room}</h3>
    {available.length ? <Field label="Ready bed">
      <select name="bed" required value={available.some(b => b.id === selectedBed) ? selectedBed : ''} onChange={e => selectBed(e.target.value)}>
        <option value="">Select a suitable bed</option>
        {available.map(b => <option key={b.id} value={b.id}>Room {b.room} · {b.id}</option>)}
      </select>
    </Field> : <Notice>No suitable ready bed. This request remains waiting.</Notice>}
    <div className="placement-actions"><button disabled={busy || !available.some(b => b.id === selectedBed)}>Allocate bed and admit</button><button type="button" className="outline" disabled={busy} onClick={()=>{setWard(request.ward);setNewRoom(request.room||'');setRevising(true);selectBed('');}}>Change verified placement</button></div>
  </form>;
}

function CancelPending({request, staffId, save, busy}) {
  const [confirm,setConfirm]=useState(false);
  if(!['waiting','verified'].includes(request.status) || request.bed) return null;
  if(!confirm)return <button type="button" className="outline" disabled={busy} onClick={()=>setConfirm(true)}>Cancel admission request</button>;
  return <form className="notice" onSubmit={e=>{
    e.preventDefault();
    save(()=>cancelRequest(request,field(e).cancelReason,staffId),'Admission request cancelled. Patient registration and history are retained.');
  }}>
    <h3>Cancel {request.patientName || request.patient}'s pending admission</h3>
    <p>This removes only the waiting request, not the patient's record. No bed will be changed.</p>
    <Field label="Cancellation reason"><input name="cancelReason" required maxLength={300}/></Field>
    <div className="placement-actions"><button disabled={busy}>Confirm cancellation</button><button type="button" className="outline" onClick={()=>setConfirm(false)}>Keep request</button></div>
  </form>;
}
export default function Allocation({ placement: { requests, beds }, staffId }) {
  const [selected, select] = useState('');
  const [selectedBed, selectBed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, report] = useState('');
  const queue = requests.filter(q => ['waiting','verified','reserved'].includes(q.status));
  const current = queue.find(q => q.id === selected);

  async function save(action, message = '') {
    setBusy(true);
    report('');
    try { await action(); if(message) { report(message); selectBed(''); } return true; }
    catch (err) { report(err.message); return false; }
    finally { setBusy(false); }
  }

  return <Panel id="bed-allocation" title="Pending admissions" sub="Bed allocation · Manual placement verification">
    <Table headers={['Patient name','Hospital ID','Admission','Time','Status','Action']} empty="No pending requests."
      rows={queue.map(q => [q.patientName || 'Name not recorded',q.patient,q.type,q.time.replace('T',' '),
        q.status === 'reserved' ? 'Bed reserved · '+q.bed : q.status === 'verified' ? 'Waiting for bed · '+q.ward : 'Awaiting verification',
        <button className="outline" onClick={() => { select(q.id); selectBed(''); report(''); }}>Review</button>])} />
    {error && <Notice>{error}</Notice>}
    {current && <div className="placement-review">
      <Review key={current.id} request={current} beds={beds} save={save} busy={busy} selectedBed={selectedBed} selectBed={selectBed} staffId={staffId} />
      <CancelPending key={'cancel-' + current.id} request={current} staffId={staffId} save={save} busy={busy} />
    </div>}
    <BedMap beds={beds} request={current} selectedBed={selectedBed} selectBed={selectBed} busy={busy} save={save} />
  </Panel>;
}

const statusLabel = {ready:'Available',reserved:'Reserved',occupied:'Occupied',cleaning:'Awaiting cleaning'};
function BedMap({beds, request, selectedBed, selectBed, busy, save}) {
  const wards = [...new Set(beds.map(b => b.ward))];
  return <section className="bed-map" aria-label="Visual ward bed layout">
    <header className="bed-map-heading"><div><h3>Ward bed layout</h3>
      <p className="empty">{request?.status === 'verified' ? 'Choose a green bed in the documented ward, then click Allocate bed and admit.' : 'Live bed availability. Review a pending admission to select a bed.'}</p></div>
      <div className="bed-map-total"><strong>{beds.filter(b => b.status === 'ready').length}</strong> / {beds.length} available</div>
    </header>
    <div className="bed-map-legend" aria-label="Bed status legend">
      {Object.entries(statusLabel).map(([key,value]) => <span key={key}><i className={'bed-dot '+key}/>{value}</span>)}
    </div>
    {wards.map(ward => {
      const list = beds.filter(b => b.ward === ward);
      const rooms = [...new Set(list.map(b => b.room))].sort((a,b) => a.localeCompare(b,undefined,{numeric:true}));
      const isTarget = request?.status === 'verified' && request.ward === ward;
      return <article className={'bed-ward'+(isTarget?' bed-ward-target':'')} key={ward}>
        <div className="bed-ward-title"><h4>{ward}</h4><span>{list.filter(b=>b.status==='ready').length} available · {list.length} beds</span></div>
        <div className="bed-rooms">{rooms.map(room => <section key={room} className="bed-room">
          <h5>Room {room}</h5>
          <div className="bed-room-grid">{list.filter(b=>b.room===room).map(b=>{
            const selectable = !busy && request?.status==='verified' && suitable(b,request);
            const chosen = selectable && selectedBed === b.id;
            const status = statusLabel[b.status] || b.status;
            return <div key={b.id} data-bed-id={b.id} className="bed-map-slot">
              <button type="button" className={'bed-tile '+b.status+(chosen?' selected':'')}
                disabled={!selectable} aria-pressed={!!chosen}
                aria-label={b.id+', Room '+b.room+', '+status}
                onClick={()=>selectBed(b.id)}>
                <BedDouble size={34} strokeWidth={2.2} aria-hidden="true"/>
                <strong>{b.id}</strong><span>{status}</span>
                {b.patient && <small>{b.patient}</small>}
                {chosen && <small className="bed-selected">Selected</small>}
              </button>
              {b.status==='cleaning' && <button type="button" className="outline bed-ready-button" disabled={busy} onClick={()=>save(()=>markReady(b))}>Confirm ready</button>}
            </div>;
          })}</div>
        </section>)}</div>
      </article>;
    })}
  </section>;
}
