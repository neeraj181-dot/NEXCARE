import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Pill, Stethoscope } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { Admission } from '../../types/nexcare';
import { Badge, Button, Card, DataTable, PageHeader } from '../../components/ui/NexCareUI';

export const DoctorPatientsPage: React.FC = () => {
  const { db, session } = useNexCare();
  const navigate = useNavigate();
  const [scope, setScope] = useState<'mine' | 'all'>('mine');

  const activeAdmissions = db.admissions.filter((a) => a.status !== 'Discharged');
  const displayed: Admission[] =
    scope === 'mine'
      ? activeAdmissions.filter((a) => a.assignedDoctorId === session?.userId)
      : activeAdmissions;

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Assigned Inpatients"
        subtitle="Inspect inpatient status, allergies, clinical notes, prescriptions, and initiate discharge review."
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
              All Active Inpatients
            </button>
          </div>
        }
      />

      <Card noPadding>
        <DataTable
          data={displayed}
          rowKey={(a) => a.id}
          emptyTitle="No patients in this view"
          emptyDescription="Switch to All Active Inpatients or await reception admission assignment."
          columns={[
            {
              key: 'patient',
              header: 'Patient',
              render: (a) => {
                const pt = db.patients.find((p) => p.id === a.patientId);
                return (
                  <div>
                    <p className="font-medium text-slate-900">{a.patientName}</p>
                    <p className="text-xs text-slate-500">
                      {a.patientId} • {pt?.age}y {pt?.gender} • {pt?.bloodGroup}
                    </p>
                  </div>
                );
              },
            },
            {
              key: 'bed',
              header: 'Admission & Bed',
              render: (a) => (
                <div className="text-xs">
                  <span className="font-mono font-semibold text-teal-700">{a.id}</span>
                  <p className="text-slate-600">
                    {a.wardName} ({a.bedNumber})
                  </p>
                </div>
              ),
            },
            {
              key: 'allergies',
              header: 'Allergies',
              render: (a) => {
                const pt = db.patients.find((p) => p.id === a.patientId);
                return pt && pt.knownAllergies.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {pt.knownAllergies.map((al) => (
                      <Badge key={al} tone="red">
                        {al}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">None</span>
                );
              },
            },
            {
              key: 'status',
              header: 'Clearance',
              render: (a) => (
                <Badge tone={a.doctorClearance === 'Approved' ? 'green' : 'amber'}>
                  {a.doctorClearance}
                </Badge>
              ),
            },
            {
              key: 'actions',
              header: 'Clinical Actions',
              render: (a) => (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate(`/doctor/medical-records?patientId=${a.patientId}`)}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Record
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate(`/doctor/diagnosis-treatment?patientId=${a.patientId}`)}
                  >
                    <Stethoscope className="h-3.5 w-3.5" />
                    Diagnose
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => navigate(`/doctor/prescriptions?patientId=${a.patientId}`)}
                  >
                    <Pill className="h-3.5 w-3.5" />
                    Prescribe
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
