import {draftKey,useDraftForm,useDraftState} from '../../formDrafts.js';
import React, { useContext, useState } from 'react';
import { Search, UserRoundPlus, UsersRound, ClipboardCheck, ArrowLeft, AlertCircle } from 'lucide-react';
import './registration.css';
import { Panel, Table, Tag, Field, Notice, SectionContext } from '../../components.jsx';
import { uid, field, patientName } from '../shared.jsx';
import { OverviewCard, OverviewLink } from '../OverviewCard.jsx';

import { sendRequest } from '../../placement.js';
import { DischargeStatus } from '../Discharge.jsx';
import { PatientPicker } from '../ClinicalRecords.jsx';

function allocationLabel(s, order) {
  const request = order.request;
  if (request?.status !== 'reserved') return 'Waiting for bed';
  const bed = s.beds.find(b => b.id === request.bed);
  return bed ? 'Bed reserved (awaiting Head Nurse confirmation) · ' + bed.ward + ' · Room ' + bed.room + ' · ' + bed.id : 'Refreshing reservation';
}

function locationLabel(order) {
  const room = order.assignedRoom || order.room;
  return room ? order.ward + ' · Room ' + room : order.ward;
}

function pending(state) {
  return (state.admissions || []).filter(a => !a.bed && !a.cancelled);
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
  if (patients.length >= 100) throw Error('The local registry has reached its 100-patient limit. Contact the project operator.');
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

function registrationError(error) {
  if (error.code === 'permission-denied') return 'The patient was not saved. Check your Reception access and registry limits.';
  if (['unavailable','deadline-exceeded','failed-precondition'].includes(error.code)) {
    return 'The patient could not be saved to Firebase. Check the connection, then search again before retrying.';
  }
  return error.message || 'Could not save patient. Search again before retrying.';
}

function Overview({ s }) {
  const beds = s.beds;
  const waiting = pending(s);
  const occupied = beds.filter(b => b.status === 'occupied');
  const latest = s.admissions.find(a => a.bed && !a.released);
  const reserved = waiting.filter(a => a.request?.status === 'reserved').length;
  return <>
    <OverviewCard title="Admission queue" sub="Head Nurse verifies placement and completes admission."
      metrics={[["Pending admissions", waiting.length], ["Waiting for bed", waiting.length-reserved], ["Reserved", reserved]]}
      message={!waiting.length && 'No pending admissions.'}>
      <OverviewLink role="reception" page="admissions">View admissions</OverviewLink>
    </OverviewCard>
    <div className="two">
      <OverviewCard title="Bed occupancy"
        metrics={[["Ready beds", beds.filter(b => b.status === 'ready').length], ["Occupied beds", occupied.length]]}
        message={latest ? <>Latest active admission · {patientLabel(s, latest.patient)} · {latest.bed}</> : 'No recent active admission recorded.'}>
        <OverviewLink role="reception" page="assigned-beds">View assigned beds</OverviewLink>
      </OverviewCard>
      <OverviewCard title="Patient registration" metrics={[["Registered patients", s.patients.length]]}>
        <OverviewLink role="reception" page="patient-registration" primary>Find or register a patient</OverviewLink>
      </OverviewCard>
    </div>
  </>;
}

function Registration({ s, update, openQueue, staffId, registrationOnly, registerPatient, correctEmail }) {
  const selectionKey = 'nexcare.reception.selected.' + staffId;
  const [selected, setSelected] = useState(() => {
    try {
      const saved = sessionStorage.getItem(selectionKey);
      return s.patients.some(p => p.id === saved) ? saved : '';
    } catch { return ''; }
  });
  function select(id) {
    setSelected(id);
    try {
      if (id) sessionStorage.setItem(selectionKey, id);
      else sessionStorage.removeItem(selectionKey);
    } catch {}
  }
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [page, setPage] = useState(0);
  const matches = query ? s.patients.filter(p => matchesSearch(p, query)) : [];
  const listed = showAll ? [...s.patients].reverse() : matches;
  const lastPage = Math.max(0, Math.ceil(listed.length / 10) - 1);
  const displayPage = Math.min(page, lastPage);
  const [message, report] = useState('');
  const [formError, setFormError] = useState('');
  const [invalid, setInvalid] = useState('');
  const [saving, setSaving] = useState(false);
  const [emergencyId, setEmergencyId] = useState('');
  const [editingEmail, setEditingEmail] = useDraftState(draftKey(staffId,'reception-email-open'),'');
  const patient = s.patients.find(p => p.id === selected);
  const registerDraft=useDraftForm(draftKey(staffId,'registration',patient?.temporary?patient.id:'new'),['name','age','gender','phone','email','confirmEmail']);
  const emailDraft=useDraftForm(draftKey(staffId,'correct-email',selected),['email','confirmEmail']);
  const requestDraft=useDraftForm(draftKey(staffId,'admission-request',selected),['type','time','reference']);
  const bed = occupiedBy(s, selected);
  const waiting = pending(s).find(a => a.patient === selected);

  function search(event) {
    event.preventDefault();
    const term = normalize(searchText);
    setShowAll(false); setPage(0); setQuery(term);
    report(term ? '' : 'Enter a patient name, hospital ID or phone number.');
  }

  async function register(event) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const data = field(event);
    const details = { name: data.name.trim(), age: data.age, phone: data.phone.trim(), gender: data.gender || 'Unspecified' };
    function reject(name, message) {
      setInvalid(name);
      setFormError(message);
      form.elements.namedItem(name)?.focus();
    }
    report('');
    if (!details.name || details.name.length > 80) return reject('name', 'Enter a full name of up to 80 characters.');
    if (form.elements.namedItem('age').matches(':invalid')) return reject('age', 'Enter a whole-number age from 0 to 120.');
    if (!/^\+?[\d ()-]+$/.test(details.phone) || !/^\d{7,15}$/.test(digits(details.phone))) {
      return reject('phone', 'Enter a contact number with 7 to 15 digits.');
    }
    const email = data.email.trim().toLowerCase();
    if (((registrationOnly || registerPatient) && !email) || (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))) {
      return reject('email', 'Enter a valid email address for Patient Portal activation.');
    }
    if (email) details.email = email;
    if (registerPatient && email !== data.confirmEmail.trim().toLowerCase()) {
      return reject('confirmEmail', 'Enter the same email address twice.');
    }
    if (registrationOnly || registerPatient) {
      details.age = String(Number(data.age));
      details.phone = digits(details.phone);
    }
    setSaving(true); setFormError(''); setInvalid('');
    try {
      const temporaryId = patient?.temporary ? patient.id : '';
      const id = registerPatient ? await registerPatient({...details, confirmEmail:data.confirmEmail}) : await update(patients => {
        if (duplicate(patients, details)) {
          throw Object.assign(Error('Possible duplicate. Review the matching records before continuing.'), {code:'duplicate-patient'});
        }
        if (email && patients.some(p => p.id !== temporaryId && p.email?.trim().toLowerCase() === email)) {
          throw Error('That email is already registered to a patient.');
        }
        if (temporaryId && !patients.some(p => p.id === temporaryId && p.temporary)) {
          throw Error('The temporary record changed. Search for it again.');
        }
        const id = temporaryId || nextId(patients);
        return {id, patients:temporaryId
          ? patients.map(p => p.id === id ? {...p, ...details, temporary:false} : p)
          : [...patients, {id, ...details}]};
      });
      registerDraft.clear(); if (temporaryId) setEmergencyId(id);
      select(id);
      report('Registered ' + id);
    } catch(error) {
      if (error.code === 'duplicate-patient' && !patient) {
        setShowAll(false); setPage(0); setSearchText(details.name); setQuery(normalize(details.name));
      }
      setFormError(registrationError(error));
    } finally {
      setSaving(false);
    }
  }

  async function saveEmail(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setFormError(''); report('');
    try {
      const {email, confirmEmail} = field(event);
      await correctEmail({id:patient.id, email, confirmEmail});
      emailDraft.clear();setEditingEmail('');
      report('The next activation request will use the updated email.');
    } catch (error) {
      setFormError(registrationError(error));
    } finally {
      setSaving(false);
    }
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
      requestDraft.clear();report('Request sent to Head Nurse. Waiting for bed.');
    } catch (error) {
      report(error.message);
    }
  }

  async function temporaryRecord() {
    if (saving) return;
    setSaving(true); setFormError(''); setInvalid(''); report('');
    try {
      const id = await update(patients => {
        const id = nextId(patients);
        return {id, patients:[...patients, {id, name:'Unidentified patient '+id, temporary:true}]};
      });
      select(id);
      report('Temporary ID ' + id + '. Search this ID later to complete identification.');
    } catch(error) {
      report(registrationError(error));
    } finally {
      setSaving(false);
    }
  }

  const registrationForm = (!patient || patient.temporary) && (!registrationOnly || registerPatient || !s.patients.length) && <form {...registerDraft.props} onSubmit={register} noValidate className="reg-form"
    onChange={() => {setFormError('');setInvalid('');}}>
    <Field label="Full name"><input name="name" required maxLength={80} aria-invalid={invalid==='name'} placeholder="Enter full name" /></Field>
    <div className="reg-fields">
      <Field label="Age"><input name="age" type="number" min="0" max="120" required aria-invalid={invalid==='age'} placeholder="Years" /></Field>
      <Field label="Gender (optional)">
        <select name="gender"><option>Unspecified</option><option>Female</option><option>Male</option><option>Other</option></select>
      </Field>
    </div>
    <Field label="Contact phone"><input name="phone" type="tel" required maxLength={24} aria-invalid={invalid==='phone'} placeholder="Enter contact number" /></Field>
    <Field label={registerPatient ? 'Email for Patient Portal activation' : registrationOnly ? 'Approved test inbox for activation' : 'Email for Patient Portal activation (optional)'}>
      <input name="email" type="email" autoComplete="email" required={Boolean(registrationOnly || registerPatient)} maxLength={254} aria-invalid={invalid==='email'} placeholder="patient@example.com" />
    </Field>
    {registerPatient && <Field label="Confirm patient email"><input name="confirmEmail" type="email" autoComplete="off" required maxLength={254} aria-invalid={invalid==='confirmEmail'} /></Field>}
    {formError && <p role="alert" className="notice">{formError}</p>}
    <button type="submit" disabled={saving}>{saving?'Saving…':patient?'Complete identification':'Register patient'}</button>
  </form>;

  return <section className="reg-workspace" aria-label="Patient registration">
    <header className="reg-header">
      <div><h2>Identify the patient</h2><p>{registrationOnly ? (registerPatient ? 'Register patients and confirm their activation email.' : 'Register one fictional patient for the cloud activation test.') : 'Find or register a patient, then record clinical authorization for admission.'}</p></div>

    </header>
    {message && <Notice>{message}</Notice>}
    {!patient ? <>
      <div className="reg-grid">
        <div className="reg-lookup">
        <section className="reg-card">
          <div className="reg-card-heading"><span className="reg-icon"><Search size={23} aria-hidden="true"/></span><div><h3>Find an existing patient</h3><p>Check for an existing record before creating a new one.</p></div></div>
          <form onSubmit={search} className="reg-form">
            <Field label="Patient name, hospital ID or phone number">
              <input name="id" type="search" required value={searchText} placeholder="Name, P-1001 or phone"
                onChange={event => {setSearchText(event.target.value);setQuery('');setShowAll(false);setPage(0);report('');}} />
            </Field>
            <button><Search size={17} aria-hidden="true"/> Search patient</button>
          </form>
          <div className="reg-browse"><div><strong>Patient directory</strong><p>Browse all saved records and select a patient.</p></div>
            <button type="button" className="outline" aria-expanded={showAll} onClick={() => {setShowAll(!showAll);setSearchText('');setQuery('');setPage(0);report('');}}>
              <UsersRound size={17} aria-hidden="true"/>{showAll ? 'Hide all records' : 'View all records'}
            </button>
          </div>
        </section>
      {(showAll || query) && <section className="reg-card reg-directory" aria-label={showAll ? 'All patient records' : 'Search results'}>
        <div className="reg-card-heading"><span className="reg-icon"><UsersRound size={23} aria-hidden="true"/></span><div><h3>{showAll ? 'All patient records' : 'Search results'}</h3><p>{listed.length} {listed.length === 1 ? 'record' : 'records'}</p></div></div>
        {listed.length ? <>
          <Table headers={showAll ? ['Name','Hospital ID','Status','Action'] : ['Name','Hospital ID','Age','Phone','Action']}
            rows={listed.slice(displayPage * 10, displayPage * 10 + 10).map(p => [
              p.name, p.id, ...(showAll ? [p.temporary ? 'Temporary ID' : 'Registered'] : [p.age ?? '-',p.phone || 'Not recorded']),
              <button className="outline" aria-label={'Select ' + p.name + ' ' + p.id}
                onClick={() => {select(p.id);report('Patient found');setQuery('');setShowAll(false);}}>Select patient</button>
            ])}/>
          {lastPage > 0 && <div className="reg-pagination">
            <button className="outline" type="button" disabled={displayPage === 0} onClick={() => setPage(displayPage - 1)}>Previous</button>
            <span>Page {displayPage + 1} of {lastPage + 1}</span>
            <button className="outline" type="button" disabled={displayPage === lastPage} onClick={() => setPage(displayPage + 1)}>Next</button>
          </div>}
        </> : <Notice>{/^[+\d ().-]+$/.test(query) && digits(query).length < 5
          ? 'Enter at least five digits to search by phone prefix.'
          : 'No matching patients. Check the spelling or number before registering a new patient.'}</Notice>}
      </section>}
        </div>
        <section className="reg-card">
          <div className="reg-card-heading"><span className="reg-icon"><UserRoundPlus size={23} aria-hidden="true"/></span><div><h3>Register a new patient</h3><p>Create a record only if the patient is not already registered.</p></div></div>
          {registrationForm || (registrationOnly && <Notice>The fictional pilot registration is already saved.</Notice>)}
        </section>
      </div>
      {!registrationOnly && !registerPatient && <section className="reg-emergency"><AlertCircle size={23} aria-hidden="true"/><div><h3>Emergency admission</h3><p>Emergency care can begin immediately. If identity is unknown, use one temporary ID until details are available.</p></div>
        <button type="button" className="outline" onClick={temporaryRecord} disabled={saving}>Create emergency ID</button>
      </section>}
    </> : <>
      <section className="reg-card reg-saved">
        <div className="reg-card-heading"><span className="reg-icon"><ClipboardCheck size={23} aria-hidden="true"/></span><div><h3>{patient.temporary ? 'Temporary patient record' : 'Saved patient record'}</h3><p>{registrationOnly ? 'Use this hospital ID on the patient activation page.' : 'Continue to clinical authorization or find another patient.'}</p></div></div>
        <div className="reg-patient-title"><strong>{patient.name}</strong><Tag>{patient.id}</Tag></div>
        {!patient.temporary && <dl className="reg-patient-details">
          <div><dt>Age</dt><dd>{patient.age ?? 'Not recorded'}</dd></div>
          <div><dt>Gender</dt><dd>{patient.gender || 'Unspecified'}</dd></div>
          <div><dt>Contact phone</dt><dd>{patient.phone || 'Not recorded'}</dd></div>
          <div><dt>Email</dt><dd>{patient.email || 'Not recorded'}</dd></div>
        </dl>}
        {correctEmail && patient.activated === false && (editingEmail === patient.id ?
          <form {...emailDraft.props} className="reg-form" onSubmit={saveEmail}>
            <Field label="New activation email"><input name="email" type="email" required maxLength={254} /></Field>
            <Field label="Confirm new activation email"><input name="confirmEmail" type="email" required maxLength={254} /></Field>
            {formError && <p role="alert" className="notice">{formError}</p>}
            <button disabled={saving}>Save email correction</button>
          </form> : <button type="button" className="outline" onClick={() => {setEditingEmail(patient.id);setFormError('');}}>Correct email</button>)}
        <button className="outline" disabled={saving} onClick={() => {select('');report('');setFormError('');setInvalid('');setQuery('');setSearchText('');setShowAll(false);setPage(0);}}>
          <ArrowLeft size={17} aria-hidden="true"/> Find another patient
        </button>
      </section>
      {patient.temporary && <section className="reg-card"><div className="reg-card-heading"><span className="reg-icon"><UserRoundPlus size={23} aria-hidden="true"/></span><div><h3>Complete identification</h3><p>Keep the existing temporary hospital ID.</p></div></div>{registrationForm}</section>}
      {!registrationOnly && <section className="reg-card">
        <div className="reg-card-heading"><span className="reg-icon"><ClipboardCheck size={23} aria-hidden="true"/></span><div><h3>Clinical authorization</h3><p>Record the admission instruction from clinical staff.</p></div></div>
        {bed ? <Notice>Already admitted · {bed.ward} · {bed.id}</Notice> : waiting ? <>
          <p className="empty">{waiting.type} · {allocationLabel(s, waiting)}</p>
          <button onClick={() => openQueue(selected)}>Review admission</button>
        </> : <form {...requestDraft.props} key={selected} onSubmit={record} className="reg-form">
          <p className="empty">Contact the clinical team if authorization is unclear.</p>
          <Field label="Admission type"><select name="type" defaultValue={patient.temporary || emergencyId === selected ? 'Emergency' : 'Routine'}>
            {!patient.temporary && <option>Routine</option>}<option>Emergency</option>
          </select></Field>
          <Field label="Admission date and time"><input name="time" type="datetime-local" required defaultValue={localTime()} /></Field>
          <Field label="Clinical instruction or reference (optional)"><textarea name="reference" rows={2} maxLength={500} /></Field>
          <label><span><input type="checkbox" name="authorized" required style={{width:'auto'}} /> Clinical staff have authorized inpatient admission.</span></label>
          <button>Send bed request to Head Nurse</button>
        </form>}
      </section>}
    </>}
  </section>;
}

function Admissions({ s, selected, select }) {
  const waiting = pending(s);
  const order = waiting.find(a => a.patient === selected) || waiting[0];
  const admitted = s.admissions.filter(a => a.bed && !a.released);
  return <Panel title="Admissions" sub="Track the request. Head Nurse allocates a verified bed and confirms admission.">
    {order ? <>
      <PatientPicker pending label="Pending admission"
        assigned={waiting.map(a=>({stayId:a.id,patient:a.patient,patientName:patientName(s,a.patient),contextLabel:a.type,contextDetail:allocationLabel(s,a)}))}
        admission={{stayId:order.id,patient:order.patient,patientName:patientName(s,order.patient),contextLabel:order.type,contextDetail:allocationLabel(s,order)}}
        onSelect={id=>{const next=waiting.find(a=>a.id===id);if(next)select(next.patient);}}/>
      <Notice>{allocationLabel(s, order)}</Notice>
      <p>{order.type} · {order.time.replace('T',' ')} · Manual clinical authorization</p>
      <p>{order.reference || [order.doctor, order.instruction].filter(Boolean).join(' · ')}</p>
      <p className="empty">No further confirmation is required from Reception.</p>
    </> : <p className="empty">No pending admissions.</p>}
    <h3>Confirmed admissions</h3>
    <Table headers={['Patient','Ward / room','Bed','Nurse assignment','Discharge status']} empty="No confirmed admissions."
      rows={admitted.map(a=>[patientLabel(s,a.patient),locationLabel(a),a.bed,a.request?.nurse || 'Awaiting Head Nurse assignment',
        <DischargeStatus key={a.id} patient={a.patient} stayId={a.id}/>])}/>
    <h3>Completed discharges</h3>
    <Table headers={['Patient','Former bed','Discharged']} empty="No completed discharges."
      rows={s.admissions.filter(a=>a.dischargedAt).map(a=>[patientLabel(s,a.patient),a.bed,a.dischargedAt.toDate().toLocaleString()])}/>
    <h3>Cancelled requests</h3><Table headers={['Patient','Type','Reason']} rows={s.admissions.filter(a=>a.cancelled).map(a=>[patientLabel(s,a.patient),a.type,a.cancellationReason])}/>
  </Panel>;
}

function NurseAssignmentStatus({ order }) {
  const nurse = order.request?.nurse;
  return <Notice>{nurse ? 'Assigned nurse (Head Nurse): ' + nurse :
    'Admission confirmed. Notify the ward team separately; Head Nurse assigns the receiving nurse.'}</Notice>;
}
function AssignedBeds({ s }) {
  const [selected, select] = useState('');
  const order = s.admissions.find(a => a.id === selected && !a.released);
  const assigned = order && occupiedBy(s, order.patient);

  return <Panel title="Assigned beds" sub="View bed status and the Head Nurse assignment. Beds are released through discharge.">
    {assigned && <div key={order.id}>
      <strong>{patientLabel(s, order.patient)} · {assigned.ward} · Room {assigned.room} · {assigned.id}</strong>
      <p>{order.type} · {order.time.replace('T', ' ')}</p>
      <p>{order.reference || [order.doctor, order.instruction].filter(Boolean).join(' · ')}</p>
      <NurseAssignmentStatus order={order} />
    </div>}
    <Table headers={['Bed','Ward','Room','Status','Patient','Action']}
      rows={s.beds.map(b => {
        const stay = s.admissions.find(a => a.bed === b.id && a.patient === b.patient && !a.released);
        return [b.id,b.ward,b.room,<Tag>{b.status}</Tag>,b.patient ? patientLabel(s,b.patient) : '—',
          stay ? <button className="outline" onClick={() => select(stay.id)}>View admission</button> : '—'];
      })} />
  </Panel>;
}

export function Reception({ s, update, staffId, registrationOnly = false, registerPatient, correctEmail }) {
  const section = useContext(SectionContext);
  const [selected, select] = useState('');
  function openQueue(patient) {
    select(patient);
    location.hash = '/reception/admissions';
  }

  switch (section) {
    case 'patient-registration':
      return <Registration s={s} update={update} openQueue={openQueue} staffId={staffId} registrationOnly={registrationOnly}
        registerPatient={registerPatient} correctEmail={correctEmail} />;
    case 'admissions':
      return <Admissions s={s} selected={selected} select={select} staffId={staffId} />;
    case 'assigned-beds':
      return <AssignedBeds s={s} />;
    default:
      return <Overview s={s} />;
  }
}


