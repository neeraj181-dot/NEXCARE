import React, { useState } from 'react';
import { CheckCircle2, LifeBuoy, Play } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { NursingTask } from '../../types/nexcare';
import { formatDateTime } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  DataTable,
  FormField,
  inputCls,
  Modal,
  PageHeader,
} from '../../components/ui/NexCareUI';

export const NursingTasksPage: React.FC = () => {
  const { db, session, updateNursingTaskStatus, updateAssistanceRequest } = useNexCare();
  const [completeTarget, setCompleteTarget] = useState<NursingTask | null>(null);
  const [observations, setObservations] = useState('');

  const tasks = db.nursingTasks.filter(
    (t) => session?.role !== 'nurse' || t.assignedNurseId === session.userId || !t.assignedNurseId,
  );

  const handleComplete = (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeTarget) return;
    updateNursingTaskStatus(completeTarget.id, 'Completed', observations);
    setCompleteTarget(null);
    setObservations('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nursing Tasks & Patient Assistance"
        subtitle="Track assigned clinical nursing tasks, log bedside observations, and respond to patient assistance requests."
      />

      <Card title="Assigned Nursing Tasks" noPadding>
        <DataTable
          data={tasks}
          rowKey={(t) => t.id}
          columns={[
            {
              key: 'patient',
              header: 'Patient & Bed',
              render: (t) => (
                <div>
                  <p className="font-medium text-slate-900">{t.patientName}</p>
                  <p className="text-xs text-slate-500">
                    {t.bedNumber} • {t.wardName}
                  </p>
                </div>
              ),
            },
            {
              key: 'task',
              header: 'Task Details',
              render: (t) => (
                <div className="text-xs">
                  <p className="font-semibold text-slate-900">{t.title}</p>
                  <p className="text-slate-500">{t.description}</p>
                  {t.observations && (
                    <p className="mt-1 text-teal-700">Obs: {t.observations}</p>
                  )}
                </div>
              ),
            },
            {
              key: 'priority',
              header: 'Priority',
              render: (t) => (
                <Badge tone={t.priority === 'Urgent' ? 'red' : t.priority === 'High' ? 'amber' : 'slate'}>
                  {t.priority}
                </Badge>
              ),
            },
            {
              key: 'due',
              header: 'Due Time',
              render: (t) => <span className="text-xs">{formatDateTime(t.dueTime)}</span>,
            },
            {
              key: 'status',
              header: 'Status',
              render: (t) => (
                <Badge
                  tone={
                    t.status === 'Completed'
                      ? 'green'
                      : t.status === 'Overdue'
                      ? 'red'
                      : t.status === 'In Progress'
                      ? 'teal'
                      : 'amber'
                  }
                >
                  {t.status}
                </Badge>
              ),
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (t) => (
                <div className="flex flex-wrap gap-1.5">
                  {(t.status === 'Pending' || t.status === 'Overdue') && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateNursingTaskStatus(t.id, 'In Progress')}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Start
                    </Button>
                  )}
                  {t.status !== 'Completed' && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setCompleteTarget(t);
                        setObservations(t.observations || '');
                      }}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Complete
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </Card>

      {/* Patient Assistance Requests */}
      <Card
        title="Patient Assistance Requests"
        subtitle="Requests submitted directly by admitted patients via the Patient Portal."
        noPadding
      >
        <DataTable
          data={db.assistanceRequests}
          rowKey={(r) => r.id}
          emptyTitle="No assistance requests"
          emptyDescription="Patient bedside comfort and nursing requests appear here in real time."
          columns={[
            {
              key: 'patient',
              header: 'Patient & Bed',
              render: (r) => (
                <div>
                  <p className="font-medium text-slate-900">{r.patientName}</p>
                  <p className="text-xs text-slate-500">
                    {r.bedNumber} • {r.wardName}
                  </p>
                </div>
              ),
            },
            {
              key: 'request',
              header: 'Request',
              render: (r) => (
                <div className="text-xs">
                  <Badge tone="blue">
                    <LifeBuoy className="h-3 w-3" />
                    {r.category}
                  </Badge>
                  <p className="mt-1 text-slate-700">{r.message}</p>
                </div>
              ),
            },
            {
              key: 'time',
              header: 'Requested At',
              render: (r) => <span className="text-xs">{formatDateTime(r.createdAt)}</span>,
            },
            {
              key: 'status',
              header: 'Status',
              render: (r) => (
                <Badge
                  tone={
                    r.status === 'Resolved'
                      ? 'green'
                      : r.status === 'In Progress'
                      ? 'teal'
                      : r.status === 'Acknowledged'
                      ? 'blue'
                      : 'amber'
                  }
                >
                  {r.status}
                </Badge>
              ),
            },
            {
              key: 'actions',
              header: 'Update Status',
              render: (r) => (
                <div className="flex flex-wrap gap-1.5">
                  {r.status === 'Pending' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateAssistanceRequest(r.id, 'Acknowledged')}
                    >
                      Acknowledge
                    </Button>
                  )}
                  {(r.status === 'Pending' || r.status === 'Acknowledged') && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateAssistanceRequest(r.id, 'In Progress')}
                    >
                      In Progress
                    </Button>
                  )}
                  {r.status !== 'Resolved' && (
                    <Button
                      size="sm"
                      onClick={() =>
                        updateAssistanceRequest(r.id, 'Resolved', 'Attended at bedside')
                      }
                    >
                      Resolve
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        open={Boolean(completeTarget)}
        onClose={() => setCompleteTarget(null)}
        title={`Complete Task — ${completeTarget?.title}`}
        size="md"
      >
        <form onSubmit={handleComplete} className="space-y-4">
          <FormField label="Nursing Observations & Findings" required>
            <textarea
              rows={3}
              required
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              placeholder="Document bedside observations, patient response, or follow-up needed..."
              className={inputCls}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCompleteTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Mark Task Completed</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
