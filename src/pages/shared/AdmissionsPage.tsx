import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ClipboardPlus, RefreshCw, Stethoscope } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { Admission } from '../../types/nexcare';
import { formatDate } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  DataTable,
  ErrorBanner,
  FormField,
  inputCls,
  Modal,
  PageHeader,
} from '../../components/ui/NexCareUI';

export const AdmissionsPage: React.FC = () => {
  const { db, admitPatient, assignDoctor } = useNexCare();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const preselectedPatientId = searchParams.get('patientId') || '';

  const eligiblePatients = useMemo(
    () =>
      db.patients.filter(
        (p) => !db.admissions.some((a) => a.patientId === p.id && a.status !== 'Discharged'),
      ),
    [db.patients, db.admissions],
  );

  const doctors = useMemo(() => db.staff.filter((s) => s.role === 'doctor' && s.status === 'Active'), [db.staff]);

  const [patientId, setPatientId] = useState(preselectedPatientId || eligiblePatients[0]?.id || '');
  const [admissionDate, setAdmissionDate] = useState(new Date().toISOString().slice(0, 10));
  const [admissionReason, setAdmissionReason] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [wardId, setWardId] = useState(db.wards[0]?.id || '');
  const [department, setDepartment] = useState(db.wards[0]?.department || 'Internal Medicine');
  const [bedId, setBedId] = useState('');
  const [assignedDoctorId, setAssignedDoctorId] = useState(doctors[0]?.id || '');
  const [admissionNotes, setAdmissionNotes] = useState('');
  const [error, setError] = useState('');
  const [confirmedAdmission, setConfirmedAdmission] = useState<Admission | null>(null);

  const [reassignTarget, setReassignTarget] = useState<Admission | null>(null);
  const [reassignDocId, setReassignDocId] = useState('');

  useEffect(() => {
    if (preselectedPatientId && eligiblePatients.some((p) => p.id === preselectedPatientId)) {
      setPatientId(preselectedPatientId);
    }
  }, [preselectedPatientId, eligiblePatients]);

  const availableBedsInWard = useMemo(
    () => db.beds.filter((b) => b.wardId === wardId && b.status === 'Available'),
    [db.beds, wardId],
  );

  useEffect(() => {
    if (!availableBedsInWard.some((b) => b.id === bedId)) {
      setBedId(availableBedsInWard[0]?.id || '');
    }
  }, [availableBedsInWard, bedId]);

  const doctorAssignedCount = (docId: string) =>
    db.admissions.filter((a) => a.assignedDoctorId === docId && a.status !== 'Discharged').length;

  const handleWardChange = (nextWardId: string) => {
    setWardId(nextWardId);
    const ward = db.wards.find((w) => w.id === nextWardId);
    if (ward) setDepartment(ward.department);
  };

  const handleAdmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!patientId) {
      setError('Select an eligible registered patient.');
      return;
    }
    if (!bedId) {
      setError('No available bed is selected in this ward. Choose another ward or release/clean a bed.');
      return;
    }
    if (!admissionReason.trim() || !symptoms.trim()) {
      setError('Admission reason and presenting symptoms are required.');
      return;
    }

    const res = admitPatient({
      patientId,
      admissionDate,
      admissionReason: admissionReason.trim(),
      symptoms: symptoms.trim(),
      department: department.trim(),
      wardId,
      bedId,
      assignedDoctorId,
      admissionNotes: admissionNotes.trim(),
    });

    if (!res.ok || !res.data) {
      setError(res.error || 'Could not complete admission.');
      return;
    }

    setConfirmedAdmission(res.data);
    setAdmissionReason('');
    setSymptoms('');
    setAdmissionNotes('');
  };

  const handleReassignDoctor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget || !reassignDocId) return;
    assignDoctor(reassignTarget.id, reassignDocId);
    setReassignTarget(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Patient Admissions & Doctor Assignment"
        subtitle="Admit registered patients into available beds, generate Admission IDs, and assign attending doctors."
      />

      {confirmedAdmission && (
        <Card className="border-emerald-200 bg-emerald-50/50">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Admission Confirmed: {confirmedAdmission.patientName}
                  </h3>
                  <Badge tone="teal">{confirmedAdmission.id}</Badge>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Allocated to <span className="font-semibold">{confirmedAdmission.wardName}</span> • Bed{' '}
                  <span className="font-semibold">{confirmedAdmission.bedNumber}</span> (Occupied) • Attending:{' '}
                  <span className="font-semibold">{confirmedAdmission.assignedDoctorName}</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Patient is now visible in Doctor and Nursing workspaces. Head Nurse notified for nurse allocation.
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => navigate('/reception/beds')}>
                View Bed Board
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmedAdmission(null)}>
                Dismiss
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card title="New Inpatient Admission" subtitle="Only Available beds are shown to prevent invalid allocation.">
        {eligiblePatients.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-5 text-center text-sm text-slate-600">
            All registered patients are currently admitted. Register a new patient first to initiate an admission.
            <div className="mt-3">
              <Button size="sm" onClick={() => navigate('/reception/register')}>
                Go to Patient Registration
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleAdmit} className="space-y-4">
            {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <FormField label="Select Patient" required>
                <select
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  className={inputCls}
                >
                  {eligiblePatients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id} — {p.fullName} ({p.age}y, {p.gender})
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="Admission Date" required>
                <input
                  type="date"
                  required
                  value={admissionDate}
                  onChange={(e) => setAdmissionDate(e.target.value)}
                  className={inputCls}
                />
              </FormField>

              <FormField label="Department" required>
                <input
                  type="text"
                  required
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className={inputCls}
                />
              </FormField>

              <FormField label="Ward" required>
                <select
                  value={wardId}
                  onChange={(e) => handleWardChange(e.target.value)}
                  className={inputCls}
                >
                  {db.wards.map((w) => {
                    const availCount = db.beds.filter(
                      (b) => b.wardId === w.id && b.status === 'Available',
                    ).length;
                    return (
                      <option key={w.id} value={w.id}>
                        {w.name} ({availCount} available)
                      </option>
                    );
                  })}
                </select>
              </FormField>

              <FormField
                label="Allocate Available Bed"
                required
                hint={`${availableBedsInWard.length} available bed(s) in selected ward`}
              >
                <select
                  value={bedId}
                  onChange={(e) => setBedId(e.target.value)}
                  className={inputCls}
                  disabled={availableBedsInWard.length === 0}
                >
                  {availableBedsInWard.length === 0 ? (
                    <option value="">No available beds in this ward</option>
                  ) : (
                    availableBedsInWard.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bedNumber} — Available {b.cameraId ? `(${b.cameraId})` : ''}
                      </option>
                    ))
                  )}
                </select>
              </FormField>

              <FormField label="Assign Attending Doctor" required>
                <select
                  value={assignedDoctorId}
                  onChange={(e) => setAssignedDoctorId(e.target.value)}
                  className={inputCls}
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} • {d.specialisation || d.department} • {d.availability} ({doctorAssignedCount(d.id)} pts)
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="Admission Reason" required>
                <input
                  type="text"
                  required
                  value={admissionReason}
                  onChange={(e) => setAdmissionReason(e.target.value)}
                  placeholder="Primary clinical reason for inpatient admission"
                  className={inputCls}
                />
              </FormField>

              <FormField label="Symptoms / Presenting Complaint" required>
                <input
                  type="text"
                  required
                  value={symptoms}
                  onChange={(e) => setSymptoms(e.target.value)}
                  placeholder="e.g. Fever, dyspnoea, chest tightness"
                  className={inputCls}
                />
              </FormField>

              <FormField label="Admission Notes">
                <input
                  type="text"
                  value={admissionNotes}
                  onChange={(e) => setAdmissionNotes(e.target.value)}
                  placeholder="Special precautions, isolation, fall-risk flag"
                  className={inputCls}
                />
              </FormField>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={availableBedsInWard.length === 0}>
                <ClipboardPlus className="h-4 w-4" />
                Confirm Admission & Allocate Bed
              </Button>
            </div>
          </form>
        )}
      </Card>

      {/* Doctor Availability Summary */}
      <Card title="Attending Doctors — Availability & Current Caseload">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {doctors.map((d) => (
            <div key={d.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{d.name}</p>
                  <p className="text-xs text-slate-500">{d.specialisation || d.department}</p>
                </div>
                <Badge tone={d.availability === 'Available' ? 'green' : d.availability === 'On Rounds' ? 'amber' : 'slate'}>
                  {d.availability}
                </Badge>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                <span>Dept: {d.department}</span>
                <span className="font-semibold text-teal-700">{doctorAssignedCount(d.id)} active pts</span>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Active & Historical Admissions Table */}
      <Card title="Admissions Roster" noPadding>
        <DataTable
          data={db.admissions}
          rowKey={(a) => a.id}
          columns={[
            {
              key: 'id',
              header: 'Admission ID',
              render: (a) => (
                <div>
                  <span className="font-mono text-xs font-semibold text-teal-700">{a.id}</span>
                  <p className="text-[11px] text-slate-400">{formatDate(a.admissionDate)}</p>
                </div>
              ),
            },
            {
              key: 'patient',
              header: 'Patient',
              render: (a) => (
                <div>
                  <p className="font-medium text-slate-900">{a.patientName}</p>
                  <p className="text-xs text-slate-500">{a.patientId}</p>
                </div>
              ),
            },
            {
              key: 'wardBed',
              header: 'Ward & Bed',
              render: (a) => (
                <div className="text-xs">
                  <p className="font-medium text-slate-800">{a.bedNumber}</p>
                  <p className="text-slate-500">{a.wardName}</p>
                </div>
              ),
            },
            {
              key: 'staff',
              header: 'Care Team',
              render: (a) => (
                <div className="text-xs">
                  <p className="font-medium text-slate-800">{a.assignedDoctorName}</p>
                  <p className="text-slate-500">
                    Nurse: {a.assignedNurseName || <span className="text-amber-700">Unassigned</span>}
                  </p>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (a) => (
                <Badge
                  tone={
                    a.status === 'Discharged'
                      ? 'slate'
                      : a.status === 'Pending Discharge'
                      ? 'amber'
                      : 'teal'
                  }
                >
                  {a.status}
                </Badge>
              ),
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (a) =>
                a.status !== 'Discharged' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setReassignTarget(a);
                      setReassignDocId(a.assignedDoctorId);
                    }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reassign Doctor
                  </Button>
                ) : (
                  <span className="text-xs text-slate-400">Closed</span>
                ),
            },
          ]}
        />
      </Card>

      {/* Reassign Doctor Modal */}
      <Modal
        open={Boolean(reassignTarget)}
        onClose={() => setReassignTarget(null)}
        title="Assign / Reassign Attending Doctor"
        subtitle={reassignTarget ? `${reassignTarget.patientName} (${reassignTarget.id})` : ''}
        size="md"
      >
        <form onSubmit={handleReassignDoctor} className="space-y-4">
          <FormField label="Select Doctor" required>
            <select
              value={reassignDocId}
              onChange={(e) => setReassignDocId(e.target.value)}
              className={inputCls}
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.specialisation || d.department}) — {d.availability}, {doctorAssignedCount(d.id)} pts
                </option>
              ))}
            </select>
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReassignTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">
              <Stethoscope className="h-4 w-4" />
              Save Doctor Assignment
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
