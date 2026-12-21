import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ROLES } from '../config/roles';
import { INITIAL_SEED_DATA, NexCareDatabase, OPERATIONS_STAFF } from '../data/seedData';
import {
  Admission,
  AiPostureState,
  AppNotification,
  AssistanceRequest,
  AssistanceStatus,
  AuthSession,
  Bed,
  BedStatus,
  BillingAccount,
  ChargeCategory,
  ClinicalRecord,
  HospitalSettings,
  MedAdminStatus,
  MedicationAdministration,
  MonitoringSession,
  NotificationCategory,
  NursingTask,
  Patient,
  PaymentRecord,
  Prescription,
  PrescriptionRoute,
  RoleId,
  SafetyAlert,
  SafetyWarning,
  ShiftHandover,
  StaffAccount,
  TaskPriority,
  TaskStatus,
  VitalObservation,
  Ward,
} from '../types/nexcare';
import { stockDaysRemaining, type StockBatch } from '../types/operations';
import { applyAiServiceAlerts, applyFallEvents } from '../services/fallEvents';
import {
  fetchAiAlerts,
  sendAiAlertAction,
  syncNexcareToAiService,
} from '../services/aiMonitoringApi';
import { syncSafetyAlertToFirestore } from '../services/firebaseAdapter';
import { calculateAge } from '../utils/formatters';

const STORAGE_DB_KEY = 'nexcare_db_v1';
const STORAGE_AUTH_KEY = 'nexcare_auth_v1';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
}

interface ActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

interface NexCareContextValue {
  recordBloodCollection: (admissionId: string) => ActionResult;
  recordLabResult: (admissionId: string, test: string, result: string) => ActionResult;
  verifyLabResult: (id: string) => void;
  addStockBatch: (batch: Omit<StockBatch, 'id'>) => ActionResult;
  dispenseBatch: (prescriptionId: string, batchId: string, quantity: number) => ActionResult;
  db: NexCareDatabase;
  session: AuthSession | null;
  toasts: ToastItem[];
  addToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;

  // Auth
  loginForRole: (params: {
    role: RoleId;
    email: string;
    password: string;
    staffId?: string;
    patientId?: string;
  }) => ActionResult<AuthSession>;
  logout: () => void;
  updateProfile: (updates: { name: string; phone?: string; availability?: StaffAccount['availability'] }) => void;

  // Patients
  registerPatient: (input: Omit<Patient, 'id' | 'age' | 'createdAt' | 'updatedAt'>) => ActionResult<Patient>;
  updatePatient: (patientId: string, updates: Partial<Omit<Patient, 'id' | 'createdAt'>>) => ActionResult<Patient>;
  findDuplicatePatient: (fullName: string, dateOfBirth: string, phone: string, excludeId?: string) => Patient | undefined;

  // Admissions & Assignments
  admitPatient: (input: {
    patientId: string;
    admissionDate: string;
    admissionReason: string;
    symptoms: string;
    department: string;
    wardId: string;
    bedId: string;
    assignedDoctorId: string;
    admissionNotes: string;
  }) => ActionResult<Admission>;
  assignDoctor: (admissionId: string, doctorId: string) => ActionResult;
  assignNurse: (admissionId: string, nurseId: string) => ActionResult;

  // Wards & Beds
  createWard: (input: Omit<Ward, 'id'>) => ActionResult<Ward>;
  updateWard: (wardId: string, updates: Partial<Omit<Ward, 'id'>>) => ActionResult;
  addBed: (input: { bedNumber: string; wardId: string; cameraId?: string; notes?: string }) => ActionResult<Bed>;
  updateBed: (bedId: string, updates: Partial<Omit<Bed, 'id'>>) => ActionResult;
  changeBedStatus: (bedId: string, newStatus: BedStatus, notes?: string) => ActionResult;

  // Clinical Records & Prescriptions
  saveClinicalRecord: (input: {
    patientId: string;
    admissionId: string;
    diagnosis: string;
    icdCode?: string;
    treatmentPlan: string;
    clinicalNotes: string;
  }) => ActionResult<ClinicalRecord>;
  createPrescription: (input: {
    patientId: string;
    admissionId: string;
    medicineName: string;
    activeIngredient: string;
    dosage: string;
    route: PrescriptionRoute;
    frequency: string;
    duration: string;
    instructions: string;
    startDate: string;
    unitPrice: number;
    verifyNow: boolean;
    safetyWarnings: SafetyWarning[];
    aiWarningsAck: boolean;
  }) => ActionResult<Prescription>;
  updatePrescription: (
    prescriptionId: string,
    updates: Partial<Omit<Prescription, 'id' | 'patientId' | 'admissionId' | 'createdAt'>>,
  ) => ActionResult;
  verifyPrescription: (prescriptionId: string) => ActionResult;
  discontinuePrescription: (prescriptionId: string) => ActionResult;

  // Medication Administration & Vitals
  recordMedicationAdmin: (input: {
    marId?: string;
    prescriptionId: string;
    status: MedAdminStatus;
    notes?: string;
  }) => ActionResult;
  recordVitalObservation: (input: {
    patientId: string;
    admissionId: string;
    systolicBP: number;
    diastolicBP: number;
    heartRate: number;
    temperature: number;
    spO2: number;
    respiratoryRate: number;
    notes: string;
  }) => ActionResult<VitalObservation>;

  // Nursing Tasks & Assistance Requests
  createNursingTask: (input: {
    admissionId: string;
    assignedNurseId: string;
    title: string;
    description: string;
    priority: TaskPriority;
    dueTime: string;
  }) => ActionResult<NursingTask>;
  updateNursingTaskStatus: (taskId: string, status: TaskStatus, observations?: string) => ActionResult;
  createAssistanceRequest: (input: {
    category: AssistanceRequest['category'];
    message: string;
  }) => ActionResult<AssistanceRequest>;
  updateAssistanceRequest: (requestId: string, status: AssistanceStatus, resolutionNotes?: string) => ActionResult;

  // Selective AI Patient Safety Monitoring
  startMonitoringSession: (input: {
    admissionId: string;
    cameraId: string;
    reason: string;
    durationMinutes: number;
  }) => ActionResult<MonitoringSession>;
  simulateAiPostureEvent: (sessionId: string, posture: AiPostureState, confidence?: number) => ActionResult;
  endMonitoringSession: (sessionId: string) => ActionResult;
  acknowledgeSafetyAlert: (alertId: string, outcome?: string) => ActionResult;
  verifySafetyAlert: (alertId: string, outcome?: string, verifiedBedNumber?: string) => ActionResult;
  markFalseAlarmAlert: (alertId: string, outcome?: string) => ActionResult;
  resolveSafetyAlert: (alertId: string, outcome: string) => ActionResult;
  assignNurseToWard: (nurseId: string, wardId: string) => ActionResult;
  syncAiRegistry: () => Promise<boolean>;

  // Billing & Discharge
  getInvoiceTotals: (account: BillingAccount) => { total: number; paid: number; balance: number };
  generateOrGetBill: (admissionId: string) => ActionResult<BillingAccount>;
  addBillingCharge: (input: {
    admissionId: string;
    category: ChargeCategory;
    description: string;
    quantity: number;
    unitPrice: number;
  }) => ActionResult;
  confirmMedicineDispenseCharge: (prescriptionId: string, quantity: number) => ActionResult;
  recordPayment: (input: {
    billingId: string;
    amount: number;
    method: PaymentRecord['method'];
    reference: string;
    notes?: string;
  }) => ActionResult;
  doctorReviewDischarge: (input: {
    admissionId: string;
    decision: 'Approved' | 'Rejected';
    dischargeSummary: string;
    rejectionReason?: string;
  }) => ActionResult;
  completeDischarge: (admissionId: string) => ActionResult;

  // Handover, Notifications, Staff & Settings
  createShiftHandover: (input: Omit<ShiftHandover, 'id' | 'createdAt'>) => ActionResult<ShiftHandover>;
  markNotificationRead: (notificationId: string) => void;
  markAllNotificationsRead: () => void;
  addStaffMember: (input: Omit<StaffAccount, 'id'>) => ActionResult<StaffAccount>;
  updateStaffMember: (staffId: string, updates: Partial<Omit<StaffAccount, 'id'>>) => ActionResult;
  updateSettings: (updates: Partial<HospitalSettings>) => void;
  resetDemoDatabase: () => void;
}

const NexCareContext = createContext<NexCareContextValue | null>(null);

function loadInitialDb(): NexCareDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as NexCareDatabase;
      if (parsed && Array.isArray(parsed.patients) && Array.isArray(parsed.admissions)) {
        return {
          ...parsed,
          labResults: parsed.labResults ?? [],
          stockBatches: parsed.stockBatches ?? [],
          dispensing: parsed.dispensing ?? [],
          staff: [...parsed.staff, ...OPERATIONS_STAFF.filter((account) =>
            !parsed.staff.some((existing) => existing.id === account.id))],
        };
      }
    }
  } catch {
    // Fallback to seed data
  }
  return INITIAL_SEED_DATA;
}

function loadInitialSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_AUTH_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AuthSession;
      if (parsed && parsed.role && parsed.userId) {
        return parsed;
      }
    }
  } catch {
    // Ignore malformed session
  }
  return null;
}

export const NexCareProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<NexCareDatabase>(loadInitialDb);
  const [session, setSession] = useState<AuthSession | null>(loadInitialSession);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DB_KEY, JSON.stringify(db));
    } catch {
      // Ignore storage quota errors
    }
  }, [db]);

  useEffect(() => {
    try {
      if (session) {
        localStorage.setItem(STORAGE_AUTH_KEY, JSON.stringify(session));
      } else {
        localStorage.removeItem(STORAGE_AUTH_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [session]);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const poll = async () => {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch('/api/ai/fall-alerts', { signal: controller.signal });
        if (response.ok) {
          const { events } = await response.json();
          if (!controller.signal.aborted && Array.isArray(events)) {
            setDb((previous) => applyFallEvents(previous, events));
          }
        }
      } catch {
        // The local bridge can be absent in a static build.
      }
      try {
        const aiAlerts = await fetchAiAlerts();
        if (!controller.signal.aborted && Array.isArray(aiAlerts) && aiAlerts.length > 0) {
          setDb((previous) => applyAiServiceAlerts(previous, aiAlerts));
        }
      } catch {
        // FastAPI AI service may be stopped when running pure UI demo.
      } finally {
        if (!controller.signal.aborted) setDb((previous) => applyFallEvents(previous, []));
        pending = false;
      }
    };
    void poll();
    const timer = window.setInterval(poll, 1500);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const pushNotification = (
    draft: NexCareDatabase,
    input: {
      targetRoles: RoleId[];
      targetUserId?: string;
      targetPatientId?: string;
      category: NotificationCategory;
      title: string;
      message: string;
      linkPath?: string;
    },
  ): AppNotification[] => {
    const next: AppNotification = {
      id: `NTF-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5)}`,
      ...input,
      readByRoles: [],
      createdAt: new Date().toISOString(),
    };
    return [next, ...draft.notifications];
  };

  const getInvoiceTotals = useCallback((account: BillingAccount) => {
    const total = account.charges.reduce((sum, c) => sum + c.total, 0);
    const paid = account.payments.reduce((sum, p) => sum + p.amount, 0);
    const balance = Math.max(0, total - paid);
    return { total, paid, balance };
  }, []);

  const loginForRole: NexCareContextValue['loginForRole'] = ({
    role,
    email,
    password,
    staffId,
    patientId,
  }) => {
    if (!email.trim() || !password.trim()) {
      return { ok: false, error: 'Please enter both email and password.' };
    }
    if (password.trim().length < 4) {
      return { ok: false, error: 'Password must be at least 4 characters.' };
    }

    if (role === 'patient') {
      const patient =
        db.patients.find((p) => p.id === patientId) ||
        db.patients.find((p) => p.email.toLowerCase() === email.trim().toLowerCase()) ||
        db.patients[0];

      if (!patient) {
        return { ok: false, error: 'No registered patient record found for this account.' };
      }

      const authSession: AuthSession = {
        userId: patient.id,
        name: patient.fullName,
        email: patient.email,
        role: 'patient',
        linkedPatientId: patient.id,
        loginAt: new Date().toISOString(),
      };
      setSession(authSession);
      addToast({ type: 'success', title: `Signed in as ${patient.fullName}`, message: 'Patient Portal active.' });
      return { ok: true, data: authSession };
    }

    const matchingStaff =
      db.staff.find((s) => s.id === staffId && s.role === role) ||
      db.staff.find((s) => s.role === role && s.email.toLowerCase() === email.trim().toLowerCase()) ||
      db.staff.find((s) => s.role === role && s.status === 'Active');

    if (!matchingStaff) {
      return { ok: false, error: `No active ${ROLES[role].label} account matches those credentials.` };
    }

    if (matchingStaff.status !== 'Active') {
      return { ok: false, error: 'This staff account is currently inactive. Contact the Administrator.' };
    }

    const authSession: AuthSession = {
      userId: matchingStaff.id,
      name: matchingStaff.name,
      email: matchingStaff.email,
      role,
      department: matchingStaff.department,
      loginAt: new Date().toISOString(),
    };
    setSession(authSession);
    addToast({
      type: 'success',
      title: `Welcome, ${matchingStaff.name}`,
      message: `${ROLES[role].label} portal ready.`,
    });
    return { ok: true, data: authSession };
  };

  const logout = useCallback(() => {
    setSession(null);
    addToast({ type: 'info', title: 'Signed out', message: 'Your session has ended safely.' });
  }, [addToast]);

  const updateProfile: NexCareContextValue['updateProfile'] = ({ name, phone, availability }) => {
    if (!session) return;
    setSession((prev) => (prev ? { ...prev, name } : prev));
    if (session.role === 'patient') {
      setDb((prev) => ({
        ...prev,
        patients: prev.patients.map((p) =>
          p.id === session.userId ? { ...p, fullName: name, phone: phone ?? p.phone, updatedAt: new Date().toISOString() } : p,
        ),
      }));
    } else {
      setDb((prev) => ({
        ...prev,
        staff: prev.staff.map((s) =>
          s.id === session.userId
            ? { ...s, name, phone: phone ?? s.phone, availability: availability ?? s.availability }
            : s,
        ),
      }));
    }
    addToast({ type: 'success', title: 'Profile updated' });
  };

  const findDuplicatePatient: NexCareContextValue['findDuplicatePatient'] = (
    fullName,
    dateOfBirth,
    phone,
    excludeId,
  ) => {
    const cleanName = fullName.trim().toLowerCase();
    const cleanPhone = phone.replace(/\D/g, '');
    return db.patients.find((p) => {
      if (excludeId && p.id === excludeId) return false;
      const pPhone = p.phone.replace(/\D/g, '');
      const samePhone = cleanPhone.length >= 8 && pPhone === cleanPhone;
      const sameNameDob =
        cleanName.length > 0 &&
        dateOfBirth &&
        p.fullName.toLowerCase() === cleanName &&
        p.dateOfBirth === dateOfBirth;
      return samePhone || sameNameDob;
    });
  };

  const registerPatient: NexCareContextValue['registerPatient'] = (input) => {
    const dup = findDuplicatePatient(input.fullName, input.dateOfBirth, input.phone);
    if (dup) {
      return {
        ok: false,
        error: `Potential duplicate found: ${dup.fullName} (${dup.id}, Phone: ${dup.phone}). Please verify or edit the existing patient.`,
      };
    }

    const numericIds = db.patients.map((p) => parseInt(p.id.replace('PAT-', ''), 10) || 1000);
    const nextNum = Math.max(1000, ...numericIds) + 1;
    const nowIso = new Date().toISOString();

    const newPatient: Patient = {
      ...input,
      id: `PAT-${nextNum}`,
      age: calculateAge(input.dateOfBirth),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setDb((prev) => ({
      ...prev,
      patients: [newPatient, ...prev.patients],
      notifications: pushNotification(prev, {
        targetRoles: ['receptionist', 'admin'],
        category: 'Admission',
        title: `New Patient Registered — ${newPatient.id}`,
        message: `${newPatient.fullName} (${newPatient.age}y, ${newPatient.gender}) added to registry.`,
        linkPath: '/reception/admissions',
      }),
    }));

    addToast({
      type: 'success',
      title: `Patient Registered (${newPatient.id})`,
      message: `${newPatient.fullName} is ready for admission.`,
    });
    return { ok: true, data: newPatient };
  };

  const updatePatient: NexCareContextValue['updatePatient'] = (patientId, updates) => {
    const existing = db.patients.find((p) => p.id === patientId);
    if (!existing) return { ok: false, error: 'Patient not found.' };

    const updated: Patient = {
      ...existing,
      ...updates,
      age: updates.dateOfBirth ? calculateAge(updates.dateOfBirth) : existing.age,
      updatedAt: new Date().toISOString(),
    };

    setDb((prev) => ({
      ...prev,
      patients: prev.patients.map((p) => (p.id === patientId ? updated : p)),
      admissions: prev.admissions.map((a) =>
        a.patientId === patientId ? { ...a, patientName: updated.fullName } : a,
      ),
      beds: prev.beds.map((b) =>
        b.patientId === patientId ? { ...b, patientName: updated.fullName } : b,
      ),
    }));

    addToast({ type: 'success', title: `Updated ${updated.fullName}` });
    return { ok: true, data: updated };
  };

  const admitPatient: NexCareContextValue['admitPatient'] = (input) => {
    const patient = db.patients.find((p) => p.id === input.patientId);
    if (!patient) return { ok: false, error: 'Selected patient was not found.' };

    const activeAdm = db.admissions.find(
      (a) => a.patientId === patient.id && a.status !== 'Discharged',
    );
    if (activeAdm) {
      return {
        ok: false,
        error: `${patient.fullName} already has an active admission (${activeAdm.id} in ${activeAdm.bedNumber}).`,
      };
    }

    const ward = db.wards.find((w) => w.id === input.wardId);
    if (!ward) return { ok: false, error: 'Selected ward does not exist.' };

    const bed = db.beds.find((b) => b.id === input.bedId && b.wardId === ward.id);
    if (!bed) return { ok: false, error: 'Selected bed does not belong to the chosen ward.' };
    if (bed.status !== 'Available') {
      return {
        ok: false,
        error: `Bed ${bed.bedNumber} is currently "${bed.status}" and cannot be allocated.`,
      };
    }

    const doctor = db.staff.find((s) => s.id === input.assignedDoctorId && s.role === 'doctor');
    if (!doctor) return { ok: false, error: 'Please select a valid attending doctor.' };

    const admNum =
      Math.max(
        0,
        ...db.admissions.map((a) => parseInt(a.id.split('-').pop() || '0', 10) || 0),
      ) + 1;
    const admId = `ADM-2026-${String(admNum).padStart(3, '0')}`;
    const nowIso = new Date().toISOString();

    const newAdmission: Admission = {
      id: admId,
      patientId: patient.id,
      patientName: patient.fullName,
      admissionDate: input.admissionDate,
      admissionReason: input.admissionReason,
      symptoms: input.symptoms,
      department: input.department || ward.department,
      wardId: ward.id,
      wardName: ward.name,
      bedId: bed.id,
      bedNumber: bed.bedNumber,
      assignedDoctorId: doctor.id,
      assignedDoctorName: doctor.name,
      admissionNotes: input.admissionNotes,
      status: 'Admitted',
      doctorClearance: 'Pending',
      billingClearance: 'Pending',
      createdAt: nowIso,
    };

    const invNum =
      Math.max(
        0,
        ...db.billingAccounts.map((b) => parseInt(b.id.split('-').pop() || '0', 10) || 0),
      ) + 1;
    const newInvoice: BillingAccount = {
      id: `INV-2026-${String(invNum).padStart(3, '0')}`,
      patientId: patient.id,
      patientName: patient.fullName,
      admissionId: admId,
      wardName: ward.name,
      bedNumber: bed.bedNumber,
      charges: [
        {
          id: `CHG-${Date.now().toString().slice(-6)}`,
          category: 'Ward & Bed',
          description: `${ward.name} — Initial Day 1 Bed & Nursing Care`,
          quantity: 1,
          unitPrice: ward.dailyRate,
          total: ward.dailyRate,
          addedBy: session?.name || 'Reception',
          addedAt: nowIso,
        },
      ],
      payments: [],
      paymentStatus: 'Pending',
      generatedAt: nowIso,
      updatedAt: nowIso,
    };

    setDb((prev) => {
      let notifications = pushNotification(prev, {
        targetRoles: ['doctor'],
        targetUserId: doctor.id,
        category: 'Admission',
        title: `New Inpatient Assigned — ${patient.fullName} (${bed.bedNumber})`,
        message: `${admId}: ${input.admissionReason}. Attending: ${doctor.name}.`,
        linkPath: '/doctor/patients',
      });
      notifications = pushNotification(
        { ...prev, notifications },
        {
          targetRoles: ['head-nurse'],
          category: 'Admission',
          title: `Nurse Assignment Needed — ${admId}`,
          message: `${patient.fullName} admitted to ${ward.name} (${bed.bedNumber}). Assign a ward nurse.`,
          linkPath: '/head-nurse/assignments',
        },
      );
      notifications = pushNotification(
        { ...prev, notifications },
        {
          targetRoles: ['patient'],
          targetPatientId: patient.id,
          category: 'Admission',
          title: `Admission Confirmed (${admId})`,
          message: `You are admitted to ${ward.name}, Bed ${bed.bedNumber} under ${doctor.name}.`,
          linkPath: '/patient/admission',
        },
      );

      return {
        ...prev,
        admissions: [newAdmission, ...prev.admissions],
        beds: prev.beds.map((b) =>
          b.id === bed.id
            ? {
                ...b,
                status: 'Occupied',
                patientId: patient.id,
                patientName: patient.fullName,
                admissionId: admId,
                updatedAt: nowIso,
              }
            : b,
        ),
        billingAccounts: [newInvoice, ...prev.billingAccounts],
        notifications,
      };
    });

    addToast({
      type: 'success',
      title: `Admission Confirmed (${admId})`,
      message: `${patient.fullName} allocated to Bed ${bed.bedNumber}.`,
    });
    return { ok: true, data: newAdmission };
  };

  const assignDoctor: NexCareContextValue['assignDoctor'] = (admissionId, doctorId) => {
    const doctor = db.staff.find((s) => s.id === doctorId && s.role === 'doctor');
    if (!doctor) return { ok: false, error: 'Selected doctor not found.' };

    const adm = db.admissions.find((a) => a.id === admissionId);
    if (!adm) return { ok: false, error: 'Admission record not found.' };

    setDb((prev) => ({
      ...prev,
      admissions: prev.admissions.map((a) =>
        a.id === admissionId
          ? { ...a, assignedDoctorId: doctor.id, assignedDoctorName: doctor.name }
          : a,
      ),
      notifications: pushNotification(prev, {
        targetRoles: ['doctor'],
        targetUserId: doctor.id,
        category: 'Admission',
        title: `Patient Assigned — ${adm.patientName}`,
        message: `${adm.id} (${adm.bedNumber}) assigned to ${doctor.name}.`,
        linkPath: '/doctor/patients',
      }),
    }));

    addToast({ type: 'success', title: `Assigned ${doctor.name}` });
    return { ok: true };
  };

  const assignNurse: NexCareContextValue['assignNurse'] = (admissionId, nurseId) => {
    const nurse = db.staff.find((s) => s.id === nurseId && s.role === 'nurse');
    if (!nurse) return { ok: false, error: 'Selected nurse not found.' };

    const adm = db.admissions.find((a) => a.id === admissionId);
    if (!adm) return { ok: false, error: 'Admission record not found.' };

    setDb((prev) => ({
      ...prev,
      admissions: prev.admissions.map((a) =>
        a.id === admissionId
          ? { ...a, assignedNurseId: nurse.id, assignedNurseName: nurse.name }
          : a,
      ),
      notifications: pushNotification(prev, {
        targetRoles: ['nurse'],
        targetUserId: nurse.id,
        category: 'Nursing Task',
        title: `Inpatient Allocated — ${adm.patientName} (${adm.bedNumber})`,
        message: `You have been assigned to care for ${adm.patientName} in ${adm.wardName}.`,
        linkPath: '/nurse/patients',
      }),
    }));

    addToast({
      type: 'success',
      title: `Assigned ${nurse.name}`,
      message: `${adm.patientName} (${adm.bedNumber}) allocated.`,
    });
    return { ok: true };
  };

  const createWard: NexCareContextValue['createWard'] = (input) => {
    if (!input.name.trim() || !input.code.trim()) {
      return { ok: false, error: 'Ward name and code are required.' };
    }
    const newWard: Ward = {
      ...input,
      id: `WARD-${input.code.toUpperCase().replace(/[^A-Z0-9]/g, '')}-${Date.now().toString().slice(-3)}`,
    };
    setDb((prev) => ({ ...prev, wards: [...prev.wards, newWard] }));
    addToast({ type: 'success', title: `Ward Created: ${newWard.name}` });
    return { ok: true, data: newWard };
  };

  const updateWard: NexCareContextValue['updateWard'] = (wardId, updates) => {
    setDb((prev) => ({
      ...prev,
      wards: prev.wards.map((w) => (w.id === wardId ? { ...w, ...updates } : w)),
      beds: updates.name
        ? prev.beds.map((b) => (b.wardId === wardId ? { ...b, wardName: updates.name! } : b))
        : prev.beds,
    }));
    addToast({ type: 'success', title: 'Ward updated' });
    return { ok: true };
  };

  const addBed: NexCareContextValue['addBed'] = ({ bedNumber, wardId, cameraId, notes }) => {
    const ward = db.wards.find((w) => w.id === wardId);
    if (!ward) return { ok: false, error: 'Selected ward not found.' };
    if (db.beds.some((b) => b.bedNumber.toLowerCase() === bedNumber.trim().toLowerCase())) {
      return { ok: false, error: `Bed number "${bedNumber}" already exists.` };
    }

    const newBed: Bed = {
      id: `BED-${Date.now().toString().slice(-6)}`,
      bedNumber: bedNumber.trim().toUpperCase(),
      wardId: ward.id,
      wardName: ward.name,
      status: 'Available',
      cameraId: cameraId?.trim() || undefined,
      notes: notes?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    setDb((prev) => ({ ...prev, beds: [...prev.beds, newBed] }));
    addToast({ type: 'success', title: `Bed ${newBed.bedNumber} added to ${ward.name}` });
    return { ok: true, data: newBed };
  };

  const updateBed: NexCareContextValue['updateBed'] = (bedId, updates) => {
    setDb((prev) => ({
      ...prev,
      beds: prev.beds.map((b) =>
        b.id === bedId ? { ...b, ...updates, updatedAt: new Date().toISOString() } : b,
      ),
    }));
    addToast({ type: 'success', title: 'Bed updated' });
    return { ok: true };
  };

  const changeBedStatus: NexCareContextValue['changeBedStatus'] = (bedId, newStatus, notes) => {
    const bed = db.beds.find((b) => b.id === bedId);
    if (!bed) return { ok: false, error: 'Bed not found.' };

    if (bed.status === 'Occupied' && bed.admissionId && newStatus !== 'Occupied') {
      const adm = db.admissions.find((a) => a.id === bed.admissionId);
      if (adm && adm.status !== 'Discharged') {
        return {
          ok: false,
          error: `Bed ${bed.bedNumber} is occupied by ${adm.patientName} (${adm.id}). Complete discharge before releasing the bed.`,
        };
      }
    }

    if (newStatus === 'Occupied' && !bed.admissionId) {
      return {
        ok: false,
        error: 'Cannot mark a bed Occupied directly. Admit a patient through the Admissions workflow.',
      };
    }

    setDb((prev) => ({
      ...prev,
      beds: prev.beds.map((b) =>
        b.id === bedId
          ? {
              ...b,
              status: newStatus,
              notes: notes !== undefined ? notes : b.notes,
              patientId: newStatus === 'Occupied' ? b.patientId : undefined,
              patientName: newStatus === 'Occupied' ? b.patientName : undefined,
              admissionId: newStatus === 'Occupied' ? b.admissionId : undefined,
              updatedAt: new Date().toISOString(),
            }
          : b,
      ),
    }));

    addToast({ type: 'success', title: `Bed ${bed.bedNumber} marked ${newStatus}` });
    return { ok: true };
  };

  const saveClinicalRecord: NexCareContextValue['saveClinicalRecord'] = (input) => {
    if (!input.diagnosis.trim() || !input.treatmentPlan.trim()) {
      return { ok: false, error: 'Diagnosis and treatment plan are required.' };
    }
    const nowIso = new Date().toISOString();
    const record: ClinicalRecord = {
      id: `REC-${Date.now().toString().slice(-6)}`,
      patientId: input.patientId,
      admissionId: input.admissionId,
      doctorId: session?.userId || 'DOC-001',
      doctorName: session?.name || 'Attending Doctor',
      diagnosis: input.diagnosis.trim(),
      icdCode: input.icdCode?.trim() || undefined,
      treatmentPlan: input.treatmentPlan.trim(),
      clinicalNotes: input.clinicalNotes.trim(),
      recordedAt: nowIso,
      updatedAt: nowIso,
    };

    setDb((prev) => ({
      ...prev,
      clinicalRecords: [record, ...prev.clinicalRecords],
      notifications: pushNotification(prev, {
        targetRoles: ['nurse', 'patient'],
        targetPatientId: input.patientId,
        category: 'Admission',
        title: `Clinical Record Updated — ${input.admissionId}`,
        message: `${record.doctorName} updated diagnosis & treatment plan.`,
        linkPath: '/nurse/patients',
      }),
    }));

    addToast({ type: 'success', title: 'Medical record saved' });
    return { ok: true, data: record };
  };

  const createPrescription: NexCareContextValue['createPrescription'] = (input) => {
    const patient = db.patients.find((p) => p.id === input.patientId);
    if (!patient) return { ok: false, error: 'Patient not found.' };

    const nowIso = new Date().toISOString();
    const rx: Prescription = {
      id: `RX-${Date.now().toString().slice(-5)}`,
      patientId: patient.id,
      patientName: patient.fullName,
      admissionId: input.admissionId,
      doctorId: session?.userId || 'DOC-001',
      doctorName: session?.name || 'Attending Doctor',
      medicineName: input.medicineName.trim(),
      activeIngredient: (input.activeIngredient || input.medicineName).trim(),
      dosage: input.dosage.trim(),
      route: input.route,
      frequency: input.frequency.trim(),
      duration: input.duration.trim(),
      instructions: input.instructions.trim(),
      startDate: input.startDate,
      verificationStatus: input.verifyNow ? 'Verified' : 'Draft',
      dispensedConfirmed: false,
      signedBy: input.verifyNow ? session?.name : undefined,
      signedAt: input.verifyNow ? nowIso : undefined,
      unitPrice: Math.max(0, input.unitPrice),
      safetyWarnings: input.safetyWarnings,
      aiWarningsAck: input.aiWarningsAck,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const marEntry: MedicationAdministration | null = rx.verificationStatus === 'Verified'
      ? {
          id: `MAR-${Date.now().toString().slice(-6)}`,
          prescriptionId: rx.id,
          patientId: patient.id,
          patientName: patient.fullName,
          admissionId: input.admissionId,
          medicineName: rx.medicineName,
          dosage: rx.dosage,
          route: rx.route,
          scheduledTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
          status: 'Scheduled',
        }
      : null;

    setDb((prev) => ({
      ...prev,
      prescriptions: [rx, ...prev.prescriptions],
      medicationAdministrations: marEntry
        ? [marEntry, ...prev.medicationAdministrations]
        : prev.medicationAdministrations,
      notifications: pushNotification(prev, {
        targetRoles: rx.verificationStatus === 'Verified' ? ['nurse', 'patient'] : ['doctor'],
        targetPatientId: patient.id,
        category: 'Medication',
        title:
          rx.verificationStatus === 'Verified'
            ? `Verified Prescription — ${rx.medicineName}`
            : `Draft Prescription Saved — ${rx.medicineName}`,
        message: `${rx.medicineName} (${rx.dosage} ${rx.route}, ${rx.frequency}) for ${patient.fullName}.`,
        linkPath: rx.verificationStatus === 'Verified' ? '/nurse/medications' : '/doctor/prescriptions',
      }),
    }));

    addToast({
      type: 'success',
      title: rx.verificationStatus === 'Verified' ? 'Prescription Approved & Active' : 'Draft Prescription Saved',
      message: `${rx.medicineName} for ${patient.fullName}`,
    });
    return { ok: true, data: rx };
  };

  const updatePrescription: NexCareContextValue['updatePrescription'] = (prescriptionId, updates) => {
    const existing = db.prescriptions.find((p) => p.id === prescriptionId);
    if (!existing) return { ok: false, error: 'Prescription not found.' };
    if (existing.verificationStatus === 'Discontinued') {
      return { ok: false, error: 'Discontinued prescriptions cannot be edited.' };
    }

    setDb((prev) => ({
      ...prev,
      prescriptions: prev.prescriptions.map((p) =>
        p.id === prescriptionId ? { ...p, ...updates, updatedAt: new Date().toISOString() } : p,
      ),
    }));
    addToast({ type: 'success', title: 'Prescription updated' });
    return { ok: true };
  };

  const verifyPrescription: NexCareContextValue['verifyPrescription'] = (prescriptionId) => {
    const rx = db.prescriptions.find((p) => p.id === prescriptionId);
    if (!rx) return { ok: false, error: 'Prescription not found.' };
    if (session?.role !== 'doctor' || session.userId !== rx.doctorId) {
      return { ok: false, error: 'Only the prescribing doctor can sign this prescription.' };
    }
    if (rx.verificationStatus === 'Discontinued') {
      return { ok: false, error: 'A discontinued prescription cannot be signed.' };
    }
    if (rx.verificationStatus === 'Verified') return { ok: true };

    const signedAt = new Date().toISOString();
    const alreadyScheduled = db.medicationAdministrations.some((m) => m.prescriptionId === rx.id);
    const marEntry: MedicationAdministration | null = !alreadyScheduled
      ? {
          id: `MAR-${Date.now().toString().slice(-6)}`,
          prescriptionId: rx.id,
          patientId: rx.patientId,
          patientName: rx.patientName,
          admissionId: rx.admissionId,
          medicineName: rx.medicineName,
          dosage: rx.dosage,
          route: rx.route,
          scheduledTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
          status: 'Scheduled',
        }
      : null;

    setDb((prev) => ({
      ...prev,
      prescriptions: prev.prescriptions.map((p) =>
        p.id === prescriptionId
          ? { ...p, verificationStatus: 'Verified', signedBy: session.name, signedAt: signedAt, updatedAt: signedAt }
          : p,
      ),
      medicationAdministrations: marEntry
        ? [marEntry, ...prev.medicationAdministrations]
        : prev.medicationAdministrations,
      notifications: pushNotification(prev, {
        targetRoles: ['nurse', 'patient'],
        targetPatientId: rx.patientId,
        category: 'Medication',
        title: `Prescription Verified — ${rx.medicineName}`,
        message: `Ready for nursing administration for ${rx.patientName}.`,
        linkPath: '/nurse/medications',
      }),
    }));

    addToast({ type: 'success', title: `Verified ${rx.medicineName}` });
    return { ok: true };
  };

  const discontinuePrescription: NexCareContextValue['discontinuePrescription'] = (prescriptionId) => {
    setDb((prev) => ({
      ...prev,
      prescriptions: prev.prescriptions.map((p) =>
        p.id === prescriptionId
          ? { ...p, verificationStatus: 'Discontinued', updatedAt: new Date().toISOString() }
          : p,
      ),
    }));
    addToast({ type: 'warning', title: 'Prescription discontinued' });
    return { ok: true };
  };

  const createMonitoringSession = (
    admission: Admission, cameraId: string, reason: string, durationMinutes: number, nowIso: string,
  ): MonitoringSession => ({
    id: `MON-${crypto.randomUUID()}`,
    patientId: admission.patientId,
    patientName: admission.patientName,
    admissionId: admission.id,
    wardName: admission.wardName,
    bedId: admission.bedId,
    bedNumber: admission.bedNumber,
    cameraId,
    reason,
    durationMinutes,
    startedBy: session?.name || 'Ward Nurse',
    startedAt: nowIso,
    status: 'Active',
    currentAiState: 'Awaiting detector event',
    lastEventAt: nowIso,
  });

  const getProcedureMonitoringTarget = (current: NexCareDatabase, admissionId: string) => {
    const admission = current.admissions.find((item) => item.id === admissionId && item.status !== 'Discharged');
    const bed = current.beds.find((item) => item.id === admission?.bedId && item.patientId === admission?.patientId);
    return admission && bed?.cameraId ? { admission, cameraId: bed.cameraId } : null;
  };

  const armProcedureMonitoring = (
    current: NexCareDatabase, admissionId: string, reason: string, nowIso: string,
  ): NexCareDatabase => {
    const target = getProcedureMonitoringTarget(current, admissionId);
    const duration = current.settings.defaultMonitoringMinutes;
    if (!target || !Number.isFinite(duration) || duration <= 0) return current;
    const { admission, cameraId } = target;
    const now = Date.parse(nowIso);
    const active = current.monitoringSessions.find((item) =>
      item.admissionId === admission.id && item.bedId === admission.bedId &&
      item.cameraId === cameraId && item.status === 'Active' &&
      Date.parse(item.startedAt) + item.durationMinutes * 60_000 > now,
    );
    if (active) {
      return {
        ...current,
        monitoringSessions: current.monitoringSessions.map((item) => item.id === active.id ? {
          ...item,
          reason: [...new Set([...item.reason.split(' · '), reason])].join(' · '),
          durationMinutes: Math.max(item.durationMinutes, (now - Date.parse(item.startedAt)) / 60_000 + duration),
        } : item),
      };
    }
    const created = createMonitoringSession(admission, cameraId, reason, duration, nowIso);
    return {
      ...current,
      monitoringSessions: [created, ...current.monitoringSessions.map((item) =>
        item.admissionId === admission.id && item.status === 'Active' ? {
          ...item, status: 'Completed' as const,
          endedAt: new Date(Math.min(now, Date.parse(item.startedAt) + item.durationMinutes * 60_000)).toISOString(),
        } : item,
      )],
    };
  };

  const recordBloodCollection: NexCareContextValue['recordBloodCollection'] = (admissionId) => {
    if (session?.role !== 'lab') return { ok: false, error: 'Laboratory access required.' };
    const admission = db.admissions.find((item) => item.id === admissionId && item.status !== 'Discharged');
    if (!admission) return { ok: false, error: 'Select an active inpatient.' };
    const nowIso = new Date().toISOString();
    const target = getProcedureMonitoringTarget(db, admissionId);
    setDb((previous) => {
      const monitored = armProcedureMonitoring(previous, admissionId, 'After blood collection', nowIso);
      return {
        ...monitored,
        notifications: pushNotification(monitored, {
          targetRoles: ['nurse', 'head-nurse'],
          targetPatientId: undefined,
          category: 'Safety Alert',
          title: `Blood collection recorded · ${admission.bedNumber}`,
          message: `${admission.patientName} · ${session.name} · ${monitored !== previous ? 'Fall observation armed.' : 'Fall observation requires a bed camera and observation duration.'}`,
        }),
      };
    });
    addToast({
      type: target ? 'success' : 'warning', title: 'Blood collection recorded',
      message: target ? 'Fall observation requested for the assigned bed camera.' : 'Assign a bed camera to enable fall observation.',
    });
    return { ok: true };
  };

  const recordMedicationAdmin: NexCareContextValue['recordMedicationAdmin'] = ({
    marId,
    prescriptionId,
    status,
    notes,
  }) => {
    const rx = db.prescriptions.find((p) => p.id === prescriptionId);
    if (!rx) return { ok: false, error: 'Prescription not found.' };
    if (rx.verificationStatus !== 'Verified') {
      return {
        ok: false,
        error: `Safety Block: ${rx.medicineName} is "${rx.verificationStatus}". Nurses cannot administer unverified or discontinued prescriptions.`,
      };
    }

    const nowIso = new Date().toISOString();
    const nurseName = session?.name || 'Ward Nurse';
    const injectionGiven = status === 'Administered' && ['IV', 'IM', 'Subcutaneous'].includes(rx.route);

    setDb((prev) => {
      const existing = prev.medicationAdministrations.find((item) => item.id === marId);
      const shouldMonitor = injectionGiven && existing?.status !== 'Administered';
      const monitored = shouldMonitor
        ? armProcedureMonitoring(prev, rx.admissionId, 'After injection', nowIso)
        : prev;
      const exists = Boolean(existing);
      const updatedMars = exists
        ? prev.medicationAdministrations.map((m) =>
            m.id === marId
              ? { ...m, status, administeredBy: nurseName, administeredAt: nowIso, notes }
              : m,
          )
        : [
            {
              id: `MAR-${Date.now().toString().slice(-6)}`,
              prescriptionId: rx.id,
              patientId: rx.patientId,
              patientName: rx.patientName,
              admissionId: rx.admissionId,
              medicineName: rx.medicineName,
              dosage: rx.dosage,
              route: rx.route,
              scheduledTime: nowIso,
              status,
              administeredBy: nurseName,
              administeredAt: nowIso,
              notes,
            },
            ...prev.medicationAdministrations,
          ];

      return {
        ...monitored,
        medicationAdministrations: updatedMars,
        notifications: pushNotification(monitored, {
          targetRoles: ['doctor'],
          category: 'Medication',
          title: `MAR Updated: ${rx.medicineName} — ${status}`,
          message: `${rx.patientName} (${rx.admissionId}) recorded by ${nurseName}.`,
          linkPath: '/doctor/prescriptions',
        }),
      };
    });

    addToast({ type: 'success', title: `Medication marked ${status}` });
    if (injectionGiven && !getProcedureMonitoringTarget(db, rx.admissionId)) {
      addToast({ type: 'warning', title: 'Fall observation requires an assigned bed camera' });
    }
    return { ok: true };
  };

  const recordVitalObservation: NexCareContextValue['recordVitalObservation'] = (input) => {
    const nowIso = new Date().toISOString();
    const vital: VitalObservation = {
      id: `VIT-${Date.now().toString().slice(-6)}`,
      ...input,
      recordedBy: session?.name || 'Clinical Staff',
      recordedByRole: session?.role || 'nurse',
      recordedAt: nowIso,
    };

    const abnormal =
      input.spO2 < 92 ||
      input.heartRate > 120 ||
      input.heartRate < 50 ||
      input.temperature >= 38.5 ||
      input.systolicBP >= 160 ||
      input.systolicBP < 90;

    setDb((prev) => {
      const adm = prev.admissions.find((a) => a.id === input.admissionId);
      const notifications = abnormal
        ? pushNotification(prev, {
            targetRoles: ['doctor', 'head-nurse'],
            category: 'Safety Alert',
            title: `Abnormal Vitals Alert — ${adm?.patientName || input.patientId}`,
            message: `BP ${input.systolicBP}/${input.diastolicBP}, HR ${input.heartRate}, SpO2 ${input.spO2}%, Temp ${input.temperature}°C.`,
            linkPath: '/doctor/vitals',
          })
        : prev.notifications;

      return {
        ...prev,
        vitals: [vital, ...prev.vitals],
        notifications,
      };
    });

    addToast({
      type: abnormal ? 'warning' : 'success',
      title: abnormal ? 'Vitals Recorded (Threshold Flagged)' : 'Vital Signs Recorded',
      message: `SpO2 ${input.spO2}% • HR ${input.heartRate} bpm • BP ${input.systolicBP}/${input.diastolicBP}`,
    });
    return { ok: true, data: vital };
  };

  const createNursingTask: NexCareContextValue['createNursingTask'] = (input) => {
    const adm = db.admissions.find((a) => a.id === input.admissionId);
    const nurse = db.staff.find((s) => s.id === input.assignedNurseId && s.role === 'nurse');
    if (!adm || !nurse) return { ok: false, error: 'Valid admission and nurse are required.' };

    const task: NursingTask = {
      id: `TSK-${Date.now().toString().slice(-5)}`,
      patientId: adm.patientId,
      patientName: adm.patientName,
      admissionId: adm.id,
      bedNumber: adm.bedNumber,
      wardName: adm.wardName,
      assignedNurseId: nurse.id,
      assignedNurseName: nurse.name,
      title: input.title.trim(),
      description: input.description.trim(),
      priority: input.priority,
      dueTime: input.dueTime,
      status: 'Pending',
      createdBy: session?.name || 'Head Nurse',
      createdAt: new Date().toISOString(),
    };

    setDb((prev) => ({
      ...prev,
      nursingTasks: [task, ...prev.nursingTasks],
      notifications: pushNotification(prev, {
        targetRoles: ['nurse'],
        targetUserId: nurse.id,
        category: 'Nursing Task',
        title: `New Nursing Task (${task.priority}) — ${task.bedNumber}`,
        message: `${task.title} for ${task.patientName}.`,
        linkPath: '/nurse/tasks',
      }),
    }));

    addToast({ type: 'success', title: `Task assigned to ${nurse.name}` });
    return { ok: true, data: task };
  };

  const updateNursingTaskStatus: NexCareContextValue['updateNursingTaskStatus'] = (
    taskId,
    status,
    observations,
  ) => {
    setDb((prev) => ({
      ...prev,
      nursingTasks: prev.nursingTasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status,
              observations: observations !== undefined ? observations : t.observations,
              completedAt: status === 'Completed' ? new Date().toISOString() : t.completedAt,
            }
          : t,
      ),
    }));
    addToast({ type: 'success', title: `Task marked ${status}` });
    return { ok: true };
  };

  const createAssistanceRequest: NexCareContextValue['createAssistanceRequest'] = ({
    category,
    message,
  }) => {
    const patientId = session?.linkedPatientId || session?.userId;
    const adm = db.admissions.find((a) => a.patientId === patientId && a.status !== 'Discharged');
    const patient = db.patients.find((p) => p.id === patientId);
    if (!patient) return { ok: false, error: 'Patient profile not found.' };

    const nowIso = new Date().toISOString();
    const req: AssistanceRequest = {
      id: `REQ-${Date.now().toString().slice(-5)}`,
      patientId: patient.id,
      patientName: patient.fullName,
      admissionId: adm?.id || 'OUTPATIENT',
      wardName: adm?.wardName || 'General Desk',
      bedNumber: adm?.bedNumber || '—',
      category,
      message: message.trim(),
      status: 'Pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setDb((prev) => ({
      ...prev,
      assistanceRequests: [req, ...prev.assistanceRequests],
      notifications: pushNotification(prev, {
        targetRoles: ['nurse', 'head-nurse'],
        category: 'Assistance',
        title: `Patient Request (${category}) — ${req.bedNumber}`,
        message: `${patient.fullName}: ${req.message}`,
        linkPath: '/nurse/tasks',
      }),
    }));

    addToast({ type: 'success', title: 'Assistance request sent to your care team' });
    return { ok: true, data: req };
  };

  const updateAssistanceRequest: NexCareContextValue['updateAssistanceRequest'] = (
    requestId,
    status,
    resolutionNotes,
  ) => {
    setDb((prev) => ({
      ...prev,
      assistanceRequests: prev.assistanceRequests.map((r) =>
        r.id === requestId
          ? {
              ...r,
              status,
              acknowledgedBy: session?.name || r.acknowledgedBy,
              resolutionNotes: resolutionNotes ?? r.resolutionNotes,
              updatedAt: new Date().toISOString(),
            }
          : r,
      ),
    }));
    addToast({ type: 'success', title: `Request ${status}` });
    return { ok: true };
  };

  const recordLabResult: NexCareContextValue['recordLabResult'] = (admissionId, test, result) => {
    if (session?.role !== 'lab' || !test.trim() || !result.trim() ||
        !db.admissions.some((item) => item.id === admissionId && item.status !== 'Discharged')) {
      return { ok: false, error: 'Select an active admission and enter a test and result.' };
    }
    const entry = { id: crypto.randomUUID(), admissionId, test: test.trim(), result: result.trim(),
      recordedAt: new Date().toISOString() };
    setDb((previous) => ({ ...previous, labResults: [entry, ...previous.labResults] }));
    return { ok: true };
  };

  const verifyLabResult: NexCareContextValue['verifyLabResult'] = (id) => {
    if (session?.role !== 'lab') return;
    const verifiedAt = new Date().toISOString();
    setDb((previous) => ({
      ...previous,
      labResults: previous.labResults.map((item) => item.id === id && !item.verifiedAt
        ? { ...item, verifiedAt, verifiedBy: session.name } : item),
    }));
  };

  const addStockBatch: NexCareContextValue['addStockBatch'] = (batch) => {
    if (session?.role !== 'pharmacy' || !batch.medicine || !batch.batch ||
        !Number.isSafeInteger(batch.quantity) || batch.quantity < 1 ||
        !Number.isFinite(stockDaysRemaining(batch.expiry)) || stockDaysRemaining(batch.expiry) < 0) {
      return { ok: false, error: 'Enter a medicine, batch, valid expiry date and positive whole quantity.' };
    }
    if (db.stockBatches.some((item) => item.batch.toLowerCase() === batch.batch.toLowerCase() &&
        item.medicine.toLowerCase() === batch.medicine.toLowerCase())) {
      return { ok: false, error: 'This medicine batch is already registered.' };
    }
    const entry = { ...batch, id: crypto.randomUUID() };
    setDb((previous) => ({ ...previous, stockBatches: [entry, ...previous.stockBatches] }));
    return { ok: true };
  };

  const dispenseBatch: NexCareContextValue['dispenseBatch'] = (prescriptionId, batchId, quantity) => {
    if (session?.role !== 'pharmacy') return { ok: false, error: 'Pharmacy access required.' };
    const canDispense = (current: NexCareDatabase) => {
      const rx = current.prescriptions.find((item) => item.id === prescriptionId);
      const stock = current.stockBatches.find((item) => item.id === batchId);
      return !!rx && !!stock && rx.verificationStatus === 'Verified' && !rx.dispensedConfirmed &&
        stock.medicine.toLowerCase() === rx.medicineName.trim().toLowerCase() &&
        stockDaysRemaining(stock.expiry) >= 0 && Number.isSafeInteger(quantity) &&
        quantity > 0 && quantity <= stock.quantity;
    };
    if (!canDispense(db)) return { ok: false, error: 'Select a verified prescription and a matching unexpired batch with enough stock.' };
    const entry = { id: crypto.randomUUID(), prescriptionId, batchId, quantity,
      recordedBy: session.name, recordedAt: new Date().toISOString() };
    setDb((previous) => {
      if (!canDispense(previous)) return previous;
      const prescription = previous.prescriptions.find((item) => item.id === prescriptionId)!;
      const billed = applyMedicineDispense(previous, prescription, quantity, entry.recordedAt);
      return {
        ...billed,
        dispensing: [entry, ...billed.dispensing],
        stockBatches: billed.stockBatches.map((item) => item.id === batchId
          ? { ...item, quantity: item.quantity - quantity } : item),
      };
    });
    return { ok: true };
  };

  const startMonitoringSession: NexCareContextValue['startMonitoringSession'] = ({
    admissionId,
    cameraId,
    reason,
    durationMinutes,
  }) => {
    const adm = db.admissions.find((a) => a.id === admissionId && a.status !== 'Discharged');
    if (!adm) return { ok: false, error: 'Selected patient admission is not active.' };
    if (db.monitoringSessions.some((s) => s.admissionId === admissionId && s.status === 'Active')) {
      return { ok: false, error: `Active monitoring session already running for ${adm.patientName}.` };
    }

    const nowIso = new Date().toISOString();
    const newSession = createMonitoringSession(adm, cameraId || 'CAM-UNASSIGNED', reason.trim(), durationMinutes, nowIso);

    setDb((prev) => ({
      ...prev,
      monitoringSessions: [newSession, ...prev.monitoringSessions],
    }));
    addToast({
      type: 'success',
      title: 'Safety Monitoring Started',
      message: `${adm.patientName} (${adm.bedNumber}) on ${newSession.cameraId}`,
    });
    return { ok: true, data: newSession };
  };

  const simulateAiPostureEvent: NexCareContextValue['simulateAiPostureEvent'] = (
    sessionId,
    posture,
    confidence = 0.92,
  ) => {
    const target = db.monitoringSessions.find((s) => s.id === sessionId && s.status === 'Active');
    if (!target) return { ok: false, error: 'Active monitoring session not found.' };

    const nowIso = new Date().toISOString();
    const raisesAlert = posture === 'Attempting to stand' || posture === 'Possible fall detected';

    const newAlert: SafetyAlert | null = raisesAlert
      ? {
          id: `ALT-${Date.now().toString().slice(-5)}`,
          sessionId: target.id,
          patientId: target.patientId,
          patientName: target.patientName,
          admissionId: target.admissionId,
          wardName: target.wardName,
          bedNumber: target.bedNumber,
          cameraId: target.cameraId,
          eventType: posture,
          confidence,
          eventTime: nowIso,
          status: 'Unacknowledged',
        }
      : null;

    setDb((prev) => ({
      ...prev,
      monitoringSessions: prev.monitoringSessions.map((s) =>
        s.id === sessionId ? { ...s, currentAiState: posture, lastEventAt: nowIso } : s,
      ),
      safetyAlerts: newAlert ? [newAlert, ...prev.safetyAlerts] : prev.safetyAlerts,
      notifications: newAlert
        ? pushNotification(prev, {
            targetRoles: ['nurse', 'head-nurse', 'admin'],
            category: 'Safety Alert',
            title: `${posture} — ${target.patientName} (${target.bedNumber})`,
            message: `Camera ${target.cameraId} flagged ${posture} (${Math.round(confidence * 100)}% confidence).`,
            linkPath: '/nurse/alerts',
          })
        : prev.notifications,
    }));

    addToast({
      type: raisesAlert ? 'error' : 'info',
      title: raisesAlert ? `Safety Alert: ${posture}` : `AI State: ${posture}`,
      message: `${target.patientName} (${target.bedNumber})`,
    });
    return { ok: true };
  };

  const endMonitoringSession: NexCareContextValue['endMonitoringSession'] = (sessionId) => {
    setDb((prev) => ({
      ...prev,
      monitoringSessions: prev.monitoringSessions.map((s) =>
        s.id === sessionId ? { ...s, status: 'Completed', endedAt: new Date().toISOString() } : s,
      ),
    }));
    addToast({ type: 'info', title: 'Monitoring session ended' });
    return { ok: true };
  };

  const _syncAlertMutation = (updated: SafetyAlert | undefined, action: 'acknowledge' | 'verify' | 'false-alarm' | 'resolve', actor: string, notes?: string, verifiedBedNumber?: string) => {
    if (!updated) return;
    void syncSafetyAlertToFirestore(updated);
    void sendAiAlertAction(updated.id, action, { actor, notes, verifiedBedNumber }).catch(() => undefined);
  };

  const acknowledgeSafetyAlert: NexCareContextValue['acknowledgeSafetyAlert'] = (alertId, outcome) => {
    const nowIso = new Date().toISOString();
    const actor = session?.name || 'Nurse';
    let updatedTarget: SafetyAlert | undefined;
    setDb((prev) => ({
      ...prev,
      safetyAlerts: prev.safetyAlerts.map((a) => {
        if (a.id !== alertId) return a;
        updatedTarget = {
          ...a,
          status: outcome ? 'Resolved' : 'Acknowledged',
          acknowledgedBy: a.acknowledgedBy || actor,
          acknowledgedAt: a.acknowledgedAt || nowIso,
          outcome: outcome ?? a.outcome,
        };
        return updatedTarget;
      }),
    }));
    _syncAlertMutation(updatedTarget, outcome ? 'resolve' : 'acknowledge', actor, outcome);
    addToast({ type: 'success', title: outcome ? 'Alert resolved & outcome logged' : 'Alert acknowledged' });
    return { ok: true };
  };

  const verifySafetyAlert: NexCareContextValue['verifySafetyAlert'] = (alertId, outcome, verifiedBedNumber) => {
    const nowIso = new Date().toISOString();
    const actor = session?.name || 'Nurse';
    let updatedTarget: SafetyAlert | undefined;
    setDb((prev) => ({
      ...prev,
      safetyAlerts: prev.safetyAlerts.map((a) => {
        if (a.id !== alertId) return a;
        updatedTarget = {
          ...a,
          status: 'Verified Fall',
          acknowledgedBy: a.acknowledgedBy || actor,
          acknowledgedAt: a.acknowledgedAt || nowIso,
          verifiedBy: actor,
          verifiedAt: nowIso,
          recognizedBedNumber: verifiedBedNumber || a.recognizedBedNumber || a.bedNumber,
          bedNumber: verifiedBedNumber || a.bedNumber,
          bedAssociationUncertain: verifiedBedNumber ? false : a.bedAssociationUncertain,
          outcome: outcome || a.outcome || 'Fall verified by nursing staff',
        };
        return updatedTarget;
      }),
    }));
    _syncAlertMutation(updatedTarget, 'verify', actor, outcome, verifiedBedNumber);
    addToast({ type: 'warning', title: 'Fall verified', message: 'Clinical response logged and synced.' });
    return { ok: true };
  };

  const markFalseAlarmAlert: NexCareContextValue['markFalseAlarmAlert'] = (alertId, outcome) => {
    const nowIso = new Date().toISOString();
    const actor = session?.name || 'Nurse';
    let updatedTarget: SafetyAlert | undefined;
    setDb((prev) => ({
      ...prev,
      safetyAlerts: prev.safetyAlerts.map((a) => {
        if (a.id !== alertId) return a;
        updatedTarget = {
          ...a,
          status: 'False Alarm',
          acknowledgedBy: a.acknowledgedBy || actor,
          acknowledgedAt: a.acknowledgedAt || nowIso,
          verifiedBy: actor,
          verifiedAt: nowIso,
          outcome: outcome || a.outcome || 'Marked as false alarm after visual/bedside check',
        };
        return updatedTarget;
      }),
    }));
    _syncAlertMutation(updatedTarget, 'false-alarm', actor, outcome);
    addToast({ type: 'info', title: 'Marked as False Alarm' });
    return { ok: true };
  };

  const resolveSafetyAlert: NexCareContextValue['resolveSafetyAlert'] = (alertId, outcome) => {
    if (!outcome.trim()) return { ok: false, error: 'Please record a clinical outcome.' };
    return acknowledgeSafetyAlert(alertId, outcome.trim());
  };

  const assignNurseToWard: NexCareContextValue['assignNurseToWard'] = (nurseId, wardId) => {
    const nurse = db.staff.find((s) => s.id === nurseId && s.role === 'nurse');
    if (!nurse) return { ok: false, error: 'Nurse account not found.' };
    const ward = db.wards.find((w) => w.id === wardId);
    if (!ward) return { ok: false, error: 'Ward not found.' };
    setDb((prev) => ({
      ...prev,
      staff: prev.staff.map((s) => (s.id === nurseId ? { ...s, assignedWardId: wardId } : s)),
    }));
    addToast({ type: 'success', title: `${nurse.name} assigned to ${ward.name}` });
    return { ok: true };
  };

  const syncAiRegistry: NexCareContextValue['syncAiRegistry'] = async () => {
    try {
      await syncNexcareToAiService({
        wards: db.wards,
        beds: db.beds,
        staff: db.staff,
      });
      return true;
    } catch {
      return false;
    }
  };

  const generateOrGetBill: NexCareContextValue['generateOrGetBill'] = (admissionId) => {
    const existing = db.billingAccounts.find((b) => b.admissionId === admissionId);
    if (existing) return { ok: true, data: existing };

    const adm = db.admissions.find((a) => a.id === admissionId);
    if (!adm) return { ok: false, error: 'Admission not found.' };
    const ward = db.wards.find((w) => w.id === adm.wardId);
    const nowIso = new Date().toISOString();

    const newBill: BillingAccount = {
      id: `INV-2026-${String(db.billingAccounts.length + 1).padStart(3, '0')}`,
      patientId: adm.patientId,
      patientName: adm.patientName,
      admissionId: adm.id,
      wardName: adm.wardName,
      bedNumber: adm.bedNumber,
      charges: [
        {
          id: `CHG-${Date.now().toString().slice(-6)}`,
          category: 'Ward & Bed',
          description: `${adm.wardName} — Inpatient Bed Charge`,
          quantity: 1,
          unitPrice: ward?.dailyRate ?? 2800,
          total: ward?.dailyRate ?? 2800,
          addedBy: session?.name || 'Billing',
          addedAt: nowIso,
        },
      ],
      payments: [],
      paymentStatus: 'Pending',
      generatedAt: nowIso,
      updatedAt: nowIso,
    };

    setDb((prev) => ({
      ...prev,
      billingAccounts: [newBill, ...prev.billingAccounts],
    }));
    return { ok: true, data: newBill };
  };

  const recomputeBillingAccount = (account: BillingAccount): BillingAccount => {
    const total = account.charges.reduce((s, c) => s + c.total, 0);
    const paid = account.payments.reduce((s, p) => s + p.amount, 0);
    const paymentStatus: BillingAccount['paymentStatus'] =
      paid >= total && total > 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending';
    return { ...account, paymentStatus, updatedAt: new Date().toISOString() };
  };

  const addBillingCharge: NexCareContextValue['addBillingCharge'] = ({
    admissionId,
    category,
    description,
    quantity,
    unitPrice,
  }) => {
    if (category === 'Medicine') {
      return {
        ok: false,
        error: 'Medicine charges must be added by confirming pharmacy dispensing from a verified prescription.',
      };
    }
    if (!description.trim() || quantity <= 0 || unitPrice < 0) {
      return { ok: false, error: 'Enter a valid description, quantity, and unit price.' };
    }
    const nowIso = new Date().toISOString();
    const chargeId = `CHG-${Date.now().toString().slice(-6)}`;

    setDb((prev) => {
      const nextAccounts = prev.billingAccounts.map((acc) => {
        if (acc.admissionId !== admissionId) return acc;
        const updated = recomputeBillingAccount({
          ...acc,
          charges: [
            ...acc.charges,
            {
              id: chargeId,
              category,
              description: description.trim(),
              quantity,
              unitPrice,
              total: quantity * unitPrice,
              addedBy: session?.name || 'Billing Desk',
              addedAt: nowIso,
            },
          ],
        });
        return updated;
      });
      return {
        ...prev,
        billingAccounts: nextAccounts,
        admissions: prev.admissions.map((a) => {
          const acc = nextAccounts.find((b) => b.admissionId === a.id);
          if (!acc) return a;
          return { ...a, billingClearance: acc.paymentStatus === 'Paid' ? 'Cleared' : 'Pending' };
        }),
      };
    });

    addToast({ type: 'success', title: 'Charge added to invoice' });
    return { ok: true };
  };

  const applyMedicineDispense = (prev: NexCareDatabase, rx: Prescription, quantity: number, nowIso: string): NexCareDatabase => {
      if (prev.prescriptions.find((item) => item.id === rx.id)?.dispensedConfirmed) return prev;
      const nextAccounts = prev.billingAccounts.map((acc) => {
        if (acc.admissionId !== rx.admissionId) return acc;
        return recomputeBillingAccount({
          ...acc,
          charges: [
            ...acc.charges,
            {
              id: `CHG-${Date.now().toString().slice(-6)}`,
              category: 'Medicine',
              description: `${rx.medicineName} (${rx.dosage}) — Dispensed & Confirmed`,
              quantity,
              unitPrice: rx.unitPrice,
              total: quantity * rx.unitPrice,
              sourcePrescriptionId: rx.id,
              confirmedDispensed: true,
              addedBy: session?.name || 'Reception / Pharmacy',
              addedAt: nowIso,
            },
          ],
        });
      });

      return {
        ...prev,
        prescriptions: prev.prescriptions.map((p) =>
          p.id === rx.id ? { ...p, dispensedConfirmed: true, dispensedAt: nowIso } : p,
        ),
        billingAccounts: nextAccounts,
        admissions: prev.admissions.map((a) => {
          const acc = nextAccounts.find((b) => b.admissionId === a.id);
          if (!acc) return a;
          return { ...a, billingClearance: acc.paymentStatus === 'Paid' ? 'Cleared' : 'Pending' };
        }),
      };
  };

  const confirmMedicineDispenseCharge: NexCareContextValue['confirmMedicineDispenseCharge'] = (
    prescriptionId,
    quantity,
  ) => {
    const rx = db.prescriptions.find((p) => p.id === prescriptionId);
    if (!rx) return { ok: false, error: 'Prescription not found.' };
    if (rx.verificationStatus !== 'Verified') {
      return { ok: false, error: 'Only doctor-verified prescriptions can be dispensed and billed.' };
    }
    if (rx.dispensedConfirmed) {
      return { ok: false, error: 'Dispensing and billing already confirmed for this prescription.' };
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => applyMedicineDispense(prev, rx, quantity, nowIso));

    addToast({
      type: 'success',
      title: 'Medicine Dispensing Confirmed',
      message: `${rx.medicineName} added to ${rx.patientName}'s invoice.`,
    });
    return { ok: true };
  };

  const recordPayment: NexCareContextValue['recordPayment'] = ({
    billingId,
    amount,
    method,
    reference,
    notes,
  }) => {
    if (amount <= 0) return { ok: false, error: 'Payment amount must be greater than zero.' };
    const acc = db.billingAccounts.find((b) => b.id === billingId);
    if (!acc) return { ok: false, error: 'Invoice not found.' };

    const nowIso = new Date().toISOString();
    const payment: PaymentRecord = {
      id: `PAY-${Date.now().toString().slice(-6)}`,
      amount,
      method,
      reference: reference.trim() || `REF-${Date.now().toString().slice(-5)}`,
      receivedBy: session?.name || 'Billing Desk',
      paidAt: nowIso,
      notes: notes?.trim(),
    };

    setDb((prev) => {
      const nextAccounts = prev.billingAccounts.map((b) =>
        b.id === billingId ? recomputeBillingAccount({ ...b, payments: [...b.payments, payment] }) : b,
      );
      const updatedBill = nextAccounts.find((b) => b.id === billingId)!;

      return {
        ...prev,
        billingAccounts: nextAccounts,
        admissions: prev.admissions.map((a) =>
          a.id === updatedBill.admissionId
            ? {
                ...a,
                billingClearance: updatedBill.paymentStatus === 'Paid' ? 'Cleared' : 'Pending',
              }
            : a,
        ),
        notifications: pushNotification(prev, {
          targetRoles: ['receptionist', 'patient'],
          targetPatientId: updatedBill.patientId,
          category: 'Billing',
          title: `Payment Recorded — ${updatedBill.id}`,
          message: `Received ${amount} via ${method}. Status: ${updatedBill.paymentStatus}.`,
          linkPath: '/reception/billing',
        }),
      };
    });

    addToast({ type: 'success', title: 'Payment recorded' });
    return { ok: true };
  };

  const doctorReviewDischarge: NexCareContextValue['doctorReviewDischarge'] = ({
    admissionId,
    decision,
    dischargeSummary,
    rejectionReason,
  }) => {
    const adm = db.admissions.find((a) => a.id === admissionId);
    if (!adm) return { ok: false, error: 'Admission not found.' };
    if (decision === 'Approved' && !dischargeSummary.trim()) {
      return { ok: false, error: 'Please write a clinical discharge summary before approving discharge.' };
    }
    if (decision === 'Rejected' && !rejectionReason?.trim()) {
      return { ok: false, error: 'Please specify a reason for rejecting discharge.' };
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      admissions: prev.admissions.map((a) =>
        a.id === admissionId
          ? {
              ...a,
              status: decision === 'Approved' ? 'Pending Discharge' : 'Admitted',
              doctorClearance: decision,
              doctorClearanceBy: session?.name || 'Attending Doctor',
              doctorClearanceAt: nowIso,
              dischargeSummary: dischargeSummary.trim() || a.dischargeSummary,
              doctorRejectionReason: decision === 'Rejected' ? rejectionReason?.trim() : undefined,
            }
          : a,
      ),
      notifications: pushNotification(prev, {
        targetRoles: ['receptionist', 'head-nurse', 'patient'],
        targetPatientId: adm.patientId,
        category: 'Discharge',
        title: `Doctor Discharge ${decision} — ${adm.patientName}`,
        message:
          decision === 'Approved'
            ? `${adm.id} cleared by ${session?.name}. Proceed with final billing & discharge.`
            : `${adm.id} discharge deferred: ${rejectionReason}`,
        linkPath: '/reception/discharge',
      }),
    }));

    addToast({
      type: decision === 'Approved' ? 'success' : 'warning',
      title: `Discharge ${decision} for ${adm.patientName}`,
    });
    return { ok: true };
  };

  const completeDischarge: NexCareContextValue['completeDischarge'] = (admissionId) => {
    const adm = db.admissions.find((a) => a.id === admissionId);
    if (!adm) return { ok: false, error: 'Admission not found.' };
    if (adm.status === 'Discharged') return { ok: false, error: 'Patient is already discharged.' };
    if (adm.doctorClearance !== 'Approved') {
      return {
        ok: false,
        error: 'Discharge blocked: Attending doctor clearance must be Approved first.',
      };
    }

    const bill = db.billingAccounts.find((b) => b.admissionId === admissionId);
    if (bill) {
      const { balance } = getInvoiceTotals(bill);
      if (balance > 0) {
        return {
          ok: false,
          error: `Discharge blocked: Outstanding invoice balance of INR ${balance} must be settled before final discharge.`,
        };
      }
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      admissions: prev.admissions.map((a) =>
        a.id === admissionId
          ? {
              ...a,
              status: 'Discharged',
              billingClearance: 'Cleared',
              dischargedAt: nowIso,
              dischargedBy: session?.name || 'Receptionist',
            }
          : a,
      ),
      beds: prev.beds.map((b) =>
        b.id === adm.bedId
          ? {
              ...b,
              status: 'Awaiting Cleaning',
              patientId: undefined,
              patientName: undefined,
              admissionId: undefined,
              notes: `Released after discharge of ${adm.patientName} (${adm.id}).`,
              updatedAt: nowIso,
            }
          : b,
      ),
      monitoringSessions: prev.monitoringSessions.map((m) =>
        m.admissionId === admissionId && m.status === 'Active'
          ? { ...m, status: 'Completed', endedAt: nowIso }
          : m,
      ),
      notifications: pushNotification(prev, {
        targetRoles: ['head-nurse', 'nurse', 'receptionist', 'admin'],
        category: 'Discharge',
        title: `Patient Discharged — Bed ${adm.bedNumber} Awaiting Cleaning`,
        message: `${adm.patientName} (${adm.id}) discharged. Mark ${adm.bedNumber} Available after sanitisation.`,
        linkPath: '/reception/beds',
      }),
    }));

    addToast({
      type: 'success',
      title: `Discharge Completed (${adm.id})`,
      message: `Bed ${adm.bedNumber} moved to Awaiting Cleaning.`,
    });
    return { ok: true };
  };

  const createShiftHandover: NexCareContextValue['createShiftHandover'] = (input) => {
    const handover: ShiftHandover = {
      ...input,
      id: `HND-${Date.now().toString().slice(-5)}`,
      createdAt: new Date().toISOString(),
    };
    setDb((prev) => ({
      ...prev,
      shiftHandovers: [handover, ...prev.shiftHandovers],
    }));
    addToast({ type: 'success', title: 'Shift handover logged' });
    return { ok: true, data: handover };
  };

  const markNotificationRead = (notificationId: string) => {
    if (!session) return;
    setDb((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === notificationId && !n.readByRoles.includes(session.role)
          ? { ...n, readByRoles: [...n.readByRoles, session.role] }
          : n,
      ),
    }));
  };

  const markAllNotificationsRead = () => {
    if (!session) return;
    setDb((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.targetRoles.includes(session.role) && !n.readByRoles.includes(session.role)
          ? { ...n, readByRoles: [...n.readByRoles, session.role] }
          : n,
      ),
    }));
  };

  const addStaffMember: NexCareContextValue['addStaffMember'] = (input) => {
    if (db.staff.some((s) => s.email.toLowerCase() === input.email.trim().toLowerCase())) {
      return { ok: false, error: 'A staff account with this email already exists.' };
    }
    const newStaff: StaffAccount = {
      ...input,
      id: `${input.role.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-4)}`,
    };
    setDb((prev) => ({ ...prev, staff: [newStaff, ...prev.staff] }));
    addToast({ type: 'success', title: `Staff account created: ${newStaff.name}` });
    return { ok: true, data: newStaff };
  };

  const updateStaffMember: NexCareContextValue['updateStaffMember'] = (staffId, updates) => {
    setDb((prev) => ({
      ...prev,
      staff: prev.staff.map((s) => (s.id === staffId ? { ...s, ...updates } : s)),
    }));
    addToast({ type: 'success', title: 'Staff account updated' });
    return { ok: true };
  };

  const updateSettings: NexCareContextValue['updateSettings'] = (updates) => {
    setDb((prev) => ({ ...prev, settings: { ...prev.settings, ...updates } }));
    addToast({ type: 'success', title: 'Hospital settings saved' });
  };

  const resetDemoDatabase = () => {
    localStorage.removeItem(STORAGE_DB_KEY);
    setDb(INITIAL_SEED_DATA);
    addToast({ type: 'info', title: 'Demo data restored to initial state' });
  };

  return (
    <NexCareContext.Provider
      value={{
        db,
        session,
        toasts,
        addToast,
        dismissToast,
        loginForRole,
        logout,
        updateProfile,
        registerPatient,
        updatePatient,
        findDuplicatePatient,
        admitPatient,
        assignDoctor,
        assignNurse,
        createWard,
        updateWard,
        addBed,
        updateBed,
        changeBedStatus,
        saveClinicalRecord,
        createPrescription,
        updatePrescription,
        verifyPrescription,
        discontinuePrescription,
        recordMedicationAdmin,
        recordVitalObservation,
        createNursingTask,
        updateNursingTaskStatus,
        createAssistanceRequest,
        updateAssistanceRequest,
        recordBloodCollection,
        recordLabResult, verifyLabResult, addStockBatch, dispenseBatch,
        startMonitoringSession,
        simulateAiPostureEvent,
        endMonitoringSession,
        acknowledgeSafetyAlert,
        verifySafetyAlert,
        markFalseAlarmAlert,
        resolveSafetyAlert,
        assignNurseToWard,
        syncAiRegistry,
        getInvoiceTotals,
        generateOrGetBill,
        addBillingCharge,
        confirmMedicineDispenseCharge,
        recordPayment,
        doctorReviewDischarge,
        completeDischarge,
        createShiftHandover,
        markNotificationRead,
        markAllNotificationsRead,
        addStaffMember,
        updateStaffMember,
        updateSettings,
        resetDemoDatabase,
      }}
    >
      {children}
    </NexCareContext.Provider>
  );
};

export function useNexCare() {
  const ctx = useContext(NexCareContext);
  if (!ctx) throw new Error('useNexCare must be used inside NexCareProvider');
  return ctx;
}
