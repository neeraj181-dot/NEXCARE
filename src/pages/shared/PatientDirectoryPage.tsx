import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardPlus, Edit3, Eye, Search, UserPlus } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { Patient } from '../../types/nexcare';
import { formatDate } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  DataTable,
  FormField,
  inputCls,
  Modal,
  PageHeader,
} from '../../components/ui/NexCareUI';

export const PatientDirectoryPage: React.FC<{ mode?: 'search' | 'manage' }> = ({ mode = 'manage' }) => {
  const { db, session, updatePatient } = useNexCare();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState<string>('ALL');
  const [bloodFilter, setBloodFilter] = useState<string>('ALL');
  const [viewingPatient, setViewingPatient] = useState<Patient | null>(null);
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);

  const [editForm, setEditForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    address: '',
    allergiesText: '',
    medicalHistory: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    bystanderName: '',
    bystanderPhone: '',
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.patients.filter((p) => {
      const matchesQuery =
        !q ||
        p.id.toLowerCase().includes(q) ||
        p.fullName.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.knownAllergies.some((a) => a.toLowerCase().includes(q));
      const matchesGender = genderFilter === 'ALL' || p.gender === genderFilter;
      const matchesBlood = bloodFilter === 'ALL' || p.bloodGroup === bloodFilter;
      return matchesQuery && matchesGender && matchesBlood;
    });
  }, [db.patients, query, genderFilter, bloodFilter]);

  const openEdit = (p: Patient) => {
    setEditingPatient(p);
    setEditForm({
      fullName: p.fullName,
      phone: p.phone,
      email: p.email,
      address: p.address,
      allergiesText: p.knownAllergies.join(', '),
      medicalHistory: p.medicalHistory,
      emergencyContactName: p.emergencyContactName,
      emergencyContactPhone: p.emergencyContactPhone,
      bystanderName: p.bystanderName,
      bystanderPhone: p.bystanderPhone,
    });
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPatient) return;
    updatePatient(editingPatient.id, {
      fullName: editForm.fullName.trim(),
      phone: editForm.phone.trim(),
      email: editForm.email.trim(),
      address: editForm.address.trim(),
      knownAllergies: editForm.allergiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      medicalHistory: editForm.medicalHistory.trim(),
      emergencyContactName: editForm.emergencyContactName.trim(),
      emergencyContactPhone: editForm.emergencyContactPhone.trim(),
      bystanderName: editForm.bystanderName.trim(),
      bystanderPhone: editForm.bystanderPhone.trim(),
    });
    setEditingPatient(null);
  };

  const canRegisterOrAdmit = session?.role === 'receptionist' || session?.role === 'admin';

  return (
    <div>
      <PageHeader
        title={mode === 'search' ? 'Patient Search' : 'Patient Management'}
        subtitle="Search registered patients, inspect clinical profiles, update demographics, or initiate inpatient admission."
        actions={
          canRegisterOrAdmit && (
            <Button onClick={() => navigate('/reception/register')}>
              <UserPlus className="h-4 w-4" />
              Register New Patient
            </Button>
          )
        }
      />

      <Card className="mb-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by Patient ID, name, phone, email, or allergy..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value)}
            className={inputCls}
          >
            <option value="ALL">All Genders</option>
            <option value="Female">Female</option>
            <option value="Male">Male</option>
            <option value="Other">Other</option>
          </select>
          <select
            value={bloodFilter}
            onChange={(e) => setBloodFilter(e.target.value)}
            className={inputCls}
          >
            <option value="ALL">All Blood Groups</option>
            {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
              <option key={bg} value={bg}>
                {bg}
              </option>
            ))}
          </select>
        </div>
      </Card>

      <Card noPadding>
        <DataTable
          data={filtered}
          rowKey={(p) => p.id}
          columns={[
            {
              key: 'id',
              header: 'Patient ID',
              render: (p) => <span className="font-mono text-xs font-semibold text-teal-700">{p.id}</span>,
            },
            {
              key: 'name',
              header: 'Patient',
              render: (p) => (
                <div>
                  <p className="font-medium text-slate-900">{p.fullName}</p>
                  <p className="text-xs text-slate-500">
                    {p.age} yrs • {p.gender} • {p.bloodGroup}
                  </p>
                </div>
              ),
            },
            {
              key: 'contact',
              header: 'Contact',
              render: (p) => (
                <div className="text-xs">
                  <p className="text-slate-800">{p.phone}</p>
                  <p className="text-slate-400">{p.email}</p>
                </div>
              ),
            },
            {
              key: 'allergies',
              header: 'Allergies',
              render: (p) =>
                p.knownAllergies.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {p.knownAllergies.map((a) => (
                      <Badge key={a} tone="red">
                        {a}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">None documented</span>
                ),
            },
            {
              key: 'status',
              header: 'Admission Status',
              render: (p) => {
                const activeAdm = db.admissions.find(
                  (a) => a.patientId === p.id && a.status !== 'Discharged',
                );
                return activeAdm ? (
                  <div>
                    <Badge tone={activeAdm.status === 'Pending Discharge' ? 'amber' : 'teal'}>
                      {activeAdm.status}
                    </Badge>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {activeAdm.bedNumber} • {activeAdm.id}
                    </p>
                  </div>
                ) : (
                  <Badge tone="slate">Outpatient / Not Admitted</Badge>
                );
              },
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (p) => {
                const isAdmitted = db.admissions.some(
                  (a) => a.patientId === p.id && a.status !== 'Discharged',
                );
                return (
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => setViewingPatient(p)}>
                      <Eye className="h-3.5 w-3.5" />
                      Profile
                    </Button>
                    {canRegisterOrAdmit && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => openEdit(p)}>
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        {!isAdmitted && (
                          <Button
                            size="sm"
                            onClick={() => navigate(`/reception/admissions?patientId=${p.id}`)}
                          >
                            <ClipboardPlus className="h-3.5 w-3.5" />
                            Admit
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                );
              },
            },
          ]}
        />
      </Card>

      {/* Patient Profile Modal */}
      <Modal
        open={Boolean(viewingPatient)}
        onClose={() => setViewingPatient(null)}
        title={viewingPatient ? `${viewingPatient.fullName} (${viewingPatient.id})` : ''}
        subtitle="Complete Patient Registry Profile"
        size="xl"
      >
        {viewingPatient && (
          <div className="space-y-5 text-sm">
            <div className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-slate-500">DOB / Age / Gender</p>
                <p className="font-medium text-slate-900">
                  {formatDate(viewingPatient.dateOfBirth)} ({viewingPatient.age}y, {viewingPatient.gender})
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Blood Group</p>
                <p className="font-medium text-slate-900">{viewingPatient.bloodGroup}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Phone & Email</p>
                <p className="font-medium text-slate-900">{viewingPatient.phone}</p>
                <p className="text-xs text-slate-500">{viewingPatient.email}</p>
              </div>
              <div className="sm:col-span-3">
                <p className="text-xs text-slate-500">Address</p>
                <p className="font-medium text-slate-900">{viewingPatient.address}</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Emergency Contact
                </h4>
                <p className="mt-1 font-medium text-slate-900">
                  {viewingPatient.emergencyContactName} ({viewingPatient.emergencyContactRelation})
                </p>
                <p className="text-xs text-slate-600">{viewingPatient.emergencyContactPhone}</p>
              </div>
              <div className="rounded-lg border border-slate-200 p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Bystander / Attendant
                </h4>
                <p className="mt-1 font-medium text-slate-900">
                  {viewingPatient.bystanderName} ({viewingPatient.bystanderRelation})
                </p>
                <p className="text-xs text-slate-600">{viewingPatient.bystanderPhone}</p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Known Allergies & Medical History
              </h4>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {viewingPatient.knownAllergies.length > 0 ? (
                  viewingPatient.knownAllergies.map((a) => (
                    <Badge key={a} tone="red">
                      Allergy: {a}
                    </Badge>
                  ))
                ) : (
                  <Badge tone="green">No known drug allergies</Badge>
                )}
              </div>
              <p className="mt-2.5 text-slate-700">{viewingPatient.medicalHistory}</p>
            </div>

            <div className="rounded-lg border border-slate-200 p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Admission History
              </h4>
              <div className="mt-2 space-y-2">
                {db.admissions.filter((a) => a.patientId === viewingPatient.id).length === 0 ? (
                  <p className="text-xs text-slate-500">No admissions recorded yet.</p>
                ) : (
                  db.admissions
                    .filter((a) => a.patientId === viewingPatient.id)
                    .map((a) => (
                      <div
                        key={a.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-semibold text-teal-700">{a.id}</span> •{' '}
                          <span className="font-medium text-slate-800">{a.admissionReason}</span>
                          <p className="text-slate-500">
                            {a.wardName} ({a.bedNumber}) • Doctor: {a.assignedDoctorName}
                          </p>
                        </div>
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
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Patient Modal */}
      <Modal
        open={Boolean(editingPatient)}
        onClose={() => setEditingPatient(null)}
        title={`Edit Patient — ${editingPatient?.id}`}
        size="lg"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Full Name" required>
              <input
                type="text"
                required
                value={editForm.fullName}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Phone" required>
              <input
                type="text"
                required
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Email">
              <input
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Address" required>
              <input
                type="text"
                required
                value={editForm.address}
                onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Emergency Contact Name">
              <input
                type="text"
                value={editForm.emergencyContactName}
                onChange={(e) => setEditForm({ ...editForm, emergencyContactName: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Emergency Contact Phone">
              <input
                type="text"
                value={editForm.emergencyContactPhone}
                onChange={(e) => setEditForm({ ...editForm, emergencyContactPhone: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Bystander Name">
              <input
                type="text"
                value={editForm.bystanderName}
                onChange={(e) => setEditForm({ ...editForm, bystanderName: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Bystander Phone">
              <input
                type="text"
                value={editForm.bystanderPhone}
                onChange={(e) => setEditForm({ ...editForm, bystanderPhone: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Known Allergies (comma-separated)">
              <input
                type="text"
                value={editForm.allergiesText}
                onChange={(e) => setEditForm({ ...editForm, allergiesText: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Medical History">
              <textarea
                rows={2}
                value={editForm.medicalHistory}
                onChange={(e) => setEditForm({ ...editForm, medicalHistory: e.target.value })}
                className={inputCls}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditingPatient(null)}>
              Cancel
            </Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
