import { FallAlarmBanner } from './FallAlarmBanner';
import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  BedDouble,
  Bell,
  Building2,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  ClipboardPlus,
  FileCheck,
  FileText,
  HeartPulse,
  Hospital,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Pill,
  Receipt,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Syringe,
  UserCircle,
  UserCog,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { NavItemConfig, ROLE_NAV_ITEMS, ROLES } from '../../config/roles';
import { useNexCare } from '../../context/NexCareContext';
import { getFirebaseIntegrationStatus } from '../../services/firebaseAdapter';
import { RoleId } from '../../types/nexcare';
import { Badge } from '../ui/NexCareUI';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  UserPlus,
  Search,
  Users,
  ClipboardPlus,
  BedDouble,
  FileCheck,
  Receipt,
  Bell,
  UserCircle,
  FileText,
  Stethoscope,
  Pill,
  Activity,
  ClipboardCheck,
  CheckSquare,
  Syringe,
  Video,
  ShieldAlert,
  Building2,
  UserCog,
  Sparkles,
  ClipboardList,
  ArrowLeftRight,
  BarChart3,
  HeartPulse,
  LifeBuoy,
  Settings,
};

export const PortalLayout: React.FC<{ portalRole: RoleId }> = ({ portalRole }) => {
  const { db, session, logout, getInvoiceTotals } = useNexCare();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const roleDef = ROLES[portalRole];
  const navItems = ROLE_NAV_ITEMS[portalRole];
  const firebaseStatus = getFirebaseIntegrationStatus();

  const unreadNotifCount = db.notifications.filter(
    (n) =>
      n.targetRoles.includes(portalRole) &&
      (!n.targetPatientId || n.targetPatientId === session?.linkedPatientId) &&
      (!n.targetUserId || n.targetUserId === session?.userId) &&
      !n.readByRoles.includes(portalRole),
  ).length;

  const badgeCounts: Record<NonNullable<NavItemConfig['badgeKey']>, number> = {
    alerts: db.safetyAlerts.filter(
      (a) =>
        a.status === 'Unacknowledged' &&
        (portalRole !== 'nurse' ||
          a.assignedNurseId === session?.userId ||
          (!a.assignedNurseId && !a.admissionId) ||
          db.admissions.some(
            (admission) => admission.id === a.admissionId && admission.assignedNurseId === session?.userId,
          )),
    ).length,
    notifications: unreadNotifCount,
    tasks: db.nursingTasks.filter(
      (t) =>
        t.status !== 'Completed' &&
        (portalRole === 'head-nurse' || t.assignedNurseId === session?.userId),
    ).length,
    discharges: db.admissions.filter((a) =>
      portalRole === 'doctor'
        ? a.status !== 'Discharged' && a.doctorClearance === 'Pending'
        : a.status === 'Pending Discharge',
    ).length,
    billing: db.billingAccounts.filter((b) => getInvoiceTotals(b).balance > 0).length,
    unassigned: db.admissions.filter((a) => a.status !== 'Discharged' && !a.assignedNurseId).length,
  };

  const handleLogout = () => {
    logout();
    navigate(roleDef.loginPath);
  };

  const renderNavContent = (onItemClick?: () => void) => (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 border-b border-slate-200 px-5 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-600 text-white shadow-sm">
          <Hospital className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold tracking-tight text-slate-900">NEXCARE</p>
          <p className="truncate text-[11px] font-medium text-teal-700">{roleDef.label} Portal</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems.map((item) => {
          const Icon = ICON_MAP[item.iconName] || LayoutDashboard;
          const count = item.badgeKey ? badgeCounts[item.badgeKey] : 0;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              onClick={onItemClick}
              className={({ isActive }) =>
                `flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-teal-50 text-teal-800 border border-teal-200/80'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
                }`
              }
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {count > 0 && (
                <span className="rounded-full bg-teal-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {count}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-3">
        <div className="mb-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <p className="truncate text-xs font-semibold text-slate-900">{session?.name}</p>
          <p className="truncate text-[11px] text-slate-500">{session?.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 h-screen">{renderNavContent()}</div>
      </aside>

      {/* Mobile/Tablet Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
            {renderNavContent(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="hidden sm:block">
              <p className="text-xs font-medium text-slate-500">
                {db.settings.hospitalName} • <span className="text-slate-700">{roleDef.label} Workspace</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Badge tone={firebaseStatus.configured ? 'green' : 'amber'}>
              {firebaseStatus.configured ? 'Firebase Configuration Detected · Local Demo' : 'Demo Mode (Local Session)'}
            </Badge>
            <button
              type="button"
              onClick={() => navigate(`${roleDef.basePath}/notifications`)}
              className="relative rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
              title="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                  {unreadNotifCount}
                </span>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto max-w-7xl">
            {(portalRole === 'lab' || portalRole === 'nurse' || portalRole === 'head-nurse' || portalRole === 'admin') && (
              <FallAlarmBanner key={session?.userId} role={portalRole} />
            )}
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
