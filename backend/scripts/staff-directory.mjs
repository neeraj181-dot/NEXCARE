// Non-secret fictional staff directory for NexCare staff provisioning.
// Passwords are never stored in this file or any tracked source file.

export const STAFF_ACCOUNTS = Object.freeze([
  {
    key: 'reception',
    role: 'reception',
    name: 'Anjali Thomas',
    username: 'anjali.reception',
    email: 'anjali.reception@example.com',
    legacyEmail: 'reception@nexcare.example',
  },
  {
    key: 'head-nurse',
    role: 'head-nurse',
    name: 'Mary Joseph',
    username: 'mary.headnurse',
    email: 'mary.headnurse@example.com',
    legacyEmail: 'head-nurse@nexcare.example',
  },
  {
    key: 'nurse-ward-a',
    role: 'nurse',
    name: 'Grace Abraham',
    username: 'grace.nurse',
    email: 'grace.nurse@example.com',
    ward: 'Ward A',
    legacyEmail: 'nurse-a@nexcare.example',
  },
  {
    key: 'nurse-ward-b',
    role: 'nurse',
    name: 'Anna Mathew',
    username: 'anna.nurse',
    email: 'anna.nurse@example.com',
    ward: 'Ward B',
    legacyEmail: 'nurse-e@nexcare.example',
  },
  {
    key: 'nurse-icu',
    role: 'nurse',
    name: 'Sara George',
    username: 'sara.nurse',
    email: 'sara.nurse@example.com',
    ward: 'ICU',
    legacyEmail: 'nurse-f@nexcare.example',
  },
  {
    key: 'doctor-arun',
    role: 'doctor',
    name: 'Dr. Arun Menon',
    username: 'arun.doctor',
    email: 'arun.doctor@example.com',
    legacyEmail: 'doctor-a@nexcare.example',
  },
  {
    key: 'doctor-meera',
    role: 'doctor',
    name: 'Dr. Meera Nair',
    username: 'meera.doctor',
    email: 'meera.doctor@example.com',
    legacyEmail: 'doctor-b@nexcare.example',
  },
  {
    key: 'doctor-david',
    role: 'doctor',
    name: 'Dr. David Joseph',
    username: 'david.doctor',
    email: 'david.doctor@example.com',
    legacyEmail: 'doctor-c@nexcare.example',
  },
  {
    key: 'pharmacy',
    role: 'pharmacy',
    name: 'Kevin Paul',
    username: 'kevin.pharmacy',
    email: 'kevin.pharmacy@example.com',
    legacyEmail: 'pharmacist-a@nexcare.example',
  },
]);

export const LEGACY_TO_CURRENT_EMAIL = new Map(
  STAFF_ACCOUNTS.filter(s => s.legacyEmail).map(s => [s.legacyEmail, s.email])
);

export const ROSTER_COLLECTION_BY_ROLE = Object.freeze({
  nurse: 'nurseRoster',
  doctor: 'doctorRoster',
  pharmacy: 'pharmacyRoster',
});

export const STAFF_LEGACY_ONLY_EMAILS = Object.freeze([
  'nurse-b@nexcare.example',
  'nurse-c@nexcare.example',
  'nurse-d@nexcare.example',
  'nurse-g@nexcare.example',
  'nurse-h@nexcare.example',
  'nurse-i@nexcare.example',
  'nurse-j@nexcare.example',
  'pharmacist-b@nexcare.example',
]);
