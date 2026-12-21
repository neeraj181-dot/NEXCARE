import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  Eye,
  Film,
  Play,
  RefreshCw,
  ScanText,
  ShieldAlert,
  ShieldCheck,
  Square,
  Upload,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import {
  type AiCameraTelemetry,
  type AiSystemStatusResponse,
  fetchAiSystemStatus,
  fetchDemoSampleVideos,
  getCameraStreamUrl,
  startAiCamera,
  startAiDemoMode,
  stopAiCamera,
  uploadDemoTestVideo,
} from '../../services/aiMonitoringApi';
import type { AiPostureState, SafetyAlert } from '../../types/nexcare';
import { formatDateTime } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorBanner,
  FormField,
  inputCls,
  Modal,
  PageHeader,
  StatCard,
} from '../../components/ui/NexCareUI';

const POSTURE_STATES: AiPostureState[] = [
  'Normal lying position',
  'Sitting up',
  'Attempting to stand',
  'Possible fall detected',
  'Camera unavailable',
];

const POSTURE_TONE: Record<AiPostureState, 'green' | 'blue' | 'amber' | 'red' | 'slate'> = {
  'Normal lying position': 'green',
  'Sitting up': 'blue',
  'Attempting to stand': 'amber',
  'Possible fall detected': 'red',
  'Camera unavailable': 'slate',
  'Awaiting detector event': 'slate',
  Standing: 'green',
  Walking: 'green',
  Sitting: 'blue',
  Bending: 'amber',
  'Lying down': 'blue',
};

export const SafetyMonitoringPage: React.FC = () => {
  const {
    db,
    startMonitoringSession,
    simulateAiPostureEvent,
    endMonitoringSession,
    acknowledgeSafetyAlert,
    verifySafetyAlert,
    markFalseAlarmAlert,
    resolveSafetyAlert,
    syncAiRegistry,
  } = useNexCare();

  // Live FastAPI AI Service state
  const [aiStatus, setAiStatus] = useState<AiSystemStatusResponse | null>(null);
  const [aiOfflineMsg, setAiOfflineMsg] = useState<string>('');
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [sampleVideos, setSampleVideos] = useState<Array<{ name: string; path: string }>>([]);
  const [demoMode, setDemoMode] = useState<'sample_video' | 'webcam'>('sample_video');
  const [demoBed, setDemoBed] = useState<string>('BED-101');
  const [demoSamplePath, setDemoSamplePath] = useState<string>('dataset/ur_fall_rgb/fall-04-cam0.mp4');
  const [demoBusy, setDemoBusy] = useState<boolean>(false);
  const [demoError, setDemoError] = useState<string>('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [streamNonce, setStreamNonce] = useState<number>(1);
  const [resolveTarget, setResolveTarget] = useState<SafetyAlert | null>(null);
  const [resolveNotes, setResolveNotes] = useState<string>('');

  // Selective session form state (existing workflow)
  const activeAdmissions = useMemo(
    () => db.admissions.filter((a) => a.status !== 'Discharged'),
    [db.admissions],
  );
  const [admissionId, setAdmissionId] = useState(activeAdmissions[0]?.id || '');
  const selectedAdmission = activeAdmissions.find((a) => a.id === admissionId);
  const selectedBed = db.beds.find((b) => b.id === selectedAdmission?.bedId);
  const [cameraId, setCameraId] = useState(selectedBed?.cameraId || 'CAM-GMA-01');
  const [reason, setReason] = useState('Post-operative / high fall-risk protocol');
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [error, setError] = useState('');

  useEffect(() => {
    if (selectedBed?.cameraId) setCameraId(selectedBed.cameraId);
  }, [selectedBed?.cameraId]);

  const refreshAiService = async () => {
    try {
      const status = await fetchAiSystemStatus();
      setAiStatus(status);
      setAiOfflineMsg('');
      if (!selectedCameraId && status.cameras.length > 0) {
        setSelectedCameraId(status.cameras[0].camera.cameraId);
      }
    } catch {
      setAiStatus(null);
      setAiOfflineMsg(
        'Python FastAPI AI service is not reachable at http://127.0.0.1:8000. Start uvicorn api_server:app to view live camera feeds, PaddleOCR bed recognition, and YOLO Pose tracking.',
      );
    }
  };

  useEffect(() => {
    void syncAiRegistry();
    void refreshAiService();
    void fetchDemoSampleVideos().then(setSampleVideos).catch(() => undefined);
    const timer = window.setInterval(() => {
      void refreshAiService();
    }, 1500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeCamera: AiCameraTelemetry | undefined = useMemo(() => {
    if (!aiStatus?.cameras.length) return undefined;
    return (
      aiStatus.cameras.find((c) => c.camera.cameraId === selectedCameraId) ||
      aiStatus.cameras[0]
    );
  }, [aiStatus, selectedCameraId]);

  const handleToggleCamera = async (cam: AiCameraTelemetry) => {
    setDemoError('');
    try {
      if (cam.running) {
        await stopAiCamera(cam.camera.cameraId);
      } else {
        await syncAiRegistry();
        await startAiCamera(cam.camera.cameraId);
        setStreamNonce((n) => n + 1);
      }
      await refreshAiService();
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Could not change camera state.');
    }
  };

  const handleStartDemo = async () => {
    setDemoBusy(true);
    setDemoError('');
    try {
      await syncAiRegistry();
      const usesBuiltInBedSign = demoSamplePath.startsWith('videos/');
      const res = await startAiDemoMode({
        cameraId: 'CAM-DEMO-01',
        mode: demoMode,
        webcamIndex: 0,
        sampleVideo: demoSamplePath,
        bedNumber: demoBed.trim().toUpperCase() || 'BED-101',
        wardName: 'General Medical Ward A',
        renderPaperSignOnVideo: demoMode === 'sample_video' && !usesBuiltInBedSign,
      });
      setSelectedCameraId(res.camera.cameraId);
      setStreamNonce((n) => n + 1);
      await refreshAiService();
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Failed to start demonstration mode.');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleUploadDemoVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) return;
    setDemoBusy(true);
    setDemoError('');
    try {
      await syncAiRegistry();
      const res = await uploadDemoTestVideo({
        file: uploadFile,
        cameraId: 'CAM-DEMO-01',
        wardName: 'General Medical Ward A',
        demoSignLabel: demoBed.trim().toUpperCase() || 'BED-101',
      });
      setSelectedCameraId(res.camera.cameraId);
      setStreamNonce((n) => n + 1);
      setUploadFile(null);
      await refreshAiService();
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Video upload failed.');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleStart = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!admissionId || !cameraId.trim() || !reason.trim()) {
      setError('Select an inpatient, confirm bed & camera, and specify the clinical monitoring reason.');
      return;
    }
    const res = startMonitoringSession({
      admissionId,
      cameraId: cameraId.trim(),
      reason: reason.trim(),
      durationMinutes,
    });
    if (!res.ok) setError(res.error || 'Could not start monitoring.');
  };

  const activeSessions = db.monitoringSessions.filter((s) => s.status === 'Active');
  const unackAlerts = db.safetyAlerts.filter((a) => a.status === 'Unacknowledged');
  const recentAlerts = db.safetyAlerts.slice(0, 8);

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Patient Fall Detection & Live Monitoring"
        subtitle="Real-time CCTV/webcam monitoring with PaddleOCR bed recognition, ByteTrack patient tracking, and YOLO Pose fall analysis."
        actions={
          <Button variant="outline" onClick={() => void refreshAiService()}>
            <RefreshCw className="h-4 w-4" />
            Refresh AI Status
          </Button>
        }
      />

      <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
        <strong>Clinical Safeguard Notice:</strong> AI fall alerts require human nurse verification before clinical action and do not replace professional patient monitoring.
      </div>

      {/* KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Cameras Online"
          value={aiStatus ? `${aiStatus.activeCameras}/${aiStatus.totalCameras}` : 'Offline'}
          helper={aiStatus ? 'FastAPI AI Service Connected' : 'Service not started'}
          icon={aiStatus?.activeCameras ? <Wifi className="h-5 w-5" /> : <WifiOff className="h-5 w-5" />}
          tone={aiStatus?.activeCameras ? 'green' : 'amber'}
        />
        <StatCard
          label="Tracked Patients"
          value={activeCamera?.trackedPatients.length ?? 0}
          helper={activeCamera?.bytetrackActive ? 'ByteTrack Active' : 'Tracker Standby'}
          icon={<Activity className="h-5 w-5" />}
          tone="teal"
        />
        <StatCard
          label="Recognized Bed Signs"
          value={activeCamera?.recognizedBeds.filter((b) => b.isConfirmed).length ?? 0}
          helper={aiStatus?.capabilities.paddleOcr ? 'PaddleOCR Ready' : 'OCR Unavailable'}
          icon={<ScanText className="h-5 w-5" />}
          tone="navy"
        />
        <StatCard
          label="Unacknowledged Alerts"
          value={unackAlerts.length}
          helper={`${db.safetyAlerts.length} total in history`}
          icon={<ShieldAlert className="h-5 w-5" />}
          tone={unackAlerts.length > 0 ? 'red' : 'green'}
        />
      </div>

      {/* Offline / Capability Diagnostics */}
      {aiOfflineMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          <p className="font-semibold">AI Monitoring Service Unavailable</p>
          <p className="mt-0.5 text-xs">{aiOfflineMsg}</p>
        </div>
      )}

      {aiStatus && !aiStatus.capabilities.yoloPose && (
        <ErrorBanner
          message={`YOLO Pose model unavailable: ${aiStatus.capabilities.yoloPoseError || 'Missing weights'}`}
        />
      )}
      {aiStatus && !aiStatus.capabilities.paddleOcr && (
        <ErrorBanner
          message={`PaddleOCR unavailable: ${aiStatus.capabilities.paddleOcrError || 'Not installed'}`}
        />
      )}

      {/* Live Camera Feed + Recognized Beds + Patient Tracking */}
      <div className="grid gap-6 xl:grid-cols-3">
        <Card
          title="Live Camera Feed"
          subtitle={
            activeCamera
              ? `${activeCamera.camera.name} (${activeCamera.camera.cameraId}) • ${activeCamera.statusMessage}`
              : 'Select or start a camera feed'
          }
          className="xl:col-span-2"
          action={
            aiStatus && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={activeCamera?.camera.cameraId || ''}
                  onChange={(e) => setSelectedCameraId(e.target.value)}
                  className={`${inputCls} w-48`}
                >
                  {aiStatus.cameras.map((c) => (
                    <option key={c.camera.cameraId} value={c.camera.cameraId}>
                      {c.camera.cameraId} ({c.online ? 'Online' : 'Offline'})
                    </option>
                  ))}
                </select>
                {activeCamera && (
                  <Button
                    size="sm"
                    variant={activeCamera.running ? 'danger' : 'primary'}
                    onClick={() => void handleToggleCamera(activeCamera)}
                  >
                    {activeCamera.running ? (
                      <>
                        <Square className="h-3.5 w-3.5" />
                        Stop Feed
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        Start Feed
                      </>
                    )}
                  </Button>
                )}
              </div>
            )
          }
        >
          {activeCamera && activeCamera.running ? (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                <img
                  key={`${activeCamera.camera.cameraId}-${streamNonce}`}
                  src={`${getCameraStreamUrl(activeCamera.camera.cameraId)}?v=${streamNonce}`}
                  alt={`Live camera feed ${activeCamera.camera.cameraId}`}
                  className="max-h-[460px] w-full object-contain"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200">
                  <div className="flex items-center gap-2">
                    <Badge tone={activeCamera.online ? 'green' : 'red'}>
                      {activeCamera.online ? 'Camera Online' : 'Camera Offline'}
                    </Badge>
                    <span>FPS: {activeCamera.fps.toFixed(1)}</span>
                    {activeCamera.lowLight && (
                      <Badge tone="amber">Low Lighting ({activeCamera.meanLuma.toFixed(0)} luma)</Badge>
                    )}
                  </div>
                  <span className="text-slate-400">
                    Storage: {aiStatus?.capabilities.firestore.mode === 'firestore' ? 'Firebase Firestore' : 'Local Demo Store'}
                  </span>
                </div>
              </div>
              {activeCamera.error && (
                <ErrorBanner message={`Camera warning: ${activeCamera.error}`} />
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-900 px-6 py-16 text-center text-slate-300">
              <Camera className="mb-2 h-8 w-8 text-teal-400" />
              <p className="text-sm font-semibold text-white">
                {activeCamera ? `${activeCamera.camera.cameraId} is stopped` : 'No active camera stream'}
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-400">
                {activeCamera?.error
                  ? activeCamera.error
                  : 'Click "Start Feed" above or launch Demonstration Mode below to view live YOLO Pose skeletons, ByteTrack IDs, and PaddleOCR bed numbers.'}
              </p>
            </div>
          )}
        </Card>

        {/* Right Side: Recognized Bed Numbers & Demo Mode */}
        <div className="space-y-6">
          <Card
            title="Automatic Bed Number Recognition (PaddleOCR)"
            subtitle="Validated against registered hospital beds without QR codes"
          >
            {!activeCamera || activeCamera.recognizedBeds.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                <p className="font-semibold text-slate-800">Unknown Bed</p>
                <p className="mt-1">
                  No printed bed label (e.g., BED-101, B103, GMA-101) is currently confirmed in view.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeCamera.recognizedBeds.map((sign, idx) => (
                  <div
                    key={`${sign.bedNumber}-${idx}`}
                    className={`rounded-lg border p-3 text-xs ${
                      sign.isConfirmed && sign.bedNumber !== 'Unknown Bed'
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : 'border-amber-200 bg-amber-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900">
                        {sign.bedNumber}
                      </span>
                      <Badge tone={sign.isConfirmed ? 'green' : 'amber'}>
                        {sign.isConfirmed ? `${Math.round(sign.confidence * 100)}% Confirmed` : 'Unconfirmed'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-slate-600">
                      OCR Text: <span className="font-mono">{sign.rawText || '—'}</span> •{' '}
                      {sign.isRegistered ? 'Registered Hospital Bed' : 'Not in Ward Registry'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            title="Demonstration Mode (Paper Sign + Test Video)"
            subtitle="Test with a laptop webcam + printed 'BED-101' paper sign or safely staged video"
          >
            <div className="space-y-3">
              {demoError && <ErrorBanner message={demoError} onDismiss={() => setDemoError('')} />}

              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant={demoMode === 'sample_video' ? 'primary' : 'outline'}
                  onClick={() => setDemoMode('sample_video')}
                >
                  <Film className="h-3.5 w-3.5" />
                  Safe Test Video
                </Button>
                <Button
                  size="sm"
                  variant={demoMode === 'webcam' ? 'primary' : 'outline'}
                  onClick={() => setDemoMode('webcam')}
                >
                  <Camera className="h-3.5 w-3.5" />
                  Webcam + Paper Sign
                </Button>
              </div>

              <FormField label="Target / Paper Sign Bed Number">
                <input
                  type="text"
                  value={demoBed}
                  onChange={(e) => setDemoBed(e.target.value)}
                  placeholder="BED-101"
                  className={inputCls}
                />
              </FormField>

              {demoMode === 'sample_video' ? (
                <FormField label="Bundled Fall Clip">
                  <select
                    value={demoSamplePath}
                    onChange={(e) => setDemoSamplePath(e.target.value)}
                    className={inputCls}
                  >
                    {sampleVideos.length === 0 ? (
                      <option value="dataset/ur_fall_rgb/fall-04-cam0.mp4">
                        dataset/ur_fall_rgb/fall-04-cam0.mp4
                      </option>
                    ) : (
                      sampleVideos.map((v) => (
                        <option key={v.path} value={v.path}>
                          {v.name}
                        </option>
                      ))
                    )}
                  </select>
                </FormField>
              ) : (
                <p className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
                  Print or write <strong>{demoBed || 'BED-101'}</strong> on paper and hold it within the webcam view. Do not perform dangerous real falls; use staged or seated-to-mat clips for fall simulation.
                </p>
              )}

              <Button
                className="w-full"
                disabled={demoBusy || !aiStatus}
                onClick={() => void handleStartDemo()}
              >
                <Play className="h-4 w-4" />
                {demoBusy ? 'Starting Demo...' : 'Launch Demo Monitor'}
              </Button>

              <form onSubmit={handleUploadDemoVideo} className="border-t border-slate-200 pt-3">
                <FormField label="Or Upload Prerecorded Test Video (.mp4)">
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      accept=".mp4,.avi,.mov,.mkv"
                      onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                      className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-2.5 file:py-1 file:text-xs file:font-medium"
                    />
                    <Button type="submit" size="sm" variant="outline" disabled={!uploadFile || demoBusy || !aiStatus}>
                      <Upload className="h-3.5 w-3.5" />
                      Run
                    </Button>
                  </div>
                </FormField>
              </form>
            </div>
          </Card>
        </div>
      </div>

      {/* Patient Tracking Status */}
      <Card
        title="Live Patient Tracking & Bed Zone Association"
        subtitle="Multi-object tracking maintains patient-to-bed identity across frames and flags uncertain multi-bed associations"
        noPadding
      >
        <DataTable
          data={activeCamera?.trackedPatients || []}
          rowKey={(p) => String(p.trackId)}
          emptyTitle="No patients currently tracked in view"
          emptyDescription="Start a live camera or test video above to see real-time posture classification and bed zone mapping."
          columns={[
            {
              key: 'track',
              header: 'Track ID',
              render: (p) => <Badge tone="navy">ID {p.trackId}</Badge>,
            },
            {
              key: 'posture',
              header: 'Detected Posture',
              render: (p) => (
                <div className="space-y-0.5">
                  <Badge tone={p.fallDetected ? 'red' : POSTURE_TONE[p.posture as AiPostureState] || 'slate'}>
                    {p.fallDetected ? 'Possible Fall Detected' : p.posture}
                  </Badge>
                  {p.torsoAngleDeg !== null && (
                    <p className="text-[11px] text-slate-500">Torso angle: {p.torsoAngleDeg}°</p>
                  )}
                </div>
              ),
            },
            {
              key: 'bed',
              header: 'Associated Bed',
              render: (p) => (
                <div>
                  <span className="font-mono text-sm font-bold text-slate-900">{p.bedNumber}</span>
                  {p.awayFromBed && (
                    <p className="text-[11px] text-teal-700">Moved away from bed (retained)</p>
                  )}
                </div>
              ),
            },
            {
              key: 'conf',
              header: 'Confidence & Verification',
              render: (p) => (
                <div className="text-xs">
                  <p>Detection: {Math.round(p.detectionConfidence * 100)}%</p>
                  <p>Bed Assoc: {Math.round(p.bedAssociationConfidence * 100)}%</p>
                  {p.associationUncertain && (
                    <Badge tone="amber" className="mt-1">
                      Manual Verification Needed
                    </Badge>
                  )}
                </div>
              ),
            },
            {
              key: 'nurse',
              header: 'Assigned Nurse',
              render: (p) => <span className="text-xs">{p.assignedNurseName || 'Ward On-Duty'}</span>,
            },
          ]}
        />
      </Card>

      {/* Live Possible Fall Alerts with Red Highlighting */}
      <Card
        title="Possible Fall Alerts & Recent Alert History"
        subtitle="Unacknowledged alerts are highlighted in red and require nurse verification"
      >
        {recentAlerts.length === 0 ? (
          <EmptyState
            title="No fall alerts recorded"
            description="Confirmed fall events from live cameras or test videos will appear here immediately."
          />
        ) : (
          <div className="space-y-3">
            {recentAlerts.map((alert) => {
              const isUnack = alert.status === 'Unacknowledged';
              const bedLabel = alert.recognizedBedNumber || alert.observedBed || alert.bedNumber;
              return (
                <div
                  key={alert.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                    isUnack
                      ? 'border-rose-400 bg-rose-50 text-rose-950 shadow-sm'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={isUnack ? 'red' : alert.status === 'False Alarm' ? 'slate' : 'teal'}>
                        {alert.status}
                      </Badge>
                      <span className="font-mono text-sm font-bold">{bedLabel}</span>
                      <span className="text-xs text-slate-600">
                        {alert.wardName} • Camera {alert.cameraId}
                      </span>
                      {alert.bedAssociationUncertain && (
                        <Badge tone="amber">Verify Bed Association</Badge>
                      )}
                    </div>
                    <p className="text-xs text-slate-700">
                      <strong>{alert.patientName}</strong> • Detection {Math.round(alert.confidence * 100)}%
                      {typeof alert.bedAssociationConfidence === 'number' &&
                        ` • Bed Assoc ${Math.round(alert.bedAssociationConfidence * 100)}%`}
                      {' • '}
                      {formatDateTime(alert.eventTime)}
                      {alert.assignedNurseName && ` • Nurse: ${alert.assignedNurseName}`}
                    </p>
                    {alert.fallReason && (
                      <p className="text-[11px] text-slate-500">{alert.fallReason}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {alert.status === 'Unacknowledged' && (
                      <Button size="sm" variant="danger" onClick={() => acknowledgeSafetyAlert(alert.id)}>
                        <Eye className="h-3.5 w-3.5" />
                        Acknowledge
                      </Button>
                    )}
                    {alert.status !== 'Verified Fall' && alert.status !== 'Resolved' && (
                      <Button size="sm" variant="outline" onClick={() => verifySafetyAlert(alert.id)}>
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Verify Fall
                      </Button>
                    )}
                    {alert.status !== 'False Alarm' && alert.status !== 'Resolved' && (
                      <Button size="sm" variant="ghost" onClick={() => markFalseAlarmAlert(alert.id)}>
                        <XCircle className="h-3.5 w-3.5" />
                        False Alarm
                      </Button>
                    )}
                    {alert.status !== 'Resolved' && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setResolveTarget(alert);
                          setResolveNotes(alert.outcome || '');
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Resolve
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Existing Selective Safety Monitoring Session Controls (preserved) */}
      <Card
        title="Initiate Selective Bed Monitoring Session"
        subtitle="Bind a specific inpatient admission and camera for targeted clinical safety observation"
      >
        <form onSubmit={handleStart} className="space-y-4">
          {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="1. Select Inpatient" required>
              <select
                value={admissionId}
                onChange={(e) => setAdmissionId(e.target.value)}
                className={inputCls}
              >
                {activeAdmissions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.patientName} ({a.patientId}) — {a.bedNumber}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="2. Confirmed Ward & Bed">
              <input
                type="text"
                disabled
                value={
                  selectedAdmission
                    ? `${selectedAdmission.wardName} • Bed ${selectedAdmission.bedNumber}`
                    : '—'
                }
                className={inputCls}
              />
            </FormField>

            <FormField label="3. Associated Camera" required>
              <input
                type="text"
                required
                value={cameraId}
                onChange={(e) => setCameraId(e.target.value)}
                placeholder="e.g. CAM-ICU-01"
                className={inputCls}
              />
            </FormField>

            <FormField label="4. Monitoring Reason (Protocol)" required>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={inputCls}
              />
            </FormField>

            <FormField label="5. Observation Duration" required>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className={inputCls}
              >
                <option value={30}>30 Minutes</option>
                <option value={60}>1 Hour</option>
                <option value={120}>2 Hours (Standard)</option>
                <option value={240}>4 Hours (High Risk)</option>
                <option value={480}>8 Hours (Full Shift)</option>
              </select>
            </FormField>

            <div className="flex items-end">
              <Button type="submit" className="w-full" disabled={!admissionId}>
                <Play className="h-4 w-4" />
                Start Monitoring Session
              </Button>
            </div>
          </div>
        </form>

        {activeSessions.length > 0 && (
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            {activeSessions.map((sess) => (
              <div key={sess.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      {sess.patientName} ({sess.bedNumber})
                    </h4>
                    <p className="text-xs text-slate-500">
                      {sess.wardName} • Camera {sess.cameraId}
                    </p>
                  </div>
                  <Badge tone={POSTURE_TONE[sess.currentAiState]}>{sess.currentAiState}</Badge>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {POSTURE_STATES.map((state) => (
                    <Button
                      key={state}
                      size="sm"
                      variant={state === 'Possible fall detected' ? 'danger' : 'outline'}
                      onClick={() => simulateAiPostureEvent(sess.id, state)}
                    >
                      {state}
                    </Button>
                  ))}
                  <Button size="sm" variant="secondary" onClick={() => endMonitoringSession(sess.id)}>
                    <Square className="h-3 w-3" />
                    End Session
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(resolveTarget)}
        onClose={() => setResolveTarget(null)}
        title="Resolve Fall Alert"
        subtitle={
          resolveTarget
            ? `${resolveTarget.patientName} (${resolveTarget.recognizedBedNumber || resolveTarget.bedNumber})`
            : ''
        }
        size="md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!resolveTarget) return;
            resolveSafetyAlert(resolveTarget.id, resolveNotes);
            setResolveTarget(null);
            setResolveNotes('');
          }}
          className="space-y-4"
        >
          <FormField label="Clinical Outcome & Intervention" required>
            <textarea
              rows={3}
              required
              value={resolveNotes}
              onChange={(e) => setResolveNotes(e.target.value)}
              placeholder="e.g. Nurse checked patient at bedside; safe in bed, no injury."
              className={inputCls}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setResolveTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Resolve Alert</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
