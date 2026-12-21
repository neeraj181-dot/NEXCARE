import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Pill,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { evaluatePrescriptionSafety } from '../../services/clinicalAiService';
import { Prescription, PrescriptionRoute } from '../../types/nexcare';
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

const ROUTES: PrescriptionRoute[] = ['Oral', 'IV', 'IM', 'Subcutaneous', 'Topical', 'Inhalation'];

export const PrescriptionsPage: React.FC = () => {
  const {
    db,
    createPrescription,
    updatePrescription,
    verifyPrescription,
    discontinuePrescription,
  } = useNexCare();
  const [searchParams] = useSearchParams();
  const activeAdmissions = useMemo(
    () => db.admissions.filter((a) => a.status !== 'Discharged'),
    [db.admissions],
  );

  const prePatientId = searchParams.get('patientId');
  const defaultAdm =
    activeAdmissions.find((a) => a.patientId === prePatientId) || activeAdmissions[0];

  const [admissionId, setAdmissionId] = useState(defaultAdm?.id || '');
  const selectedAdmission = activeAdmissions.find((a) => a.id === admissionId);
  const selectedPatient = db.patients.find((p) => p.id === selectedAdmission?.patientId);

  const [medicineName, setMedicineName] = useState('');
  const [activeIngredient, setActiveIngredient] = useState('');
  const [dosage, setDosage] = useState('');
  const [route, setRoute] = useState<PrescriptionRoute>('Oral');
  const [frequency, setFrequency] = useState('BD (Twice daily)');
  const [duration, setDuration] = useState('5 days');
  const [instructions, setInstructions] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [unitPrice, setUnitPrice] = useState(150);
  const [ackWarnings, setAckWarnings] = useState(false);
  const [error, setError] = useState('');

  const [editingRx, setEditingRx] = useState<Prescription | null>(null);
  const [editForm, setEditForm] = useState({
    dosage: '',
    frequency: '',
    duration: '',
    instructions: '',
  });

  const patientActivePrescriptions = useMemo(
    () =>
      db.prescriptions.filter(
        (rx) =>
          rx.patientId === selectedPatient?.id && rx.verificationStatus !== 'Discontinued',
      ),
    [db.prescriptions, selectedPatient?.id],
  );

  const safetyWarnings = useMemo(
    () =>
      evaluatePrescriptionSafety({
        patient: selectedPatient,
        activePrescriptions: patientActivePrescriptions,
        candidate: {
          medicineName,
          activeIngredient,
          dosage,
          route,
          frequency,
          duration,
          startDate,
        },
      }),
    [
      selectedPatient,
      patientActivePrescriptions,
      medicineName,
      activeIngredient,
      dosage,
      route,
      frequency,
      duration,
      startDate,
    ],
  );

  const hasCriticalOrWarning = safetyWarnings.some(
    (w) => w.level === 'critical' || w.level === 'warning',
  );

  const handleSubmit = (verifyNow: boolean) => {
    setError('');
    if (!selectedAdmission || !selectedPatient) {
      setError('Please select an active inpatient admission.');
      return;
    }
    if (!medicineName.trim() || !dosage.trim() || !frequency.trim() || !duration.trim()) {
      setError('Medicine name, dosage, frequency, and duration are required.');
      return;
    }
    if (verifyNow && hasCriticalOrWarning && !ackWarnings) {
      setError('Please acknowledge the AI safety advisory warnings before approving this prescription.');
      return;
    }

    const res = createPrescription({
      patientId: selectedPatient.id,
      admissionId: selectedAdmission.id,
      medicineName,
      activeIngredient: activeIngredient || medicineName,
      dosage,
      route,
      frequency,
      duration,
      instructions,
      startDate,
      unitPrice,
      verifyNow,
      safetyWarnings,
      aiWarningsAck: ackWarnings,
    });

    if (!res.ok) {
      setError(res.error || 'Could not create prescription.');
      return;
    }

    setMedicineName('');
    setActiveIngredient('');
    setDosage('');
    setInstructions('');
    setAckWarnings(false);
  };

  const openEdit = (rx: Prescription) => {
    setEditingRx(rx);
    setEditForm({
      dosage: rx.dosage,
      frequency: rx.frequency,
      duration: rx.duration,
      instructions: rx.instructions,
    });
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRx) return;
    updatePrescription(editingRx.id, editForm);
    setEditingRx(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Digital Prescriptions & AI Safety Advisory"
        subtitle="Enter inpatient prescriptions directly in NEXCARE. AI checks allergies, duplicate ingredients, and interactions as an advisory aid."
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Prescription Form */}
        <Card title="Write Digital Prescription" className="lg:col-span-2">
          <div className="space-y-4">
            {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Select Inpatient" required>
                <select
                  value={admissionId}
                  onChange={(e) => {
                    setAdmissionId(e.target.value);
                    setAckWarnings(false);
                  }}
                  className={inputCls}
                >
                  {activeAdmissions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.patientName} ({a.bedNumber}) — {a.id}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="Start Date" required>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={inputCls}
                />
              </FormField>

              <FormField label="Medicine Name" required>
                <input
                  type="text"
                  value={medicineName}
                  onChange={(e) => setMedicineName(e.target.value)}
                  placeholder="e.g. Amoxicillin 500mg or Ibuprofen 400mg"
                  className={inputCls}
                />
              </FormField>

              <FormField label="Active Ingredient" hint="Used for duplicate & interaction screening">
                <input
                  type="text"
                  value={activeIngredient}
                  onChange={(e) => setActiveIngredient(e.target.value)}
                  placeholder="e.g. Amoxicillin"
                  className={inputCls}
                />
              </FormField>

              <FormField label="Dosage" required>
                <input
                  type="text"
                  value={dosage}
                  onChange={(e) => setDosage(e.target.value)}
                  placeholder="e.g. 500 mg"
                  className={inputCls}
                />
              </FormField>

              <FormField label="Route" required>
                <select
                  value={route}
                  onChange={(e) => setRoute(e.target.value as PrescriptionRoute)}
                  className={inputCls}
                >
                  {ROUTES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="Frequency" required>
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value)}
                  className={inputCls}
                >
                  <option value="OD (Once daily)">OD (Once daily)</option>
                  <option value="BD (Twice daily)">BD (Twice daily)</option>
                  <option value="TID (Every 8 hrs)">TID (Every 8 hrs)</option>
                  <option value="QID (Every 6 hrs)">QID (Every 6 hrs)</option>
                  <option value="PRN (As needed)">PRN (As needed)</option>
                  <option value="STAT (Immediate)">STAT (Immediate)</option>
                </select>
              </FormField>

              <FormField label="Duration" required>
                <input
                  type="text"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  placeholder="e.g. 5 days"
                  className={inputCls}
                />
              </FormField>

              <FormField label="Clinical Instructions">
                <input
                  type="text"
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="e.g. Take after meals; monitor renal output"
                  className={inputCls}
                />
              </FormField>

              <FormField label="Pharmacy Reference Rate (INR)" hint="Only billed once dispensed">
                <input
                  type="number"
                  min={0}
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(Number(e.target.value))}
                  className={inputCls}
                />
              </FormField>
            </div>

            {hasCriticalOrWarning && (
              <label className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <input
                  type="checkbox"
                  checked={ackWarnings}
                  onChange={(e) => setAckWarnings(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400 text-teal-600"
                />
                <span>
                  I have reviewed the AI prescription safety advisories above and confirm clinical judgement to proceed.
                </span>
              </label>
            )}

            <div className="flex flex-wrap justify-end gap-2.5 border-t border-slate-100 pt-4">
              <Button type="button" variant="outline" onClick={() => handleSubmit(false)}>
                Save as Draft (Unverified)
              </Button>
              <Button type="button" onClick={() => handleSubmit(true)}>
                <CheckCircle2 className="h-4 w-4" />
                Approve & Verify Prescription
              </Button>
            </div>
          </div>
        </Card>

        {/* AI Prescription Safety Advisory Panel */}
        <Card
          title="AI Prescription Safety Check"
          subtitle="Advisory screening only — Doctor retains final prescribing authority."
          className="lg:col-span-1"
        >
          <div className="space-y-3 text-xs">
            {selectedPatient && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="font-semibold text-slate-900">{selectedPatient.fullName}</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {selectedPatient.knownAllergies.length > 0 ? (
                    selectedPatient.knownAllergies.map((a) => (
                      <Badge key={a} tone="red">
                        Allergy: {a}
                      </Badge>
                    ))
                  ) : (
                    <Badge tone="green">No documented allergies</Badge>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-teal-700">
              <Sparkles className="h-3.5 w-3.5" />
              Live Advisory Analysis
            </div>

            {safetyWarnings.length === 0 ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
                <p className="font-medium">No conflicts detected</p>
                <p className="mt-0.5 text-[11px]">
                  {medicineName
                    ? 'No allergy, duplicate ingredient, or interaction conflicts found against current chart.'
                    : 'Enter a medicine name to run real-time safety screening.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {safetyWarnings.map((w, idx) => (
                  <div
                    key={idx}
                    className={`rounded-lg border p-3 ${
                      w.level === 'critical'
                        ? 'border-rose-300 bg-rose-50 text-rose-900'
                        : w.level === 'warning'
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-sky-200 bg-sky-50 text-sky-900'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      {w.level === 'critical' ? (
                        <ShieldAlert className="h-4 w-4 text-rose-600" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-600" />
                      )}
                      <span>{w.category} Advisory</span>
                    </div>
                    <p className="mt-1">{w.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Prescription History Table */}
      <Card title="Inpatient Prescription Orders" noPadding>
        <DataTable
          data={db.prescriptions}
          rowKey={(rx) => rx.id}
          columns={[
            {
              key: 'rx',
              header: 'Rx & Date',
              render: (rx) => (
                <div>
                  <span className="font-mono text-xs font-semibold text-teal-700">{rx.id}</span>
                  <p className="text-[11px] text-slate-400">{formatDate(rx.startDate)}</p>
                </div>
              ),
            },
            {
              key: 'patient',
              header: 'Patient',
              render: (rx) => (
                <div>
                  <p className="font-medium text-slate-900">{rx.patientName}</p>
                  <p className="text-[11px] text-slate-500">{rx.admissionId}</p>
                </div>
              ),
            },
            {
              key: 'med',
              header: 'Medication',
              render: (rx) => (
                <div className="text-xs">
                  <p className="font-semibold text-slate-900">
                    <Pill className="mr-1 inline h-3.5 w-3.5 text-teal-600" />
                    {rx.medicineName}
                  </p>
                  <p className="text-slate-600">
                    {rx.dosage} • {rx.route} • {rx.frequency} • {rx.duration}
                  </p>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Verification',
              render: (rx) => (
                <div className="space-y-1">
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
                  <p className="text-[11px] text-slate-500">
                    {rx.dispensedConfirmed ? 'Dispensed & Billed' : 'Not yet dispensed'}
                  </p>
                </div>
              ),
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (rx) => (
                <div className="flex flex-wrap gap-1.5">
                  {rx.verificationStatus === 'Draft' && (
                    <Button size="sm" onClick={() => verifyPrescription(rx.id)}>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve
                    </Button>
                  )}
                  {rx.verificationStatus !== 'Discontinued' && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => openEdit(rx)}>
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => discontinuePrescription(rx.id)}
                      >
                        <XCircle className="h-3.5 w-3.5 text-rose-600" />
                        Stop
                      </Button>
                    </>
                  )}
                </div>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        open={Boolean(editingRx)}
        onClose={() => setEditingRx(null)}
        title={`Edit Prescription — ${editingRx?.medicineName}`}
        size="md"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Dosage" required>
              <input
                type="text"
                required
                value={editForm.dosage}
                onChange={(e) => setEditForm({ ...editForm, dosage: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Frequency" required>
              <input
                type="text"
                required
                value={editForm.frequency}
                onChange={(e) => setEditForm({ ...editForm, frequency: e.target.value })}
                className={inputCls}
              />
            </FormField>
          </div>
          <FormField label="Duration" required>
            <input
              type="text"
              required
              value={editForm.duration}
              onChange={(e) => setEditForm({ ...editForm, duration: e.target.value })}
              className={inputCls}
            />
          </FormField>
          <FormField label="Instructions">
            <textarea
              rows={2}
              value={editForm.instructions}
              onChange={(e) => setEditForm({ ...editForm, instructions: e.target.value })}
              className={inputCls}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditingRx(null)}>
              Cancel
            </Button>
            <Button type="submit">Update Prescription</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
