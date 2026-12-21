import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BedDouble,
  ClipboardPlus,
  FileCheck,
  Receipt,
  UserPlus,
  Users,
} from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  DataTable,
  PageHeader,
  StatCard,
} from '../../components/ui/NexCareUI';

export const ReceptionDashboard: React.FC = () => {
  const { db, getInvoiceTotals } = useNexCare();
  const navigate = useNavigate();

  const todayStr = new Date().toISOString().slice(0, 10);
  const todaysAdmissions = db.admissions.filter((a) => a.admissionDate === todayStr).length;
  const availableBeds = db.beds.filter((b) => b.status === 'Available').length;
  const occupiedBeds = db.beds.filter((b) => b.status === 'Occupied').length;
  const pendingAdmissions = db.patients.filter(
    (p) => !db.admissions.some((a) => a.patientId === p.id && a.status !== 'Discharged'),
  ).length;
  const pendingDischarges = db.admissions.filter((a) => a.status === 'Pending Discharge').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reception & Admissions Desk"
        subtitle="Manage patient registration, bed allocation, inpatient admissions, billing, and discharge clearance."
        actions={
          <>
            <Button variant="outline" onClick={() => navigate('/reception/admissions')}>
              <ClipboardPlus className="h-4 w-4" />
              Admit Patient
            </Button>
            <Button onClick={() => navigate('/reception/register')}>
              <UserPlus className="h-4 w-4" />
              Register Patient
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Registered Patients"
          value={db.patients.length}
          icon={<Users className="h-5 w-5" />}
          tone="navy"
          onClick={() => navigate('/reception/patients')}
        />
        <StatCard
          label="Today's Admissions"
          value={todaysAdmissions}
          icon={<ClipboardPlus className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/reception/admissions')}
        />
        <StatCard
          label="Available Beds"
          value={availableBeds}
          icon={<BedDouble className="h-5 w-5" />}
          tone="green"
          onClick={() => navigate('/reception/beds')}
        />
        <StatCard
          label="Occupied Beds"
          value={occupiedBeds}
          icon={<BedDouble className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/reception/beds')}
        />
        <StatCard
          label="Pending Admissions"
          value={pendingAdmissions}
          helper="Registered not admitted"
          icon={<UserPlus className="h-5 w-5" />}
          tone="amber"
          onClick={() => navigate('/reception/admissions')}
        />
        <StatCard
          label="Pending Discharges"
          value={pendingDischarges}
          icon={<FileCheck className="h-5 w-5" />}
          tone="red"
          onClick={() => navigate('/reception/discharge')}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Recent Inpatient Admissions"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/reception/admissions')}>
              Manage All
            </Button>
          }
          noPadding
        >
          <DataTable
            data={db.admissions.slice(0, 5)}
            rowKey={(a) => a.id}
            columns={[
              {
                key: 'id',
                header: 'Admission',
                render: (a) => (
                  <div>
                    <span className="font-mono text-xs font-semibold text-teal-700">{a.id}</span>
                    <p className="text-[11px] text-slate-400">{formatDate(a.admissionDate)}</p>
                  </div>
                ),
              },
              { key: 'patient', header: 'Patient', render: (a) => a.patientName },
              { key: 'bed', header: 'Bed', render: (a) => a.bedNumber },
              {
                key: 'status',
                header: 'Status',
                render: (a) => (
                  <Badge
                    tone={
                      a.status === 'Discharged'
                        ? 'slate'
                        : a.status === 'Pending Discharge'
                        ? 'amber'
                        : 'teal'
                    }
                  >
                    {a.status}
                  </Badge>
                ),
              },
            ]}
          />
        </Card>

        <Card
          title="Pending Billing & Discharge Queue"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/reception/billing')}>
              <Receipt className="h-3.5 w-3.5" />
              Open Billing
            </Button>
          }
          noPadding
        >
          <DataTable
            data={db.billingAccounts.filter((b) => getInvoiceTotals(b).balance > 0)}
            rowKey={(b) => b.id}
            emptyTitle="All inpatient accounts cleared"
            emptyDescription="No pending balances currently require collection."
            columns={[
              { key: 'inv', header: 'Invoice', render: (b) => <span className="font-mono text-xs">{b.id}</span> },
              { key: 'patient', header: 'Patient', render: (b) => b.patientName },
              {
                key: 'due',
                header: 'Balance Due',
                render: (b) => (
                  <span className="font-semibold text-rose-700">
                    {formatCurrency(getInvoiceTotals(b).balance)}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (b) => <Badge tone="amber">{b.paymentStatus}</Badge>,
              },
            ]}
          />
        </Card>
      </div>
    </div>
  );
};
