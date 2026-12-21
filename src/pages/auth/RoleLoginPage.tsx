import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Hospital, Lock, Mail, ShieldCheck } from 'lucide-react';
import { ROLES } from '../../config/roles';
import { useNexCare } from '../../context/NexCareContext';
import { getFirebaseIntegrationStatus } from '../../services/firebaseAdapter';
import { RoleId } from '../../types/nexcare';
import { Badge, Button, Card, ErrorBanner, FormField, inputCls } from '../../components/ui/NexCareUI';

export const RoleLoginPage: React.FC<{ role: RoleId }> = ({ role }) => {
  const { db, session, loginForRole, logout } = useNexCare();
  const navigate = useNavigate();
  const roleDef = ROLES[role];
  const firebaseStatus = getFirebaseIntegrationStatus();

  const availableAccounts =
    role === 'patient'
      ? db.patients.map((p) => ({ id: p.id, label: `${p.fullName} (${p.id})`, email: p.email }))
      : db.staff
          .filter((s) => s.role === role && s.status === 'Active')
          .map((s) => ({
            id: s.id,
            label: `${s.name} — ${s.department}`,
            email: s.email,
          }));

  const [selectedAccountId, setSelectedAccountId] = useState(availableAccounts[0]?.id || '');
  const [email, setEmail] = useState(availableAccounts[0]?.email || roleDef.defaultDemoEmail);
  const [password, setPassword] = useState('local-demo-only');
  const [error, setError] = useState('');

  const handleAccountSelect = (accountId: string) => {
    setSelectedAccountId(accountId);
    const match = availableAccounts.find((a) => a.id === accountId);
    if (match) setEmail(match.email);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (session && session.role !== role) {
      logout();
    }
    const result = loginForRole({
      role,
      email,
      password,
      staffId: role !== 'patient' ? selectedAccountId : undefined,
      patientId: role === 'patient' ? selectedAccountId : undefined,
    });
    if (!result.ok) {
      setError(result.error || 'Authentication failed.');
      return;
    }
    navigate(roleDef.dashboardPath, { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-10 sm:px-6">
      <div className="mx-auto w-full max-w-md">
        <Link
          to="/login"
          className="mb-5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-teal-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Portal Selection
        </Link>

        <Card>
          <div className="mb-5 flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-600 text-white">
                <Hospital className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-slate-900">{roleDef.label} Sign In</h1>
                <p className="text-xs text-slate-500">NEXCARE Inpatient Portal</p>
              </div>
            </div>
            <Badge tone={firebaseStatus.configured ? 'green' : 'amber'}>
              {firebaseStatus.configured ? 'Local Demo Auth' : 'Demo Auth'}
            </Badge>
          </div>

          {session && session.role === role && (
            <div className="mb-4 rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs text-teal-800">
              <p className="font-medium">Already signed in as {session.name}.</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={() => navigate(roleDef.dashboardPath)}>
                  Go to Dashboard
                </Button>
                <Button size="sm" variant="outline" onClick={logout}>
                  Switch Account
                </Button>
              </div>
            </div>
          )}

          {session && session.role !== role && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              Active session detected for <span className="font-semibold">{ROLES[session.role].label}</span> ({session.name}). Signing in here will replace that session with {roleDef.label} permissions only.
            </div>
          )}

          {error && (
            <div className="mb-4">
              <ErrorBanner message={error} onDismiss={() => setError('')} />
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {availableAccounts.length > 0 && (
              <FormField
                label={`Demo ${roleDef.label} Account`}
                hint="Select an account to populate credentials for demonstration."
              >
                <select
                  value={selectedAccountId}
                  onChange={(e) => handleAccountSelect(e.target.value)}
                  className={inputCls}
                >
                  {availableAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.label}
                    </option>
                  ))}
                </select>
              </FormField>
            )}

            <FormField label="Email Address" required>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={roleDef.defaultDemoEmail}
                  className={`${inputCls} pl-9`}
                />
              </div>
            </FormField>

            <FormField label="Password" required>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className={`${inputCls} pl-9`}
                />
              </div>
            </FormField>

            <Button type="submit" className="w-full" size="lg">
              <ShieldCheck className="h-4 w-4" />
              Sign In to {roleDef.label} Portal
            </Button>
          </form>

          <p className="mt-4 text-center text-[11px] text-slate-400">
            Access is strictly scoped to {roleDef.label} permissions.
          </p>
        </Card>
      </div>
    </div>
  );
};
