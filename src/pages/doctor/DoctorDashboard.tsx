import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ClipboardCheck,
  FileText,
  Pill,
  Stethoscope,
  Users,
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

export const DoctorDashboard: React.FC = () => {
  const { db, session } = useNexCare();
  const navigate = useNavigate();

  const myAdmissions = db.admissions.filter(
    (a) => a.status !== 'Discharged' && (!session?.userId || a.assignedDoctorId === session.userId),
  );
  const allActive = db.admissions.filter((a) => a.status !== 'Discharged');
  const assignedList = myAdmissions.length > 0 ? myAdmissions : allActive;

  const pendingPrescriptions = db.prescriptions.filter(
    (p) => p.verificationStatus === 'Draft',
  );
  const pendingDischargeReview = assignedList.filter(
    (a) => a.doctorClearance === 'Pending',
  );
  const recentVitals = db.vitals.slice(0, 5);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doctor Clinical Workspace"
        subtitle={`Attending Physician: ${session?.name || 'Doctor'} • Review assigned inpatients, update diagnoses, prescribe safely, and approve discharges.`}
        actions={
          <>
            <Button variant="outline" onClick={() => navigate('/doctor/prescriptions')}>
              <Pill className="h-4 w-4" />
              New Prescription
            </Button>
            <Button onClick={() => navigate('/doctor/diagnosis-treatment')}>
              <Stethoscope className="h-4 w-4" />
              Diagnosis & Treatment
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          label="Assigned Patients"
          value={myAdmissions.length}
          helper={`${allActive.length} total inpatients`}
          icon={<Users className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/doctor/patients')}
        />
        <StatCard
          label="Requiring Review"
          value={pendingDischargeReview.length}
          icon={<FileText className="h-5 w-5" />}
          tone="navy"
          onClick={() => navigate('/doctor/medical-records')}
        />
        <StatCard
          label="Pending Prescriptions"
          value={pendingPrescriptions.length}
          helper="Drafts awaiting verify"
          icon={<Pill className="h-5 w-5" />}
          tone="amber"
          onClick={() => navigate('/doctor/prescriptions')}
        />
        <StatCard
          label="Recent Observations"
          value={db.vitals.length}
          icon={<Activity className="h-5 w-5" />}
          tone="green"
          onClick={() => navigate('/doctor/vitals')}
        />
        <StatCard
          label="Discharge Approvals"
          value={db.admissions.filter((a) => a.doctorClearance === 'Approved' && a.status !== 'Discharged').length}
          helper="Cleared by doctor"
          icon={<ClipboardCheck className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/doctor/discharge-approvals')}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="My Assigned Inpatients"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/doctor/patients')}>
              View All
            </Button>
          }
          noPadding
        >
          <DataTable
            data={assignedList}
            rowKey={(a) => a.id}
            columns={[
              {
                key: 'patient',
                header: 'Patient',
                render: (a) => (
                  <div>
                    <p className="font-medium text-slate-900">{a.patientName}</p>
                    <p className="font-mono text-[11px] text-teal-700">
                      {a.patientId} • {a.id}
                    </p>
                  </div>
                ),
              },
              { key: 'bed', header: 'Ward & Bed', render: (a) => `${a.bedNumber} (${a.wardName})` },
              { key: 'reason', header: 'Admission Reason', render: (a) => <span className="text-xs">{a.admissionReason}</span> },
              {
                key: 'clearance',
                header: 'Clearance',
                render: (a) => (
                  <Badge tone={a.doctorClearance === 'Approved' ? 'green' : 'amber'}>
                    {a.doctorClearance}
                  </Badge>
                ),
              },
            ]}
          />
        </Card>

        <Card
          title="Recent Vital Observations"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/doctor/vitals')}>
              Open Vitals
            </Button>
          }
          noPadding
        >
          <DataTable
            data={recentVitals}
            rowKey={(v) => v.id}
            columns={[
              {
                key: 'patient',
                header: 'Patient',
                render: (v) => {
                  const p = db.patients.find((pt) => pt.id === v.patientId);
                  return <span className="font-medium text-slate-900">{p?.fullName || v.patientId}</span>;
                },
              },
              {
                key: 'vitals',
                header: 'Vitals',
                render: (v) => (
                  <span className="text-xs">
                    BP {v.systolicBP}/{v.diastolicBP} • HR {v.heartRate} • SpO2 {v.spO2}% • {v.temperature}°C
                  </span>
                ),
              },
              { key: 'time', header: 'Recorded', render: (v) => <span className="text-xs">{formatDateTime(v.recordedAt)}</span> },
            ]}
          />
        </Card>
      </div>
    </div>
  );
};
