import React, { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { formatDateTime } from '../../utils/formatters';
import { Badge, Button, Card, FormField, inputCls, PageHeader } from '../../components/ui/NexCareUI';

export const ShiftHandoverPage: React.FC = () => {
  const { db, session, createShiftHandover } = useNexCare();
  const nurses = db.staff.filter((s) => s.role === 'nurse');

  const [wardId, setWardId] = useState(db.wards[0]?.id || '');
  const [fromShift, setFromShift] = useState<'Morning' | 'Afternoon' | 'Night'>('Morning');
  const [toShift, setToShift] = useState<'Morning' | 'Afternoon' | 'Night'>('Afternoon');
  const [receivingNurse, setReceivingNurse] = useState(nurses[0]?.name || '');
  const [criticalNotes, setCriticalNotes] = useState('');
  const [pendingTasksSummary, setPendingTasksSummary] = useState('');
  const [safetyAlertsSummary, setSafetyAlertsSummary] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ward = db.wards.find((w) => w.id === wardId);
    if (!ward || !criticalNotes.trim()) return;

    const patientCount = db.admissions.filter(
      (a) => a.wardId === wardId && a.status !== 'Discharged',
    ).length;

    createShiftHandover({
      wardId,
      wardName: ward.name,
      fromShift,
      toShift,
      preparedBy: session?.name || 'Head Nurse',
      receivingNurse,
      patientCount,
      criticalNotes: criticalNotes.trim(),
      pendingTasksSummary: pendingTasksSummary.trim() || 'Standard routine tasks',
      safetyAlertsSummary: safetyAlertsSummary.trim() || 'No pending safety escalations',
    });

    setCriticalNotes('');
    setPendingTasksSummary('');
    setSafetyAlertsSummary('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shift Handover Records"
        subtitle="Document structured ward handovers across Morning, Afternoon, and Night nursing shifts."
      />

      <Card title="Record New Shift Handover">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FormField label="Ward" required>
              <select value={wardId} onChange={(e) => setWardId(e.target.value)} className={inputCls}>
                {db.wards.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Outgoing Shift" required>
              <select
                value={fromShift}
                onChange={(e) => setFromShift(e.target.value as typeof fromShift)}
                className={inputCls}
              >
                <option value="Morning">Morning</option>
                <option value="Afternoon">Afternoon</option>
                <option value="Night">Night</option>
              </select>
            </FormField>
            <FormField label="Incoming Shift" required>
              <select
                value={toShift}
                onChange={(e) => setToShift(e.target.value as typeof toShift)}
                className={inputCls}
              >
                <option value="Morning">Morning</option>
                <option value="Afternoon">Afternoon</option>
                <option value="Night">Night</option>
              </select>
            </FormField>
            <FormField label="Receiving Nurse" required>
              <select
                value={receivingNurse}
                onChange={(e) => setReceivingNurse(e.target.value)}
                className={inputCls}
              >
                {nurses.map((n) => (
                  <option key={n.id} value={n.name}>
                    {n.name}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          <FormField label="Critical Patient & Clinical Notes (SBAR)" required>
            <textarea
              rows={2}
              required
              value={criticalNotes}
              onChange={(e) => setCriticalNotes(e.target.value)}
              placeholder="Key clinical updates, high-acuity patients, IV lines, oxygen changes..."
              className={inputCls}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Pending Tasks Summary">
              <input
                type="text"
                value={pendingTasksSummary}
                onChange={(e) => setPendingTasksSummary(e.target.value)}
                placeholder="Medications due, dressings, lab draws..."
                className={inputCls}
              />
            </FormField>
            <FormField label="Safety Monitoring & Alerts Summary">
              <input
                type="text"
                value={safetyAlertsSummary}
                onChange={(e) => setSafetyAlertsSummary(e.target.value)}
                placeholder="Fall-risk patients, active bed sensors..."
                className={inputCls}
              />
            </FormField>
          </div>

          <div className="flex justify-end">
            <Button type="submit">
              <ArrowLeftRight className="h-4 w-4" />
              Log Shift Handover
            </Button>
          </div>
        </form>
      </Card>

      <div className="space-y-3">
        {db.shiftHandovers.map((h) => (
          <Card key={h.id}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="teal">{h.wardName}</Badge>
                <Badge tone="navy">
                  {h.fromShift} → {h.toShift}
                </Badge>
                <span className="text-xs text-slate-500">{h.patientCount} inpatient(s)</span>
              </div>
              <span className="text-xs text-slate-400">{formatDateTime(h.createdAt)}</span>
            </div>
            <div className="mt-3 space-y-1.5 text-sm">
              <p className="text-slate-800">{h.criticalNotes}</p>
              <p className="text-xs text-slate-600">
                <strong>Tasks:</strong> {h.pendingTasksSummary}
              </p>
              <p className="text-xs text-slate-600">
                <strong>Safety:</strong> {h.safetyAlertsSummary}
              </p>
              <p className="text-xs text-slate-400">
                Prepared by {h.preparedBy} • Handed over to {h.receivingNurse}
              </p>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
