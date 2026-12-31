import {clearDraft,draftKey,useDraftForm,useDraftState} from '../../formDrafts.js';
import React, {useContext, useState} from 'react';
import {Field, Notice, Panel, Table, Tag, SectionContext} from '../../components.jsx';
import {History, PatientChart, RecordForm, VitalHistory} from '../ClinicalRecords.jsx';
import {OverviewCard, OverviewLink} from '../OverviewCard.jsx';
import {LAB_RESULTS_ENABLED} from '../../features.js';
import {demoMedicines} from '../../demoMedicines.js';
import {issuePrescription} from '../../prescriptions.js';
import {DischargePage} from '../Discharge.jsx';
import {
  PrescriptionComposer,
  DoctorPrescriptionHistory,
  catalogMatch,
  prescriptionStatusLabel,
  prescriptionStatusTone,
  useDoctorPrescriptions,
} from '../PrescriptionSheet.jsx';
import {HandwritingPad, DoctorHandwrittenSheets} from '../HandwrittenPrescription.jsx';

function Issue({rx,profile,patientName,initialQuantity,onIssued}) {
  const [busy,setBusy]=useState(false);
  const [error,report]=useState('');
  const qtyKey=draftKey(profile.uid,'issue-quantity',rx.patient,rx.stayId,rx.id);
  const [quantity,setQuantity]=useDraftState(qtyKey,()=>initialQuantity?String(initialQuantity):'');
  const schedule=useDraftForm(draftKey(profile.uid,'issue-times',rx.patient,rx.stayId,rx.id),['scheduledTime']);
  const [confirmed,setConfirmed]=useState(false);

  if(rx.status!=='Draft') {
    const label=prescriptionStatusLabel(rx);
    return <div className="rx-issued-meta">
      <Tag tone={prescriptionStatusTone(label)}>{label}</Tag>
      <span>{rx.quantity} units · Sent {rx.issuedAt?.toDate?.().toLocaleString() || ''}</span>
      {rx.dispensedAt && <span>{rx.pharmacist} · {rx.dispensedAt.toDate().toLocaleString()}</span>}
    </div>;
  }

  const authorMismatch=rx.authorUid!==profile.uid;
  const {exact,suggested}=catalogMatch(rx.medicine);
  const unavailableReason=authorMismatch
    ? 'Issuance unavailable: only the drafting doctor ('+rx.authorName+') can sign and send this draft.'
    : !exact
      ? 'Issuance unavailable: "'+rx.medicine+'" does not match any supported Pharmacy catalog item.'+(suggested ? ' Exact catalog name: "'+suggested.name+'".' : '')+' Draft a new order using an exact catalog medicine to send to Pharmacy.'
      : '';

  async function submit(event) {
    event.preventDefault();
    if(busy || unavailableReason) return;
    const fields=new FormData(event.currentTarget);
    const qty=Number(fields.get('quantity'));
    if(!Number.isInteger(qty) || qty<1 || qty>100){
      report('Enter a whole quantity between 1 and 100 units.');
      return;
    }
    if(!confirmed){
      report('Confirm that you reviewed the patient, medicine, instructions, and quantity before sending.');
      return;
    }
    const times=fields.getAll('scheduledTime').filter(Boolean).map(value=>new Date(value)).sort((a,b)=>a-b);
    if(times.some((time,i)=>!Number.isFinite(+time) || time<=new Date() || +time===+times[i-1])){
      report('Use distinct future dates and times.');
      return;
    }
    setBusy(true);
    report('');
    try {
      await issuePrescription(rx,qty,profile,times,patientName);
      schedule.clear();clearDraft(qtyKey);onIssued?.(rx,qty);
    } catch (err) {
      report(err?.code==='permission-denied'
        ? 'Issuance denied. Verify you are the assigned treating doctor, the medicine matches the catalog, quantity is 1–100, and discharge has not been finalized.'
        : 'Unable to send to Pharmacy. Check the draft, quantity, and your current assignment.');
    } finally {setBusy(false);}
  }

  const statusText=busy?'Sending':prescriptionStatusLabel(rx);
  return <form {...schedule.props} onSubmit={submit} className="rx-issue-form">
    <div className="rx-status">
      <Tag tone={prescriptionStatusTone(statusText)}>{statusText}</Tag>
      {exact && <span>Catalog batch: {exact.batch}</span>}
    </div>
    {unavailableReason ? <>
      <p role="alert" className="rx-unavailable-reason">{unavailableReason}</p>
      <button type="button" disabled>Sign &amp; Send to Pharmacy</button>
    </> : <>
      <Field label="Required quantity (units, 1–100)">
        <input type="number" name="quantity" min="1" max="100" step="1" required disabled={busy}
          value={quantity} onChange={e=>{setQuantity(e.target.value);report('');}} placeholder="Enter whole units"/>
      </Field>
      <details><summary>Optional nurse schedule</summary>
        <p>Only enter documented times. Local time ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>
        {[1,2,3].map(i=><Field key={i} label={'Time '+i}><input name="scheduledTime" type="datetime-local" disabled={busy}/></Field>)}
      </details>
      <label className="rx-confirm-check">
        <input type="checkbox" required checked={confirmed} disabled={busy}
          onChange={e=>{setConfirmed(e.target.checked);report('');}}/>
        <span>I reviewed {patientName || rx.patient}, {rx.medicine}, and this quantity.</span>
      </label>
      <button type="submit" disabled={busy}>{busy?'Sending…':'Sign & Send to Pharmacy'}</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </form>;
}

function StructuredOrders({profile,admission}) {
  const {rows,error}=useDoctorPrescriptions(admission);
  const [draftQuantities,setDraftQuantities]=useDraftState(draftKey(profile.uid,'draft-quantities',admission.patient,admission.stayId),{});
  const [confirmation,setConfirmation]=useState('');
  const drafts=(rows||[]).filter(r=>r.status==='Draft');

  function handleDraftSaved(quantities){
    setDraftQuantities(old=>({...old,...quantities}));
    setConfirmation('');
  }

  function handleIssued(rx,qty){
    setDraftQuantities(old=>{
      const next={...old};
      delete next[rx.id];
      return next;
    });
    setConfirmation('Signed and sent to Pharmacy: '+rx.medicine+' ('+qty+' units) for '+(admission.patientName||admission.patient)+'.');
  }

  return <section className="rx-structured-section" aria-labelledby="rx-structured-heading">
    <header className="rx-structured-header">
      <div>
        <h3 id="rx-structured-heading">Structured Pharmacy orders (optional)</h3>
        <p className="empty">Use this separate workflow for catalog medicines to be dispensed by Pharmacy. Handwritten sheets remain separate patient-facing documents.</p>
      </div>
      <p className="empty">Supported catalog: {demoMedicines.map(m=>m.name).join(', ')}</p>
    </header>
    {confirmation && <Notice>{confirmation}</Notice>}
    <PrescriptionComposer key={admission.stayId} profile={profile} admission={admission} onDraftSaved={handleDraftSaved}/>
    <section className="rx-draft-review" aria-labelledby="rx-review-heading">
      <h3 id="rx-review-heading">Drafts pending review ({drafts.length})</h3>
      {error ? <Notice>Draft prescriptions unavailable. Check your current treating assignment.</Notice>
        : rows===null ? <p role="status">Loading draft prescriptions…</p>
        : !drafts.length ? <p className="empty">No pending structured drafts for this admission. Save a draft above to review and send it to Pharmacy.</p>
        : drafts.map(rx=><article className="rx-paper rx-review-card" key={rx.id}>
          <div className="rx-body">
            <div className="rx-saved-row">
              <div>
                <p className="rx-line-index">Draft order · {admission.patientName || admission.patient} ({admission.patient})</p>
                <h4>{rx.medicine}</h4>
                <p className="rx-instructions">{rx.instructions}</p>
                <p className="empty">Drafted by {rx.authorName}{rx.recordedAt?.toDate ? ' · '+rx.recordedAt.toDate().toLocaleString() : ''}</p>
              </div>
              <div className="rx-order-action">
                <Issue key={rx.id} rx={rx} profile={profile} patientName={admission.patientName}
                  initialQuantity={draftQuantities[rx.id]} onIssued={handleIssued}/>
              </div>
            </div>
          </div>
        </article>)}
    </section>
    <DoctorPrescriptionHistory admission={admission} rows={rows} error={error}
      renderAction={rx=>rx.status==='Draft'
        ? <Tag tone="amber">Pending review above</Tag>
        : <Issue key={rx.id} rx={rx} profile={profile} patientName={admission.patientName}/>}/>
  </section>;
}

export function Doctor({profile,assigned}) {
  const section = useContext(SectionContext);
  if (section === 'discharge') return <DischargePage assigned={assigned} profile={profile} role="doctor"/>;
  const clinicalWorkCard = <OverviewCard title="Clinical work" message={assigned.length
    ? 'Review nurse observations, record notes, or manage prescriptions for your assigned patients.'
    : 'Charts and prescriptions are available once you have an active assignment.'}>
    <div className="overview-actions">
      <OverviewLink role="doctor" page="clinical-records" primary>Open clinical records</OverviewLink>
      <OverviewLink role="doctor" page="prescriptions">View prescriptions</OverviewLink>
    </div>
  </OverviewCard>;
  if (section === 'overview') return <>
    <OverviewCard title="Current treating assignments" sub={profile.name}
      metrics={[["Assigned patients", assigned.length], ["Wards", new Set(assigned.map(a=>a.ward).filter(Boolean)).size]]}
      message={!assigned.length && 'No patients are currently assigned to you.'}>
      <OverviewLink role="doctor" page="assigned-patients">View assigned patients</OverviewLink>
    </OverviewCard>
    {LAB_RESULTS_ENABLED ? <div className="two">
      {clinicalWorkCard}
      <OverviewCard title="Laboratory updates" message="No linked lab results. Laboratory records are disconnected.">
        <OverviewLink role="doctor" page="lab-results">View lab results</OverviewLink>
      </OverviewCard>
    </div> : clinicalWorkCard}
  </>;
  return <>
    <Panel title="Assigned patients" sub={profile.name+' · '+profile.email+' · Current treating assignments only'}>
      <Table headers={['Patient','Hospital ID','Ward','Bed']}
        rows={assigned.map(a=>[a.patientName,a.patient,a.ward,a.bed])}
        empty="No patients are currently assigned to you." />
    </Panel>
    <Panel title="Clinical records" sub="Current admission only · Fictional records">
      <PatientChart assigned={assigned} enhanced>{admission=><>
        <VitalHistory admission={admission} doctor={profile}/>
        <div className="doctor-note-editor"><h3>Doctor notes</h3>
        <RecordForm profile={profile} admission={admission} kind="notes" action="Save note" success="Note saved."
          parse={({note})=>note.trim()?{note:note.trim()}:'Enter a note.'}>
          <Field label="Clinical note"><textarea name="note" required rows="8" maxLength={1200} placeholder="Write the clinical note here..."/></Field>
        </RecordForm></div>
        <History admission={admission} kind="notes" headers={['Note']} cells={r=>[r.note]}/>
      </>}</PatientChart>
    </Panel>
    {LAB_RESULTS_ENABLED && <Panel title="Lab results" sub="Laboratory records are not connected to these admissions.">
      <p className="empty">No linked results available.</p>
    </Panel>}
    <Panel title="Prescriptions" sub="Fictional orders · Handwritten sheets remain separate from structured Pharmacy orders.">
      <PatientChart assigned={assigned} enhanced>{admission=><>
        <HandwritingPad key={admission.stayId} profile={profile} admission={admission}/>
        <DoctorHandwrittenSheets admission={admission}/>
        <StructuredOrders key={'structured-'+admission.stayId} profile={profile} admission={admission}/>
      </>}</PatientChart>
    </Panel>
  </>;
}
