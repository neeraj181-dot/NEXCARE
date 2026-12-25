import React from 'react';
import { Field, Panel, Table } from '../../components.jsx';
import { PatientChart, RecordForm, VitalHistory } from '../ClinicalRecords.jsx';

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
  return <>
    <Panel title="Assigned patients" sub={[profile.name, profile.ward, profile.email].join(' · ')}>
      <Table headers={['Patient','Hospital ID','Bed','Ward']}
        rows={assigned.map(a => [a.patientName, a.patient, a.bed, a.ward])}
        empty="No patients are currently assigned to you." />
    </Panel>
    <Panel title="Safety alerts" sub="Ward monitoring is disconnected.">
      <p className="empty">No live alerts are available.</p>
    </Panel>
    <Panel title="Nursing records" sub="Vital signs · Time recorded automatically on save. Medication administration is disconnected.">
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
      </>}</PatientChart>
    </Panel>
  </>;
}
