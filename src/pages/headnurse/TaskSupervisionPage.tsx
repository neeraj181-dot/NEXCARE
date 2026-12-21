import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { TaskPriority, TaskStatus } from '../../types/nexcare';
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

export const TaskSupervisionPage: React.FC = () => {
  const { db, createNursingTask, updateNursingTaskStatus } = useNexCare();
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL');
  const [modalOpen, setModalOpen] = useState(false);

  const activeAdmissions = db.admissions.filter((a) => a.status !== 'Discharged');
  const nurses = db.staff.filter((s) => s.role === 'nurse' && s.status === 'Active');

  const [form, setForm] = useState({
    admissionId: activeAdmissions[0]?.id || '',
    assignedNurseId: nurses[0]?.id || '',
    title: '',
    description: '',
    priority: 'High' as TaskPriority,
    dueTime: new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 16),
  });

  const filtered = db.nursingTasks.filter(
    (t) => statusFilter === 'ALL' || t.status === statusFilter,
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    createNursingTask({
      ...form,
      dueTime: new Date(form.dueTime).toISOString(),
    });
    setModalOpen(false);
    setForm({ ...form, title: '', description: '' });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nursing Task Supervision"
        subtitle="Monitor overdue and pending ward tasks and delegate urgent bedside actions."
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Assign Nursing Task
          </Button>
        }
      />

      <Card
        action={
          <div className="flex flex-wrap gap-1">
            {(['ALL', 'Overdue', 'Pending', 'In Progress', 'Completed'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`rounded-lg px-3 py-1 text-xs font-medium ${
                  statusFilter === s
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        }
        noPadding
      >
        <DataTable
          data={filtered}
          rowKey={(t) => t.id}
          columns={[
            {
              key: 'patient',
              header: 'Patient & Bed',
              render: (t) => `${t.patientName} (${t.bedNumber})`,
            },
            {
              key: 'task',
              header: 'Task',
              render: (t) => (
                <div className="text-xs">
                  <p className="font-semibold text-slate-900">{t.title}</p>
                  <p className="text-slate-500">{t.description}</p>
                </div>
              ),
            },
            { key: 'nurse', header: 'Assigned Nurse', render: (t) => t.assignedNurseName },
            {
              key: 'priority',
              header: 'Priority',
              render: (t) => (
                <Badge tone={t.priority === 'Urgent' ? 'red' : t.priority === 'High' ? 'amber' : 'slate'}>
                  {t.priority}
                </Badge>
              ),
            },
            { key: 'due', header: 'Due', render: (t) => <span className="text-xs">{formatDateTime(t.dueTime)}</span> },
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
              header: 'Supervise',
              render: (t) =>
                t.status !== 'Completed' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      updateNursingTaskStatus(t.id, 'Completed', 'Verified & closed by Head Nurse')
                    }
                  >
                    Mark Complete
                  </Button>
                ) : (
                  <span className="text-xs text-slate-400">Closed</span>
                ),
            },
          ]}
        />
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Assign Nursing Task" size="md">
        <form onSubmit={handleCreate} className="space-y-4">
          <FormField label="Patient" required>
            <select
              value={form.admissionId}
              onChange={(e) => setForm({ ...form, admissionId: e.target.value })}
              className={inputCls}
            >
              {activeAdmissions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.patientName} ({a.bedNumber})
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Assign to Nurse" required>
            <select
              value={form.assignedNurseId}
              onChange={(e) => setForm({ ...form, assignedNurseId: e.target.value })}
              className={inputCls}
            >
              {nurses.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name} ({n.shift})
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Task Title" required>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Post-op dressing inspection"
              className={inputCls}
            />
          </FormField>
          <FormField label="Instructions" required>
            <textarea
              rows={2}
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className={inputCls}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Priority" required>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value as TaskPriority })}
                className={inputCls}
              >
                <option value="Urgent">Urgent</option>
                <option value="High">High</option>
                <option value="Routine">Routine</option>
              </select>
            </FormField>
            <FormField label="Due Time" required>
              <input
                type="datetime-local"
                required
                value={form.dueTime}
                onChange={(e) => setForm({ ...form, dueTime: e.target.value })}
                className={inputCls}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Assign Task</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
