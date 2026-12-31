import {clearDraft,draftKey,useDraftForm,useDraftState} from '../../formDrafts.js';
import React, { useEffect, useRef, useState } from 'react';
import { BedDouble, CheckCircle2, MousePointerClick, ArrowLeft } from 'lucide-react';
import './allocation.css';
import { Field, Notice, Panel, Table } from '../../components.jsx';
import { field } from '../shared.jsx';
import { verifyPlacement, revisePlacement, cancelRequest, allocateAndAdmit, markReady } from '../../placement.js';
import { eligibleBeds, isReadyBed } from '../../bed-matching.js';

const admissionConfirmed = 'Admission confirmed. The bed is now occupied. Assign a nurse in Ward staffing.';

function WaitingReview({ request, beds, save, busy, changeMode, staffId }) {
  const [ward, setWard] = useDraftState(draftKey(staffId,'waiting-ward',request.id),'');
  const [roomRestriction, setRoomRestriction] = useDraftState(draftKey(staffId,'waiting-room',request.id),'');
  const [instructionConfirmed, setInstructionConfirmed] = useState(false);
  const room = request.room || roomRestriction;
  const wards = [...new Set([...beds.map(bed => bed.ward), request.ward].filter(Boolean))].sort();
  const rooms = [...new Set([...beds.filter(bed => bed.ward === ward).map(bed => bed.room), room].filter(Boolean))];
  const destinations = wards.map(destination => ({
    ward: destination,
    bed: eligibleBeds(beds, {
      status: 'verified',
      ward: destination,
      room: destination === ward ? room : (request.room || ''),
    })[0],
  }));
  const recommended = destinations.find(destination => destination.ward === ward)?.bed;
  const canProceed = !busy && !!ward && instructionConfirmed && (!request.ward || ward === request.ward);

  function verify(event) {
    event.preventDefault();
    const action = event.nativeEvent.submitter?.value;
    if (!canProceed || !action || (!recommended && action !== 'wait')) return;

    save(async () => {
      await verifyPlacement(request, ward, room);
      clearDraft(draftKey(staffId,'waiting-ward',request.id));clearDraft(draftKey(staffId,'waiting-room',request.id));
      if (action === 'manual') changeMode('manual');
      if (action === 'admit') {
        await allocateAndAdmit({ ...request, status: 'verified', ward, room }, recommended.id);
      }
    }, action === 'admit' ? admissionConfirmed : '');
  }

  return <form className="allocation-decision allocation-destination-review" onSubmit={verify}>
    <div className="allocation-decision-heading">
      <div><h3>Verify clinical placement · {request.patient}</h3>
        <p>These recommendations are previews. Select the ward or ICU specified in the clinical instruction.</p>
      </div>
    </div>
    <fieldset className="allocation-destinations" disabled={busy}>
      <legend>Ward and ICU recommendations</legend>
      <div className="allocation-destination-grid">
        {destinations.map(({ward: destination, bed}) => (
          <label className="allocation-destination" key={destination}>
            <input type="radio" name="ward" value={destination} checked={ward === destination}
              disabled={!!request.ward && destination !== request.ward}
              onChange={() => {
                setWard(destination);
                setRoomRestriction('');
                setInstructionConfirmed(false);
              }} />
            <span>
              <strong>{destination}</strong>
              {bed && <span>Room {bed.room} · Bed {bed.id}</span>}
              <span className={bed ? 'allocation-available' : ''}>{bed ? 'Clean, unoccupied and available' : 'No eligible bed available'}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
    {ward && <Field label="Room restriction from instruction">
      <select name="room" disabled={busy || !!request.room} value={room} onChange={e => {
        setRoomRestriction(e.target.value);
        setInstructionConfirmed(false);
      }}>
        <option value="">No room restriction</option>
        {rooms.map(r => <option key={r}>{r}</option>)}
      </select>
    </Field>}
    <label><span><input type="checkbox" name="placementVerified" style={{width:'auto'}}
      checked={instructionConfirmed} disabled={busy || !ward}
      onChange={e => setInstructionConfirmed(e.target.checked)} /> I verified this placement against the clinical instruction.</span></label>
    <div className="allocation-choices">
      <button type="submit" value="admit" disabled={!canProceed || !recommended}>Approve recommended bed and admit</button>
      <button type="submit" value="manual" className="outline" disabled={!canProceed || !recommended}>
        <MousePointerClick size={17} aria-hidden="true"/> Choose another bed manually
      </button>
      {ward && !recommended && <button type="submit" value="wait" className="outline" disabled={!canProceed}>Verify placement and keep waiting</button>}
    </div>
  </form>;
}

function Review({ request, beds, available, save, busy, selectedBed, selectBed, mode, changeMode, staffId }) {
  const [ward, setWard] = useDraftState(draftKey(staffId,'revision-ward',request.id),request.ward||'');
  const [newRoom,setNewRoom] = useDraftState(draftKey(staffId,'revision-room',request.id),request.room||'');
  const revision=useDraftForm(draftKey(staffId,'revision-reason',request.id),['reason']);
  const recommended = available[0];
  const selectedAvailable = available.some(bed=>bed.id===selectedBed);

  if (request.status === 'waiting') {
    return <WaitingReview request={request} beds={beds} save={save} busy={busy} changeMode={changeMode} staffId={staffId} />;
  }

  if (mode === 'revision' && request.status === 'verified') return <form {...revision.props} className="notice" onSubmit={async e => {
    e.preventDefault();
    const data = field(e);
    const ok = await save(() => revisePlacement(request,ward,newRoom,data.reason,staffId));
    if (ok) {revision.clear();clearDraft(draftKey(staffId,'revision-ward',request.id));clearDraft(draftKey(staffId,'revision-room',request.id));changeMode('recommended');}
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
      <button type="button" className="outline" disabled={busy} onClick={()=>changeMode('recommended')}>Keep current placement</button></div>
  </form>;

  if (request.status === 'reserved') return <><Notice>Bed {request.bed} was reserved under the previous workflow.</Notice>
    <button disabled={busy} onClick={() => save(() => allocateAndAdmit(request, request.bed), 'Admission confirmed.')}>Confirm admission</button></>;
  function admit(bed) {
    return save(() => allocateAndAdmit(request,bed), admissionConfirmed);
  }
  return <section className="allocation-decision" aria-label="Bed allocation decision">
    <div className="allocation-decision-heading">
      <div><h3>{request.patientName || request.patient} · {request.patient}</h3>
      <p>{request.ward}{request.room && ' · Room ' + request.room} · Verified clinical placement</p></div>
      <span className="allocation-awaiting">{recommended ? 'Awaiting Head Nurse approval' : 'Waiting for an eligible bed'}</span>
    </div>
    {recommended ? mode === 'recommended' ? <>
      <div className="allocation-recommendation" role="status">
        <span className="allocation-icon"><CheckCircle2 size={25} aria-hidden="true"/></span>
        <div><p className="allocation-kicker">Automatic recommendation</p><h4>Bed {recommended.id}</h4>
          <p>{recommended.ward} · Room {recommended.room} · Clean, unoccupied and available</p>
        </div>
      </div>
      <div className="allocation-choices">
        <button type="button" disabled={busy} onClick={() => admit(recommended.id)}>Approve recommended bed and admit</button>
        <button type="button" className="outline" disabled={busy} onClick={()=>changeMode('manual')}>
          <MousePointerClick size={17} aria-hidden="true"/> Choose another bed manually
        </button>
      </div>
    </> : <form className="allocation-manual" onSubmit={e=>{
      e.preventDefault();if(!busy && selectedAvailable)admit(selectedBed);
    }}>
      <div><h4>Manual bed selection</h4><p>Choose an available bed within the verified placement.</p></div>
      <Field label="Choose a ready bed manually">
        <select name="bed" required disabled={busy} value={selectedAvailable ? selectedBed : ''} onChange={e=>selectBed(e.target.value)}>
          <option value="">Select a suitable bed</option>
          {available.map(b=><option key={b.id} value={b.id}>Room {b.room} · {b.id}</option>)}
        </select>
      </Field>
      {selectedBed && !selectedAvailable && <Notice>The selected bed is no longer eligible. Review the updated choices.</Notice>}
      <div className="allocation-choices">
        <button type="submit" disabled={busy || !selectedAvailable}>Approve selected bed and admit</button>
        <button type="button" className="outline" disabled={busy} onClick={()=>changeMode('recommended')}>
          <ArrowLeft size={17} aria-hidden="true"/> Use automatic recommendation
        </button>
      </div>
    </form> : <Notice>No suitable ready bed. This request remains waiting.</Notice>}
    <button type="button" className="outline allocation-change" disabled={busy} onClick={()=>{setWard(request.ward);setNewRoom(request.room||'');changeMode('revision');}}>Change verified placement</button>
  </section>;
}

function CancelPending({request, staffId, save, busy}) {
  const [confirm,setConfirm]=useDraftState(draftKey(staffId,'cancel-open',request.id),false);
  const cancellation=useDraftForm(draftKey(staffId,'cancel-reason',request.id),['cancelReason']);
  if(!['waiting','verified'].includes(request.status) || request.bed) return null;
  if(!confirm)return <button type="button" className="outline" disabled={busy} onClick={()=>setConfirm(true)}>Cancel admission request</button>;
  return <form {...cancellation.props} className="notice" onSubmit={async e=>{
    e.preventDefault();
    const ok=await save(()=>cancelRequest(request,field(e).cancelReason,staffId),'Admission request cancelled. Patient registration and history are retained.');if(ok){cancellation.clear();setConfirm(false);}
  }}>
    <h3>Cancel {request.patientName || request.patient}'s pending admission</h3>
    <p>This removes only the waiting request, not the patient's record. No bed will be changed.</p>
    <Field label="Cancellation reason"><input name="cancelReason" required maxLength={300}/></Field>
    <div className="placement-actions"><button disabled={busy}>Confirm cancellation</button><button type="button" className="outline" onClick={()=>{cancellation.clear();setConfirm(false);}}>Keep request</button></div>
  </form>;
}
export default function Allocation({ placement: { requests, beds }, staffId }) {
  const [selected, select] = useDraftState(draftKey(staffId,'allocation-selected'),'');
  const [selectedBed, selectBed] = useDraftState(draftKey(staffId,'allocation-bed',selected),'');
  const [mode,setMode] = useDraftState(draftKey(staffId,'allocation-mode',selected),'recommended');
  const [busy, setBusy] = useState(false);
  const [message, report] = useState('');
  const review = useRef(null);
  const queue = requests.filter(q => ['waiting','verified','reserved'].includes(q.status));
  const current = queue.find(q => q.id === selected);
  const available = eligibleBeds(beds,current);
  const manual = current?.status === 'verified' && mode === 'manual';

  useEffect(() => {
    review.current?.focus();
  }, [selected]);

  function changeMode(nextMode) {
    setMode(nextMode);
    selectBed('');
    report('');
  }

  async function save(action, successMessage = '') {
    if (busy) return false;
    setBusy(true);
    report('');
    try { await action(); if(successMessage) { report(successMessage); selectBed(''); } return true; }
    catch (err) { report(err.message); return false; }
    finally { setBusy(false); }
  }

  return <Panel id="bed-allocation" title="Pending admissions">
    <Table headers={['Patient name','Hospital ID','Admission','Time','Status','Action']} empty="No pending requests."
      rows={queue.map(q => [q.patientName || 'Name not recorded',q.patient,q.type,q.time.replace('T',' '),
        q.status === 'reserved' ? 'Bed reserved · '+q.bed : q.status === 'verified' ? 'Placement verified · '+q.ward : 'Awaiting verification',
        <button type="button" className="outline" disabled={busy} onClick={() => { select(q.id); changeMode('recommended'); }}>Review</button>])} />
    {message && <Notice>{message}</Notice>}
    {current && <div className="placement-review" ref={review} role="region" aria-label={'Admission review for '+current.patient} tabIndex={-1}>
      <Review key={current.id} request={current} beds={beds} available={available} save={save} busy={busy} selectedBed={selectedBed} selectBed={selectBed} mode={mode} changeMode={changeMode} staffId={staffId} />
      <CancelPending key={'cancel-' + current.id} request={current} staffId={staffId} save={save} busy={busy} />
    </div>}
    <BedMap beds={manual ? available : beds} selectedBed={manual ? selectedBed : ''} ward={current?.status === 'verified' ? current.ward : ''} recommendedBed={mode === 'recommended' ? available[0]?.id : ''} manual={manual} selectBed={selectBed} busy={busy} save={save} />
  </Panel>;
}

const statusLabel = {ready:'Available',reserved:'Reserved',occupied:'Occupied',cleaning:'Awaiting cleaning'};
function BedMap({beds, ward:verifiedWard, selectedBed, recommendedBed, manual, selectBed, busy, save}) {
  const wards = [...new Set(beds.map(b => b.ward))];
  if (manual && !beds.length) return null;
  const title = manual ? 'Eligible beds in the ward layout' : 'Ward bed layout';
  return <section className="bed-map" aria-label={title}>
    <header className="bed-map-heading"><div><h3>{title}</h3>
      {manual && <p className="empty">Select a bed here or from the list, then approve the selection.</p>}</div>
      <div className="bed-map-total"><strong>{manual ? beds.length : beds.filter(isReadyBed).length}</strong>{manual ? ' eligible' : ' / '+beds.length+' available'}</div>
    </header>
    {!manual && <div className="bed-map-legend" aria-label="Bed status legend">
      {Object.entries(statusLabel).map(([key,value]) => <span key={key}><i className={'bed-dot '+key}/>{value}</span>)}
    </div>}
    {wards.map(ward => {
      const list = beds.filter(b => b.ward === ward);
      const rooms = [...new Set(list.map(b => b.room))].sort((a,b) => a.localeCompare(b,undefined,{numeric:true}));
      const isTarget = verifiedWard === ward;
      return <article className={'bed-ward'+(isTarget?' bed-ward-target':'')} key={ward}>
        <div className="bed-ward-title"><h4>{ward}</h4><span>{list.filter(isReadyBed).length} available · {list.length} beds</span></div>
        <div className="bed-rooms">{rooms.map(room => <section key={room} className="bed-room">
          <h5>Room {room}</h5>
          <div className="bed-room-grid">{list.filter(b=>b.room===room).map(b=>{
            const chosen = selectedBed === b.id;
            const suggested = recommendedBed === b.id;
            const status = b.status === 'ready' && !isReadyBed(b) ? 'Unavailable' : statusLabel[b.status] || 'Unavailable';
            return <div key={b.id} data-bed-id={b.id} className="bed-map-slot">
              <button type="button" className={'bed-tile '+b.status+((chosen||suggested)?' selected':'')}
                disabled={!manual || busy} aria-pressed={manual ? chosen : undefined}
                aria-label={b.id+', Room '+b.room+', '+status}
                onClick={()=>selectBed(b.id)}>
                <BedDouble size={34} strokeWidth={2.2} aria-hidden="true"/>
                <strong>{b.id}</strong><span>{status}</span>
                {b.patient && <small>{b.patient}</small>}
                {suggested && <small className="bed-selected">Recommended</small>}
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
