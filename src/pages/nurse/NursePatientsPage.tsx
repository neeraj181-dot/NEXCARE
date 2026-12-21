import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, Syringe, Video } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { Badge, Button, Card, DataTable, PageHeader } from '../../components/ui/NexCareUI';

export const NursePatientsPage: React.FC = () => {
  const { db, session } = useNexCare();
  const navigate = useNavigate();
  const [scope, setScope] = useState<'mine' | 'all'>('mine');

  const active = db.admissions.filter((a) => a.status !== 'Discharged');
  const rows = scope === 'mine' ? active.filter((a) => a.assignedNurseId === session?.userId) : active;

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Assigned Patients"
        subtitle="View allocated beds, allergies, clinical precautions, and launch bedside care actions."
        actions={
          <div className="flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setScope('mine')}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                scope === 'mine' ? 'bg-teal-600 text-white' : 'text-slate-600'
              }`}
            >
              Assigned to Me
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                scope === 'all' ? 'bg-teal-600 text-white' : 'text-slate-600'
              }`}
            >
              All Ward Inpatients
            </button>
          </div>
        }
      />

      <Card noPadding>
        <DataTable
          data={rows}
          rowKey={(a) => a.id}
          emptyTitle="No patients assigned to you yet"
          emptyDescription="Head Nurse assigns ward patients from Nurse Assignments. You can also view All Ward Inpatients."
          columns={[
            {
              key: 'patient',
              header: 'Patient',
              render: (a) => (
                <div>
                  <p className="font-medium text-slate-900">{a.patientName}</p>
                  <p className="font-mono text-xs text-teal-700">
                    {a.patientId} • {a.id}
                  </p>
                </div>
              ),
            },
            {
              key: 'bed',
              header: 'Ward & Bed',
              render: (a) => (
                <div className="text-xs">
                  <p className="font-semibold text-slate-800">{a.bedNumber}</p>
                  <p className="text-slate-500">{a.wardName}</p>
                </div>
              ),
            },
            {
              key: 'doctor',
              header: 'Attending Doctor',
              render: (a) => <span className="text-xs">{a.assignedDoctorName}</span>,
            },
            {
              key: 'notes',
              header: 'Care Notes',
              render: (a) => <span className="text-xs text-slate-600">{a.admissionNotes || a.admissionReason}</span>,
            },
            {
              key: 'monitoring',
              header: 'Safety Monitor',
              render: (a) => {
                const activeMon = db.monitoringSessions.some(
                  (m) => m.admissionId === a.id && m.status === 'Active',
                );
                return activeMon ? <Badge tone="teal">Active</Badge> : <Badge tone="slate">Standard</Badge>;
              },
            },
            {
              key: 'actions',
              header: 'Bedside Actions',
              render: () => (
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => navigate('/nurse/vitals')}>
                    <Activity className="h-3.5 w-3.5" />
                    Vitals
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => navigate('/nurse/medications')}>
                    <Syringe className="h-3.5 w-3.5" />
                    MAR
                  </Button>
                  <Button size="sm" onClick={() => navigate('/nurse/safety-monitoring')}>
                    <Video className="h-3.5 w-3.5" />
                    Monitor
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
};
