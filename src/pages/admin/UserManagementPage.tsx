import React, { useState } from 'react';
import { Plus, UserCog } from 'lucide-react';
import { ROLES } from '../../config/roles';
import { useNexCare } from '../../context/NexCareContext';
import { RoleId, StaffAccount } from '../../types/nexcare';
import {
  Badge,
  Button,
  Card,
  DataTable,
  ErrorBanner,
  FormField,
  inputCls,
  Modal,
  PageHeader,
} from '../../components/ui/NexCareUI';

export const UserManagementPage: React.FC = () => {
  const { db, addStaffMember, updateStaffMember } = useNexCare();
  const [roleFilter, setRoleFilter] = useState<'ALL' | RoleId>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    name: '',
    email: '',
    role: 'doctor' as Exclude<RoleId, 'patient'>,
    department: 'Internal Medicine',
    specialisation: '',
    shift: 'Morning' as NonNullable<StaffAccount['shift']>,
    assignedWardId: db.wards[0]?.id || '',
    experienceYears: 5,
    phone: '',
    employeeCode: '',
  });

  const filtered = db.staff.filter((s) => roleFilter === 'ALL' || s.role === roleFilter);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = addStaffMember({
      name: form.name.trim(),
      email: form.email.trim(),
      role: form.role,
      department: form.department.trim(),
      specialisation: form.role === 'doctor' ? form.specialisation.trim() : undefined,
      shift: form.role === 'nurse' || form.role === 'head-nurse' ? form.shift : undefined,
      assignedWardId: form.role === 'nurse' ? form.assignedWardId : undefined,
      experienceYears: form.experienceYears,
      availability: 'Available',
      status: 'Active',
      phone: form.phone.trim(),
      employeeCode: form.employeeCode.trim() || `EMP-${Date.now().toString().slice(-3)}`,
    });
    if (!res.ok) {
      setError(res.error || 'Could not create staff account.');
      return;
    }
    setModalOpen(false);
    setForm({ ...form, name: '', email: '', phone: '', employeeCode: '' });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff Accounts & Role Governance"
        subtitle="Provision Doctors, Nurses, Head Nurses, Receptionists, and Administrators across departments."
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Staff Member
          </Button>
        }
      />

      <Card
        action={
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | RoleId)}
            className={`${inputCls} w-48`}
          >
            <option value="ALL">All Staff Roles</option>
            <option value="doctor">Doctors</option>
            <option value="nurse">Nurses</option>
            <option value="head-nurse">Head Nurses</option>
            <option value="receptionist">Receptionists</option>
            <option value="admin">Administrators</option>
          </select>
        }
        noPadding
      >
        <DataTable
          data={filtered}
          rowKey={(s) => s.id}
          columns={[
            {
              key: 'name',
              header: 'Staff Member',
              render: (s) => (
                <div>
                  <p className="font-medium text-slate-900">{s.name}</p>
                  <p className="text-xs text-slate-500">
                    {s.email} • {s.employeeCode}
                  </p>
                </div>
              ),
            },
            {
              key: 'role',
              header: 'Role',
              render: (s) => <Badge tone="teal">{ROLES[s.role].label}</Badge>,
            },
            {
              key: 'dept',
              header: 'Department',
              render: (s) => (
                <div className="text-xs">
                  <p className="text-slate-800">{s.department}</p>
                  {s.specialisation && <p className="text-slate-500">{s.specialisation}</p>}
                  {s.shift && <p className="text-slate-500">{s.shift} Shift</p>}
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Account Status',
              render: (s) => (
                <Badge tone={s.status === 'Active' ? 'green' : 'slate'}>{s.status}</Badge>
              ),
            },
            {
              key: 'actions',
              header: 'Manage',
              render: (s) => (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    updateStaffMember(s.id, {
                      status: s.status === 'Active' ? 'Inactive' : 'Active',
                    })
                  }
                >
                  <UserCog className="h-3.5 w-3.5" />
                  {s.status === 'Active' ? 'Deactivate' : 'Activate'}
                </Button>
              ),
            },
          ]}
        />
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Staff Account" size="lg">
        <form onSubmit={handleCreate} className="space-y-4">
          {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Full Name" required>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Dr. Karthik Shenoy"
                className={inputCls}
              />
            </FormField>
            <FormField label="Email" required>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="demo-20@example.invalid"
                className={inputCls}
              />
            </FormField>
            <FormField label="Role" required>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as typeof form.role })}
                className={inputCls}
              >
                <option value="doctor">Doctor</option>
                <option value="nurse">Nurse</option>
                <option value="head-nurse">Head Nurse</option>
                <option value="receptionist">Receptionist</option>
                <option value="admin">Administrator</option>
              </select>
            </FormField>
            <FormField label="Department" required>
              <input
                type="text"
                required
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Phone" required>
              <input
                type="text"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Employee Code">
              <input
                type="text"
                value={form.employeeCode}
                onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
                placeholder="e.g. MD-145"
                className={inputCls}
              />
            </FormField>
            {form.role === 'doctor' && (
              <FormField label="Specialisation">
                <input
                  type="text"
                  value={form.specialisation}
                  onChange={(e) => setForm({ ...form, specialisation: e.target.value })}
                  className={inputCls}
                />
              </FormField>
            )}
            {(form.role === 'nurse' || form.role === 'head-nurse') && (
              <FormField label="Shift">
                <select
                  value={form.shift}
                  onChange={(e) => setForm({ ...form, shift: e.target.value as typeof form.shift })}
                  className={inputCls}
                >
                  <option value="Morning">Morning</option>
                  <option value="Afternoon">Afternoon</option>
                  <option value="Night">Night</option>
                </select>
              </FormField>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Staff Account</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
