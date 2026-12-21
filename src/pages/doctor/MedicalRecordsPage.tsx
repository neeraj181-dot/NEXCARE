import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileText, Save, Stethoscope } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { formatDate, formatDateTime } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  FormField,
  inputCls,
  PageHeader,
} from '../../components/ui/NexCareUI';

export const MedicalRecordsPage: React.FC<{ focusDiagnosis?: boolean }> = ({
  focusDiagnosis = false,
}) => {
  const { db, saveClinicalRecord } = useNexCare();
  const [searchParams] = useSearchParams();
  const initialPatientId = searchParams.get('patientId') || db.admissions[0]?.patientId || db.patients[0]?.id || '';

  const [selectedPatientId, setSelectedPatientId] = useState(initialPatientId);
  const patient = db.patients.find((p) => p.id === selectedPatientId);
  const admission =
    db.admissions.find((a) => a.patientId === selectedPatientId && a.status !== 'Discharged') ||
    db.admissions.find((a) => a.patientId === selectedPatientId);

  const records = db.clinicalRecords.filter((r) => r.patientId === selectedPatientId);
  const vitals = db.vitals.filter((v) => v.patientId === selectedPatientId);
  const prescriptions = db.prescriptions.filter((rx) => rx.patientId === selectedPatientId);

  const [diagnosis, setDiagnosis] = useState(records[0]?.diagnosis || '');
  const [icdCode, setIcdCode] = useState(records[0]?.icdCode || '');
  const [treatmentPlan, setTreatmentPlan] = useState(records[0]?.treatmentPlan || '');
  const [clinicalNotes, setClinicalNotes] = useState(records[0]?.clinicalNotes || '');
  const [error, setError] = useState('');

  useEffect(() => {
    const latest = db.clinicalRecords.find((r) => r.patientId === selectedPatientId);
    setDiagnosis(latest?.diagnosis || '');
    setIcdCode(latest?.icdCode || '');
    setTreatmentPlan(latest?.treatmentPlan || '');
    setClinicalNotes(latest?.clinicalNotes || '');
  }, [selectedPatientId, db.clinicalRecords]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!patient || !admission) {
      setError('Selected patient has no admission record.');
      return;
    }
    const res = saveClinicalRecord({
      patientId: patient.id,
      admissionId: admission.id,
      diagnosis,
      icdCode,
      treatmentPlan,
      clinicalNotes,
    });
    if (!res.ok) setError(res.error || 'Could not save clinical record.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={focusDiagnosis ? 'Diagnosis & Treatment Plan' : 'Patient Medical Records'}
        subtitle="Complete inpatient chart: demographics, admission details, diagnosis, clinical notes, vitals, and prescriptions."
        actions={
          <select
            value={selectedPatientId}
            onChange={(e) => setSelectedPatientId(e.target.value)}
            className={`${inputCls} w-64`}
          >
            {db.patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id} — {p.fullName}
              </option>
            ))}
          </select>
        }
      />

      {patient && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Patient & Admission Overview */}
          <Card title="Patient & Admission Summary" className="lg:col-span-1">
            <div className="space-y-3 text-xs">
              <div>
                <p className="text-base font-semibold text-slate-900">{patient.fullName}</p>
                <p className="text-slate-500">
                  {patient.id} • {patient.age}y {patient.gender} • Blood {patient.bloodGroup}
                </p>
              </div>

              <div className="flex flex-wrap gap-1">
                {patient.knownAllergies.length > 0 ? (
                  patient.knownAllergies.map((a) => (
                    <Badge key={a} tone="red">
                      Allergy: {a}
                    </Badge>
                  ))
                ) : (
                  <Badge tone="green">No known allergies</Badge>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="font-semibold text-slate-700">Medical History</p>
                <p className="mt-1 text-slate-600">{patient.medicalHistory}</p>
              </div>

              {admission ? (
                <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-teal-800">{admission.id}</span>
                    <Badge tone="teal">{admission.status}</Badge>
                  </div>
                  <p className="text-slate-700">
                    <strong>Ward / Bed:</strong> {admission.wardName} ({admission.bedNumber})
                  </p>
                  <p className="text-slate-700">
                    <strong>Admitted:</strong> {formatDate(admission.admissionDate)}
                  </p>
                  <p className="text-slate-700">
                    <strong>Reason:</strong> {admission.admissionReason}
                  </p>
                  <p className="text-slate-700">
                    <strong>Symptoms:</strong> {admission.symptoms}
                  </p>
                </div>
              ) : (
                <p className="text-slate-500">No active admission record.</p>
              )}
            </div>
          </Card>

          {/* Diagnosis & Treatment Editor */}
          <Card
            title="Update Diagnosis, Treatment Plan & Clinical Notes"
            subtitle="Changes are immediately saved to the patient's chart and visible to the care team."
            className="lg:col-span-2"
          >
            <form onSubmit={handleSave} className="space-y-4">
              {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <FormField label="Primary Diagnosis" required>
                    <input
                      type="text"
                      required
                      value={diagnosis}
                      onChange={(e) => setDiagnosis(e.target.value)}
                      placeholder="e.g. Community-Acquired Pneumonia"
                      className={inputCls}
                    />
                  </FormField>
                </div>
                <FormField label="ICD-10 Code (Optional)">
                  <input
                    type="text"
                    value={icdCode}
                    onChange={(e) => setIcdCode(e.target.value)}
                    placeholder="e.g. J18.9"
                    className={inputCls}
                  />
                </FormField>
              </div>

              <FormField label="Treatment Plan" required>
                <textarea
                  rows={3}
                  required
                  value={treatmentPlan}
                  onChange={(e) => setTreatmentPlan(e.target.value)}
                  placeholder="Medication strategy, oxygen targets, mobility, investigations..."
                  className={inputCls}
                />
              </FormField>

              <FormField label="Clinical Progress Notes">
                <textarea
                  rows={3}
                  value={clinicalNotes}
                  onChange={(e) => setClinicalNotes(e.target.value)}
                  placeholder="Examination findings, round observations, precautions..."
                  className={inputCls}
                />
              </FormField>

              <div className="flex justify-end">
                <Button type="submit" disabled={!admission}>
                  <Save className="h-4 w-4" />
                  Save Medical Record
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* History Panels */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Recorded Diagnoses & Notes">
          <div className="space-y-3">
            {records.length === 0 ? (
              <p className="text-xs text-slate-500">No clinical entries recorded yet.</p>
            ) : (
              records.map((r) => (
                <div key={r.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      <Stethoscope className="mr-1 inline h-3.5 w-3.5 text-teal-600" />
                      {r.diagnosis}
                    </span>
                    {r.icdCode && <Badge tone="navy">{r.icdCode}</Badge>}
                  </div>
                  <p className="mt-1.5 text-slate-700">{r.treatmentPlan}</p>
                  {r.clinicalNotes && <p className="mt-1 text-slate-500">{r.clinicalNotes}</p>}
                  <p className="mt-2 text-[11px] text-slate-400">
                    {r.doctorName} • {formatDateTime(r.recordedAt)}
                  </p>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card title="Vital Observation History">
          <div className="space-y-2.5">
            {vitals.length === 0 ? (
              <p className="text-xs text-slate-500">No vital signs recorded yet.</p>
            ) : (
              vitals.map((v) => (
                <div key={v.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>
                      BP {v.systolicBP}/{v.diastolicBP} • HR {v.heartRate}
                    </span>
                    <Badge tone={v.spO2 < 92 ? 'red' : 'green'}>SpO2 {v.spO2}%</Badge>
                  </div>
                  <p className="mt-1 text-slate-600">
                    Temp {v.temperature}°C • RR {v.respiratoryRate}/min
                  </p>
                  {v.notes && <p className="mt-1 text-slate-500">{v.notes}</p>}
                  <p className="mt-1 text-[11px] text-slate-400">
                    {v.recordedBy} • {formatDateTime(v.recordedAt)}
                  </p>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card title="Prescription History">
          <div className="space-y-2.5">
            {prescriptions.length === 0 ? (
              <p className="text-xs text-slate-500">No prescriptions written for this patient.</p>
            ) : (
              prescriptions.map((rx) => (
                <div key={rx.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      <FileText className="mr-1 inline h-3.5 w-3.5 text-teal-600" />
                      {rx.medicineName}
                    </span>
                    <Badge
                      tone={
                        rx.verificationStatus === 'Verified'
                          ? 'green'
                          : rx.verificationStatus === 'Draft'
                          ? 'amber'
                          : 'slate'
                      }
                    >
                      {rx.verificationStatus}
                    </Badge>
                  </div>
                  <p className="mt-1 text-slate-600">
                    {rx.dosage} • {rx.route} • {rx.frequency} ({rx.duration})
                  </p>
                  <p className="mt-1 text-slate-500">{rx.instructions}</p>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};
