import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BedDouble,
  HeartPulse,
  LifeBuoy,
  Pill,
  Printer,
  Receipt,
  Stethoscope,
} from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { AssistanceRequest } from '../../types/nexcare';
import { formatCurrency, formatDate, formatDateTime } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FormField,
  inputCls,
  PageHeader,
  StatCard,
} from '../../components/ui/NexCareUI';

function useCurrentPatientData() {
  const { db, session, getInvoiceTotals } = useNexCare();
  const patientId = session?.linkedPatientId || session?.userId;
  const patient = db.patients.find((p) => p.id === patientId);
  const currentAdmission =
    db.admissions.find((a) => a.patientId === patientId && a.status !== 'Discharged') ||
    db.admissions.find((a) => a.patientId === patientId);
  const clinicalRecords = db.clinicalRecords.filter((r) => r.patientId === patientId);
  const verifiedPrescriptions = db.prescriptions.filter(
    (rx) => rx.patientId === patientId && rx.verificationStatus === 'Verified',
  );
  const vitals = db.vitals.filter((v) => v.patientId === patientId);
  const bills = db.billingAccounts.filter((b) => b.patientId === patientId);
  const assistance = db.assistanceRequests.filter((r) => r.patientId === patientId);

  const outstandingBalance = bills.reduce((sum, b) => sum + getInvoiceTotals(b).balance, 0);

  return {
    patient,
    currentAdmission,
    clinicalRecords,
    verifiedPrescriptions,
    vitals,
    bills,
    assistance,
    outstandingBalance,
    getInvoiceTotals,
  };
}

export const PatientDashboard: React.FC = () => {
  const navigate = useNavigate();
  const {
    patient,
    currentAdmission,
    clinicalRecords,
    verifiedPrescriptions,
    outstandingBalance,
    assistance,
  } = useCurrentPatientData();

  if (!patient) {
    return (
      <EmptyState
        title="Patient record unavailable"
        description="Please sign in again with a registered patient account."
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${patient.fullName}`}
        subtitle={`Patient ID: ${patient.id} • Here is your current care overview, treatment updates, and billing status.`}
        actions={
          <Button onClick={() => navigate('/patient/assistance')}>
            <LifeBuoy className="h-4 w-4" />
            Request Assistance
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Admission Status"
          value={currentAdmission?.status || 'Not Admitted'}
          helper={currentAdmission ? currentAdmission.id : 'Outpatient profile'}
          icon={<BedDouble className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/patient/admission')}
        />
        <StatCard
          label="Ward & Bed"
          value={currentAdmission?.bedNumber || '—'}
          helper={currentAdmission?.wardName || 'No bed allocated'}
          icon={<BedDouble className="h-5 w-5" />}
          tone="navy"
          onClick={() => navigate('/patient/admission')}
        />
        <StatCard
          label="Active Prescriptions"
          value={verifiedPrescriptions.length}
          helper="Doctor-verified orders"
          icon={<Pill className="h-5 w-5" />}
          tone="green"
          onClick={() => navigate('/patient/prescriptions')}
        />
        <StatCard
          label="Outstanding Bill"
          value={formatCurrency(outstandingBalance)}
          helper={outstandingBalance === 0 ? 'All settled' : 'View invoice details'}
          icon={<Receipt className="h-5 w-5" />}
          tone={outstandingBalance > 0 ? 'amber' : 'green'}
          onClick={() => navigate('/patient/bills')}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="My Care Team & Permitted Treatment Updates">
          {currentAdmission ? (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3">
                <div>
                  <p className="text-xs text-slate-500">Attending Doctor</p>
                  <p className="font-semibold text-slate-900">{currentAdmission.assignedDoctorName}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">Assigned Nurse</p>
                  <p className="font-semibold text-slate-900">
                    {currentAdmission.assignedNurseName || 'Ward team on duty'}
                  </p>
                </div>
              </div>
              {clinicalRecords[0] ? (
                <div className="rounded-lg border border-slate-200 p-3 text-xs">
                  <p className="font-semibold text-slate-900">
                    Current Care Focus: {clinicalRecords[0].diagnosis}
                  </p>
                  <p className="mt-1 text-slate-600">{clinicalRecords[0].treatmentPlan}</p>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    Updated {formatDateTime(clinicalRecords[0].updatedAt)}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Your attending doctor will post treatment updates here.</p>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-500">You do not have an active inpatient admission.</p>
          )}
        </Card>

        <Card
          title="Recent Assistance Requests"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/patient/assistance')}>
              New Request
            </Button>
          }
        >
          {assistance.length === 0 ? (
            <p className="text-xs text-slate-500">
              Need water, comfort items, or nurse assistance? Submit a request anytime.
            </p>
          ) : (
            <div className="space-y-2.5">
              {assistance.slice(0, 4).map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{r.category}</p>
                    <p className="text-slate-600">{r.message}</p>
                  </div>
                  <Badge tone={r.status === 'Resolved' ? 'green' : r.status === 'In Progress' ? 'teal' : 'amber'}>
                    {r.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export const PatientProfilePage: React.FC = () => {
  const { patient } = useCurrentPatientData();
  if (!patient) return null;

  return (
    <div className="space-y-6">
      <PageHeader title="My Profile" subtitle="Your registered personal and emergency contact details." />
      <Card>
        <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="text-xs text-slate-500">Patient ID</p>
            <p className="font-mono font-semibold text-teal-700">{patient.id}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Full Name</p>
            <p className="font-medium text-slate-900">{patient.fullName}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Date of Birth & Age</p>
            <p className="font-medium text-slate-900">
              {formatDate(patient.dateOfBirth)} ({patient.age} years)
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Gender & Blood Group</p>
            <p className="font-medium text-slate-900">
              {patient.gender} • {patient.bloodGroup}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Phone</p>
            <p className="font-medium text-slate-900">{patient.phone}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Email</p>
            <p className="font-medium text-slate-900">{patient.email}</p>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <p className="text-xs text-slate-500">Address</p>
            <p className="font-medium text-slate-900">{patient.address}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Emergency Contact</p>
            <p className="font-medium text-slate-900">
              {patient.emergencyContactName} ({patient.emergencyContactRelation}) •{' '}
              {patient.emergencyContactPhone}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Bystander / Attendant</p>
            <p className="font-medium text-slate-900">
              {patient.bystanderName} ({patient.bystanderRelation}) • {patient.bystanderPhone}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
};

export const PatientAdmissionPage: React.FC = () => {
  const { currentAdmission } = useCurrentPatientData();
  return (
    <div className="space-y-6">
      <PageHeader title="My Admission" subtitle="Your current inpatient stay, ward, bed, and care team." />
      {!currentAdmission ? (
        <EmptyState
          title="No admission record found"
          description="When you are admitted as an inpatient, your ward, bed, and doctor details will appear here."
        />
      ) : (
        <Card>
          <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-xs text-slate-500">Admission ID</p>
              <p className="font-mono font-semibold text-teal-700">{currentAdmission.id}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Status</p>
              <Badge tone={currentAdmission.status === 'Discharged' ? 'slate' : 'teal'}>
                {currentAdmission.status}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-slate-500">Admission Date</p>
              <p className="font-medium text-slate-900">{formatDate(currentAdmission.admissionDate)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Ward & Bed</p>
              <p className="font-medium text-slate-900">
                {currentAdmission.wardName} — Bed {currentAdmission.bedNumber}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Attending Doctor</p>
              <p className="font-medium text-slate-900">{currentAdmission.assignedDoctorName}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Assigned Nurse</p>
              <p className="font-medium text-slate-900">
                {currentAdmission.assignedNurseName || 'Ward nursing team'}
              </p>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <p className="text-xs text-slate-500">Reason for Admission</p>
              <p className="font-medium text-slate-900">{currentAdmission.admissionReason}</p>
            </div>
            {currentAdmission.dischargeSummary && (
              <div className="sm:col-span-2 lg:col-span-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <p className="font-semibold">Discharge Summary</p>
                <p className="mt-1">{currentAdmission.dischargeSummary}</p>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
};

export const PatientMedicalInfoPage: React.FC = () => {
  const { patient, clinicalRecords, vitals } = useCurrentPatientData();
  if (!patient) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Medical Information"
        subtitle="Permitted clinical updates, documented allergies, and recent vital observations."
      />

      <Card title="Allergies & Medical History">
        <div className="flex flex-wrap gap-1.5">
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
        <p className="mt-3 text-sm text-slate-700">{patient.medicalHistory}</p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Permitted Treatment Updates">
          {clinicalRecords.length === 0 ? (
            <p className="text-xs text-slate-500">No treatment updates shared yet.</p>
          ) : (
            <div className="space-y-3">
              {clinicalRecords.map((r) => (
                <div key={r.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <p className="font-semibold text-slate-900">
                    <Stethoscope className="mr-1 inline h-3.5 w-3.5 text-teal-600" />
                    {r.diagnosis}
                  </p>
                  <p className="mt-1 text-slate-700">{r.treatmentPlan}</p>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    {r.doctorName} • {formatDateTime(r.updatedAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="My Recent Vital Observations">
          {vitals.length === 0 ? (
            <p className="text-xs text-slate-500">No vital sign readings recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {vitals.slice(0, 5).map((v) => (
                <div key={v.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>
                      <HeartPulse className="mr-1 inline h-3.5 w-3.5 text-teal-600" />
                      BP {v.systolicBP}/{v.diastolicBP} • HR {v.heartRate} bpm
                    </span>
                    <Badge tone="green">SpO2 {v.spO2}%</Badge>
                  </div>
                  <p className="mt-1 text-slate-500">
                    Temperature {v.temperature}°C • {formatDateTime(v.recordedAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export const PatientPrescriptionsPage: React.FC = () => {
  const { verifiedPrescriptions } = useCurrentPatientData();

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Prescriptions"
        subtitle="Doctor-verified medications prescribed during your care."
      />
      {verifiedPrescriptions.length === 0 ? (
        <EmptyState
          title="No active prescriptions"
          description="Approved prescriptions from your attending doctor will appear here."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {verifiedPrescriptions.map((rx) => (
            <Card key={rx.id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">{rx.medicineName}</h4>
                  <p className="text-xs text-slate-500">Prescribed by {rx.doctorName}</p>
                </div>
                <Badge tone="green">{rx.signedAt ? "Signed" : "Verified"}</Badge>
              </div>
              <div className="mt-3 space-y-1 text-xs text-slate-700">
                <p>
                  <strong>Dosage & Route:</strong> {rx.dosage} ({rx.route})
                </p>
                <p>
                  <strong>Schedule:</strong> {rx.frequency} for {rx.duration}
                </p>
                <p>
                  <strong>Instructions:</strong> {rx.instructions || 'As directed by nursing staff'}
                </p>
              </div>
              {rx.signedAt && <p className="mt-2 text-xs text-slate-600">Signed by {rx.signedBy} · {formatDateTime(rx.signedAt)}</p>}
              <a
                className="mt-3 inline-block text-sm font-semibold text-teal-700 underline"
                download={rx.id + '.txt'}
                href={'data:text/plain;charset=utf-8,' + encodeURIComponent([
                  'NexCare Prescription ' + rx.id,
                  'Patient: ' + rx.patientName,
                  'Doctor: ' + rx.doctorName,
                  'Medicine: ' + rx.medicineName,
                  'Dose and route: ' + rx.dosage + ' / ' + rx.route,
                  'Frequency and duration: ' + rx.frequency + ' / ' + rx.duration,
                  'Start date: ' + rx.startDate,
                  'Instructions: ' + (rx.instructions || 'As directed'),
                  rx.signedAt ? 'Signed by ' + rx.signedBy + ' on ' + formatDateTime(rx.signedAt) : 'Status: Verified',
                ].join('\n'))}
              >Download Prescription</a>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export const PatientBillsPage: React.FC = () => {
  const { bills, getInvoiceTotals } = useCurrentPatientData();

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Bills & Statements"
        subtitle="View your inpatient charges, payments made, and remaining balance."
        actions={
          bills.length > 0 && (
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print Statement
            </Button>
          )
        }
      />

      {bills.length === 0 ? (
        <EmptyState
          title="No billing statements yet"
          description="Your hospital invoice will appear here once an admission is active."
        />
      ) : (
        <div className="space-y-6">
          {bills.map((bill) => {
            const totals = getInvoiceTotals(bill);
            return (
              <Card
                key={bill.id}
                title={`Invoice ${bill.id} — Admission ${bill.admissionId}`}
                subtitle={`${bill.wardName} • Bed ${bill.bedNumber}`}
                action={
                  <Badge
                    tone={
                      bill.paymentStatus === 'Paid'
                        ? 'green'
                        : bill.paymentStatus === 'Partial'
                        ? 'amber'
                        : 'red'
                    }
                  >
                    {bill.paymentStatus}
                  </Badge>
                }
              >
                <div className="space-y-4 text-xs">
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {bill.charges.map((c) => (
                      <div key={c.id} className="flex items-center justify-between px-3 py-2.5">
                        <div>
                          <p className="font-medium text-slate-900">{c.description}</p>
                          <p className="text-slate-400">{c.category}</p>
                        </div>
                        <span className="font-semibold text-slate-900">{formatCurrency(c.total)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap justify-between gap-4 rounded-lg bg-slate-50 p-3 text-sm">
                    <span>
                      Total: <strong>{formatCurrency(totals.total)}</strong>
                    </span>
                    <span className="text-emerald-700">
                      Paid: <strong>{formatCurrency(totals.paid)}</strong>
                    </span>
                    <span className={totals.balance > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                      Balance Due: <strong>{formatCurrency(totals.balance)}</strong>
                    </span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const PatientAssistancePage: React.FC = () => {
  const { createAssistanceRequest } = useNexCare();
  const { assistance } = useCurrentPatientData();

  const [category, setCategory] = useState<AssistanceRequest['category']>('Nurse Assistance');
  const [message, setMessage] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    createAssistanceRequest({ category, message });
    setMessage('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Request Nursing Assistance"
        subtitle="Send a comfort, mobility, or care request directly to your ward nursing station."
      />

      <Card title="Send a Request">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Request Type" required>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AssistanceRequest['category'])}
                className={inputCls}
              >
                <option value="Nurse Assistance">Nurse Assistance</option>
                <option value="Pain Relief">Pain Relief</option>
                <option value="Water / Comfort">Water / Comfort</option>
                <option value="Mobility Help">Mobility Help</option>
                <option value="Billing Query">Billing Query</option>
                <option value="Other">Other</option>
              </select>
            </FormField>
            <FormField label="Details for Your Care Team" required>
              <input
                type="text"
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe what you need..."
                className={inputCls}
              />
            </FormField>
          </div>
          <div className="flex justify-end">
            <Button type="submit">
              <LifeBuoy className="h-4 w-4" />
              Submit Request
            </Button>
          </div>
        </form>
      </Card>

      <Card title="My Request History">
        {assistance.length === 0 ? (
          <p className="text-xs text-slate-500">You have not submitted any requests yet.</p>
        ) : (
          <div className="space-y-2.5">
            {assistance.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900">{r.category}</p>
                  <p className="text-slate-600">{r.message}</p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Sent {formatDateTime(r.createdAt)}
                    {r.acknowledgedBy ? ` • Handled by ${r.acknowledgedBy}` : ''}
                  </p>
                </div>
                <Badge tone={r.status === 'Resolved' ? 'green' : r.status === 'In Progress' ? 'teal' : 'amber'}>
                  {r.status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
