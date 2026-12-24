import React, { useContext, useState } from 'react';
import { Panel, Table, Tag, Field, Notice, SectionContext } from '../../components.jsx';
import { uid, field, patientName } from '../shared.jsx';

import { sendRequest, changePlacement, recordHandover } from '../../placement.js';

function allocationLabel(s, order) {
  const request = order.request;
  if (request?.status !== 'reserved') return 'Waiting for bed';
  const bed = s.beds.find(b => b.id === request.bed);
  return bed ? 'Bed reserved · ' + bed.ward + ' · Room ' + bed.room + ' · ' + bed.id : 'Refreshing reservation';
}

function locationLabel(order) {
  const room = order.assignedRoom || order.room;
  return room ? order.ward + ' · Room ' + room : order.ward;
}

function pending(state) {
  return (state.admissions || []).filter(a => !a.bed);
}

function occupiedBy(state, patient) {
  return state.beds.find(b => b.status === 'occupied' && b.patient === patient);
}

function localTime() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function patientLabel(state, id) {
  return patientName(state, id) + ' · ' + id;
}

function nextId(patients) {
  const numbers = patients.map(p => Number(p.id.replace(/^P-/, '')) || 0);
  return 'P-' + (Math.max(1000, ...numbers) + 1);
}

const normalize = text => text.trim().replace(/\s+/g, ' ').toLowerCase();
const digits = phone => String(phone ?? '').replace(/\D/g, '');

function matchesSearch(patient, query) {
  const phone = digits(query);
  if (phone && /^[+\d ().-]+$/.test(query)) {
    const number = digits(patient.phone);
    return number === phone || (phone.length >= 5 && number.startsWith(phone));
  }
  return normalize(patient.id).startsWith(query) || normalize(patient.name).includes(query);
}

function duplicate(patients, details) {
  return patients.some(p => normalize(p.name) === normalize(details.name) &&
    (Number(p.age) === Number(details.age) || digits(p.phone) === digits(details.phone)));
}

function Overview({ s, openQueue }) {
  const beds = s.beds;
  const waiting = pending(s);
  const occupied = beds.filter(b => b.status === 'occupied');
  const recent = (s.admissions || []).filter(a => a.bed);
  const existing = occupied.filter(b => !recent.some(a => a.bed === b.id && !a.released));
  return <>
    <div className="stats">
      <div><span>Pending admissions</span><strong>{waiting.length}</strong></div>
      <div><span>Available beds</span><strong>{beds.filter(b => b.status === 'ready').length}</strong></div>
      <div><span>Occupied beds</span><strong>{occupied.length}</strong></div>
    </div>
    <Panel title="Pending admissions" sub="Head Nurse allocation and Reception confirmation">
      <Table headers={['Patient', 'Type', 'Status', 'Admission time', 'Action']}
        empty="No admissions awaiting a bed."
        rows={waiting.map(a => [patientLabel(s, a.patient), a.type, allocationLabel(s, a), a.time.replace('T', ' '),
          <button className="outline" onClick={() => openQueue(a.patient)}>Review admission</button>])} />
      <button onClick={() => { location.hash = '/reception/patient-registration'; }}>Find or register patient</button>
    </Panel>
    <Panel title="Recent admissions">
      <Table headers={['Patient', 'Location', 'Bed', 'Admission time', 'Status']}
        rows={[
          ...recent.map(a => [patientLabel(s, a.patient), locationLabel(a), a.bed, a.time.replace('T', ' '),
            a.released ? 'Bed released' : a.handover ? 'Handover recorded' : 'Admitted · Handover pending']),
          ...existing.map(b => [patientLabel(s, b.patient), b.ward, b.id, 'Existing stay', 'Admitted'])
        ].slice(0, 5)} />
    </Panel>
  </>;
}

function Registration({ s, update, openQueue }) {
  const [selected, select] = useState('');
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const matches = query ? s.patients.filter(p => matchesSearch(p, query)) : [];
  const [message, report] = useState('');
  const [emergencyId, setEmergencyId] = useState('');
  const patient = s.patients.find(p => p.id === selected);
  const bed = occupiedBy(s, selected);
  const waiting = pending(s).find(a => a.patient === selected);

  function search(event) {
    event.preventDefault();
    const term = normalize(searchText);
    setQuery(term);
    report(term ? '' : 'Enter a patient name, hospital ID or phone number.');
  }

  async function register(event) {
    event.preventDefault();
    const data = field(event);
    const details = { name: data.name.trim(), age: data.age, phone: data.phone.trim(), gender: data.gender || 'Unspecified' };
    if (!details.name || !/^\+?[\d ()-]+$/.test(details.phone) ||
        !/^\d{7,15}$/.test(details.phone.replace(/\D/g, ''))) {
      report('Enter a name and a contact number with 7 to 15 digits.');
      return;
    }
    if (duplicate(s.patients, details)) {
      report('Possible duplicate. Review the matching records before continuing.');
      select('');
      setSearchText(details.name);
      setQuery(normalize(details.name));
      return;
    }
    const id = patient?.temporary ? patient.id : nextId(s.patients);
    try { await update(state => {
      if (duplicate(state.patients, details) || (!patient?.temporary && state.patients.some(p=>p.id===id))) return state;
      if (patient?.temporary && !state.patients.some(p => p.id === id && p.temporary)) return state;
      const patients = patient?.temporary
        ? state.patients.map(p => p.id === id ? { ...p, ...details, temporary: false } : p)
        : [...state.patients, { id, ...details }];
      return { ...state, patients };
    });
    if (patient?.temporary) setEmergencyId(id);
    select(id);
    report('Registered ' + id);
    }catch(e){report(e.message||'Could not save patient.');}
  }

  async function record(event) {
    event.preventDefault();
    const data = field(event);
    if (!data.authorized) return;
    try {
      await sendRequest({
        id: uid(), patient: selected, type: data.type, time: data.time,
        reference: data.reference.trim()
      });
      report('Request sent to Head Nurse. Waiting for bed.');
    } catch (error) {
      report(error.message);
    }
  }

  async function temporaryRecord() {
    const id = nextId(s.patients);
    const temporary = { id, name: 'Unidentified patient ' + id, temporary: true };
    try { await update(state => state.patients.some(p=>p.id===id)?state:({ ...state, patients: [...state.patients, temporary] }));
    select(id);
    report('Temporary ID ' + id + '. Search this ID later to complete identification.');
    }catch(e){report(e.message||'Could not save emergency record.');}
  }

  return <Panel title="Patient registration" sub="Step 1 · Identify the patient. Step 2 · Record clinical authorization.">
    <p className="notice">Emergency care can begin immediately. Record details in parallel or afterward.</p>
    {message && <Notice>{message}</Notice>}
    {!patient ? <>
      <form onSubmit={search}>
        <Field label="Patient name, hospital ID or phone number">
          <input name="id" type="search" required value={searchText}
            placeholder="Name, P-1001 or 555-0101" onChange={event => {
              setSearchText(event.target.value);
              setQuery('');
              report('');
            }} />
        </Field>
        <button>Search patient</button>
      </form>
      {query && (matches.length ? <>
        <Notice>{matches.length} {matches.length === 1 ? 'match' : 'matches'}. Check the details and select the patient.</Notice>
        <Table headers={['Name', 'Hospital ID', 'Age', 'Phone', 'Action']}
          rows={matches.map(p => [p.name, p.id, p.age ?? '—', p.phone || 'Not recorded',
            <button className="outline" aria-label={'Select ' + p.name + ' ' + p.id}
              onClick={() => { select(p.id); report('Patient found'); setQuery(''); }}>Select patient</button>])} />
      </> : <Notice>{/^[+\d ().-]+$/.test(query) && digits(query).length < 5
        ? 'Enter at least five digits to search by phone prefix.'
        : 'No matching patients. Check the spelling or number before registering a new patient.'}</Notice>)}
      <hr />
      <h3>New patient</h3>
    </> : <>
      <p><strong>{patientLabel(s, selected)}</strong></p>
      {!patient.temporary && <p className="empty">Age {patient.age} · {patient.gender || 'Gender unspecified'} · {patient.phone || 'Contact not recorded'}</p>}
      <div className="tabs">
        <button className="outline" onClick={() => {
          select('');
          report('');
          setQuery('');
          setSearchText('');
        }}>Find another patient</button>
      </div>
    </>}
    {(!patient || patient.temporary) && <form onSubmit={register}>
      <Field label="Full name"><input name="name" required maxLength={80} /></Field>
      <Field label="Age"><input name="age" type="number" min="0" max="120" required /></Field>
      <Field label="Gender (optional)">
        <select name="gender"><option>Unspecified</option><option>Female</option><option>Male</option><option>Other</option></select>
      </Field>
      <Field label="Contact phone"><input name="phone" type="tel" required maxLength={24} /></Field>
      <button>{patient ? 'Complete identification' : 'Register patient'}</button>
    </form>}
    {!patient && <div className="notice">
      <p>Identity unknown in an emergency? Use one temporary ID until details are available.</p>
      <button className="outline" onClick={temporaryRecord}>Create emergency ID</button>
    </div>}
    {patient && (bed ? <Notice>Already admitted · {bed.ward} · {bed.id}</Notice>
      : waiting ? <>
        <p className="empty">{waiting.type} · {allocationLabel(s, waiting)}</p>
        <button onClick={() => openQueue(selected)}>Review admission</button>
      </> : <form key={selected} onSubmit={record}>
        <h3>Clinical authorization</h3>
        <p className="empty">Record the manual instruction from clinical staff. Contact the clinical team if authorization is unclear.</p>
        <Field label="Admission type">
          <select name="type" defaultValue={patient.temporary || emergencyId === selected ? 'Emergency' : 'Routine'}>
            {!patient.temporary && <option>Routine</option>}<option>Emergency</option>
          </select>
        </Field>
        <Field label="Admission date and time"><input name="time" type="datetime-local" required defaultValue={localTime()} /></Field>
        <Field label="Clinical instruction or reference (optional)">
          <textarea name="reference" rows={2} maxLength={500} />
        </Field>
        <label><span><input type="checkbox" name="authorized" required style={{width:'auto'}} /> Clinical staff have authorized inpatient admission.</span></label>
        <button>Send bed request to Head Nurse</button>
      </form>)}
  </Panel>;
}

function Admissions({ s, selected, select, staffId }) {
  const [message, report] = useState('');
  const [receipt, setReceipt] = useState('');
  const waiting = pending(s);
  const order = waiting.find(a => a.patient === selected) || waiting[0];
  const confirmed = s.admissions.find(a => a.id === receipt && a.bed && !a.released);
  const assigned = confirmed && occupiedBy(s, confirmed.patient);

  async function confirm() {
    try {
      await changePlacement(order.request, 'occupied');
      setReceipt(order.id);
      report('');
    } catch (error) { report(error.message); }
  }

  return <Panel title="Admissions" sub="Step 3 · Confirm admission after Head Nurse reserves a bed.">
    {message && <Notice>{message}</Notice>}
    {assigned && <>
      <Notice>Patient admitted to {assigned.id} · {patientLabel(s, confirmed.patient)} · {assigned.ward} · Room {assigned.room}</Notice>
      <Handover key={confirmed.id} order={confirmed} bed={assigned} staffId={staffId} />
    </>}
    {order ? <>
      <Field label="Pending admission">
        <select value={order.patient} onChange={e => { select(e.target.value); setReceipt(''); report(''); }}>
          {waiting.map(a => <option key={a.id} value={a.patient}>{patientLabel(s, a.patient)} · {a.type}</option>)}
        </select>
      </Field>
      <Notice>{allocationLabel(s, order)}</Notice>
      <p>{order.type} · {order.time.replace('T',' ')} · Manual clinical authorization</p>
      <p>{order.reference || [order.doctor, order.instruction].filter(Boolean).join(' · ')}</p>
      {order.request?.status === 'reserved' && <button onClick={confirm}>Confirm admission</button>}
    </> : <p className="empty">No pending admissions.</p>}
  </Panel>;
}

function Handover({ order, bed, staffId }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const handover = order.handover;

  async function record(event) {
    event.preventDefault();
    const data = field(event);
    const entry = {
      nurse: data.nurse.trim(), time: data.time, note: data.note.trim(),
      recordedBy: staffId, recordedAt: new Date().toISOString()
    };
    if (!entry.nurse || entry.time > localTime()) {
      setError('Enter the receiving nurse and the time the handover took place.');
      return;
    }
    setSaving(true);
    try {
      await recordHandover(order, entry);
    } catch (err) {
      setError(err.message || 'Could not save the handover.');
    } finally {
      setSaving(false);
    }
  }

  if (handover) return <Notice>
    Ward handover recorded · {handover.nurse} · {handover.time.replace('T', ' ')}
    {handover.note && <p>{handover.note}</p>}
  </Notice>;

  return <form onSubmit={record}>
    <h3>Ward nursing handover</h3>
    <p className="empty">Record the completed handover here. Contact the ward team separately.</p>
    {error && <Notice>{error}</Notice>}
    <Field label="Receiving nurse"><input name="nurse" required maxLength={80} placeholder={bed.nurse} /></Field>
    <Field label="Handover date and time"><input name="time" type="datetime-local" required defaultValue={localTime()} /></Field>
    <Field label="Handover note (optional)"><textarea name="note" rows={2} maxLength={500} /></Field>
    <button disabled={saving}>Record handover</button>
  </form>;
}

function AssignedBeds({ s, staffId }) {
  const [selected, select] = useState('');
  const [message, report] = useState('');
  const order = s.admissions.find(a => a.id === selected && !a.released);
  const assigned = order && occupiedBy(s, order.patient);

  async function release() {
    try {
      await changePlacement(order.request, 'released');
      report('Bed released. Ward readiness confirmation pending.');
      select('');
    } catch (error) { report(error.message); }
  }

  return <Panel title="Assigned beds" sub="Record handovers and release beds after patients leave.">
    {message && <Notice>{message}</Notice>}
    {assigned && <div key={order.id}>
      <strong>{patientLabel(s, order.patient)} · {assigned.ward} · Room {assigned.room} · {assigned.id}</strong>
      <p>{order.type} · {order.time.replace('T', ' ')}</p>
      <p>{order.reference || [order.doctor, order.instruction].filter(Boolean).join(' · ')}</p>
      <Handover order={order} bed={assigned} staffId={staffId} />
      <button className="outline" onClick={release}>Release bed</button>
    </div>}
    <Table headers={['Bed','Ward','Room','Status','Patient','Action']}
      rows={s.beds.map(b => {
        const stay = s.admissions.find(a => a.bed === b.id && a.patient === b.patient && !a.released);
        return [b.id,b.ward,b.room,<Tag>{b.status}</Tag>,b.patient ? patientLabel(s,b.patient) : '—',
          stay ? <button className="outline" onClick={() => { select(stay.id); report(''); }}>Ward handover</button> : '—'];
      })} />
  </Panel>;
}

export function Reception({ s, update, staffId }) {
  const section = useContext(SectionContext);
  const [selected, select] = useState('');
  function openQueue(patient) {
    select(patient);
    location.hash = '/reception/admissions';
  }

  switch (section) {
    case 'patient-registration':
      return <Registration s={s} update={update} openQueue={openQueue} />;
    case 'admissions':
      return <Admissions s={s} selected={selected} select={select} staffId={staffId} />;
    case 'assigned-beds':
      return <AssignedBeds s={s} staffId={staffId} />;
    default:
      return <Overview s={s} openQueue={openQueue} />;
  }
}
