import React, { useMemo, useState } from 'react';
import { CheckCircle2, Sparkles, UserCheck } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { recommendNursesForAdmission } from '../../services/clinicalAiService';
import {
  Badge,
  Button,
  Card,
  DataTable,
  FormField,
  inputCls,
  PageHeader,
} from '../../components/ui/NexCareUI';

export const NurseAssignmentsPage: React.FC = () => {
  const { db, assignNurse } = useNexCare();

  const activeAdmissions = useMemo(
    () => db.admissions.filter((a) => a.status !== 'Discharged'),
    [db.admissions],
  );

  const unassignedFirst =
    activeAdmissions.find((a) => !a.assignedNurseId) || activeAdmissions[0];

  const [selectedAdmissionId, setSelectedAdmissionId] = useState(unassignedFirst?.id || '');
  const selectedAdmission =
    activeAdmissions.find((a) => a.id === selectedAdmissionId) || activeAdmissions[0];

  const recommendations = useMemo(() => {
    if (!selectedAdmission) return [];
    return recommendNursesForAdmission({
      admission: selectedAdmission,
      nurses: db.staff,
      activeAdmissions,
    });
  }, [selectedAdmission, db.staff, activeAdmissions]);

  const [manualNurseId, setManualNurseId] = useState('');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nurse Assignments & AI Allocation Advisory"
        subtitle="Allocate ward nurses to admitted patients. AI recommendations weigh ward match, shift, availability, workload, and experience — Head Nurse makes final approval."
      />

      {selectedAdmission && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Patient & Recommendation Panel */}
          <Card
            title="AI-Assisted Nurse Recommendation"
            subtitle="Advisory scoring only — approve top match or choose manually."
            className="lg:col-span-2"
          >
            <div className="mb-4 grid gap-4 sm:grid-cols-2">
              <FormField label="Select Inpatient to Assign / Reassign">
                <select
                  value={selectedAdmission.id}
                  onChange={(e) => setSelectedAdmissionId(e.target.value)}
                  className={inputCls}
                >
                  {activeAdmissions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.patientName} ({a.bedNumber}) —{' '}
                      {a.assignedNurseName ? `Assigned: ${a.assignedNurseName}` : 'UNASSIGNED'}
                    </option>
                  ))}
                </select>
              </FormField>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <p className="font-semibold text-slate-900">
                  {selectedAdmission.wardName} • Bed {selectedAdmission.bedNumber}
                </p>
                <p className="mt-0.5 text-slate-600">{selectedAdmission.admissionReason}</p>
                <p className="mt-1 text-slate-500">
                  Current Nurse:{' '}
                  <strong>{selectedAdmission.assignedNurseName || 'None assigned'}</strong>
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {recommendations.map((rec) => (
                <div
                  key={rec.nurse.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                    rec.recommended
                      ? 'border-teal-300 bg-teal-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900">{rec.nurse.name}</p>
                      {rec.recommended && (
                        <Badge tone="teal">
                          <Sparkles className="h-3 w-3" />
                          AI Recommended (Score {rec.score})
                        </Badge>
                      )}
                      <Badge tone="navy">{rec.nurse.shift} Shift</Badge>
                      <Badge
                        tone={
                          rec.workloadLabel === 'Overloaded'
                            ? 'red'
                            : rec.workloadLabel === 'High'
                            ? 'amber'
                            : 'green'
                        }
                      >
                        {rec.workloadLabel} Workload ({rec.assignedCount} pts)
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-600">{rec.reasons.join(' • ')}</p>
                  </div>

                  <Button
                    size="sm"
                    variant={rec.recommended ? 'primary' : 'outline'}
                    onClick={() => assignNurse(selectedAdmission.id, rec.nurse.id)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {selectedAdmission.assignedNurseId === rec.nurse.id
                      ? 'Currently Assigned'
                      : 'Approve & Assign'}
                  </Button>
                </div>
              ))}
            </div>
          </Card>

          {/* Direct Manual Override */}
          <Card
            title="Manual Assignment Override"
            subtitle="Head Nurse final decision control."
            className="lg:col-span-1"
          >
            <div className="space-y-4">
              <FormField label="Choose Any Active Nurse">
                <select
                  value={manualNurseId || recommendations[0]?.nurse.id || ''}
                  onChange={(e) => setManualNurseId(e.target.value)}
                  className={inputCls}
                >
                  {db.staff
                    .filter((s) => s.role === 'nurse' && s.status === 'Active')
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name} ({n.shift}, {n.availability})
                      </option>
                    ))}
                </select>
              </FormField>
              <Button
                className="w-full"
                onClick={() =>
                  assignNurse(
                    selectedAdmission.id,
                    manualNurseId || recommendations[0]?.nurse.id || '',
                  )
                }
              >
                <UserCheck className="h-4 w-4" />
                Confirm Manual Assignment
              </Button>
              <p className="text-xs text-slate-500">
                Assigning a nurse immediately updates the Nurse Portal roster and triggers an assignment notification.
              </p>
            </div>
          </Card>
        </div>
      )}

      {/* Full Allocation Table */}
      <Card title="Current Patient-to-Nurse Allocation" noPadding>
        <DataTable
          data={activeAdmissions}
          rowKey={(a) => a.id}
          columns={[
            {
              key: 'patient',
              header: 'Patient',
              render: (a) => (
                <div>
                  <p className="font-medium text-slate-900">{a.patientName}</p>
                  <p className="font-mono text-xs text-slate-500">{a.id}</p>
                </div>
              ),
            },
            { key: 'ward', header: 'Ward & Bed', render: (a) => `${a.wardName} (${a.bedNumber})` },
            { key: 'doc', header: 'Doctor', render: (a) => a.assignedDoctorName },
            {
              key: 'nurse',
              header: 'Assigned Nurse',
              render: (a) =>
                a.assignedNurseName ? (
                  <Badge tone="teal">{a.assignedNurseName}</Badge>
                ) : (
                  <Badge tone="red">Needs Allocation</Badge>
                ),
            },
            {
              key: 'select',
              header: 'Action',
              render: (a) => (
                <Button size="sm" variant="outline" onClick={() => setSelectedAdmissionId(a.id)}>
                  Review Options
                </Button>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
};
