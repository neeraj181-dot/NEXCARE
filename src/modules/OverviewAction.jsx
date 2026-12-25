import React from 'react';
import {
  BedDouble, BellRing, Building2, CalendarClock, ClipboardList, Contact,
  FilePlus2, FlaskConical, HeartPulse, History, Package, Pill, TestTube2,
  UserPlus, Users,
} from 'lucide-react';
import './overview-actions.css';

const pageIcon = {
  admissions: ClipboardList,
  'assigned-beds': BedDouble,
  'patient-registration': UserPlus,
  'assigned-patients': Users,
  'clinical-records': HeartPulse,
  'nursing-records': ClipboardList,
  prescriptions: Pill,
  'lab-results': FlaskConical,
  'safety-alerts': BellRing,
  'bed-allocation': BedDouble,
  'ward-staffing': Users,
  results: FlaskConical,
  'enter-result': TestTube2,
  'prescription-queue': ClipboardList,
  inventory: Package,
  'my-admission': ClipboardList,
  'my-observations': HeartPulse,
  'my-prescriptions': Pill,
  'medicine-reminders': CalendarClock,
  'staff-accounts': Contact,
  'ward-configuration': Building2,
};

export function OverviewLink({ role, page, primary = false, icon, children }) {
  const Icon = icon === 'history' ? History : pageIcon[page] || FilePlus2;
  return <a className={primary ? 'overview-action overview-action--primary' : 'overview-action'}
    href={'#/' + role + '/' + page}>
    <Icon aria-hidden="true" focusable="false" size={16} />
    <span>{children}</span>
  </a>;
}
