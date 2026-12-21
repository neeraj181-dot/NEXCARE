import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  ClipboardList,
  ShieldAlert,
  Sparkles,
  UserCog,
  Users,
} from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { Badge, Button, Card, DataTable, PageHeader, StatCard } from '../../components/ui/NexCareUI';

export const HeadNurseDashboard: React.FC = () => {
  const { db } = useNexCare();
  const navigate = useNavigate();

  const nurses = db.staff.filter((s) => s.role === 'nurse' && s.status === 'Active');
  const nursesOnDuty = nurses.filter((n) => n.availability !== 'Off Duty').length;
  const activePatients = db.admissions.filter((a) => a.status !== 'Discharged');
  const unassignedPatients = activePatients.filter((a) => !a.assignedNurseId);
  const patientsPerNurse = nursesOnDuty > 0 ? (activePatients.length / nursesOnDuty).toFixed(1) : '0';
  const pendingTasks = db.nursingTasks.filter((t) => t.status !== 'Completed');
  const overdueTasks = db.nursingTasks.filter((t) => t.status === 'Overdue');
  const activeAlerts = db.safetyAlerts.filter((a) => a.status === 'Unacknowledged');
  const occupiedBeds = db.beds.filter((b) => b.status === 'Occupied').length;
  const occupancyPct = Math.round((occupiedBeds / Math.max(1, db.beds.length)) * 100);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Head Nurse Supervision & Ward Control"
        subtitle="Coordinate ward nurse staffing, review AI-assisted assignment recommendations, supervise tasks, and manage safety alerts."
        actions={
          <>
            <Button variant="outline" onClick={() => navigate('/head-nurse/handover')}>
              Shift Handover
            </Button>
            <Button onClick={() => navigate('/head-nurse/assignments')}>
              <Sparkles className="h-4 w-4" />
              Nurse Assignments ({unassignedPatients.length} Unassigned)
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Nurses on Duty"
          value={nursesOnDuty}
          helper={`${nurses.length} active ward nurses`}
          icon={<UserCog className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/head-nurse/nurses')}
        />
        <StatCard
          label="Total Inpatients"
          value={activePatients.length}
          helper={`Ratio: ${patientsPerNurse} patients / nurse`}
          icon={<Users className="h-5 w-5" />}
          tone="navy"
          onClick={() => navigate('/head-nurse/allocation')}
        />
        <StatCard
          label="Unassigned Patients"
          value={unassignedPatients.length}
          helper="Needs nurse allocation"
          icon={<Sparkles className="h-5 w-5" />}
          tone={unassignedPatients.length > 0 ? 'amber' : 'green'}
          onClick={() => navigate('/head-nurse/assignments')}
        />
        <StatCard
          label="Ward Occupancy"
          value={`${occupancyPct}%`}
          helper={`${occupiedBeds} / ${db.beds.length} beds occupied`}
          icon={<Building2 className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/head-nurse/wards')}
        />
        <StatCard
          label="Pending Tasks"
          value={pendingTasks.length}
          icon={<ClipboardList className="h-5 w-5" />}
          tone="navy"
          onClick={() => navigate('/head-nurse/tasks')}
        />
        <StatCard
          label="Overdue Tasks"
          value={overdueTasks.length}
          icon={<ClipboardList className="h-5 w-5" />}
          tone={overdueTasks.length > 0 ? 'red' : 'green'}
          onClick={() => navigate('/head-nurse/tasks')}
        />
        <StatCard
          label="Active Safety Alerts"
          value={activeAlerts.length}
          icon={<ShieldAlert className="h-5 w-5" />}
          tone={activeAlerts.length > 0 ? 'red' : 'green'}
          onClick={() => navigate('/head-nurse/alerts')}
        />
        <StatCard
          label="Shift Handovers"
          value={db.shiftHandovers.length}
          icon={<Building2 className="h-5 w-5" />}
          tone="navy"
          onClick={() => navigate('/head-nurse/handover')}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Nurse Workload Overview"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/head-nurse/assignments')}>
              Allocate Patients
            </Button>
          }
          noPadding
        >
          <DataTable
            data={nurses}
            rowKey={(n) => n.id}
            columns={[
              {
                key: 'name',
                header: 'Nurse',
                render: (n) => (
                  <div>
                    <p className="font-medium text-slate-900">{n.name}</p>
                    <p className="text-xs text-slate-500">{n.shift} Shift</p>
                  </div>
                ),
              },
              {
                key: 'ward',
                header: 'Ward',
                render: (n) => {
                  const w = db.wards.find((wd) => wd.id === n.assignedWardId);
                  return <span className="text-xs">{w?.name || n.department}</span>;
                },
              },
              {
                key: 'count',
                header: 'Patients',
                render: (n) => {
                  const c = activePatients.filter((a) => a.assignedNurseId === n.id).length;
                  return <Badge tone={c >= 4 ? 'red' : c >= 2 ? 'teal' : 'green'}>{c} assigned</Badge>;
                },
              },
              {
                key: 'avail',
                header: 'Status',
                render: (n) => (
                  <Badge tone={n.availability === 'Available' ? 'green' : 'amber'}>
                    {n.availability}
                  </Badge>
                ),
              },
            ]}
          />
        </Card>

        <Card
          title="Unassigned & Critical Attention Patients"
          action={
            <Button size="sm" onClick={() => navigate('/head-nurse/assignments')}>
              Assign Nurses
            </Button>
          }
          noPadding
        >
          <DataTable
            data={activePatients}
            rowKey={(a) => a.id}
            columns={[
              {
                key: 'patient',
                header: 'Patient & Bed',
                render: (a) => (
                  <div>
                    <p className="font-medium text-slate-900">{a.patientName}</p>
                    <p className="text-xs text-slate-500">
                      {a.bedNumber} • {a.wardName}
                    </p>
                  </div>
                ),
              },
              {
                key: 'nurse',
                header: 'Assigned Nurse',
                render: (a) =>
                  a.assignedNurseName ? (
                    <Badge tone="teal">{a.assignedNurseName}</Badge>
                  ) : (
                    <Badge tone="red">Unassigned</Badge>
                  ),
              },
              {
                key: 'doctor',
                header: 'Doctor',
                render: (a) => <span className="text-xs">{a.assignedDoctorName}</span>,
              },
            ]}
          />
        </Card>
      </div>
    </div>
  );
};
