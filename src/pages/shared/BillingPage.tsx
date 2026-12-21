import React, { useMemo, useState } from 'react';
import { CreditCard, FileText, Pill, Plus, Printer, Receipt } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { BillingAccount, ChargeCategory, PaymentRecord } from '../../types/nexcare';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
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
  StatCard,
} from '../../components/ui/NexCareUI';

export const BillingPage: React.FC = () => {
  const {
    db,
    getInvoiceTotals,
    generateOrGetBill,
    addBillingCharge,
    confirmMedicineDispenseCharge,
    recordPayment,
  } = useNexCare();

  const [filterStatus, setFilterStatus] = useState<'ALL' | 'PENDING_BALANCE' | 'PAID'>('ALL');
  const [selectedInvoice, setSelectedInvoice] = useState<BillingAccount | null>(null);
  const [chargeTarget, setChargeTarget] = useState<BillingAccount | null>(null);
  const [payTarget, setPayTarget] = useState<BillingAccount | null>(null);

  const [chargeForm, setChargeForm] = useState({
    category: 'Treatment' as Exclude<ChargeCategory, 'Medicine'>,
    description: '',
    quantity: 1,
    unitPrice: 500,
  });

  const [payForm, setPayForm] = useState({
    amount: 0,
    method: 'Card' as PaymentRecord['method'],
    reference: '',
    notes: '',
  });
  const [error, setError] = useState('');

  const pendingDispensePrescriptions = useMemo(
    () =>
      db.prescriptions.filter(
        (rx) => rx.verificationStatus === 'Verified' && !rx.dispensedConfirmed,
      ),
    [db.prescriptions],
  );

  const totals = useMemo(() => {
    let billed = 0;
    let collected = 0;
    let outstanding = 0;
    for (const acc of db.billingAccounts) {
      const t = getInvoiceTotals(acc);
      billed += t.total;
      collected += t.paid;
      outstanding += t.balance;
    }
    return { billed, collected, outstanding };
  }, [db.billingAccounts, getInvoiceTotals]);

  const filteredInvoices = useMemo(() => {
    return db.billingAccounts.filter((acc) => {
      const { balance } = getInvoiceTotals(acc);
      if (filterStatus === 'PENDING_BALANCE') return balance > 0;
      if (filterStatus === 'PAID') return balance === 0;
      return true;
    });
  }, [db.billingAccounts, filterStatus, getInvoiceTotals]);

  const liveSelectedInvoice = selectedInvoice
    ? db.billingAccounts.find((b) => b.id === selectedInvoice.id) || selectedInvoice
    : null;

  const handleAddCharge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chargeTarget) return;
    setError('');
    const res = addBillingCharge({
      admissionId: chargeTarget.admissionId,
      category: chargeForm.category,
      description: chargeForm.description,
      quantity: chargeForm.quantity,
      unitPrice: chargeForm.unitPrice,
    });
    if (!res.ok) {
      setError(res.error || 'Could not add charge.');
      return;
    }
    setChargeTarget(null);
    setChargeForm({ category: 'Treatment', description: '', quantity: 1, unitPrice: 500 });
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setError('');
    const res = recordPayment({
      billingId: payTarget.id,
      amount: payForm.amount,
      method: payForm.method,
      reference: payForm.reference,
      notes: payForm.notes,
    });
    if (!res.ok) {
      setError(res.error || 'Could not record payment.');
      return;
    }
    setPayTarget(null);
  };

  const admissionsWithoutBill = db.admissions.filter(
    (a) => !db.billingAccounts.some((b) => b.admissionId === a.id),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing & Invoice Management"
        subtitle="Manage inpatient charges, confirm pharmacy medicine dispensing prior to billing, record payments, and print invoices."
        actions={
          admissionsWithoutBill.length > 0 && (
            <Button
              variant="outline"
              onClick={() => generateOrGetBill(admissionsWithoutBill[0].id)}
            >
              <Plus className="h-4 w-4" />
              Generate Pending Bill ({admissionsWithoutBill[0].id})
            </Button>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Total Billed"
          value={formatCurrency(totals.billed)}
          icon={<Receipt className="h-5 w-5" />}
          tone="navy"
        />
        <StatCard
          label="Payments Collected"
          value={formatCurrency(totals.collected)}
          icon={<CreditCard className="h-5 w-5" />}
          tone="green"
        />
        <StatCard
          label="Outstanding Balance"
          value={formatCurrency(totals.outstanding)}
          icon={<FileText className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      {/* Confirmed Dispensing Rule Panel */}
      <Card
        title="Pharmacy Dispensing Confirmation Queue"
        subtitle="Verified prescriptions do NOT appear on patient bills until dispensing or purchase is explicitly confirmed."
      >
        {pendingDispensePrescriptions.length === 0 ? (
          <p className="text-xs text-slate-500">
            No unbilled verified prescriptions awaiting dispensing confirmation.
          </p>
        ) : (
          <div className="space-y-2.5">
            {pendingDispensePrescriptions.map((rx) => (
              <div
                key={rx.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {rx.medicineName} ({rx.dosage}, {rx.route}) — {rx.patientName}
                  </p>
                  <p className="text-slate-500">
                    Admission: {rx.admissionId} • Prescribed by {rx.doctorName} • Unit Rate:{' '}
                    {formatCurrency(rx.unitPrice)}
                  </p>
                </div>
                <Button size="sm" onClick={() => confirmMedicineDispenseCharge(rx.id, 1)}>
                  <Pill className="h-3.5 w-3.5" />
                  Confirm Dispense & Bill ({formatCurrency(rx.unitPrice)})
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Invoices Table */}
      <Card
        title="Inpatient Invoices"
        action={
          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {[
              { id: 'ALL', label: 'All' },
              { id: 'PENDING_BALANCE', label: 'Pending Payments' },
              { id: 'PAID', label: 'Paid / Cleared' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterStatus(tab.id as typeof filterStatus)}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  filterStatus === tab.id ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        }
        noPadding
      >
        <DataTable
          data={filteredInvoices}
          rowKey={(b) => b.id}
          columns={[
            {
              key: 'id',
              header: 'Invoice / Admission',
              render: (b) => (
                <div>
                  <span className="font-mono text-xs font-semibold text-teal-700">{b.id}</span>
                  <p className="text-[11px] text-slate-500">{b.admissionId}</p>
                </div>
              ),
            },
            {
              key: 'patient',
              header: 'Patient & Bed',
              render: (b) => (
                <div>
                  <p className="font-medium text-slate-900">{b.patientName}</p>
                  <p className="text-xs text-slate-500">
                    {b.wardName} ({b.bedNumber})
                  </p>
                </div>
              ),
            },
            {
              key: 'amounts',
              header: 'Financial Summary',
              render: (b) => {
                const t = getInvoiceTotals(b);
                return (
                  <div className="text-xs">
                    <p className="text-slate-800">Total: {formatCurrency(t.total)}</p>
                    <p className="text-emerald-700">Paid: {formatCurrency(t.paid)}</p>
                    <p className="font-semibold text-rose-700">Due: {formatCurrency(t.balance)}</p>
                  </div>
                );
              },
            },
            {
              key: 'status',
              header: 'Status',
              render: (b) => (
                <Badge
                  tone={
                    b.paymentStatus === 'Paid'
                      ? 'green'
                      : b.paymentStatus === 'Partial'
                      ? 'amber'
                      : 'red'
                  }
                >
                  {b.paymentStatus}
                </Badge>
              ),
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (b) => {
                const { balance } = getInvoiceTotals(b);
                return (
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => setSelectedInvoice(b)}>
                      <Printer className="h-3.5 w-3.5" />
                      Invoice
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setError('');
                        setChargeTarget(b);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Charge
                    </Button>
                    {balance > 0 && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setError('');
                          setPayTarget(b);
                          setPayForm({
                            amount: balance,
                            method: 'Card',
                            reference: '',
                            notes: '',
                          });
                        }}
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        Record Payment
                      </Button>
                    )}
                  </div>
                );
              },
            },
          ]}
        />
      </Card>

      {/* Add Charge Modal */}
      <Modal
        open={Boolean(chargeTarget)}
        onClose={() => setChargeTarget(null)}
        title={`Add Hospital Charge — ${chargeTarget?.id}`}
        subtitle="Medicine charges must be confirmed via the Pharmacy Dispensing Queue."
        size="md"
      >
        <form onSubmit={handleAddCharge} className="space-y-4">
          {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
          <FormField label="Charge Category" required>
            <select
              value={chargeForm.category}
              onChange={(e) =>
                setChargeForm({
                  ...chargeForm,
                  category: e.target.value as Exclude<ChargeCategory, 'Medicine'>,
                })
              }
              className={inputCls}
            >
              <option value="Ward & Bed">Ward & Bed Charges</option>
              <option value="Treatment">Treatment / Procedure Charges</option>
              <option value="Other">Other Charges</option>
            </select>
          </FormField>
          <FormField label="Description" required>
            <input
              type="text"
              required
              value={chargeForm.description}
              onChange={(e) => setChargeForm({ ...chargeForm, description: e.target.value })}
              placeholder="e.g. Specialist consultation / Lab panel / Additional ward day"
              className={inputCls}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Quantity" required>
              <input
                type="number"
                min={1}
                required
                value={chargeForm.quantity}
                onChange={(e) => setChargeForm({ ...chargeForm, quantity: Number(e.target.value) })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Unit Price (INR)" required>
              <input
                type="number"
                min={0}
                required
                value={chargeForm.unitPrice}
                onChange={(e) => setChargeForm({ ...chargeForm, unitPrice: Number(e.target.value) })}
                className={inputCls}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setChargeTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Add Charge</Button>
          </div>
        </form>
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Record Payment — ${payTarget?.id}`}
        subtitle={payTarget ? `${payTarget.patientName} (${payTarget.admissionId})` : ''}
        size="md"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Amount (INR)" required>
              <input
                type="number"
                min={1}
                required
                value={payForm.amount}
                onChange={(e) => setPayForm({ ...payForm, amount: Number(e.target.value) })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Payment Method" required>
              <select
                value={payForm.method}
                onChange={(e) =>
                  setPayForm({ ...payForm, method: e.target.value as PaymentRecord['method'] })
                }
                className={inputCls}
              >
                <option value="Card">Card</option>
                <option value="Cash">Cash</option>
                <option value="UPI / Bank Transfer">UPI / Bank Transfer</option>
                <option value="Insurance">Insurance Settlement</option>
              </select>
            </FormField>
          </div>
          <FormField label="Transaction / Receipt Reference">
            <input
              type="text"
              value={payForm.reference}
              onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })}
              placeholder="e.g. TXN-99210 or INS-AUTH-44"
              className={inputCls}
            />
          </FormField>
          <FormField label="Notes">
            <input
              type="text"
              value={payForm.notes}
              onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
              className={inputCls}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Confirm Payment</Button>
          </div>
        </form>
      </Modal>

      {/* Printable Invoice Modal */}
      <Modal
        open={Boolean(liveSelectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={liveSelectedInvoice ? `Tax & Clinical Invoice — ${liveSelectedInvoice.id}` : ''}
        size="xl"
      >
        {liveSelectedInvoice && (
          <div className="print-only-container space-y-5 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">{db.settings.hospitalName}</h3>
                <p className="text-xs text-slate-500">{db.settings.address}</p>
                <p className="text-xs text-slate-500">
                  {db.settings.phone} • {db.settings.email}
                </p>
              </div>
              <div className="text-right text-xs">
                <p className="font-mono font-bold text-teal-700">{liveSelectedInvoice.id}</p>
                <p>Admission: {liveSelectedInvoice.admissionId}</p>
                <p>Generated: {formatDateTime(liveSelectedInvoice.generatedAt)}</p>
              </div>
            </div>

            <div className="grid gap-3 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-3">
              <div>
                <span className="text-slate-400">Patient:</span>{' '}
                <strong className="text-slate-900">{liveSelectedInvoice.patientName}</strong> ({liveSelectedInvoice.patientId})
              </div>
              <div>
                <span className="text-slate-400">Ward:</span> {liveSelectedInvoice.wardName}
              </div>
              <div>
                <span className="text-slate-400">Bed:</span> {liveSelectedInvoice.bedNumber}
              </div>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Itemised Charges
              </h4>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2">Description</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {liveSelectedInvoice.charges.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-2 font-medium">{c.category}</td>
                      <td className="px-3 py-2">{c.description}</td>
                      <td className="px-3 py-2 text-right">{c.quantity}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(c.unitPrice)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatCurrency(c.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Payment History
              </h4>
              {liveSelectedInvoice.payments.length === 0 ? (
                <p className="text-xs text-slate-500">No payments recorded yet.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {liveSelectedInvoice.payments.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded border border-slate-200 px-3 py-2"
                    >
                      <span>
                        {p.method} ({p.reference}) • {formatDateTime(p.paidAt)}
                      </span>
                      <span className="font-semibold text-emerald-700">
                        -{formatCurrency(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {(() => {
              const t = getInvoiceTotals(liveSelectedInvoice);
              return (
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4">
                  <div className="space-y-1 text-xs">
                    <p>
                      Total Billed: <strong>{formatCurrency(t.total)}</strong>
                    </p>
                    <p>
                      Total Paid: <strong className="text-emerald-700">{formatCurrency(t.paid)}</strong>
                    </p>
                    <p className="text-sm">
                      Outstanding Balance:{' '}
                      <strong className={t.balance > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                        {formatCurrency(t.balance)}
                      </strong>
                    </p>
                  </div>
                  <div className="no-print flex gap-2">
                    <Button variant="outline" onClick={() => window.print()}>
                      <Printer className="h-4 w-4" />
                      Print Invoice
                    </Button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </Modal>
    </div>
  );
};
