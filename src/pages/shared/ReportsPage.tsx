import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { exportToCsv, formatCurrency } from '../../utils/formatters';
import { Button, Card, PageHeader, StatCard } from '../../components/ui/NexCareUI';

const CHART_COLORS = ['#0D9488', '#0F172A', '#D97706', '#E11D48', '#0284C7'];

export const ReportsPage: React.FC = () => {
  const { db, getInvoiceTotals } = useNexCare();

  const wardOccupancyData = useMemo(
    () =>
      db.wards.map((w) => {
        const beds = db.beds.filter((b) => b.wardId === w.id);
        return {
          name: w.code,
          Occupied: beds.filter((b) => b.status === 'Occupied').length,
          Available: beds.filter((b) => b.status === 'Available').length,
          Other: beds.filter((b) => b.status !== 'Occupied' && b.status !== 'Available').length,
        };
      }),
    [db.wards, db.beds],
  );

  const nurseWorkloadData = useMemo(
    () =>
      db.staff
        .filter((s) => s.role === 'nurse')
        .map((n) => ({
          name: n.name.replace(', RN', ''),
          Patients: db.admissions.filter(
            (a) => a.assignedNurseId === n.id && a.status !== 'Discharged',
          ).length,
          OpenTasks: db.nursingTasks.filter(
            (t) => t.assignedNurseId === n.id && t.status !== 'Completed',
          ).length,
        })),
    [db.staff, db.admissions, db.nursingTasks],
  );

  const marStatusData = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of db.medicationAdministrations) {
      counts[m.status] = (counts[m.status] || 0) + 1;
    }
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [db.medicationAdministrations]);

  const billingTotals = useMemo(() => {
    let total = 0;
    let paid = 0;
    for (const acc of db.billingAccounts) {
      const t = getInvoiceTotals(acc);
      total += t.total;
      paid += t.paid;
    }
    return { total, paid, pending: Math.max(0, total - paid) };
  }, [db.billingAccounts, getInvoiceTotals]);

  const handleExportAdmissions = () => {
    exportToCsv(
      'nexcare-admissions-report.csv',
      ['Admission ID', 'Patient ID', 'Patient Name', 'Ward', 'Bed', 'Doctor', 'Nurse', 'Status', 'Date'],
      db.admissions.map((a) => [
        a.id,
        a.patientId,
        a.patientName,
        a.wardName,
        a.bedNumber,
        a.assignedDoctorName,
        a.assignedNurseName || 'Unassigned',
        a.status,
        a.admissionDate,
      ]),
    );
  };

  const handleExportBilling = () => {
    exportToCsv(
      'nexcare-billing-summary.csv',
      ['Invoice ID', 'Admission ID', 'Patient', 'Total', 'Paid', 'Balance', 'Status'],
      db.billingAccounts.map((b) => {
        const t = getInvoiceTotals(b);
        return [b.id, b.admissionId, b.patientName, t.total, t.paid, t.balance, b.paymentStatus];
      }),
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clinical & Operational Reports"
        subtitle="Admissions, discharges, bed utilisation, nurse workload, medication administration, safety alerts, and billing analytics."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={handleExportAdmissions}>
              <Download className="h-3.5 w-3.5" />
              Export Admissions CSV
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportBilling}>
              <Download className="h-3.5 w-3.5" />
              Export Billing CSV
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Admissions"
          value={db.admissions.length}
          helper={`${db.admissions.filter((a) => a.status === 'Discharged').length} discharged`}
          icon={<Download className="h-4 w-4" />}
          tone="teal"
        />
        <StatCard
          label="Bed Utilisation"
          value={`${Math.round(
            (db.beds.filter((b) => b.status === 'Occupied').length / Math.max(1, db.beds.length)) * 100,
          )}%`}
          helper={`${db.beds.filter((b) => b.status === 'Occupied').length} of ${db.beds.length} beds`}
          icon={<Download className="h-4 w-4" />}
          tone="navy"
        />
        <StatCard
          label="Safety Alerts Logged"
          value={db.safetyAlerts.length}
          helper={`${db.safetyAlerts.filter((a) => a.status === 'Unacknowledged').length} unacknowledged`}
          icon={<Download className="h-4 w-4" />}
          tone="amber"
        />
        <StatCard
          label="Collected Revenue"
          value={formatCurrency(billingTotals.paid)}
          helper={`Pending: ${formatCurrency(billingTotals.pending)}`}
          icon={<Download className="h-4 w-4" />}
          tone="green"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Ward Occupancy & Bed Utilisation">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={wardOccupancyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="Occupied" fill="#0D9488" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Available" fill="#10B981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Other" fill="#F59E0B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Nurse Workload & Active Task Distribution">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={nurseWorkloadData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="Patients" fill="#0F172A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="OpenTasks" fill="#0D9488" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Medication Administration Breakdown">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={marStatusData} dataKey="value" nameKey="name" outerRadius={85} label>
                  {marStatusData.map((_, i) => (
                    <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Safety Alert & Discharge Summary">
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="text-slate-600">Total Monitoring Sessions</span>
              <span className="font-semibold text-slate-900">{db.monitoringSessions.length}</span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="text-slate-600">Resolved Safety Alerts</span>
              <span className="font-semibold text-emerald-700">
                {db.safetyAlerts.filter((a) => a.status === 'Resolved').length}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="text-slate-600">Pending Discharge Clearances</span>
              <span className="font-semibold text-amber-700">
                {db.admissions.filter((a) => a.status === 'Pending Discharge').length}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="text-slate-600">Total Billed Across Admissions</span>
              <span className="font-semibold text-slate-900">{formatCurrency(billingTotals.total)}</span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
