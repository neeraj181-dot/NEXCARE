import React, { useState } from 'react';
import { Lock, ShieldAlert, Syringe } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { MedAdminStatus, MedicationAdministration } from '../../types/nexcare';
import { formatDateTime } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  DataTable,
  FormField,
  inputCls,
  Modal,
  PageHeader,
} from '../../components/ui/NexCareUI';

const STATUS_TONE: Record<MedAdminStatus, 'amber' | 'green' | 'red' | 'blue' | 'slate'> = {
  Scheduled: 'amber',
  Administered: 'green',
  'Not Administered': 'red',
  Delayed: 'blue',
  Refused: 'slate',
};

export const MedicationAdminPage: React.FC = () => {
  const { db, recordMedicationAdmin } = useNexCare();
  const [marTarget, setMarTarget] = useState<MedicationAdministration | null>(null);
  const [status, setStatus] = useState<MedAdminStatus>('Administered');
  const [notes, setNotes] = useState('');

  const unverifiedPrescriptions = db.prescriptions.filter(
    (p) => p.verificationStatus !== 'Verified',
  );

  const openRecord = (mar: MedicationAdministration, presetStatus: MedAdminStatus) => {
    setMarTarget(mar);
    setStatus(presetStatus);
    setNotes(mar.notes || '');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!marTarget) return;
    recordMedicationAdmin({
      marId: marTarget.id,
      prescriptionId: marTarget.prescriptionId,
      status,
      notes: notes.trim(),
    });
    setMarTarget(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Medication Administration Record (MAR)"
        subtitle="Administer doctor-verified inpatient medications. Unverified or discontinued orders are strictly blocked."
      />

      <Card title="Scheduled & Administered Medications (Verified Orders Only)" noPadding>
        <DataTable
          data={db.medicationAdministrations}
          rowKey={(m) => m.id}
          columns={[
            {
              key: 'patient',
              header: 'Patient',
              render: (m) => (
                <div>
                  <p className="font-medium text-slate-900">{m.patientName}</p>
                  <p className="font-mono text-[11px] text-slate-500">{m.admissionId}</p>
                </div>
              ),
            },
            {
              key: 'med',
              header: 'Prescribed Medicine',
              render: (m) => (
                <div className="text-xs">
                  <p className="font-semibold text-slate-900">
                    <Syringe className="mr-1 inline h-3.5 w-3.5 text-teal-600" />
                    {m.medicineName}
                  </p>
                  <p className="text-slate-600">
                    {m.dosage} • {m.route}
                  </p>
                </div>
              ),
            },
            {
              key: 'time',
              header: 'Scheduled Time',
              render: (m) => <span className="text-xs">{formatDateTime(m.scheduledTime)}</span>,
            },
            {
              key: 'status',
              header: 'Administration Status',
              render: (m) => (
                <div className="text-xs">
                  <Badge tone={STATUS_TONE[m.status]}>{m.status}</Badge>
                  {m.administeredBy && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      {m.administeredBy} • {formatDateTime(m.administeredAt)}
                    </p>
                  )}
                  {m.notes && <p className="text-[11px] text-slate-600">{m.notes}</p>}
                </div>
              ),
            },
            {
              key: 'actions',
              header: 'Record Administration',
              render: (m) => {
                const rx = db.prescriptions.find((p) => p.id === m.prescriptionId);
                const isVerified = rx?.verificationStatus === 'Verified';
                if (!isVerified) {
                  return (
                    <Badge tone="red">
                      <Lock className="h-3 w-3" />
                      Order Locked
                    </Badge>
                  );
                }
                return (
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" onClick={() => openRecord(m, 'Administered')}>
                      Administered
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openRecord(m, 'Delayed')}
                    >
                      Delayed
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openRecord(m, 'Refused')}
                    >
                      Refused
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openRecord(m, 'Not Administered')}
                    >
                      Not Given
                    </Button>
                  </div>
                );
              },
            },
          ]}
        />
      </Card>

      {/* Blocked Unverified Prescriptions */}
      <Card
        title="Blocked / Unverified Prescriptions"
        subtitle="Safety enforcement: Nurses cannot administer Draft or Discontinued prescriptions."
      >
        {unverifiedPrescriptions.length === 0 ? (
          <p className="text-xs text-slate-500">No unverified draft prescriptions pending.</p>
        ) : (
          <div className="space-y-2">
            {unverifiedPrescriptions.map((rx) => (
              <div
                key={rx.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-4 py-3 text-xs text-rose-900"
              >
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                  <div>
                    <span className="font-semibold">
                      {rx.medicineName} ({rx.dosage}) — {rx.patientName}
                    </span>
                    <p className="text-rose-700">
                      Status: {rx.verificationStatus} • Ordered by {rx.doctorName}
                    </p>
                  </div>
                </div>
                <Badge tone="red">
                  <Lock className="h-3 w-3" />
                  Administration Blocked
                </Badge>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(marTarget)}
        onClose={() => setMarTarget(null)}
        title={`Record Medication Administration — ${marTarget?.medicineName}`}
        subtitle={marTarget ? `${marTarget.patientName} (${marTarget.dosage}, ${marTarget.route})` : ''}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <FormField label="Administration Status" required>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as MedAdminStatus)}
              className={inputCls}
            >
              <option value="Administered">Administered</option>
              <option value="Not Administered">Not Administered</option>
              <option value="Delayed">Delayed</option>
              <option value="Refused">Refused</option>
            </select>
          </FormField>
          <FormField
            label="Clinical Notes / Reason"
            required={status !== 'Administered'}
          >
            <textarea
              rows={3}
              required={status !== 'Administered'}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Document site, tolerance, delay reason, or patient refusal details..."
              className={inputCls}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMarTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Save MAR Entry</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
