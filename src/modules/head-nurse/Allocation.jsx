import React, { useState } from 'react';
import { Field, Notice, Panel, Table } from '../../components.jsx';
import { field } from '../shared.jsx';
import { verifyPlacement, suitable, changePlacement, markReady } from '../../placement.js';

function Review({ request, beds, save, busy }) {
  const [ward, setWard] = useState(request.ward);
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
    <button disabled={busy}>Verify placement</button>
  </form>;

  if (request.status === 'reserved') return <Notice>Bed reserved · {request.bed}. Waiting for Reception to confirm admission.</Notice>;
  return <form onSubmit={e => {
    e.preventDefault();
    const bed = field(e).bed;
    save(() => changePlacement(request, 'reserved', bed));
  }}>
    <h3>{request.patient} · {request.ward} {request.room && '· Room ' + request.room}</h3>
    {available.length ? <Field label="Ready bed">
      <select name="bed" required>
        <option value="">Select a suitable bed</option>
        {available.map(b => <option key={b.id} value={b.id}>Room {b.room} · {b.id}</option>)}
      </select>
    </Field> : <Notice>No suitable ready bed. This request remains waiting.</Notice>}
    <button disabled={busy || !available.length}>Reserve bed</button>
  </form>;
}

export default function Allocation({ placement: { requests, beds } }) {
  const [selected, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, report] = useState('');
  const queue = requests.filter(q => ['waiting','verified','reserved'].includes(q.status));
  const current = queue.find(q => q.id === selected);

  async function save(action) {
    setBusy(true);
    report('');
    try { await action(); }
    catch (err) { report(err.message); }
    finally { setBusy(false); }
  }

  return <Panel id="bed-allocation" title="Pending admissions" sub="Bed allocation · Manual placement verification">
    <Table headers={['Hospital ID','Admission','Time','Status','Action']} empty="No pending requests."
      rows={queue.map(q => [q.patient,q.type,q.time.replace('T',' '),
        q.status === 'reserved' ? 'Bed reserved · '+q.bed : q.status === 'verified' ? 'Waiting for bed · '+q.ward : 'Awaiting verification',
        <button className="outline" onClick={() => { select(q.id); report(''); }}>Review</button>])} />
    {error && <Notice>{error}</Notice>}
    {current && <Review key={current.id} request={current} beds={beds} save={save} busy={busy} />}
    <h3>Ward beds</h3>
    <Table headers={['Ward','Room','Bed','Status','Action']}
      rows={beds.map(b => [b.ward,b.room,b.id,b.status,
        b.status === 'cleaning' ? <button disabled={busy} onClick={() => save(() => markReady(b))}>Confirm ready</button> : '—'])} />
  </Panel>;
}
