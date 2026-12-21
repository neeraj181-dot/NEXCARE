import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  BedDouble,
  CheckSquare,
  ShieldAlert,
  Syringe,
  Users,
  Video,
} from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { formatDateTime } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  DataTable,
  PageHeader,
  StatCard,
} from '../../components/ui/NexCareUI';

export const NurseDashboard: React.FC = () => {
  const { db, session } = useNexCare();
  const navigate = useNavigate();

  const myAdmissions = db.admissions.filter(
    (a) => a.status !== 'Discharged' && a.assignedNurseId === session?.userId,
  );
  const activeAdmissions = db.admissions.filter((a) => a.status !== 'Discharged');
  const displayAdmissions = myAdmissions.length > 0 ? myAdmissions : activeAdmissions;

  const myTasks = db.nursingTasks.filter(
    (t) =>
      t.status !== 'Completed' &&
      (myAdmissions.length === 0 || t.assignedNurseId === session?.userId),
  );
  const upcomingMeds = db.medicationAdministrations.filter((m) => m.status === 'Scheduled');
  const activeMonitoring = db.monitoringSessions.filter((s) => s.status === 'Active');
  const unackAlerts = db.safetyAlerts.filter((a) => a.status === 'Unacknowledged' && myAdmissions.some((admission) => admission.id === a.admissionId));
  const pendingRequests = db.assistanceRequests.filter((r) => r.status !== 'Resolved');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nursing Care Workspace"
        subtitle={`Nurse on Duty: ${session?.name || 'Ward Nurse'} • Bedside vitals, medication administration, tasks, and patient safety monitoring.`}
        actions={
          <>
            <Button variant="outline" onClick={() => navigate('/nurse/vitals')}>
              <Activity className="h-4 w-4" />
              Record Vitals
            </Button>
            <Button onClick={() => navigate('/nurse/medications')}>
              <Syringe className="h-4 w-4" />
              Medication Admin
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <StatCard
          label="Assigned Patients"
          value={myAdmissions.length}
          icon={<Users className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/nurse/patients')}
        />
        <StatCard
          label="Assigned Beds"
          value={myAdmissions.length}
          icon={<BedDouble className="h-5 w-5" />}
          tone="navy"
          onClick={() => navigate('/nurse/patients')}
        />
        <StatCard
          label="Pending Tasks"
          value={myTasks.length}
          icon={<CheckSquare className="h-5 w-5" />}
          tone="amber"
          onClick={() => navigate('/nurse/tasks')}
        />
        <StatCard
          label="Upcoming Meds"
          value={upcomingMeds.length}
          icon={<Syringe className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/nurse/medications')}
        />
        <StatCard
          label="Need Observations"
          value={displayAdmissions.length}
          icon={<Activity className="h-5 w-5" />}
          tone="green"
          onClick={() => navigate('/nurse/vitals')}
        />
        <StatCard
          label="Safety Monitoring"
          value={activeMonitoring.length}
          icon={<Video className="h-5 w-5" />}
          tone="navy"
          onClick={() => navigate('/nurse/safety-monitoring')}
        />
        <StatCard
          label="Safety Alerts"
          value={unackAlerts.length}
          icon={<ShieldAlert className="h-5 w-5" />}
          tone="red"
          onClick={() => navigate('/nurse/alerts')}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Priority Nursing Tasks & Patient Assistance"
          subtitle={`${pendingRequests.length} active patient assistance request(s)`}
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/nurse/tasks')}>
              Open Tasks
            </Button>
          }
          noPadding
        >
          <DataTable
            data={myTasks.slice(0, 5)}
            rowKey={(t) => t.id}
            emptyTitle="No pending nursing tasks"
            emptyDescription="All assigned nursing tasks have been completed."
            columns={[
              {
                key: 'task',
                header: 'Task',
                render: (t) => (
                  <div>
                    <p className="font-medium text-slate-900">{t.title}</p>
                    <p className="text-xs text-slate-500">
                      {t.patientName} ({t.bedNumber})
                    </p>
                  </div>
                ),
              },
              {
                key: 'priority',
                header: 'Priority',
                render: (t) => (
                  <Badge tone={t.priority === 'Urgent' ? 'red' : t.priority === 'High' ? 'amber' : 'slate'}>
                    {t.priority}
                  </Badge>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (t) => (
                  <Badge tone={t.status === 'Overdue' ? 'red' : t.status === 'In Progress' ? 'teal' : 'amber'}>
                    {t.status}
                  </Badge>
                ),
              },
            ]}
          />
        </Card>

        <Card
          title="Upcoming Medication Schedule"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/nurse/medications')}>
              Open MAR
            </Button>
          }
          noPadding
        >
          <DataTable
            data={upcomingMeds}
            rowKey={(m) => m.id}
            emptyTitle="No scheduled doses due"
            emptyDescription="Scheduled verified medications will appear here."
            columns={[
              { key: 'patient', header: 'Patient', render: (m) => m.patientName },
              {
                key: 'med',
                header: 'Medication',
                render: (m) => (
                  <span className="text-xs font-medium">
                    {m.medicineName} ({m.dosage} • {m.route})
                  </span>
                ),
              },
              { key: 'time', header: 'Due', render: (m) => <span className="text-xs">{formatDateTime(m.scheduledTime)}</span> },
            ]}
          />
        </Card>
      </div>
    </div>
  );
};
