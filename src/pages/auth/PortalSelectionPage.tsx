import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  FlaskConical,
  Pill,
  ClipboardPlus,
  HeartHandshake,
  Hospital,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  UserCog,
} from 'lucide-react';
import { ROLE_LIST, ROLES } from '../../config/roles';
import { useNexCare } from '../../context/NexCareContext';
import { getFirebaseIntegrationStatus } from '../../services/firebaseAdapter';
import { RoleId } from '../../types/nexcare';
import { Badge, Button } from '../../components/ui/NexCareUI';

const ROLE_ICONS: Record<RoleId, React.ReactNode> = {
  lab: <FlaskConical className="h-5 w-5" />,
  pharmacy: <Pill className="h-5 w-5" />,
  patient: <UserCheck className="h-5 w-5" />,
  doctor: <Stethoscope className="h-5 w-5" />,
  nurse: <HeartHandshake className="h-5 w-5" />,
  receptionist: <ClipboardPlus className="h-5 w-5" />,
  'head-nurse': <UserCog className="h-5 w-5" />,
  admin: <ShieldCheck className="h-5 w-5" />,
};

export const PortalSelectionPage: React.FC = () => {
  const { session, logout } = useNexCare();
  const firebaseStatus = getFirebaseIntegrationStatus();

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        {/* Top Header */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
              <Hospital className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                NEXCARE Smart Inpatient Management
              </h1>
              <p className="text-sm text-slate-500">
                Select your role portal to sign in and access your clinical or administrative workspace.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Badge tone={firebaseStatus.configured ? 'green' : 'amber'}>
              {firebaseStatus.configured ? 'Local Demo Auth' : 'Demo Mode Active'}
            </Badge>
            {session && (
              <div className="flex items-center gap-2">
                <Link to={ROLES[session.role].dashboardPath}>
                  <Button size="sm" variant="primary">
                    Resume {ROLES[session.role].label} Portal
                  </Button>
                </Link>
                <Button size="sm" variant="outline" onClick={logout}>
                  Sign Out
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Six Portal Cards */}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {ROLE_LIST.map((role) => (
            <Link
              key={role.id}
              to={role.loginPath}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:border-teal-500 hover:shadow-md"
            >
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-teal-100 bg-teal-50 text-teal-700 transition-colors group-hover:bg-teal-600 group-hover:text-white">
                    {ROLE_ICONS[role.id]}
                  </div>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                    {role.loginPath}
                  </span>
                </div>
                <h2 className="text-base font-semibold text-slate-900">{role.label} Portal</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{role.description}</p>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-sm font-medium text-teal-700 group-hover:text-teal-800">
                <span>Sign in as {role.label}</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          ))}
        </div>

        <p className="mt-8 text-center text-xs text-slate-400">
          Role-protected access is enforced across all clinical, nursing, billing, and patient routes.
        </p>
      </div>
    </div>
  );
};
