import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, CreditCard, FileCheck, ShieldCheck, XCircle } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { Admission } from '../../types/nexcare';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  DataTable,
  ErrorBanner,
  Modal,
  PageHeader,
} from '../../components/ui/NexCareUI';

export const DischargePage: React.FC = () => {
  const { db, getInvoiceTotals, completeDischarge } = useNexCare();
  const navigate = useNavigate();

  const [inspectTarget, setInspectTarget] = useState<Admission | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Admission | null>(null);
  const [error, setError] = useState('');

  const pendingOrActive = useMemo(
    () => db.admissions.filter((a) => a.status !== 'Discharged'),
    [db.admissions],
  );
  const dischargeHistory = useMemo(
    () => db.admissions.filter((a) => a.status === 'Discharged'),
    [db.admissions],
  );

  const getClearanceSummary = (adm: Admission) => {
    const bill = db.billingAccounts.find((b) => b.admissionId === adm.id);
    const balance = bill ? getInvoiceTotals(bill).balance : 0;
    const doctorReady = adm.doctorClearance === 'Approved';
    const billingReady = balance === 0;
    return { bill, balance, doctorReady, billingReady, canComplete: doctorReady && billingReady };
  };

  const handleConfirmDischarge = () => {
    if (!confirmTarget) return;
    setError('');
    const res = completeDischarge(confirmTarget.id);
    if (!res.ok) {
      setError(res.error || 'Cannot complete discharge.');
    }
    setConfirmTarget(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Discharge Processing"
        subtitle="Verify Doctor Clearance and Billing Settlement before releasing inpatient beds to Awaiting Cleaning."
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      <Card
        title="Pending Discharges & Active Inpatients"
        subtitle="Discharge cannot be finalised until Doctor Clearance is Approved and Billing Balance is INR 0."
        noPadding
      >
        <DataTable
          data={pendingOrActive}
          rowKey={(a) => a.id}
          columns={[
            {
              key: 'id',
              header: 'Admission',
              render: (a) => (
                <div>
                  <span className="font-mono text-xs font-semibold text-teal-700">{a.id}</span>
                  <p className="text-xs font-medium text-slate-900">{a.patientName}</p>
                  <p className="text-[11px] text-slate-500">
                    {a.wardName} • {a.bedNumber}
                  </p>
                </div>
              ),
            },
            {
              key: 'doctor',
              header: 'Doctor Clearance',
              render: (a) => (
                <div className="text-xs">
                  <Badge
                    tone={
                      a.doctorClearance === 'Approved'
                        ? 'green'
                        : a.doctorClearance === 'Rejected'
                        ? 'red'
                        : 'amber'
                    }
                  >
                    {a.doctorClearance === 'Approved' ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <XCircle className="h-3 w-3" />
                    )}
                    {a.doctorClearance}
                  </Badge>
                  <p className="mt-1 text-slate-500">{a.assignedDoctorName}</p>
                </div>
              ),
            },
            {
              key: 'billing',
              header: 'Billing Clearance',
              render: (a) => {
                const { balance, billingReady } = getClearanceSummary(a);
                return (
                  <div className="text-xs">
                    <Badge tone={billingReady ? 'green' : 'amber'}>
                      {billingReady ? 'Cleared' : `Due ${formatCurrency(balance)}`}
                    </Badge>
                  </div>
                );
              },
            },
            {
              key: 'status',
              header: 'Admission Status',
              render: (a) => (
                <Badge tone={a.status === 'Pending Discharge' ? 'amber' : 'teal'}>{a.status}</Badge>
              ),
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (a) => {
                const summary = getClearanceSummary(a);
                return (
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => setInspectTarget(a)}>
                      Details
                    </Button>
                    {!summary.billingReady && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate('/reception/billing')}
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        Settle Bill
                      </Button>
                    )}
                    <Button
                      size="sm"
                      disabled={!summary.canComplete}
                      onClick={() => setConfirmTarget(a)}
                    >
                      <FileCheck className="h-3.5 w-3.5" />
                      Complete Discharge
                    </Button>
                  </div>
                );
              },
            },
          ]}
        />
      </Card>

      <Card title="Discharge History" noPadding>
        <DataTable
          data={dischargeHistory}
          rowKey={(a) => a.id}
          emptyTitle="No completed discharges yet"
          emptyDescription="Completed patient discharges will appear here with clearance audit timestamps."
          columns={[
            { key: 'id', header: 'Admission ID', render: (a) => <span className="font-mono text-xs">{a.id}</span> },
            { key: 'patient', header: 'Patient', render: (a) => `${a.patientName} (${a.patientId})` },
            { key: 'bed', header: 'Released Bed', render: (a) => `${a.wardName} • ${a.bedNumber}` },
            { key: 'doc', header: 'Cleared By', render: (a) => a.doctorClearanceBy || a.assignedDoctorName },
            { key: 'time', header: 'Discharged At', render: (a) => formatDateTime(a.dischargedAt) },
          ]}
        />
      </Card>

      {/* Discharge Details Modal */}
      <Modal
        open={Boolean(inspectTarget)}
        onClose={() => setInspectTarget(null)}
        title={inspectTarget ? `Discharge Details — ${inspectTarget.patientName} (${inspectTarget.id})` : ''}
        size="lg"
      >
        {inspectTarget && (() => {
          const summary = getClearanceSummary(inspectTarget);
          return (
            <div className="space-y-4 text-sm">
              <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-slate-500">Doctor Clearance</p>
                  <Badge tone={summary.doctorReady ? 'green' : 'amber'}>
                    {inspectTarget.doctorClearance}
                  </Badge>
                  {inspectTarget.doctorClearanceBy && (
                    <p className="mt-1 text-xs text-slate-500">
                      By {inspectTarget.doctorClearanceBy} • {formatDateTime(inspectTarget.doctorClearanceAt)}
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-xs text-slate-500">Billing Clearance</p>
                  <Badge tone={summary.billingReady ? 'green' : 'red'}>
                    {summary.billingReady ? 'Cleared (INR 0 Due)' : `Outstanding: ${formatCurrency(summary.balance)}`}
                  </Badge>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Clinical Discharge Summary
                </h4>
                <p className="mt-1.5 text-slate-700">
                  {inspectTarget.dischargeSummary || 'Attending doctor has not yet submitted a discharge summary.'}
                </p>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Final Confirmation Dialog */}
      <Modal
        open={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title="Confirm Final Patient Discharge"
        subtitle={confirmTarget ? `${confirmTarget.patientName} (${confirmTarget.id})` : ''}
        size="md"
      >
        {confirmTarget && (
          <div className="space-y-4 text-sm text-slate-600">
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                Doctor Clearance Approved and Billing Cleared. Completing discharge will close admission{' '}
                <strong>{confirmTarget.id}</strong> and transition Bed{' '}
                <strong>{confirmTarget.bedNumber}</strong> to <strong>Awaiting Cleaning</strong>.
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirmTarget(null)}>
                Cancel
              </Button>
              <Button onClick={handleConfirmDischarge}>Confirm & Finalise Discharge</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
