import React, { useState } from 'react';
import { CheckCircle2, ClipboardCheck, XCircle } from 'lucide-react';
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

export const DoctorDischargeApprovalsPage: React.FC = () => {
  const { db, doctorReviewDischarge } = useNexCare();
  const activeAdmissions = db.admissions.filter((a) => a.status !== 'Discharged');

  const [reviewTarget, setReviewTarget] = useState<Admission | null>(null);
  const [summary, setSummary] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [error, setError] = useState('');

  const openReview = (adm: Admission) => {
    setReviewTarget(adm);
    const latestRec = db.clinicalRecords.find((r) => r.patientId === adm.patientId);
    setSummary(
      adm.dischargeSummary ||
        (latestRec
          ? `Diagnosis: ${latestRec.diagnosis}. Treatment completed: ${latestRec.treatmentPlan}. Patient clinically stable for discharge with outpatient follow-up.`
          : ''),
    );
    setRejectionReason(adm.doctorRejectionReason || '');
    setError('');
  };

  const handleDecision = (decision: 'Approved' | 'Rejected') => {
    if (!reviewTarget) return;
    setError('');
    const res = doctorReviewDischarge({
      admissionId: reviewTarget.id,
      decision,
      dischargeSummary: summary,
      rejectionReason,
    });
    if (!res.ok) {
      setError(res.error || 'Could not record decision.');
      return;
    }
    setReviewTarget(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doctor Discharge Approvals"
        subtitle="Review treatment history, compose clinical discharge summaries, and grant or defer medical clearance."
      />

      <Card noPadding>
        <DataTable
          data={activeAdmissions}
          rowKey={(a) => a.id}
          columns={[
            {
              key: 'patient',
              header: 'Patient & Admission',
              render: (a) => (
                <div>
                  <p className="font-medium text-slate-900">{a.patientName}</p>
                  <p className="font-mono text-xs text-teal-700">
                    {a.id} • Admitted {formatDate(a.admissionDate)}
                  </p>
                </div>
              ),
            },
            { key: 'bed', header: 'Ward & Bed', render: (a) => `${a.wardName} (${a.bedNumber})` },
            { key: 'doctor', header: 'Attending Doctor', render: (a) => a.assignedDoctorName },
            {
              key: 'clearance',
              header: 'Medical Clearance',
              render: (a) => (
                <Badge
                  tone={
                    a.doctorClearance === 'Approved'
                      ? 'green'
                      : a.doctorClearance === 'Rejected'
                      ? 'red'
                      : 'amber'
                  }
                >
                  {a.doctorClearance}
                </Badge>
              ),
            },
            {
              key: 'actions',
              header: 'Action',
              render: (a) => (
                <Button size="sm" onClick={() => openReview(a)}>
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  Review & Decide
                </Button>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={reviewTarget ? `Discharge Review — ${reviewTarget.patientName} (${reviewTarget.id})` : ''}
        size="lg"
      >
        {reviewTarget && (
          <div className="space-y-4">
            {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <p className="font-semibold text-slate-800">Active Prescriptions & Latest Vitals</p>
              <p className="mt-1 text-slate-600">
                Active Rx:{' '}
                {db.prescriptions
                  .filter((p) => p.admissionId === reviewTarget.id && p.verificationStatus === 'Verified')
                  .map((p) => p.medicineName)
                  .join(', ') || 'None'}
              </p>
              {(() => {
                const v = db.vitals.find((vt) => vt.admissionId === reviewTarget.id);
                return v ? (
                  <p className="mt-0.5 text-slate-600">
                    Latest Vitals: BP {v.systolicBP}/{v.diastolicBP}, HR {v.heartRate}, SpO2 {v.spO2}%, Temp{' '}
                    {v.temperature}°C
                  </p>
                ) : null;
              })()}
            </div>

            <FormField label="Clinical Discharge Summary" required>
              <textarea
                rows={4}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Course in hospital, procedures, discharge medications, and follow-up instructions..."
                className={inputCls}
              />
            </FormField>

            <FormField label="Defer / Rejection Reason (Only required if rejecting discharge)">
              <input
                type="text"
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. Pending repeat blood culture or SpO2 stabilisation"
                className={inputCls}
              />
            </FormField>

            <div className="flex flex-wrap justify-end gap-2.5 border-t border-slate-100 pt-3">
              <Button variant="outline" onClick={() => setReviewTarget(null)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={() => handleDecision('Rejected')}>
                <XCircle className="h-4 w-4" />
                Defer / Reject Discharge
              </Button>
              <Button onClick={() => handleDecision('Approved')}>
                <CheckCircle2 className="h-4 w-4" />
                Approve Medical Discharge
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
