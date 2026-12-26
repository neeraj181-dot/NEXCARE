import React, {useContext} from 'react';
import { Field, Panel, Table, SectionContext } from '../../components.jsx';
import { PatientChart, RecordForm, VitalHistory } from '../ClinicalRecords.jsx';
import {OverviewCard, OverviewLink} from '../OverviewCard.jsx';
import {WardSafety, useWardSafety} from './WardSafety.jsx';
import {DischargePage} from '../Discharge.jsx';
import MedicationAdministration from './MedicationAdministration.jsx';

const readings = [
  ['temperatureC','Temperature (°C)',10,50,0.1],
  ['pulseBpm','Pulse (bpm)',0,400],
  ['breathsPerMin','Respiratory rate (breaths/min)',0,200],
  ['systolic','Systolic BP (mmHg)',0,400],
  ['diastolic','Diastolic BP (mmHg)',0,300],
  ['spo2','SpO₂ (%)',0,100]
];

function parseVitals(fields) {
  const values = Object.fromEntries(readings.map(([name])=>[name,Number(fields[name])]));
  if (values.systolic < values.diastolic) return 'Check the systolic and diastolic values.';
  return {...values,notes:fields.notes.trim()};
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
        pendingAlerts === undefined ? 'Checking ward alerts…' : pendingAlerts ? `${pendingAlerts} unacknowledged demo ${pendingAlerts === 1 ? 'alert' : 'alerts'}.` : 'No unacknowledged demo alerts.'}>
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
    <Panel title="Nursing records" sub="Vital signs and medication administration · Time recorded automatically on save">
      <PatientChart assigned={assigned}>{admission=><>
        <h3>New observation · {profile.name}</h3>
        <RecordForm profile={profile} admission={admission} kind="observations" parse={parseVitals}
          action="Save vital signs" success="Vital signs saved.">
          {readings.map(([name,label,min,max,step=1])=><Field key={name} label={label}>
            <input type="number" name={name} required min={min} max={max} step={step}/>
          </Field>)}
          <Field label="Notes (optional)"><textarea name="notes" rows="2" maxLength={500}/></Field>
        </RecordForm>
        <VitalHistory admission={admission}/>
        <MedicationAdministration admission={admission} profile={profile}/>
      </>}</PatientChart>
    </Panel>
  </>;
}
