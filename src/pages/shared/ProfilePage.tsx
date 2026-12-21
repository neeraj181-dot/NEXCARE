import React, { useState } from 'react';
import { Shield, UserCircle } from 'lucide-react';
import { ROLES } from '../../config/roles';
import { useNexCare } from '../../context/NexCareContext';
import { StaffAccount } from '../../types/nexcare';
import { formatDateTime } from '../../utils/formatters';
import { Badge, Button, Card, FormField, inputCls, PageHeader } from '../../components/ui/NexCareUI';

export const ProfilePage: React.FC = () => {
  const { db, session, updateProfile } = useNexCare();
  if (!session) return null;

  const staffRecord = db.staff.find((s) => s.id === session.userId);
  const patientRecord = db.patients.find((p) => p.id === session.userId);

  const [name, setName] = useState(session.name);
  const [phone, setPhone] = useState(staffRecord?.phone || patientRecord?.phone || '');
  const [availability, setAvailability] = useState<StaffAccount['availability']>(
    staffRecord?.availability || 'Available',
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    updateProfile({
      name: name.trim(),
      phone: phone.trim(),
      availability: staffRecord ? availability : undefined,
    });
  };

  return (
    <div>
      <PageHeader
        title="My Profile & Account"
        subtitle="Manage your contact details, availability, and portal role information."
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Account Summary" className="lg:col-span-1">
          <div className="flex flex-col items-center text-center">
            <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-teal-50 text-teal-700">
              <UserCircle className="h-9 w-9" />
            </div>
            <h3 className="text-base font-semibold text-slate-900">{session.name}</h3>
            <p className="text-xs text-slate-500">{session.email}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Badge tone="teal">{ROLES[session.role].label}</Badge>
              {staffRecord && <Badge tone="navy">{staffRecord.employeeCode}</Badge>}
              {patientRecord && <Badge tone="navy">{patientRecord.id}</Badge>}
            </div>
            <div className="mt-5 w-full space-y-2 border-t border-slate-100 pt-4 text-left text-xs text-slate-600">
              <div className="flex justify-between">
                <span className="text-slate-400">Department</span>
                <span className="font-medium text-slate-800">{staffRecord?.department || 'Patient Care'}</span>
              </div>
              {staffRecord?.shift && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Assigned Shift</span>
                  <span className="font-medium text-slate-800">{staffRecord.shift}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-400">Signed In</span>
                <span className="font-medium text-slate-800">{formatDateTime(session.loginAt)}</span>
              </div>
            </div>
          </div>
        </Card>

        <Card title="Edit Profile Details" className="lg:col-span-2">
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Full Name" required>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={inputCls}
                />
              </FormField>
              <FormField label="Email (Read-Only)">
                <input type="email" value={session.email} disabled className={inputCls} />
              </FormField>
              <FormField label="Contact Phone">
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputCls}
                />
              </FormField>
              {staffRecord && (
                <FormField label="Duty Availability">
                  <select
                    value={availability}
                    onChange={(e) => setAvailability(e.target.value as StaffAccount['availability'])}
                    className={inputCls}
                  >
                    <option value="Available">Available</option>
                    <option value="On Rounds">On Rounds</option>
                    <option value="In Surgery">In Surgery</option>
                    <option value="On Break">On Break</option>
                    <option value="Off Duty">Off Duty</option>
                  </select>
                </FormField>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <div className="flex items-center gap-2 font-semibold text-slate-800">
                <Shield className="h-4 w-4 text-teal-600" />
                Role Permissions Scope
              </div>
              <p className="mt-1">{ROLES[session.role].description}</p>
            </div>

            <div className="flex justify-end">
              <Button type="submit">Save Profile Changes</Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
};
