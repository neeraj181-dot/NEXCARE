import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { PortalLayout } from './components/layout/PortalLayout';
import { ToastContainer } from './components/ui/NexCareUI';
import { NexCareProvider } from './context/NexCareContext';

import { PortalSelectionPage } from './pages/auth/PortalSelectionPage';
import { RoleLoginPage } from './pages/auth/RoleLoginPage';

import { ReceptionDashboard } from './pages/reception/ReceptionDashboard';
import { PatientRegistrationPage } from './pages/shared/PatientRegistrationPage';
import { PatientDirectoryPage } from './pages/shared/PatientDirectoryPage';
import { AdmissionsPage } from './pages/shared/AdmissionsPage';
import { BedWardBoardPage } from './pages/shared/BedWardBoardPage';
import { DischargePage } from './pages/shared/DischargePage';
import { BillingPage } from './pages/shared/BillingPage';
import { NotificationsPage } from './pages/shared/NotificationsPage';
import { ProfilePage } from './pages/shared/ProfilePage';
import { SafetyMonitoringPage } from './pages/shared/SafetyMonitoringPage';
import { SafetyAlertsPage } from './pages/shared/SafetyAlertsPage';
import { ReportsPage } from './pages/shared/ReportsPage';
import { SettingsPage } from './pages/shared/SettingsPage';

import { DoctorDashboard } from './pages/doctor/DoctorDashboard';
import { DoctorPatientsPage } from './pages/doctor/DoctorPatientsPage';
import { MedicalRecordsPage } from './pages/doctor/MedicalRecordsPage';
import { PrescriptionsPage } from './pages/doctor/PrescriptionsPage';
import { VitalsViewerPage } from './pages/doctor/VitalsViewerPage';
import { DoctorDischargeApprovalsPage } from './pages/doctor/DoctorDischargeApprovalsPage';

import { NurseDashboard } from './pages/nurse/NurseDashboard';
import { NursePatientsPage } from './pages/nurse/NursePatientsPage';
import { NursingTasksPage } from './pages/nurse/NursingTasksPage';
import { MedicationAdminPage } from './pages/nurse/MedicationAdminPage';

import { HeadNurseDashboard } from './pages/headnurse/HeadNurseDashboard';
import { WardOverviewPage } from './pages/headnurse/WardOverviewPage';
import { NurseManagementPage } from './pages/headnurse/NurseManagementPage';
import { NurseAssignmentsPage } from './pages/headnurse/NurseAssignmentsPage';
import { TaskSupervisionPage } from './pages/headnurse/TaskSupervisionPage';
import { ShiftHandoverPage } from './pages/headnurse/ShiftHandoverPage';

import {
  PatientAdmissionPage,
  PatientAssistancePage,
  PatientBillsPage,
  PatientDashboard,
  PatientMedicalInfoPage,
  PatientPrescriptionsPage,
  PatientProfilePage,
} from './pages/patient/PatientPortalPages';

import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AiCameraConfigPage } from './pages/admin/AiCameraConfigPage';
import { UserManagementPage } from './pages/admin/UserManagementPage';

import { LabFallDetectionPage } from './pages/shared/LabFallDetectionPage';
import { LabResultsPage, PharmacyPage } from './pages/shared/OperationsPages';

export function App() {
  return (
    <NexCareProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="/login" element={<PortalSelectionPage />} />

          {/* Role Login Pages */}
          <Route path="/patient/login" element={<RoleLoginPage role="patient" />} />
          <Route path="/doctor/login" element={<RoleLoginPage role="doctor" />} />
          <Route path="/nurse/login" element={<RoleLoginPage role="nurse" />} />
          <Route path="/reception/login" element={<RoleLoginPage role="receptionist" />} />
          <Route path="/head-nurse/login" element={<RoleLoginPage role="head-nurse" />} />
          <Route path="/admin/login" element={<RoleLoginPage role="admin" />} />

          {/* Receptionist Portal */}
          <Route
            path="/reception"
            element={
              <ProtectedRoute allowedRole="receptionist">
                <PortalLayout portalRole="receptionist" />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/reception/dashboard" replace />} />
            <Route path="dashboard" element={<ReceptionDashboard />} />
            <Route path="register" element={<PatientRegistrationPage />} />
            <Route path="search" element={<PatientDirectoryPage mode="search" />} />
            <Route path="patients" element={<PatientDirectoryPage mode="manage" />} />
            <Route path="admissions" element={<AdmissionsPage />} />
            <Route path="beds" element={<BedWardBoardPage />} />
            <Route path="discharge" element={<DischargePage />} />
            <Route path="billing" element={<BillingPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>

          {/* Doctor Portal */}
          <Route
            path="/doctor"
            element={
              <ProtectedRoute allowedRole="doctor">
                <PortalLayout portalRole="doctor" />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/doctor/dashboard" replace />} />
            <Route path="dashboard" element={<DoctorDashboard />} />
            <Route path="patients" element={<DoctorPatientsPage />} />
            <Route path="medical-records" element={<MedicalRecordsPage />} />
            <Route path="diagnosis-treatment" element={<MedicalRecordsPage focusDiagnosis />} />
            <Route path="lab-results" element={<LabResultsPage />} />
            <Route path="prescriptions" element={<PrescriptionsPage />} />
            <Route path="vitals" element={<VitalsViewerPage allowEntry />} />
            <Route path="discharge-approvals" element={<DoctorDischargeApprovalsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>

          {/* Nurse Portal */}
          <Route
            path="/nurse"
            element={
              <ProtectedRoute allowedRole="nurse">
                <PortalLayout portalRole="nurse" />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/nurse/dashboard" replace />} />
            <Route path="dashboard" element={<NurseDashboard />} />
            <Route path="patients" element={<NursePatientsPage />} />
            <Route path="tasks" element={<NursingTasksPage />} />
            <Route path="vitals" element={<VitalsViewerPage allowEntry />} />
            <Route path="medications" element={<MedicationAdminPage />} />
            <Route path="safety-monitoring" element={<SafetyMonitoringPage />} />
            <Route path="ai-cameras" element={<AiCameraConfigPage />} />
            <Route path="alerts" element={<SafetyAlertsPage />} />
            <Route path="alerts" element={<SafetyAlertsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>

          {/* Head Nurse Portal */}
          <Route
            path="/head-nurse"
            element={
              <ProtectedRoute allowedRole="head-nurse">
                <PortalLayout portalRole="head-nurse" />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/head-nurse/dashboard" replace />} />
            <Route path="dashboard" element={<HeadNurseDashboard />} />
            <Route path="wards" element={<WardOverviewPage />} />
            <Route path="nurses" element={<NurseManagementPage />} />
            <Route path="assignments" element={<NurseAssignmentsPage />} />
            <Route path="allocation" element={<BedWardBoardPage />} />
            <Route path="tasks" element={<TaskSupervisionPage />} />
            <Route path="safety-monitoring" element={<SafetyMonitoringPage />} />
            <Route path="ai-cameras" element={<AiCameraConfigPage />} />
            <Route path="alerts" element={<SafetyAlertsPage />} />
            <Route path="alerts" element={<SafetyAlertsPage />} />
            <Route path="handover" element={<ShiftHandoverPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>

          {/* Patient Portal */}
          <Route
            path="/patient"
            element={
              <ProtectedRoute allowedRole="patient">
                <PortalLayout portalRole="patient" />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/patient/dashboard" replace />} />
            <Route path="dashboard" element={<PatientDashboard />} />
            <Route path="profile" element={<PatientProfilePage />} />
            <Route path="admission" element={<PatientAdmissionPage />} />
            <Route path="medical-info" element={<PatientMedicalInfoPage />} />
            <Route path="lab-results" element={<LabResultsPage />} />
            <Route path="prescriptions" element={<PatientPrescriptionsPage />} />
            <Route path="bills" element={<PatientBillsPage />} />
            <Route path="assistance" element={<PatientAssistancePage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          {/* Administrator Portal */}
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRole="admin">
                <PortalLayout portalRole="admin" />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/admin/dashboard" replace />} />
            <Route path="dashboard" element={<AdminDashboard />} />
            <Route path="users" element={<UserManagementPage />} />
            <Route path="wards-beds" element={<BedWardBoardPage />} />
            <Route path="admissions" element={<AdmissionsPage />} />
            <Route path="billing" element={<BillingPage />} />
            <Route path="safety-monitoring" element={<SafetyMonitoringPage />} />
            <Route path="ai-cameras" element={<AiCameraConfigPage />} />
            <Route path="alerts" element={<SafetyAlertsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>

          {(['lab', 'pharmacy'] as const).map((role) => (
            <Route key={role} path={role}>
              <Route path="login" element={<RoleLoginPage role={role} />} />
              <Route element={<ProtectedRoute allowedRole={role}><PortalLayout portalRole={role} /></ProtectedRoute>}>
                <Route index element={<Navigate to="dashboard" replace />} />
                <Route path="dashboard" element={role === 'lab' ? <LabResultsPage /> : <PharmacyPage />} />
                {role === 'lab' && <Route path="fall-detection" element={<LabFallDetectionPage />} />}
              </Route>
            </Route>
          ))}

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
        <ToastContainer />
      </BrowserRouter>
    </NexCareProvider>
  );
}

export default App;
