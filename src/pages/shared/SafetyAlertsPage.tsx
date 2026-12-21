import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import type { SafetyAlert, SafetyAlertStatus } from '../../types/nexcare';
import { formatDateTime } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FormField,
  inputCls,
  Modal,
  PageHeader,
  StatCard,
} from '../../components/ui/NexCareUI';

const STATUS_BADGE_TONE: Record<SafetyAlertStatus, 'red' | 'amber' | 'purple' | 'slate' | 'green'> = {
  Unacknowledged: 'red',
  Acknowledged: 'amber',
  'Verified Fall': 'purple',
  'False Alarm': 'slate',
  Resolved: 'green',
};

export const SafetyAlertsPage: React.FC = () => {
  const {
    db,
    session,
    acknowledgeSafetyAlert,
    verifySafetyAlert,
    markFalseAlarmAlert,
    resolveSafetyAlert,
  } = useNexCare();

  const [statusFilter, setStatusFilter] = useState<'ALL' | SafetyAlertStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [outcomeTarget, setOutcomeTarget] = useState<SafetyAlert | null>(null);
  const [outcomeText, setOutcomeText] = useState('');
  const [verifyBedInput, setVerifyBedInput] = useState('');

  const scopedAlerts = useMemo(() => {
    const nurseObj = session?.role === 'nurse'
      ? db.staff.find((s) => s.id === session.userId)
      : undefined;
    const nurseWardName = nurseObj?.assignedWardId
      ? db.wards.find((w) => w.id === nurseObj.assignedWardId)?.name
      : undefined;

    return db.safetyAlerts.filter((alert) => {
      if (session?.role !== 'nurse') return true;
      if (alert.assignedNurseId && alert.assignedNurseId === session.userId) return true;
      if (
        alert.admissionId &&
        db.admissions.some((adm) => adm.id === alert.admissionId && adm.assignedNurseId === session.userId)
      ) {
        return true;
      }
      if (nurseWardName && alert.wardName === nurseWardName) return true;
      // Show live/demo alerts not yet tied to a specific nurse so nurses can verify them
      if (!alert.assignedNurseId && !alert.admissionId) return true;
      return false;
    });
  }, [db.safetyAlerts, db.admissions, db.staff, db.wards, session]);

  const filteredAlerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedAlerts.filter((a) => {
      const matchStatus = statusFilter === 'ALL' || a.status === statusFilter;
      const matchQuery =
        !q ||
        a.id.toLowerCase().includes(q) ||
        a.patientName.toLowerCase().includes(q) ||
        (a.recognizedBedNumber || a.bedNumber).toLowerCase().includes(q) ||
        a.wardName.toLowerCase().includes(q) ||
        a.cameraId.toLowerCase().includes(q);
      return matchStatus && matchQuery;
    });
  }, [scopedAlerts, statusFilter, searchQuery]);

  const unackCount = scopedAlerts.filter((a) => a.status === 'Unacknowledged').length;
  const verifiedCount = scopedAlerts.filter((a) => a.status === 'Verified Fall').length;
  const falseAlarmCount = scopedAlerts.filter((a) => a.status === 'False Alarm').length;
  const resolvedCount = scopedAlerts.filter((a) => a.status === 'Resolved').length;

  const handleSaveOutcome = (e: React.FormEvent) => {
    e.preventDefault();
    if (!outcomeTarget) return;
    resolveSafetyAlert(outcomeTarget.id, outcomeText);
    setOutcomeTarget(null);
    setOutcomeText('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Patient Safety Alerts & Fall Verification"
        subtitle="Review AI-detected fall events, verify recognized bed numbers, confirm or dismiss false alarms, and record bedside outcomes."
      />

      <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
        <strong>Human Verification Required:</strong> AI fall alerts are decision-support signals only and must be verified by nursing staff. Do not rely on automated alerts as a substitute for clinical monitoring.
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Unacknowledged Alerts"
          value={unackCount}
          icon={<ShieldAlert className="h-5 w-5" />}
          tone={unackCount > 0 ? 'red' : 'green'}
          onClick={() => setStatusFilter('Unacknowledged')}
        />
        <StatCard
          label="Verified Falls"
          value={verifiedCount}
          icon={<AlertTriangle className="h-5 w-5" />}
          tone="amber"
          onClick={() => setStatusFilter('Verified Fall')}
        />
        <StatCard
          label="False Alarms"
          value={falseAlarmCount}
          icon={<XCircle className="h-5 w-5" />}
          tone="navy"
          onClick={() => setStatusFilter('False Alarm')}
        />
        <StatCard
          label="Resolved Alerts"
          value={resolvedCount}
          icon={<CheckCircle2 className="h-5 w-5" />}
          tone="green"
          onClick={() => setStatusFilter('Resolved')}
        />
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'Unacknowledged', 'Acknowledged', 'Verified Fall', 'False Alarm', 'Resolved'] as const).map(
              (st) => (
                <Button
                  key={st}
                  size="sm"
                  variant={statusFilter === st ? 'primary' : 'outline'}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === 'ALL' ? `All (${scopedAlerts.length})` : st}
                </Button>
              ),
            )}
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Alert ID, bed, ward, camera..."
            className={`${inputCls} max-w-xs`}
          />
        </div>
      </Card>

      <Card title="Alert Queue & History" noPadding>
        {filteredAlerts.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching safety alerts"
              description="Adjust status filters or run live camera monitoring to detect events."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Alert ID & Time</th>
                  <th className="px-4 py-3">Bed & Ward</th>
                  <th className="px-4 py-3">Patient & Assigned Nurse</th>
                  <th className="px-4 py-3">Event & AI Confidence</th>
                  <th className="px-4 py-3">Status & Outcome</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAlerts.map((a) => {
                  const isUnack = a.status === 'Unacknowledged';
                  const displayBed = a.recognizedBedNumber || a.observedBed || a.bedNumber || 'Unknown Bed';
                  return (
                    <tr
                      key={a.id}
                      className={
                        isUnack
                          ? 'border-l-4 border-l-rose-600 bg-rose-50/90 hover:bg-rose-100/70'
                          : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="px-4 py-3 align-top">
                        <p className="font-mono text-xs font-semibold text-slate-900">{a.id}</p>
                        <p className="mt-0.5 text-xs text-slate-600">{formatDateTime(a.eventTime)}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">Cam: {a.cameraId}</p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-sm font-bold text-slate-900">{displayBed}</span>
                          {a.bedAssociationUncertain && (
                            <Badge tone="amber">Verify Bed</Badge>
                          )}
                        </div>
                        <p className="text-xs text-slate-600">{a.wardName}</p>
                        {typeof a.bedAssociationConfidence === 'number' && (
                          <p className="text-[11px] text-slate-500">
                            Bed Assoc: {Math.round(a.bedAssociationConfidence * 100)}%
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-medium text-slate-900">{a.patientName}</p>
                        <p className="font-mono text-[11px] text-slate-500">{a.patientId}</p>
                        <p className="mt-1 text-xs text-slate-600">
                          Nurse: <span className="font-medium">{a.assignedNurseName || 'Ward On-Duty'}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <Badge tone={a.eventType === 'Possible fall detected' ? 'red' : 'amber'}>
                          <ShieldAlert className="h-3 w-3" />
                          {a.eventType}
                        </Badge>
                        <p className="mt-1 text-xs text-slate-700">
                          Detection: <strong>{Math.round(a.confidence * 100)}%</strong>
                        </p>
                        {a.fallReason && (
                          <p className="mt-0.5 max-w-xs text-[11px] text-slate-500">{a.fallReason}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <Badge tone={STATUS_BADGE_TONE[a.status]}>{a.status}</Badge>
                        {a.acknowledgedBy && (
                          <p className="mt-1 text-[11px] text-slate-500">Ack: {a.acknowledgedBy}</p>
                        )}
                        {a.verifiedBy && (
                          <p className="text-[11px] text-slate-500">Verified: {a.verifiedBy}</p>
                        )}
                        {a.outcome && <p className="mt-1 max-w-xs text-xs text-slate-700">{a.outcome}</p>}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap gap-1.5">
                          {a.status === 'Unacknowledged' && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => acknowledgeSafetyAlert(a.id)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Acknowledge
                            </Button>
                          )}
                          {a.status !== 'Verified Fall' && a.status !== 'Resolved' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                verifySafetyAlert(
                                  a.id,
                                  'Fall verified after bedside/camera inspection',
                                  verifyBedInput || undefined,
                                );
                                setVerifyBedInput('');
                              }}
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Verify Fall
                            </Button>
                          )}
                          {a.status !== 'False Alarm' && a.status !== 'Resolved' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => markFalseAlarmAlert(a.id)}
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              False Alarm
                            </Button>
                          )}
                          {a.status !== 'Resolved' && (
                            <Button
                              size="sm"
                              onClick={() => {
                                setOutcomeTarget(a);
                                setOutcomeText(a.outcome || '');
                              }}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Resolve
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(outcomeTarget)}
        onClose={() => setOutcomeTarget(null)}
        title="Resolve Safety Alert & Document Outcome"
        subtitle={
          outcomeTarget
            ? `${outcomeTarget.patientName} (${outcomeTarget.recognizedBedNumber || outcomeTarget.bedNumber}) — ${outcomeTarget.eventType}`
            : ''
        }
        size="md"
      >
        <form onSubmit={handleSaveOutcome} className="space-y-4">
          <FormField label="Clinical Outcome & Intervention" required>
            <textarea
              rows={3}
              required
              value={outcomeText}
              onChange={(e) => setOutcomeText(e.target.value)}
              placeholder="e.g. Nurse attended within 30s; patient assisted back to bed, vitals stable, doctor notified."
              className={inputCls}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOutcomeTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Resolve Alert</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
