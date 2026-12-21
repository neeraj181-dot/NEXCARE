import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BedDouble,
  Building2,
  ClipboardPlus,
  Receipt,
  ShieldAlert,
  UserCog,
  Users,
} from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { formatCurrency } from '../../utils/formatters';
import { Badge, Button, Card, DataTable, PageHeader, StatCard } from '../../components/ui/NexCareUI';

export const AdminDashboard: React.FC = () => {
  const { db, getInvoiceTotals } = useNexCare();
  const navigate = useNavigate();

  const activeAdmissions = db.admissions.filter((a) => a.status !== 'Discharged');
  const activeStaff = db.staff.filter((s) => s.status === 'Active');
  const occupiedBeds = db.beds.filter((b) => b.status === 'Occupied').length;
  const unackAlerts = db.safetyAlerts.filter((a) => a.status === 'Unacknowledged').length;

  const totalCollected = db.billingAccounts.reduce(
    (s, b) => s + getInvoiceTotals(b).paid,
    0,
  );
  const totalBalance = db.billingAccounts.reduce(
    (s, b) => s + getInvoiceTotals(b).balance,
    0,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital Administration Overview"
        subtitle="System-wide inpatient census, staff governance, ward capacity, financial summary, and safety compliance."
        actions={
          <>
            <Button variant="outline" onClick={() => navigate('/admin/ai-cameras')}>
              AI Cameras & Zones
            </Button>
            <Button variant="outline" onClick={() => navigate('/admin/reports')}>
              View Reports
            </Button>
            <Button onClick={() => navigate('/admin/users')}>
              <UserCog className="h-4 w-4" />
              Manage Staff Accounts
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Active Inpatients"
          value={activeAdmissions.length}
          helper={`${db.patients.length} registered`}
          icon={<Users className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/admin/admissions')}
        />
        <StatCard
          label="Active Staff"
          value={activeStaff.length}
          icon={<UserCog className="h-5 w-5" />}
          tone="navy"
          onClick={() => navigate('/admin/users')}
        />
        <StatCard
          label="Bed Occupancy"
          value={`${occupiedBeds}/${db.beds.length}`}
          helper={`${db.wards.length} wards active`}
          icon={<BedDouble className="h-5 w-5" />}
          tone="teal"
          onClick={() => navigate('/admin/wards-beds')}
        />
        <StatCard
          label="Revenue Collected"
          value={formatCurrency(totalCollected)}
          icon={<Receipt className="h-5 w-5" />}
          tone="green"
          onClick={() => navigate('/admin/billing')}
        />
        <StatCard
          label="Pending Dues"
          value={formatCurrency(totalBalance)}
          icon={<Receipt className="h-5 w-5" />}
          tone="amber"
          onClick={() => navigate('/admin/billing')}
        />
        <StatCard
          label="Active Safety Alerts"
          value={unackAlerts}
          icon={<ShieldAlert className="h-5 w-5" />}
          tone={unackAlerts > 0 ? 'red' : 'green'}
          onClick={() => navigate('/admin/safety-monitoring')}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Ward Capacity & Bed Readiness"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/admin/wards-beds')}>
              <Building2 className="h-3.5 w-3.5" />
              Manage Wards
            </Button>
          }
          noPadding
        >
          <DataTable
            data={db.wards}
            rowKey={(w) => w.id}
            columns={[
              { key: 'name', header: 'Ward', render: (w) => w.name },
              { key: 'dept', header: 'Department', render: (w) => w.department },
              {
                key: 'occ',
                header: 'Occupied / Total',
                render: (w) => {
                  const beds = db.beds.filter((b) => b.wardId === w.id);
                  const occ = beds.filter((b) => b.status === 'Occupied').length;
                  return (
                    <Badge tone="teal">
                      {occ} / {beds.length}
                    </Badge>
                  );
                },
              },
              { key: 'rate', header: 'Rate/Day', render: (w) => formatCurrency(w.dailyRate) },
            ]}
          />
        </Card>

        <Card
          title="Recent Admissions & Clearances"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/admin/admissions')}>
              <ClipboardPlus className="h-3.5 w-3.5" />
              Open Admissions
            </Button>
          }
          noPadding
        >
          <DataTable
            data={db.admissions.slice(0, 5)}
            rowKey={(a) => a.id}
            columns={[
              { key: 'id', header: 'ID', render: (a) => <span className="font-mono text-xs">{a.id}</span> },
              { key: 'patient', header: 'Patient', render: (a) => a.patientName },
              { key: 'bed', header: 'Bed', render: (a) => a.bedNumber },
              {
                key: 'status',
                header: 'Status',
                render: (a) => (
                  <Badge tone={a.status === 'Discharged' ? 'slate' : a.status === 'Pending Discharge' ? 'amber' : 'teal'}>
                    {a.status}
                  </Badge>
                ),
              },
            ]}
          />
        </Card>
      </div>
    </div>
  );
};
