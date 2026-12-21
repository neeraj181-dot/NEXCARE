import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, DataTable, PageHeader } from '../../components/ui/NexCareUI';
import { useNexCare } from '../../context/NexCareContext';
import { formatDateTime } from '../../utils/formatters';

export function LabFallDetectionPage() {
  const { db } = useNexCare();
  const [running, setRunning] = useState(false);
  const [testStatus, setTestStatus] = useState('');

  async function testDetector(patientId: string, cameraId: string) {
    setRunning(true);
    setTestStatus('Running the Python detector on the bundled test video…');
    try {
      const response = await fetch('/api/ai/fall-sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patientId, cameraId }),
      });
      const result = await response.json();
      if (!response.ok) {
        setTestStatus(result.error || 'The detector test failed.');
      } else {
        setTestStatus(`Test finished. The Python detector reported ${result.count} possible fall(s) in the sample video.`);
      }
    } catch {
      setTestStatus('Could not reach the local detector service.');
    } finally {
      setRunning(false);
    }
  }
  const sessions = db.monitoringSessions.filter((session) =>
    session.reason.split(' · ').includes('After blood collection'),
  );
  const alertsBySession = new Set(db.safetyAlerts.filter((alert) =>
    alert.status === 'Unacknowledged',
  ).map((alert) => alert.sessionId));

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Fall Detection"
        subtitle="Review fall observation sessions started after blood collection."
        actions={<Link to="/lab/dashboard" className="text-sm font-semibold text-teal-700 underline">Record Blood Collection</Link>}
      />
      {testStatus && <p role="status" className="text-sm text-slate-700">{testStatus}</p>}
      <Card title="Fall Observation Sessions" noPadding>
        <DataTable
          data={sessions}
          rowKey={(session) => session.id}
          emptyTitle="No blood collection sessions"
          emptyDescription="Record a blood collection for an inpatient with an assigned bed camera to start a session."
          columns={[
            { key: 'patient', header: 'Inpatient', render: (session) => session.patientName },
            { key: 'bed', header: 'Bed and camera', render: (session) => (
              <div>
                <div>{session.wardName} · {session.bedNumber}</div>
                <div className="text-xs text-slate-500">{session.cameraId}</div>
              </div>
            ) },
            { key: 'window', header: 'Observation window', render: (session) => (
              <div>
                <div>Started {formatDateTime(session.startedAt)}</div>
                <div className="text-xs text-slate-500">
                  {session.endedAt ? 'Ended ' : 'Scheduled end '}
                  {formatDateTime(session.endedAt ?? new Date(
                    Date.parse(session.startedAt) + session.durationMinutes * 60_000,
                  ).toISOString())}
                </div>
              </div>
            ) },
            { key: 'status', header: 'Status', render: (session) => (
              <div className="space-y-1">
                <Badge tone={session.status === 'Active' ? 'teal' : 'slate'}>
                  {session.status === 'Active' ? 'Observation armed' : 'Completed'}
                </Badge>
                {alertsBySession.has(session.id) && <div><Badge tone="red">Unacknowledged alert</Badge></div>}
              </div>
            ) },
            { key: 'test', header: 'Detector test', render: (session) => session.status === 'Active' && (
              <Button size="sm" variant="outline" disabled={running}
                onClick={() => void testDetector(session.patientId, session.cameraId)}>
                Run Test Video
              </Button>
            ) },
          ]}
        />
      </Card>
    </div>
  );
}