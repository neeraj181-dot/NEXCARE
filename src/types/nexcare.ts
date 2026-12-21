export type RoleId =
  | 'lab'
  | 'pharmacy'
  | 'patient'
  | 'doctor'
  | 'nurse'
  | 'receptionist'
  | 'head-nurse'
  | 'admin';

export interface RoleDefinition {
  id: RoleId;
  label: string;
  shortLabel: string;
  loginPath: string;
  dashboardPath: string;
  basePath: string;
  description: string;
  defaultDemoEmail: string;
  defaultDemoName: string;
}

export interface StaffAccount {
  id: string;
  name: string;
  email: string;
  role: RoleId;
  department: string;
  specialisation?: string;
  shift?: 'Morning' | 'Afternoon' | 'Night';
  assignedWardId?: string;
  experienceYears?: number;
  availability: 'Available' | 'On Rounds' | 'In Surgery' | 'On Break' | 'Off Duty';
  status: 'Active' | 'Inactive';
  phone: string;
  employeeCode: string;
}

export interface AuthSession {
  userId: string;
  name: string;
  email: string;
  role: RoleId;
  linkedPatientId?: string;
  department?: string;
  loginAt: string;
}

export interface Patient {
  id: string; // e.g., PAT-1001
  fullName: string;
  dateOfBirth: string;
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  phone: string;
  email: string;
  address: string;
  bloodGroup: 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';
  knownAllergies: string[];
  emergencyContactName: string;
  emergencyContactRelation: string;
  emergencyContactPhone: string;
  bystanderName: string;
  bystanderRelation: string;
  bystanderPhone: string;
  medicalHistory: string;
  createdAt: string;
  updatedAt: string;
}

export type BedStatus =
  | 'Available'
  | 'Occupied'
  | 'Reserved'
  | 'Awaiting Cleaning'
  | 'Under Maintenance';

export interface Ward {
  id: string;
  name: string;
  code: string;
  department: string;
  floor: string;
  dailyRate: number;
  capacity: number;
  description: string;
}

export interface Bed {
  id: string;
  bedNumber: string;
  wardId: string;
  wardName: string;
  status: BedStatus;
  patientId?: string;
  patientName?: string;
  admissionId?: string;
  cameraId?: string;
  notes?: string;
  updatedAt: string;
}

export type AdmissionStatus = 'Admitted' | 'Pending Discharge' | 'Discharged';

export type ClearanceStatus = 'Pending' | 'Approved' | 'Rejected';

export interface Admission {
  id: string; // e.g., ADM-2026-001
  patientId: string;
  patientName: string;
  admissionDate: string;
  admissionReason: string;
  symptoms: string;
  department: string;
  wardId: string;
  wardName: string;
  bedId: string;
  bedNumber: string;
  assignedDoctorId: string;
  assignedDoctorName: string;
  assignedNurseId?: string;
  assignedNurseName?: string;
  admissionNotes: string;
  status: AdmissionStatus;
  doctorClearance: ClearanceStatus;
  doctorClearanceBy?: string;
  doctorClearanceAt?: string;
  doctorRejectionReason?: string;
  dischargeSummary?: string;
  billingClearance: 'Pending' | 'Cleared';
  dischargedAt?: string;
  dischargedBy?: string;
  createdAt: string;
}

export interface ClinicalRecord {
  id: string;
  patientId: string;
  admissionId: string;
  doctorId: string;
  doctorName: string;
  diagnosis: string;
  icdCode?: string;
  treatmentPlan: string;
  clinicalNotes: string;
  recordedAt: string;
  updatedAt: string;
}

export type PrescriptionRoute = 'Oral' | 'IV' | 'IM' | 'Subcutaneous' | 'Topical' | 'Inhalation';
export type PrescriptionVerificationStatus = 'Draft' | 'Verified' | 'Discontinued';

export interface SafetyWarning {
  level: 'critical' | 'warning' | 'info';
  category: 'Allergy' | 'Duplicate' | 'Interaction' | 'Incomplete';
  message: string;
}

export interface Prescription {
  id: string;
  patientId: string;
  patientName: string;
  admissionId: string;
  doctorId: string;
  doctorName: string;
  medicineName: string;
  activeIngredient: string;
  dosage: string;
  route: PrescriptionRoute;
  frequency: string;
  duration: string;
  instructions: string;
  startDate: string;
  verificationStatus: PrescriptionVerificationStatus;
  signedBy?: string;
  signedAt?: string;
  dispensedConfirmed: boolean;
  dispensedAt?: string;
  unitPrice: number;
  aiWarningsAck?: boolean;
  safetyWarnings?: SafetyWarning[];
  createdAt: string;
  updatedAt: string;
}

export type MedAdminStatus = 'Scheduled' | 'Administered' | 'Not Administered' | 'Delayed' | 'Refused';

export interface MedicationAdministration {
  id: string;
  prescriptionId: string;
  patientId: string;
  patientName: string;
  admissionId: string;
  medicineName: string;
  dosage: string;
  route: PrescriptionRoute;
  scheduledTime: string;
  status: MedAdminStatus;
  administeredBy?: string;
  administeredAt?: string;
  notes?: string;
}

export interface VitalObservation {
  id: string;
  patientId: string;
  admissionId: string;
  recordedBy: string;
  recordedByRole: RoleId;
  systolicBP: number;
  diastolicBP: number;
  heartRate: number;
  temperature: number;
  spO2: number;
  respiratoryRate: number;
  notes: string;
  recordedAt: string;
}

export type TaskPriority = 'Urgent' | 'High' | 'Routine';
export type TaskStatus = 'Pending' | 'In Progress' | 'Completed' | 'Overdue';

export interface NursingTask {
  id: string;
  patientId: string;
  patientName: string;
  admissionId: string;
  bedNumber: string;
  wardName: string;
  assignedNurseId: string;
  assignedNurseName: string;
  title: string;
  description: string;
  priority: TaskPriority;
  dueTime: string;
  status: TaskStatus;
  observations?: string;
  createdBy: string;
  createdAt: string;
  completedAt?: string;
}

export type AssistanceStatus = 'Pending' | 'Acknowledged' | 'In Progress' | 'Resolved';

export interface AssistanceRequest {
  id: string;
  patientId: string;
  patientName: string;
  admissionId: string;
  wardName: string;
  bedNumber: string;
  category: 'Pain Relief' | 'Water / Comfort' | 'Mobility Help' | 'Nurse Assistance' | 'Billing Query' | 'Other';
  message: string;
  status: AssistanceStatus;
  acknowledgedBy?: string;
  resolutionNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export type AiPostureState =
  | 'Normal lying position'
  | 'Sitting up'
  | 'Attempting to stand'
  | 'Possible fall detected'
  | 'Camera unavailable'
  | 'Awaiting detector event'
  | 'Standing'
  | 'Walking'
  | 'Sitting'
  | 'Bending'
  | 'Lying down';

export type SafetyAlertStatus =
  | 'Unacknowledged'
  | 'Acknowledged'
  | 'Verified Fall'
  | 'False Alarm'
  | 'Resolved';

export interface MonitoringSession {
  id: string;
  patientId: string;
  patientName: string;
  admissionId: string;
  wardName: string;
  bedId: string;
  bedNumber: string;
  cameraId: string;
  reason: string;
  durationMinutes: number;
  startedBy: string;
  startedAt: string;
  endedAt?: string;
  status: 'Active' | 'Completed';
  currentAiState: AiPostureState;
  lastEventAt?: string;
}

export interface SafetyAlert {
  id: string;
  sessionId: string;
  patientId: string;
  patientName: string;
  admissionId: string;
  wardName: string;
  bedNumber: string;
  cameraId: string;
  eventType: AiPostureState;
  confidence: number;
  observedBed?: string;
  recognizedBedNumber?: string;
  bedAssociationConfidence?: number;
  bedAssociationUncertain?: boolean;
  assignedNurseId?: string;
  assignedNurseName?: string;
  fallReason?: string;
  eventTime: string;
  status: SafetyAlertStatus;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  outcome?: string;
}

export interface AiCameraConfig {
  cameraId: string;
  name: string;
  wardId: string;
  wardName: string;
  sourceType: 'webcam' | 'usb' | 'rtsp' | 'video';
  sourceValue: string;
  flipHorizontal: boolean;
  loopVideo: boolean;
  demoSignLabel?: string;
  autoStart?: boolean;
  enabled: boolean;
}

export interface BedMonitoringZone {
  zoneId: string;
  cameraId: string;
  bedNumber: string;
  wardId: string;
  wardName: string;
  region: [number, number, number, number];
  bedSurfaceRegion?: [number, number, number, number];
}

export interface AiDetectionSettings {
  person_conf_threshold: number;
  sudden_drop_velocity_norm: number;
  sudden_drop_displacement_norm: number;
  height_collapse_ratio: number;
  fall_confirm_frames: number;
  fall_confirm_min_seconds: number;
  lying_torso_min_deg: number;
  ocr_min_confidence: number;
  ocr_consensus_frames: number;
  alert_cooldown_seconds: number;
  suppress_bed_lying_false_positives: boolean;
  use_bytetrack: boolean;
}

export type ChargeCategory = 'Ward & Bed' | 'Treatment' | 'Medicine' | 'Other';

export interface BillingCharge {
  id: string;
  category: ChargeCategory;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  sourcePrescriptionId?: string;
  confirmedDispensed?: boolean;
  addedBy: string;
  addedAt: string;
}

export interface PaymentRecord {
  id: string;
  amount: number;
  method: 'Card' | 'Cash' | 'UPI / Bank Transfer' | 'Insurance';
  reference: string;
  receivedBy: string;
  paidAt: string;
  notes?: string;
}

export interface BillingAccount {
  id: string; // e.g., INV-2026-001
  patientId: string;
  patientName: string;
  admissionId: string;
  wardName: string;
  bedNumber: string;
  charges: BillingCharge[];
  payments: PaymentRecord[];
  paymentStatus: 'Pending' | 'Partial' | 'Paid';
  generatedAt: string;
  updatedAt: string;
}

export interface ShiftHandover {
  id: string;
  wardId: string;
  wardName: string;
  fromShift: 'Morning' | 'Afternoon' | 'Night';
  toShift: 'Morning' | 'Afternoon' | 'Night';
  preparedBy: string;
  receivingNurse: string;
  patientCount: number;
  criticalNotes: string;
  pendingTasksSummary: string;
  safetyAlertsSummary: string;
  createdAt: string;
}

export type NotificationCategory =
  | 'Admission'
  | 'Medication'
  | 'Nursing Task'
  | 'Safety Alert'
  | 'Assistance'
  | 'Discharge'
  | 'Billing';

export interface AppNotification {
  id: string;
  targetRoles: RoleId[];
  targetUserId?: string;
  targetPatientId?: string;
  category: NotificationCategory;
  title: string;
  message: string;
  linkPath?: string;
  readByRoles: RoleId[];
  createdAt: string;
}

export interface HospitalSettings {
  hospitalName: string;
  hospitalCode: string;
  address: string;
  phone: string;
  email: string;
  allowInsuranceDischargeBypass: boolean;
  defaultMonitoringMinutes: number;
  alertEscalationMinutes: number;
  notifyOnAdmission: boolean;
  notifyOnSafetyAlert: boolean;
  notifyOnOverdueTask: boolean;
  notifyOnDischarge: boolean;
}
