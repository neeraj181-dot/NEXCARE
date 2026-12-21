import React, { useState } from 'react';
import { RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { ROLE_LIST } from '../../config/roles';
import { useNexCare } from '../../context/NexCareContext';
import { getFirebaseIntegrationStatus } from '../../services/firebaseAdapter';
import { Badge, Button, Card, ConfirmDialog, FormField, inputCls, PageHeader } from '../../components/ui/NexCareUI';

export const SettingsPage: React.FC = () => {
  const { db, session, updateSettings, resetDemoDatabase } = useNexCare();
  const [form, setForm] = useState(db.settings);
  const [confirmReset, setConfirmReset] = useState(false);
  const firebaseStatus = getFirebaseIntegrationStatus();

  const isAdmin = session?.role === 'admin';

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(form);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital & System Settings"
        subtitle="Configure hospital profile, monitoring thresholds, notification preferences, and role access overview."
        actions={
          isAdmin && (
            <Button variant="outline" onClick={() => setConfirmReset(true)}>
              <RotateCcw className="h-4 w-4" />
              Reset Demo Data
            </Button>
          )
        }
      />

      <form onSubmit={handleSave} className="space-y-6">
        <Card title="Hospital Information">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Hospital Name">
              <input
                type="text"
                disabled={!isAdmin}
                value={form.hospitalName}
                onChange={(e) => setForm({ ...form, hospitalName: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Facility Code">
              <input
                type="text"
                disabled={!isAdmin}
                value={form.hospitalCode}
                onChange={(e) => setForm({ ...form, hospitalCode: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Contact Phone">
              <input
                type="text"
                disabled={!isAdmin}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Official Email">
              <input
                type="email"
                disabled={!isAdmin}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="Hospital Address">
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className={inputCls}
                />
              </FormField>
            </div>
          </div>
        </Card>

        <Card title="Notification & Safety Monitoring Preferences">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Default Safety Monitoring Duration (Minutes)">
              <input
                type="number"
                min={30}
                value={form.defaultMonitoringMinutes}
                onChange={(e) => setForm({ ...form, defaultMonitoringMinutes: Number(e.target.value) })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Alert Escalation Window (Minutes)">
              <input
                type="number"
                min={1}
                value={form.alertEscalationMinutes}
                onChange={(e) => setForm({ ...form, alertEscalationMinutes: Number(e.target.value) })}
                className={inputCls}
              />
            </FormField>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              { key: 'notifyOnAdmission', label: 'Notify clinical team on new patient admission' },
              { key: 'notifyOnSafetyAlert', label: 'Immediate notification on AI bed safety events' },
              { key: 'notifyOnOverdueTask', label: 'Escalate overdue nursing tasks to Head Nurse' },
              { key: 'notifyOnDischarge', label: 'Notify housekeeping & reception on discharge' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700"
              >
                <input
                  type="checkbox"
                  checked={Boolean(form[item.key as keyof typeof form])}
                  onChange={(e) => setForm({ ...form, [item.key]: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
          <div className="mt-4 flex justify-end">
            <Button type="submit">
              <Save className="h-4 w-4" />
              Save Preferences
            </Button>
          </div>
        </Card>
      </form>

      <Card title="Roles & Permissions Matrix">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ROLE_LIST.map((r) => (
            <div key={r.id} className="rounded-lg border border-slate-200 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">{r.label}</span>
                <Badge tone="teal">{r.basePath}</Badge>
              </div>
              <p className="mt-1.5 text-slate-600">{r.description}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Backend & Firebase Integration Status">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-5 w-5 text-teal-600" />
            <div>
              <p className="font-medium text-slate-900">
                {firebaseStatus.configured
                  ? `Firebase configuration detected for ${firebaseStatus.projectId}`
                  : 'Running with Local Session Persistence (Demo Mode)'}
              </p>
              <p className="text-xs text-slate-500">
                {firebaseStatus.configured
                  ? 'This build uses local session and record storage.'
                  : `Firebase Auth and Firestore are pending. Missing configuration: ${firebaseStatus.missingKeys.join(', ')} in .env.`}
              </p>
            </div>
          </div>
          <Badge tone={firebaseStatus.configured ? 'green' : 'amber'}>
            {firebaseStatus.configured ? 'Local Demo' : 'Demo Service Layer'}
          </Badge>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={resetDemoDatabase}
        title="Reset Demonstration Database?"
        message="This restores all patients, admissions, beds, prescriptions, bills, and alerts back to the initial NEXCARE demonstration dataset."
        confirmLabel="Reset Demo Data"
        confirmVariant="danger"
      />
    </div>
  );
};
