import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ClipboardPlus, UserPlus } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { Patient } from '../../types/nexcare';
import { calculateAge } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  FormField,
  inputCls,
  PageHeader,
} from '../../components/ui/NexCareUI';

const BLOOD_GROUPS: Patient['bloodGroup'][] = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export const PatientRegistrationPage: React.FC = () => {
  const { db, registerPatient, findDuplicatePatient } = useNexCare();
  const navigate = useNavigate();

  const nextPatientId = useMemo(() => {
    const maxId = Math.max(
      1000,
      ...db.patients.map((p) => parseInt(p.id.replace('PAT-', ''), 10) || 1000),
    );
    return `PAT-${maxId + 1}`;
  }, [db.patients]);

  const [fullName, setFullName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState<Patient['gender']>('Female');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [bloodGroup, setBloodGroup] = useState<Patient['bloodGroup']>('O+');
  const [allergiesText, setAllergiesText] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactRelation, setEmergencyContactRelation] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');
  const [bystanderName, setBystanderName] = useState('');
  const [bystanderRelation, setBystanderRelation] = useState('');
  const [bystanderPhone, setBystanderPhone] = useState('');
  const [medicalHistory, setMedicalHistory] = useState('');
  const [error, setError] = useState('');
  const [registeredPatient, setRegisteredPatient] = useState<Patient | null>(null);

  const calculatedAge = calculateAge(dateOfBirth);
  const liveDuplicate = useMemo(
    () => findDuplicatePatient(fullName, dateOfBirth, phone),
    [findDuplicatePatient, fullName, dateOfBirth, phone],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!fullName.trim() || !dateOfBirth || !phone.trim() || !address.trim()) {
      setError('Full name, date of birth, phone number, and address are required.');
      return;
    }
    if (!emergencyContactName.trim() || !emergencyContactPhone.trim()) {
      setError('Emergency contact name and phone number are required.');
      return;
    }

    const knownAllergies = allergiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const res = registerPatient({
      fullName: fullName.trim(),
      dateOfBirth,
      gender,
      phone: phone.trim(),
      email: email.trim() || `${fullName.trim().toLowerCase().replace(/\s+/g, '.')}@example.invalid`,
      address: address.trim(),
      bloodGroup,
      knownAllergies,
      emergencyContactName: emergencyContactName.trim(),
      emergencyContactRelation: emergencyContactRelation.trim() || 'Family',
      emergencyContactPhone: emergencyContactPhone.trim(),
      bystanderName: bystanderName.trim() || emergencyContactName.trim(),
      bystanderRelation: bystanderRelation.trim() || emergencyContactRelation.trim() || 'Attendant',
      bystanderPhone: bystanderPhone.trim() || emergencyContactPhone.trim(),
      medicalHistory: medicalHistory.trim() || 'No significant prior history reported.',
    });

    if (!res.ok || !res.data) {
      setError(res.error || 'Registration failed.');
      return;
    }

    setRegisteredPatient(res.data);
  };

  const resetForm = () => {
    setFullName('');
    setDateOfBirth('');
    setPhone('');
    setEmail('');
    setAddress('');
    setAllergiesText('');
    setEmergencyContactName('');
    setEmergencyContactRelation('');
    setEmergencyContactPhone('');
    setBystanderName('');
    setBystanderRelation('');
    setBystanderPhone('');
    setMedicalHistory('');
    setRegisteredPatient(null);
    setError('');
  };

  if (registeredPatient) {
    return (
      <div>
        <PageHeader title="Patient Registration Complete" subtitle="Step 1 of the inpatient lifecycle completed." />
        <Card className="max-w-2xl">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900">{registeredPatient.fullName}</h3>
                <Badge tone="teal">{registeredPatient.id}</Badge>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                {registeredPatient.age} yrs • {registeredPatient.gender} • Blood Group {registeredPatient.bloodGroup} •{' '}
                {registeredPatient.phone}
              </p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Button onClick={() => navigate(`/reception/admissions?patientId=${registeredPatient.id}`)}>
                  <ClipboardPlus className="h-4 w-4" />
                  Proceed to Patient Admission
                </Button>
                <Button variant="outline" onClick={resetForm}>
                  <UserPlus className="h-4 w-4" />
                  Register Another Patient
                </Button>
                <Button variant="ghost" onClick={() => navigate('/reception/patients')}>
                  View Patient Directory
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Patient Registration"
        subtitle="Register a new patient record with automatic Patient ID generation and duplicate screening."
        actions={<Badge tone="teal">Auto ID: {nextPatientId}</Badge>}
      />

      <form onSubmit={handleSubmit} className="space-y-6">
        {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

        {liveDuplicate && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">Possible Duplicate Patient Detected</p>
              <p className="mt-0.5 text-xs">
                Matches existing record <span className="font-semibold">{liveDuplicate.id}</span> —{' '}
                {liveDuplicate.fullName} ({liveDuplicate.phone}, DOB: {liveDuplicate.dateOfBirth}).
              </p>
            </div>
          </div>
        )}

        <Card title="1. Patient Demographics & Contact">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Patient ID (Auto-Generated)">
              <input type="text" value={nextPatientId} disabled className={`${inputCls} font-mono`} />
            </FormField>
            <FormField label="Full Name" required>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Meenakshi Iyer"
                className={inputCls}
              />
            </FormField>
            <FormField label="Date of Birth" required>
              <input
                type="date"
                required
                value={dateOfBirth}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setDateOfBirth(e.target.value)}
                className={inputCls}
              />
            </FormField>
            <FormField label="Calculated Age">
              <input
                type="text"
                value={dateOfBirth ? `${calculatedAge} years` : '—'}
                disabled
                className={inputCls}
              />
            </FormField>
            <FormField label="Gender" required>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as Patient['gender'])}
                className={inputCls}
              >
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </FormField>
            <FormField label="Blood Group" required>
              <select
                value={bloodGroup}
                onChange={(e) => setBloodGroup(e.target.value as Patient['bloodGroup'])}
                className={inputCls}
              >
                {BLOOD_GROUPS.map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Phone Number" required>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Demo phone number"
                className={inputCls}
              />
            </FormField>
            <FormField label="Email Address">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="patient@example.com"
                className={inputCls}
              />
            </FormField>
            <FormField label="Residential Address" required>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, Area, City"
                className={inputCls}
              />
            </FormField>
          </div>
        </Card>

        <Card title="2. Emergency Contact & Bystander / Attendant Details">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Emergency Contact Name" required>
              <input
                type="text"
                required
                value={emergencyContactName}
                onChange={(e) => setEmergencyContactName(e.target.value)}
                placeholder="Full name"
                className={inputCls}
              />
            </FormField>
            <FormField label="Relationship">
              <input
                type="text"
                value={emergencyContactRelation}
                onChange={(e) => setEmergencyContactRelation(e.target.value)}
                placeholder="e.g. Spouse, Son, Parent"
                className={inputCls}
              />
            </FormField>
            <FormField label="Emergency Phone" required>
              <input
                type="tel"
                required
                value={emergencyContactPhone}
                onChange={(e) => setEmergencyContactPhone(e.target.value)}
                placeholder="Demo phone number"
                className={inputCls}
              />
            </FormField>
            <FormField label="Bystander / Attendant Name" hint="Defaults to emergency contact if left blank">
              <input
                type="text"
                value={bystanderName}
                onChange={(e) => setBystanderName(e.target.value)}
                placeholder="Attendant staying with inpatient"
                className={inputCls}
              />
            </FormField>
            <FormField label="Bystander Relation">
              <input
                type="text"
                value={bystanderRelation}
                onChange={(e) => setBystanderRelation(e.target.value)}
                placeholder="e.g. Daughter"
                className={inputCls}
              />
            </FormField>
            <FormField label="Bystander Phone">
              <input
                type="tel"
                value={bystanderPhone}
                onChange={(e) => setBystanderPhone(e.target.value)}
                placeholder="Demo phone number"
                className={inputCls}
              />
            </FormField>
          </div>
        </Card>

        <Card title="3. Allergies & Relevant Medical History">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Known Allergies (comma-separated)"
              hint="Used by Doctor AI Prescription Safety checks (e.g. Penicillin, Sulfa, Aspirin)"
            >
              <input
                type="text"
                value={allergiesText}
                onChange={(e) => setAllergiesText(e.target.value)}
                placeholder="e.g. Penicillin, Ibuprofen"
                className={inputCls}
              />
            </FormField>
            <FormField label="Relevant Medical History">
              <textarea
                rows={3}
                value={medicalHistory}
                onChange={(e) => setMedicalHistory(e.target.value)}
                placeholder="Chronic conditions, prior surgeries, comorbidities..."
                className={inputCls}
              />
            </FormField>
          </div>
        </Card>

        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={resetForm}>
            Clear Form
          </Button>
          <Button type="submit" size="lg">
            <UserPlus className="h-4 w-4" />
            Register Patient
          </Button>
        </div>
      </form>
    </div>
  );
};
