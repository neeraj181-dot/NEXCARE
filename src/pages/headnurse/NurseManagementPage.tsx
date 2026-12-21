import React from 'react';
import { useNexCare } from '../../context/NexCareContext';
import { StaffAccount } from '../../types/nexcare';
import { Badge, Card, DataTable, inputCls, PageHeader } from '../../components/ui/NexCareUI';

export const NurseManagementPage: React.FC = () => {
  const { db, updateStaffMember } = useNexCare();
  const nurses = db.staff.filter((s) => s.role === 'nurse');
  const activeAdmissions = db.admissions.filter((a) => a.status !== 'Discharged');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nurse Roster & Workload Supervision"
        subtitle="Manage nursing shifts, ward allocations, availability, and current inpatient caseloads."
      />

      <Card noPadding>
        <DataTable
          data={nurses}
          rowKey={(n) => n.id}
          columns={[
            {
              key: 'nurse',
              header: 'Nurse',
              render: (n) => (
                <div>
                  <p className="font-medium text-slate-900">{n.name}</p>
                  <p className="text-xs text-slate-500">
                    {n.employeeCode} • {n.experienceYears || 3} yrs exp
                  </p>
                </div>
              ),
            },
            {
              key: 'shift',
              header: 'Shift',
              render: (n) => (
                <select
                  value={n.shift || 'Morning'}
                  onChange={(e) =>
                    updateStaffMember(n.id, {
                      shift: e.target.value as StaffAccount['shift'],
                    })
                  }
                  className={`${inputCls} py-1 text-xs`}
                >
                  <option value="Morning">Morning</option>
                  <option value="Afternoon">Afternoon</option>
                  <option value="Night">Night</option>
                </select>
              ),
            },
            {
              key: 'ward',
              header: 'Assigned Ward',
              render: (n) => (
                <select
                  value={n.assignedWardId || ''}
                  onChange={(e) => updateStaffMember(n.id, { assignedWardId: e.target.value })}
                  className={`${inputCls} py-1 text-xs`}
                >
                  {db.wards.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              ),
            },
            {
              key: 'workload',
              header: 'Current Workload',
              render: (n) => {
                const count = activeAdmissions.filter((a) => a.assignedNurseId === n.id).length;
                const label =
                  count >= 5 ? 'Overloaded' : count >= 3 ? 'High' : count >= 2 ? 'Balanced' : 'Low';
                const tone =
                  count >= 5 ? 'red' : count >= 3 ? 'amber' : count >= 2 ? 'teal' : 'green';
                return (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-800">{count} pts</span>
                    <Badge tone={tone}>{label}</Badge>
                  </div>
                );
              },
            },
            {
              key: 'availability',
              header: 'Availability',
              render: (n) => (
                <select
                  value={n.availability}
                  onChange={(e) =>
                    updateStaffMember(n.id, {
                      availability: e.target.value as StaffAccount['availability'],
                    })
                  }
                  className={`${inputCls} py-1 text-xs`}
                >
                  <option value="Available">Available</option>
                  <option value="On Rounds">On Rounds</option>
                  <option value="On Break">On Break</option>
                  <option value="Off Duty">Off Duty</option>
                </select>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
};
