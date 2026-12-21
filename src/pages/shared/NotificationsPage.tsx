import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { ROLES } from '../../config/roles';
import { useNexCare } from '../../context/NexCareContext';
import { NotificationCategory } from '../../types/nexcare';
import { formatDateTime } from '../../utils/formatters';
import { Badge, Button, Card, EmptyState, PageHeader } from '../../components/ui/NexCareUI';

const CATEGORY_TONES: Record<NotificationCategory, 'teal' | 'red' | 'amber' | 'blue' | 'purple' | 'green'> = {
  Admission: 'teal',
  Medication: 'blue',
  'Nursing Task': 'purple',
  'Safety Alert': 'red',
  Assistance: 'amber',
  Discharge: 'green',
  Billing: 'teal',
};

export const NotificationsPage: React.FC = () => {
  const { db, session, markNotificationRead, markAllNotificationsRead } = useNexCare();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  if (!session) return null;

  const visible = db.notifications.filter((n) => {
    const roleMatch = n.targetRoles.includes(session.role);
    const patientMatch = !n.targetPatientId || n.targetPatientId === session.linkedPatientId;
    const isRead = n.readByRoles.includes(session.role);
    const userMatch = !n.targetUserId || n.targetUserId === session.userId;
    return roleMatch && patientMatch && userMatch && (filter === 'all' || !isRead);
  });

  const unreadCount = db.notifications.filter(
    (n) =>
      n.targetRoles.includes(session.role) &&
      (!n.targetPatientId || n.targetPatientId === session.linkedPatientId) &&
      (!n.targetUserId || n.targetUserId === session.userId) &&
      !n.readByRoles.includes(session.role),
  ).length;

  const resolveRoleLink = (linkPath?: string) => {
    if (!linkPath) return null;
    const roleBase = ROLES[session.role].basePath;
    if (linkPath.startsWith(roleBase)) return linkPath;
    return null;
  };

  return (
    <div>
      <PageHeader
        title="Notifications"
        subtitle={`Real-time updates for ${ROLES[session.role].label} workspace (${unreadCount} unread)`}
        actions={
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  filter === 'all' ? 'bg-teal-600 text-white' : 'text-slate-600'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setFilter('unread')}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  filter === 'unread' ? 'bg-teal-600 text-white' : 'text-slate-600'
                }`}
              >
                Unread ({unreadCount})
              </button>
            </div>
            <Button variant="outline" size="sm" onClick={markAllNotificationsRead} disabled={unreadCount === 0}>
              <CheckCheck className="h-3.5 w-3.5" />
              Mark All Read
            </Button>
          </div>
        }
      />

      {visible.length === 0 ? (
        <EmptyState
          title="No notifications"
          description="You are all caught up with clinical and operational alerts."
          icon={<Bell className="h-5 w-5" />}
        />
      ) : (
        <div className="space-y-3">
          {visible.map((n) => {
            const isRead = n.readByRoles.includes(session.role);
            const targetLink = resolveRoleLink(n.linkPath);
            return (
              <Card key={n.id} className={isRead ? 'opacity-80' : 'border-l-4 border-l-teal-600'}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={CATEGORY_TONES[n.category]}>{n.category}</Badge>
                      {!isRead && <Badge tone="teal">Unread</Badge>}
                      <span className="text-xs text-slate-400">{formatDateTime(n.createdAt)}</span>
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900">{n.title}</h4>
                    <p className="text-sm text-slate-600">{n.message}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    {!isRead && (
                      <Button size="sm" variant="outline" onClick={() => markNotificationRead(n.id)}>
                        Mark Read
                      </Button>
                    )}
                    {targetLink && (
                      <Button
                        size="sm"
                        onClick={() => {
                          markNotificationRead(n.id);
                          navigate(targetLink);
                        }}
                      >
                        Open
                        <ExternalLink className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
