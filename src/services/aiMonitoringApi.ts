import type {
  AiCameraConfig,
  AiDetectionSettings,
  Bed,
  BedMonitoringZone,
  StaffAccount,
  Ward,
} from '../types/nexcare';
import { getAiMonitoringServiceUrl } from './firebaseAdapter';

export interface AiRecognizedBedSign {
  bedNumber: string;
  rawText: string;
  confidence: number;
  bbox: number[];
  normBbox: number[];
  isRegistered: boolean;
  isConfirmed: boolean;
  consensusCount: number;
  lastSeenTs: number;
}

export interface AiTrackedPatient {
  trackId: number;
  posture: string;
  rawPosture: string;
  fallState: string;
  fallDetected: boolean;
  fallReason: string;
  detectionConfidence: number;
  bedNumber: string;
  bedAssociationConfidence: number;
  associationUncertain: boolean;
  associationReason: string;
  awayFromBed: boolean;
  wardName: string;
  patientId: string;
  patientName: string;
  assignedNurseId: string;
  assignedNurseName: string;
  torsoAngleDeg: number | null;
  dropVelocityNorm: number;
}

export interface AiCameraTelemetry {
  camera: AiCameraConfig;
  online: boolean;
  running: boolean;
  statusMessage: string;
  error: string | null;
  fps: number;
  resolution: number[];
  lowLight: boolean;
  meanLuma: number;
  poseModelAvailable: boolean;
  poseError: string | null;
  bytetrackActive: boolean;
  ocrStatus: {
    available: boolean;
    error?: string | null;
  };
  recognizedBeds: AiRecognizedBedSign[];
  trackedPatients: AiTrackedPatient[];
  lastFrameAt: number;
}

export interface AiServiceAlert {
  alertId: string;
  eventKey: string;
  recognizedBedNumber: string;
  wardNumber: string;
  cameraId: string;
  detectedAt: string;
  detectionConfidence: number;
  bedAssociationConfidence: number;
  bedAssociationUncertain: boolean;
  status: 'Unacknowledged' | 'Acknowledged' | 'Verified Fall' | 'False Alarm' | 'Resolved';
  assignedNurseId?: string | null;
  assignedNurseName?: string | null;
  patientId?: string;
  patientName?: string;
  trackId?: number;
  fallReason?: string;
  posture?: string;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  outcome?: string;
}

export interface AiSystemStatusResponse {
  status: string;
  disclaimer: string;
  capabilities: {
    yoloPose: boolean;
    yoloPoseError?: string | null;
    paddleOcr: boolean;
    paddleOcrError?: string | null;
    bytetrack: boolean;
    firestore: {
      mode: 'firestore' | 'local-demo';
      firestoreConnected: boolean;
      projectId?: string | null;
      message?: string | null;
    };
  };
  activeCameras: number;
  totalCameras: number;
  cameras: AiCameraTelemetry[];
  registeredBeds: string[];
  zonesCount: number;
  alertsCount: number;
  detectionSettings: AiDetectionSettings;
}

function baseUrl(): string {
  return getAiMonitoringServiceUrl() || 'http://127.0.0.1:8000';
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${baseUrl()}${path}`, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(text || `HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function getCameraStreamUrl(cameraId: string): string {
  return `${baseUrl()}/api/cameras/${encodeURIComponent(cameraId)}/stream`;
}

export function getCameraSnapshotUrl(cameraId: string): string {
  return `${baseUrl()}/api/cameras/${encodeURIComponent(cameraId)}/snapshot?t=${Date.now()}`;
}

export async function fetchAiSystemStatus(): Promise<AiSystemStatusResponse> {
  return requestJson<AiSystemStatusResponse>('/api/system/status');
}

export async function fetchAiCameras(): Promise<AiCameraTelemetry[]> {
  const res = await requestJson<{ cameras: AiCameraTelemetry[] }>('/api/cameras');
  return res.cameras;
}

export async function saveAiCamera(camera: AiCameraConfig): Promise<AiCameraConfig> {
  const res = await requestJson<{ camera: AiCameraConfig }>('/api/cameras', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(camera),
  });
  return res.camera;
}

export async function removeAiCamera(cameraId: string): Promise<void> {
  await requestJson(`/api/cameras/${encodeURIComponent(cameraId)}`, { method: 'DELETE' });
}

export async function startAiCamera(cameraId: string): Promise<AiCameraTelemetry> {
  const res = await requestJson<{ telemetry: AiCameraTelemetry }>(
    `/api/cameras/${encodeURIComponent(cameraId)}/start`,
    { method: 'POST' },
  );
  return res.telemetry;
}

export async function stopAiCamera(cameraId: string): Promise<AiCameraTelemetry> {
  const res = await requestJson<{ telemetry: AiCameraTelemetry }>(
    `/api/cameras/${encodeURIComponent(cameraId)}/stop`,
    { method: 'POST' },
  );
  return res.telemetry;
}

export async function fetchAiCameraTelemetry(cameraId: string): Promise<AiCameraTelemetry> {
  return requestJson<AiCameraTelemetry>(`/api/cameras/${encodeURIComponent(cameraId)}/telemetry`);
}

export async function startAiDemoMode(params: {
  cameraId: string;
  mode: 'sample_video' | 'webcam';
  webcamIndex?: number;
  sampleVideo?: string;
  bedNumber: string;
  wardName: string;
  renderPaperSignOnVideo?: boolean;
  flipHorizontal?: boolean;
}): Promise<{ camera: AiCameraConfig; telemetry: AiCameraTelemetry }> {
  return requestJson('/api/demo/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function fetchDemoSampleVideos(): Promise<Array<{ name: string; path: string }>> {
  const res = await requestJson<{ videos: Array<{ name: string; path: string }> }>('/api/demo/sample-videos');
  return res.videos;
}

export async function uploadDemoTestVideo(params: {
  file: File;
  cameraId: string;
  wardName: string;
  demoSignLabel: string;
}): Promise<{ camera: AiCameraConfig; telemetry: AiCameraTelemetry }> {
  const form = new FormData();
  form.append('file', params.file);
  form.append('cameraId', params.cameraId);
  form.append('wardName', params.wardName);
  form.append('demoSignLabel', params.demoSignLabel);
  form.append('autoStart', 'true');

  const res = await fetch(`${baseUrl()}/api/demo/upload-video`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Upload failed (HTTP ${res.status})`);
  }
  return (await res.json()) as { camera: AiCameraConfig; telemetry: AiCameraTelemetry };
}

export async function fetchAiAlerts(): Promise<AiServiceAlert[]> {
  const res = await requestJson<{ alerts: AiServiceAlert[] }>('/api/alerts');
  return res.alerts;
}

export async function sendAiAlertAction(
  alertId: string,
  action: 'acknowledge' | 'verify' | 'false-alarm' | 'resolve',
  payload: { actor: string; notes?: string; verifiedBedNumber?: string },
): Promise<AiServiceAlert> {
  const res = await requestJson<{ alert: AiServiceAlert }>(
    `/api/alerts/${encodeURIComponent(alertId)}/${action}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  return res.alert;
}

export async function fetchBedZones(): Promise<BedMonitoringZone[]> {
  const res = await requestJson<{ zones: BedMonitoringZone[] }>('/api/config/zones');
  return res.zones;
}

export async function saveBedZones(zones: BedMonitoringZone[]): Promise<BedMonitoringZone[]> {
  const res = await requestJson<{ zones: BedMonitoringZone[] }>('/api/config/zones', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(zones),
  });
  return res.zones;
}

export async function fetchDetectionSettings(): Promise<AiDetectionSettings> {
  const res = await requestJson<{ settings: AiDetectionSettings }>('/api/config/detection-settings');
  return res.settings;
}

export async function saveDetectionSettings(
  updates: Partial<AiDetectionSettings>,
): Promise<AiDetectionSettings> {
  const res = await requestJson<{ settings: AiDetectionSettings }>('/api/config/detection-settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  return res.settings;
}

export async function syncNexcareToAiService(params: {
  wards: Ward[];
  beds: Bed[];
  staff: StaffAccount[];
  zones?: BedMonitoringZone[];
}): Promise<void> {
  const nurseAssignments = params.wards.map((w) => {
    const wardNurses = params.staff.filter(
      (s) => s.role === 'nurse' && s.status === 'Active' && s.assignedWardId === w.id,
    );
    return {
      wardId: w.id,
      wardName: w.name,
      nurseId: wardNurses[0]?.id || '',
      nurseName: wardNurses.map((n) => n.name).join(', '),
    };
  });

  await requestJson('/api/sync/nexcare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      wards: params.wards,
      beds: params.beds,
      zones: params.zones,
      nurseAssignments,
    }),
  });
}
