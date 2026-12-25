import React, {useContext} from 'react';
import {Field, Panel, Table, SectionContext} from '../../components.jsx';
import {History, PatientChart, RecordForm, VitalHistory} from '../ClinicalRecords.jsx';
import {OverviewCard, OverviewLink} from '../OverviewCard.jsx';
import {demoMedicines} from '../../demoMedicines.js';
import {issuePrescription} from '../../prescriptions.js';

function Issue({rx,profile}) {
  const [busy,setBusy]=React.useState(false);
  const [error,report]=React.useState('');
  if(rx.status!=='Draft') return <>{rx.status} · {rx.quantity} units<br/>
    Issued {rx.issuedAt.toDate().toLocaleString()}
    {rx.dispensedAt && <><br/>{rx.pharmacist} · {rx.dispensedAt.toDate().toLocaleString()}</>}</>;
  if(rx.authorUid!==profile.uid) return 'Draft · Original author only';
  if(!demoMedicines.some(m=>m.name===rx.medicine)) return 'Draft · Outside demo inventory';
  async function submit(event) {
    event.preventDefault();
    if(busy) return;
    setBusy(true);
    try {
      const fields=new FormData(event.currentTarget);
      const times=fields.getAll('scheduledTime').filter(Boolean).map(value=>new Date(value)).sort((a,b)=>a-b);
      if(times.some((time,i)=>!Number.isFinite(+time) || time<=new Date() || +time===+times[i-1]))
        return report('Use distinct future dates and times.');
      await issuePrescription(rx,Number(fields.get('quantity')),profile,times);
    } catch {
      report('Unable to issue. Check the draft, quantity and assignment.');
    } finally {setBusy(false);}
  }
  return <form onSubmit={submit}>
    <Field label="Draft · Units"><input type="number" name="quantity" min="1" max="100" step="1" required/></Field>
    <details><summary>Optional nurse schedule</summary>
      <p>Only enter documented times. Issuing shares these reminders with the patient. Local time ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>
      {[1,2,3].map(i=><Field key={i} label={'Time '+i}><input name="scheduledTime" type="datetime-local"/></Field>)}
    </details>
    <button disabled={busy}>{busy?'Issuing…':'Sign and issue'}</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}

function prescription({medicine,instructions}) {
  if (!medicine.trim() || !instructions.trim()) return 'Complete both fields.';
  return {medicine:medicine.trim(), instructions:instructions.trim(), status:'Draft'};
}

export function Doctor({profile,assigned}) {
  const section = useContext(SectionContext);
  if (section === 'overview') return <>
    <OverviewCard title="Current treating assignments" sub={profile.name}
      metrics={[["Assigned patients", assigned.length], ["Wards", new Set(assigned.map(a=>a.ward).filter(Boolean)).size]]}
      message={!assigned.length && 'No patients are currently assigned to you.'}>
      <OverviewLink role="doctor" page="assigned-patients">View assigned patients</OverviewLink>
    </OverviewCard>
    <div className="two">
      <OverviewCard title="Clinical work" message={assigned.length
        ? 'Review nurse observations, record notes, or manage prescriptions for your assigned patients.'
        : 'Charts and prescriptions are available once you have an active assignment.'}>
        <div className="overview-actions">
          <OverviewLink role="doctor" page="clinical-records" primary>Open clinical records</OverviewLink>
          <OverviewLink role="doctor" page="prescriptions">View prescriptions</OverviewLink>
        </div>
      </OverviewCard>
      <OverviewCard title="Laboratory updates" message="No linked lab results. Laboratory records are disconnected.">
        <OverviewLink role="doctor" page="lab-results">View lab results</OverviewLink>
      </OverviewCard>
    </div>
  </>;
  return <>
    <Panel title="Assigned patients" sub={profile.name+' · '+profile.email+' · Current treating assignments only'}>
      <Table headers={['Patient','Hospital ID','Ward','Bed']}
        rows={assigned.map(a=>[a.patientName,a.patient,a.ward,a.bed])}
        empty="No patients are currently assigned to you." />
    </Panel>
    <Panel title="Clinical records" sub="Current admission only · Fictional records">
      <PatientChart assigned={assigned}>{admission=><>
        <VitalHistory admission={admission} doctor={profile}/>
        <h3>Doctor notes</h3>
        <RecordForm profile={profile} admission={admission} kind="notes" action="Save note" success="Note saved."
          parse={({note})=>note.trim()?{note:note.trim()}:'Enter a note.'}>
          <Field label="Clinical note"><textarea name="note" required rows="3" maxLength={1200}/></Field>
        </RecordForm>
        <History admission={admission} kind="notes" headers={['Note']} cells={r=>[r.note]}/>
      </>}</PatientChart>
    </Panel>
    <Panel title="Lab results" sub="Laboratory records are not connected to these admissions.">
      <p className="empty">No linked results available.</p>
    </Panel>
    <Panel title="Prescriptions" sub="Fictional orders · Signing sends the full quantity to Pharmacy under your account.">
      <PatientChart assigned={assigned}>{admission=><>
        <RecordForm profile={profile} admission={admission} kind="prescriptions" action="Save draft"
          success="Prescription draft saved." parse={prescription}>
          <Field label="Sample medicine"><select name="medicine" required defaultValue="">
            <option value="">Choose a fictional item</option>
            {demoMedicines.map(m=><option key={m.batch}>{m.name}</option>)}
          </select></Field>
          <Field label="Fictional instructions"><textarea name="instructions" rows="2" required maxLength={300}/></Field>
        </RecordForm>
        <History admission={admission} kind="prescriptions" headers={['Medicine','Instructions','Status']}
          cells={r=>[r.medicine,r.instructions,<Issue key={r.id} rx={r} profile={profile}/>]}/>
      </>}</PatientChart>
    </Panel>
  </>;
}
