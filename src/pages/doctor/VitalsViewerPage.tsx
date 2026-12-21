import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Plus } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { formatDateTime, formatTime } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  DataTable,
  FormField,
  inputCls,
  PageHeader,
} from '../../components/ui/NexCareUI';

export const VitalsViewerPage: React.FC<{ allowEntry?: boolean }> = ({ allowEntry = true }) => {
  const { db, recordVitalObservation } = useNexCare();
  const activeAdmissions = useMemo(
    () => db.admissions.filter((a) => a.status !== 'Discharged'),
    [db.admissions],
  );

  const [admissionId, setAdmissionId] = useState(activeAdmissions[0]?.id || '');
  const selectedAdmission = activeAdmissions.find((a) => a.id === admissionId);

  const [systolicBP, setSystolicBP] = useState(120);
  const [diastolicBP, setDiastolicBP] = useState(78);
  const [heartRate, setHeartRate] = useState(80);
  const [temperature, setTemperature] = useState(37.0);
  const [spO2, setSpO2] = useState(97);
  const [respiratoryRate, setRespiratoryRate] = useState(18);
  const [notes, setNotes] = useState('');

  const patientVitals = useMemo(
    () =>
      db.vitals
        .filter((v) => !selectedAdmission || v.patientId === selectedAdmission.patientId)
        .slice()
        .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime()),
    [db.vitals, selectedAdmission],
  );

  const chartData = useMemo(
    () =>
      patientVitals
        .slice()
        .reverse()
        .map((v) => ({
          time: formatTime(v.recordedAt),
          HR: v.heartRate,
          SpO2: v.spO2,
          Systolic: v.systolicBP,
        })),
    [patientVitals],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAdmission) return;
    recordVitalObservation({
      patientId: selectedAdmission.patientId,
      admissionId: selectedAdmission.id,
      systolicBP,
      diastolicBP,
      heartRate,
      temperature,
      spO2,
      respiratoryRate,
      notes,
    });
    setNotes('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vital Signs & Observations"
        subtitle="Track blood pressure, heart rate, temperature, oxygen saturation (SpO2), and respiratory trends."
        actions={
          <select
            value={admissionId}
            onChange={(e) => setAdmissionId(e.target.value)}
            className={`${inputCls} w-72`}
          >
            {activeAdmissions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.patientName} ({a.bedNumber}) — {a.id}
              </option>
            ))}
          </select>
        }
      />

      {allowEntry && selectedAdmission && (
        <Card title={`Record Vital Signs — ${selectedAdmission.patientName} (${selectedAdmission.bedNumber})`}>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <FormField label="Systolic BP (mmHg)" required>
                <input
                  type="number"
                  required
                  value={systolicBP}
                  onChange={(e) => setSystolicBP(Number(e.target.value))}
                  className={inputCls}
                />
              </FormField>
              <FormField label="Diastolic BP (mmHg)" required>
                <input
                  type="number"
                  required
                  value={diastolicBP}
                  onChange={(e) => setDiastolicBP(Number(e.target.value))}
                  className={inputCls}
                />
              </FormField>
              <FormField label="Heart Rate (bpm)" required>
                <input
                  type="number"
                  required
                  value={heartRate}
                  onChange={(e) => setHeartRate(Number(e.target.value))}
                  className={inputCls}
                />
              </FormField>
              <FormField label="Temperature (°C)" required>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={temperature}
                  onChange={(e) => setTemperature(Number(e.target.value))}
                  className={inputCls}
                />
              </FormField>
              <FormField label="SpO2 (%)" required>
                <input
                  type="number"
                  min={50}
                  max={100}
                  required
                  value={spO2}
                  onChange={(e) => setSpO2(Number(e.target.value))}
                  className={inputCls}
                />
              </FormField>
              <FormField label="Resp. Rate (/min)" required>
                <input
                  type="number"
                  required
                  value={respiratoryRate}
                  onChange={(e) => setRespiratoryRate(Number(e.target.value))}
                  className={inputCls}
                />
              </FormField>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[240px] flex-1">
                <FormField label="Observation Notes">
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Patient comfort, oxygen flow, posture..."
                    className={inputCls}
                  />
                </FormField>
              </div>
              <Button type="submit">
                <Plus className="h-4 w-4" />
                Save Vitals Observation
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card title="Vitals Trend Chart">
        {chartData.length === 0 ? (
          <p className="text-xs text-slate-500">No observations recorded yet for this patient.</p>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="time" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="Systolic" stroke="#0F172A" strokeWidth={2} />
                <Line type="monotone" dataKey="HR" stroke="#0D9488" strokeWidth={2} />
                <Line type="monotone" dataKey="SpO2" stroke="#0284C7" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <Card title="Observation History" noPadding>
        <DataTable
          data={patientVitals}
          rowKey={(v) => v.id}
          columns={[
            {
              key: 'time',
              header: 'Date & Time',
              render: (v) => <span className="text-xs">{formatDateTime(v.recordedAt)}</span>,
            },
            {
              key: 'bp',
              header: 'BP',
              render: (v) => (
                <span className="font-medium">
                  {v.systolicBP}/{v.diastolicBP} mmHg
                </span>
              ),
            },
            {
              key: 'hr',
              header: 'Heart Rate',
              render: (v) => `${v.heartRate} bpm`,
            },
            {
              key: 'temp',
              header: 'Temp',
              render: (v) => (
                <Badge tone={v.temperature >= 38.0 ? 'amber' : 'slate'}>{v.temperature}°C</Badge>
              ),
            },
            {
              key: 'spo2',
              header: 'SpO2',
              render: (v) => (
                <Badge tone={v.spO2 < 92 ? 'red' : 'green'}>
                  <Activity className="h-3 w-3" />
                  {v.spO2}%
                </Badge>
              ),
            },
            { key: 'rr', header: 'Resp. Rate', render: (v) => `${v.respiratoryRate}/min` },
            {
              key: 'notes',
              header: 'Notes & Staff',
              render: (v) => (
                <div className="text-xs">
                  <p className="text-slate-700">{v.notes || '—'}</p>
                  <p className="text-[11px] text-slate-400">{v.recordedBy}</p>
                </div>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
};
