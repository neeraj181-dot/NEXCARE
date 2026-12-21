import type { NexCareDatabase } from '../data/seedData';
import type { AppNotification, SafetyAlert } from '../types/nexcare';
import type { AiServiceAlert } from './aiMonitoringApi';

export interface FallEvent {
  eventKey: string;
  alertId?: string;
  patientId: string;
  patientName?: string;
  cameraId: string;
  confidence: number;
  observedBed?: string;
  recognizedBedNumber?: string;
  ward?: string;
  wardNumber?: string;
  bedAssociationConfidence?: number;
  bedAssociationUncertain?: boolean;
  assignedNurseId?: string;
  assignedNurseName?: string;
  fallReason?: string;
  detectedAt: string;
}

export function applyAiServiceAlerts(db: NexCareDatabase, aiAlerts: AiServiceAlert[]): NexCareDatabase {
  const safetyAlerts = [...db.safetyAlerts];
  const notifications = [...db.notifications];
  const knownIds = new Set(safetyAlerts.map((a) => a.id));
  let changed = false;

  for (const item of aiAlerts) {
    const id = item.alertId || `AI-${item.eventKey}`;
    const existingIdx = safetyAlerts.findIndex((a) => a.id === id);

    const bedNum = item.recognizedBedNumber || 'Unknown Bed';
    const matchedBed = db.beds.find((b) => b.bedNumber.toUpperCase() === bedNum.toUpperCase());
    const matchedAdm = matchedBed?.admissionId
      ? db.admissions.find((a) => a.id === matchedBed.admissionId && a.status !== 'Discharged')
      : db.admissions.find(
          (a) => a.bedNumber.toUpperCase() === bedNum.toUpperCase() && a.status !== 'Discharged',
        );
    const wardId = matchedBed?.wardId || matchedAdm?.wardId || '';
    const wardNurse = wardId
      ? db.staff.find((s) => s.role === 'nurse' && s.status === 'Active' && s.assignedWardId === wardId)
      : undefined;

    const assignedNurseId = item.assignedNurseId || matchedAdm?.assignedNurseId || wardNurse?.id;
    const assignedNurseName =
      item.assignedNurseName || matchedAdm?.assignedNurseName || wardNurse?.name;

    if (existingIdx !== -1) {
      const curr = safetyAlerts[existingIdx];
      if (
        curr.status !== item.status ||
        curr.outcome !== item.outcome ||
        curr.acknowledgedBy !== item.acknowledgedBy ||
        curr.verifiedBy !== item.verifiedBy
      ) {
        safetyAlerts[existingIdx] = {
          ...curr,
          status: item.status,
          outcome: item.outcome ?? curr.outcome,
          acknowledgedBy: item.acknowledgedBy ?? curr.acknowledgedBy,
          acknowledgedAt: item.acknowledgedAt ?? curr.acknowledgedAt,
          verifiedBy: item.verifiedBy ?? curr.verifiedBy,
          verifiedAt: item.verifiedAt ?? curr.verifiedAt,
        };
        changed = true;
      }
      continue;
    }

    if (knownIds.has(id)) continue;
    knownIds.add(id);
    changed = true;

    const alert: SafetyAlert = {
      id,
      sessionId: `LIVE-${item.cameraId}`,
      patientId: matchedAdm?.patientId || item.patientId || 'UNASSIGNED',
      patientName: matchedAdm?.patientName || item.patientName || `Bed ${bedNum} Occupant`,
      admissionId: matchedAdm?.id || '',
      wardName: matchedBed?.wardName || matchedAdm?.wardName || item.wardNumber || 'Monitored Ward',
      bedNumber: matchedBed?.bedNumber || bedNum,
      cameraId: item.cameraId,
      eventType: 'Possible fall detected',
      confidence: item.detectionConfidence,
      observedBed: bedNum,
      recognizedBedNumber: bedNum,
      bedAssociationConfidence: item.bedAssociationConfidence,
      bedAssociationUncertain: item.bedAssociationUncertain,
      assignedNurseId: assignedNurseId || undefined,
      assignedNurseName: assignedNurseName || undefined,
      fallReason: item.fallReason,
      eventTime: item.detectedAt,
      status: item.status || 'Unacknowledged',
      acknowledgedBy: item.acknowledgedBy,
      acknowledgedAt: item.acknowledgedAt,
      verifiedBy: item.verifiedBy,
      verifiedAt: item.verifiedAt,
      outcome: item.outcome,
    };
    safetyAlerts.unshift(alert);

    const notice: AppNotification = {
      id: `NTF-${id}`,
      targetRoles: ['nurse'],
      targetUserId: assignedNurseId || undefined,
      category: 'Safety Alert',
      title: `Possible Fall Detected · ${bedNum}`,
      message: `Camera ${item.cameraId} flagged a possible fall (${bedNum}, ${Math.round(
        item.detectionConfidence * 100,
      )}% confidence).`,
      linkPath: '/nurse/alerts',
      readByRoles: [],
      createdAt: item.detectedAt,
    };
    notifications.unshift(notice, {
      ...notice,
      id: `${notice.id}-supervisor`,
      targetRoles: ['head-nurse', 'admin'],
      targetUserId: undefined,
      linkPath: '/head-nurse/alerts',
    });
  }

  return changed ? { ...db, safetyAlerts, notifications } : db;
}

export function applyFallEvents(db: NexCareDatabase, events: FallEvent[], now = Date.now()): NexCareDatabase {
  const monitoringSessions = db.monitoringSessions.map((session) => {
    if (session.status !== 'Active') return session;
    const deadline = Date.parse(session.startedAt) + session.durationMinutes * 60_000;
    return deadline <= now
      ? { ...session, status: 'Completed' as const, endedAt: new Date(deadline).toISOString() }
      : session;
  });
  const safetyAlerts = [...db.safetyAlerts];
  const notifications = [...db.notifications];
  const known = new Set(safetyAlerts.map((alert) => alert.id));

  for (const event of events) {
    const id = event.alertId || `AI-${event.eventKey}`;
    if (known.has(id)) continue;
    const time = Date.parse(event.detectedAt);
    const index = monitoringSessions.findIndex((session) =>
      session.patientId === event.patientId && session.cameraId === event.cameraId &&
      time >= Date.parse(session.startedAt) &&
      time < Date.parse(session.startedAt) + session.durationMinutes * 60_000 &&
      (!session.endedAt || time < Date.parse(session.endedAt)) && time <= now,
    );
    if (index === -1) continue;
    const target = monitoringSessions[index];
    const admission = db.admissions.find((item) => item.id === target.admissionId &&
      item.status !== 'Discharged' && item.bedId === target.bedId);
    if (!admission) continue;
    known.add(id);

    const alert: SafetyAlert = {
      id,
      sessionId: target.id,
      patientId: target.patientId,
      patientName: target.patientName,
      admissionId: target.admissionId,
      wardName: target.wardName,
      bedNumber: target.bedNumber,
      cameraId: target.cameraId,
      eventType: 'Possible fall detected',
      confidence: event.confidence,
      observedBed: event.observedBed ?? event.recognizedBedNumber,
      recognizedBedNumber: event.recognizedBedNumber ?? event.observedBed,
      bedAssociationConfidence: event.bedAssociationConfidence,
      bedAssociationUncertain: event.bedAssociationUncertain,
      assignedNurseId: event.assignedNurseId || admission.assignedNurseId,
      assignedNurseName: event.assignedNurseName || admission.assignedNurseName,
      fallReason: event.fallReason,
      eventTime: event.detectedAt,
      status: 'Unacknowledged',
    };
    safetyAlerts.unshift(alert);
    if (time >= Date.parse(target.lastEventAt ?? target.startedAt)) {
      monitoringSessions[index] = { ...target, currentAiState: alert.eventType, lastEventAt: event.detectedAt };
    }
    const notice: AppNotification = {
      id: `NTF-${id}`, targetRoles: ['nurse'], targetUserId: admission.assignedNurseId || undefined,
      category: 'Safety Alert', title: `Possible fall detected · ${target.bedNumber}`,
      message: `Camera ${target.cameraId} reported a possible fall for ${target.patientName}.`,
      linkPath: '/nurse/alerts', readByRoles: [], createdAt: event.detectedAt,
    };
    notifications.unshift(notice, {
      ...notice, id: `${notice.id}-supervisor`, targetRoles: ['head-nurse'],
      targetUserId: undefined, linkPath: '/head-nurse/alerts',
    });
  }

  if (safetyAlerts.length === db.safetyAlerts.length &&
      monitoringSessions.every((item, index) => item === db.monitoringSessions[index])) return db;
  return { ...db, monitoringSessions, safetyAlerts, notifications };
}
