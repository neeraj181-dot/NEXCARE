import React, {useContext,useState} from 'react';
import {CheckCircle2, Plus} from 'lucide-react';
import { Field, Panel, Table, SectionContext } from '../../components.jsx';
import { PatientChart, RecordForm, VitalHistory } from '../ClinicalRecords.jsx';
import {OverviewCard, OverviewLink} from '../OverviewCard.jsx';
import {WardSafety, useWardSafety} from './WardSafety.jsx';
import {DischargePage} from '../Discharge.jsx';
import MedicationAdministration from './MedicationAdministration.jsx';
import './nursing-records.css';

const readings = [
  ['temperatureC','Temperature','°C',10,50,0.1],
  ['pulseBpm','Pulse','bpm',0,400],
  ['breathsPerMin','Respiratory rate','breaths/min',0,200],
  ['systolic','Systolic BP','mmHg',0,400],
  ['diastolic','Diastolic BP','mmHg',0,300],
  ['spo2','SpO₂','%',0,100]
];

function parseVitals(fields) {
  const values = Object.fromEntries(readings.map(([name])=>[name,Number(fields[name])]));
  if (values.systolic < values.diastolic) return 'Check the systolic and diastolic values.';
  return {...values,notes:fields.notes.trim()};
}

function ObservationEditor({profile,admission}) {
  const [editor,setEditor]=useState('open');
  if(editor!=='open') return <div className="nursing-observation-complete">
    {editor==='saved' && <p role="status"><CheckCircle2 size={19} aria-hidden="true"/> Vital signs saved.</p>}
    {editor==='closed' && <span className="nursing-observation-closed">Vital signs form closed.</span>}
    <button type="button" className="outline" onClick={()=>setEditor('open')}><Plus size={17} aria-hidden="true"/> {editor==='saved'?'Record another observation':'Open vital signs'}</button>
  </div>;
  return <section className="nursing-observation" aria-labelledby="nursing-observation-heading">
    <header><h3 id="nursing-observation-heading">New observation</h3><p>{profile.name} · Time recorded on save</p></header>
    <RecordForm profile={profile} admission={admission} kind="observations" parse={parseVitals}
      action="Save vital signs" success="Vital signs saved." savingLabel="Saving vital signs…"
      onSaved={()=>setEditor('saved')} onClose={()=>setEditor('closed')}>
      <div className="nursing-vitals-grid">
        {readings.map(([name,label,unit,min,max,step=1])=><Field key={name}
          label={<span>{label} <small>({unit})</small></span>}>
          <input type="number" name={name} required min={min} max={max} step={step}/>
        </Field>)}
      </div>
      <Field label="Notes (optional)"><textarea name="notes" rows="2" maxLength={500}/></Field>
    </RecordForm>
  </section>;
}

export function Nurse({profile, assigned}) {
  const section = useContext(SectionContext);
  const safety = useWardSafety(profile.ward);
  if (section === 'discharge') return <DischargePage assigned={assigned} profile={profile} role="nurse"/>;
  const pendingAlerts = safety.alerts?.filter(alert => !alert.acknowledgedAt).length;
  if (section === 'overview') return <>
    <OverviewCard title="Current assignments" sub={profile.name}
      metrics={[["Ward", profile.ward], ["Assigned patients", assigned.length]]}
      message={!assigned.length && 'No patients are currently assigned to you.'}>
      <OverviewLink role="nurse" page="assigned-patients" primary>View assigned patients</OverviewLink>
    </OverviewCard>
    <div className="two">
      <OverviewCard title="Vital signs" message={assigned.length
        ? 'Open an assigned patient’s chart to record vitals or review past readings.'
        : 'Nursing charts are available once you have an active assignment.'}>
        <OverviewLink role="nurse" page="nursing-records">Open nursing records</OverviewLink>
      </OverviewCard>
      <OverviewCard title="Ward safety" sub={safety.status} message={safety.feedError ? 'Ward alerts are unavailable.' :
        pendingAlerts === undefined ? 'Checking ward alerts…' : pendingAlerts ? `${pendingAlerts} unacknowledged ${pendingAlerts === 1 ? 'alert' : 'alerts'}.` : 'No unacknowledged alerts.'}>
        <OverviewLink role="nurse" page="safety-alerts">View safety alerts</OverviewLink>
      </OverviewCard>
    </div>
  </>;
  return <>
    <Panel title="Assigned patients" sub={[profile.name, profile.ward, profile.email].join(' · ')}>
      <Table headers={['Patient','Hospital ID','Bed','Ward']}
        rows={assigned.map(a => [a.patientName, a.patient, a.bed, a.ward])}
        empty="No patients are currently assigned to you." />
    </Panel>
    <WardSafety profile={profile} safety={safety} />
    <Panel id="nursing-records" title="Patient chart">
      <div className="nursing-records">
        <PatientChart assigned={assigned} label="Assigned patient" enhanced>{admission=><>
          <dl className="nursing-patient-context">
            <div><dt>Patient</dt><dd>{admission.patientName || admission.patient}</dd></div>
            <div><dt>Hospital ID</dt><dd>{admission.patient}</dd></div>
            <div><dt>Location</dt><dd>{admission.ward} · {admission.bed}</dd></div>
          </dl>
          <ObservationEditor key={admission.stayId} profile={profile} admission={admission}/>
          <section className="nursing-record-section" aria-label="Vital signs history">
            <VitalHistory admission={admission}/>
          </section>
          <section className="nursing-record-section nursing-medication" aria-label="Medication administration">
            <MedicationAdministration admission={admission} profile={profile}/>
          </section>
        </>}</PatientChart>
      </div>
    </Panel>
  </>;
}
