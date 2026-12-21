import React, { useEffect, useState } from 'react';
import {
  Camera,
  Download,
  Plus,
  RefreshCw,
  Save,
  Sliders,
  Trash2,
  UserCheck,
  Video,
} from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import {
  type AiCameraTelemetry,
  fetchAiSystemStatus,
  fetchBedZones,
  fetchDetectionSettings,
  getCameraSnapshotUrl,
  removeAiCamera,
  saveAiCamera,
  saveBedZones,
  saveDetectionSettings,
  startAiCamera,
  stopAiCamera,
} from '../../services/aiMonitoringApi';
import type {
  AiCameraConfig,
  AiDetectionSettings,
  BedMonitoringZone,
} from '../../types/nexcare';
import { exportToCsv, formatDateTime } from '../../utils/formatters';
import {
  Badge,
  Button,
  Card,
  DataTable,
  ErrorBanner,
  FormField,
  inputCls,
  PageHeader,
} from '../../components/ui/NexCareUI';

const DEFAULT_SETTINGS: AiDetectionSettings = {
  person_conf_threshold: 0.45,
  sudden_drop_velocity_norm: 0.85,
  sudden_drop_displacement_norm: 0.28,
  height_collapse_ratio: 0.62,
  fall_confirm_frames: 5,
  fall_confirm_min_seconds: 0.4,
  lying_torso_min_deg: 55.0,
  ocr_min_confidence: 0.55,
  ocr_consensus_frames: 2,
  alert_cooldown_seconds: 15.0,
  suppress_bed_lying_false_positives: true,
  use_bytetrack: true,
};

export const AiCameraConfigPage: React.FC = () => {
  const {
    db,
    addToast,
    createWard,
    addBed,
    assignNurseToWard,
    syncAiRegistry,
  } = useNexCare();

  const [serviceConnected, setServiceConnected] = useState(false);
  const [serviceMsg, setServiceMsg] = useState('');
  const [cameras, setCameras] = useState<AiCameraTelemetry[]>([]);
  const [zones, setZones] = useState<BedMonitoringZone[]>([]);
  const [settings, setSettings] = useState<AiDetectionSettings>(DEFAULT_SETTINGS);

  // Quick Ward & Bed form
  const [quickWard, setQuickWard] = useState({ name: '', code: '', floor: '2nd Floor', department: 'General Medicine' });
  const [quickBed, setQuickBed] = useState({ bedNumber: '', wardId: db.wards[0]?.id || '', cameraId: 'CAM-GMA-01' });

  // Camera form
  const [camForm, setCamForm] = useState<AiCameraConfig>({
    cameraId: 'CAM-GMA-01',
    name: 'Ward A Camera 1',
    wardId: db.wards[0]?.id || '',
    wardName: db.wards[0]?.name || 'General Medical Ward A',
    sourceType: 'webcam',
    sourceValue: '0',
    flipHorizontal: false,
    loopVideo: true,
    demoSignLabel: '',
    enabled: true,
  });

  // Zone form
  const [zoneForm, setZoneForm] = useState<{
    cameraId: string;
    bedNumber: string;
    left: number;
    top: number;
    right: number;
    bottom: number;
    hasBedSurface: boolean;
    surfLeft: number;
    surfTop: number;
    surfRight: number;
    surfBottom: number;
  }>({
    cameraId: 'CAM-GMA-01',
    bedNumber: db.beds[0]?.bedNumber || 'BED-101',
    left: 0.05,
    top: 0.1,
    right: 0.95,
    bottom: 0.95,
    hasBedSurface: false,
    surfLeft: 0.15,
    surfTop: 0.25,
    surfRight: 0.85,
    surfBottom: 0.72,
  });

  // Alert History Filter
  const [alertSearch, setAlertSearch] = useState('');

  const loadAll = async () => {
    try {
      const status = await fetchAiSystemStatus();
      setServiceConnected(true);
      setServiceMsg(
        `AI Service connected (${status.capabilities.firestore.mode === 'firestore' ? 'Firebase Firestore' : 'Local Demo Store'})`,
      );
      setCameras(status.cameras);
      const [z, s] = await Promise.all([fetchBedZones(), fetchDetectionSettings()]);
      setZones(z);
      setSettings(s);
    } catch {
      setServiceConnected(false);
      setServiceMsg('FastAPI AI Service offline at http://127.0.0.1:8000. Ward & nurse changes save locally and will sync when started.');
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSaveCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const ward = db.wards.find((w) => w.id === camForm.wardId);
      await saveAiCamera({
        ...camForm,
        wardName: ward?.name || camForm.wardName,
      });
      await syncAiRegistry();
      addToast({ type: 'success', title: `Saved camera ${camForm.cameraId}` });
      await loadAll();
    } catch (err) {
      addToast({ type: 'error', title: 'Camera save failed', message: String(err) });
    }
  };

  const handleAddZone = async (e: React.FormEvent) => {
    e.preventDefault();
    const bed = db.beds.find((b) => b.bedNumber.toUpperCase() === zoneForm.bedNumber.trim().toUpperCase());
    const nextZone: BedMonitoringZone = {
      zoneId: `${zoneForm.cameraId}_${zoneForm.bedNumber.trim().toUpperCase()}`,
      cameraId: zoneForm.cameraId,
      bedNumber: zoneForm.bedNumber.trim().toUpperCase(),
      wardId: bed?.wardId || '',
      wardName: bed?.wardName || 'General Medical Ward A',
      region: [zoneForm.left, zoneForm.top, zoneForm.right, zoneForm.bottom],
      bedSurfaceRegion: zoneForm.hasBedSurface
        ? [zoneForm.surfLeft, zoneForm.surfTop, zoneForm.surfRight, zoneForm.surfBottom]
        : undefined,
    };
    const updated = [...zones.filter((z) => z.zoneId !== nextZone.zoneId), nextZone];
    try {
      const saved = await saveBedZones(updated);
      setZones(saved);
      addToast({ type: 'success', title: `Monitoring zone saved for ${nextZone.bedNumber}` });
    } catch (err) {
      addToast({ type: 'error', title: 'Failed to save zone', message: String(err) });
    }
  };

  const handleDeleteZone = async (zoneId: string) => {
    const updated = zones.filter((z) => z.zoneId !== zoneId);
    try {
      const saved = await saveBedZones(updated);
      setZones(saved);
      addToast({ type: 'info', title: 'Monitoring zone removed' });
    } catch (err) {
      addToast({ type: 'error', title: 'Failed to remove zone', message: String(err) });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const saved = await saveDetectionSettings(settings);
      setSettings(saved);
      addToast({ type: 'success', title: 'AI detection thresholds updated live' });
    } catch (err) {
      addToast({ type: 'error', title: 'Failed to save detection settings', message: String(err) });
    }
  };

  const filteredAlerts = db.safetyAlerts.filter((a) => {
    const q = alertSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      a.id.toLowerCase().includes(q) ||
      (a.recognizedBedNumber || a.bedNumber).toLowerCase().includes(q) ||
      a.wardName.toLowerCase().includes(q) ||
      a.cameraId.toLowerCase().includes(q) ||
      a.status.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin: AI Cameras, Bed Zones & Detection Control"
        subtitle="Register wards/beds, configure webcam/USB/RTSP camera sources, define bed monitoring zones, assign nurses to wards, and tune fall thresholds."
        actions={
          <Button
            variant="outline"
            onClick={() => {
              void syncAiRegistry().then(() => loadAll());
            }}
          >
            <RefreshCw className="h-4 w-4" />
            Sync & Refresh
          </Button>
        }
      />

      {!serviceConnected ? (
        <ErrorBanner message={serviceMsg} />
      ) : (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          {serviceMsg}
        </div>
      )}

      {/* 1. Register Hospital Wards & Beds */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="1. Register Hospital Ward" subtitle="Wards are synced with bed recognition & nurse assignments">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = createWard({
                name: quickWard.name.trim(),
                code: quickWard.code.trim().toUpperCase(),
                department: quickWard.department.trim(),
                floor: quickWard.floor.trim(),
                dailyRate: 3000,
                capacity: 6,
                description: 'Configured via Admin AI Module',
              });
              if (res.ok) {
                setQuickWard({ name: '', code: '', floor: '2nd Floor', department: 'General Medicine' });
                void syncAiRegistry();
              }
            }}
            className="grid gap-3 sm:grid-cols-2"
          >
            <FormField label="Ward Name" required>
              <input
                type="text"
                required
                value={quickWard.name}
                onChange={(e) => setQuickWard({ ...quickWard, name: e.target.value })}
                placeholder="e.g. Ward 101"
                className={inputCls}
              />
            </FormField>
            <FormField label="Ward Code" required>
              <input
                type="text"
                required
                value={quickWard.code}
                onChange={(e) => setQuickWard({ ...quickWard, code: e.target.value })}
                placeholder="e.g. W101"
                className={inputCls}
              />
            </FormField>
            <FormField label="Department" required>
              <input
                type="text"
                required
                value={quickWard.department}
                onChange={(e) => setQuickWard({ ...quickWard, department: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Floor" required>
              <input
                type="text"
                required
                value={quickWard.floor}
                onChange={(e) => setQuickWard({ ...quickWard, floor: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" size="sm">
                <Plus className="h-4 w-4" />
                Register Ward
              </Button>
            </div>
          </form>
        </Card>

        <Card title="2. Register Hospital Bed" subtitle="Recognized PaddleOCR bed signs are validated against these beds">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = addBed({
                bedNumber: quickBed.bedNumber,
                wardId: quickBed.wardId,
                cameraId: quickBed.cameraId,
              });
              if (res.ok) {
                setQuickBed({ ...quickBed, bedNumber: '' });
                void syncAiRegistry();
              }
            }}
            className="grid gap-3 sm:grid-cols-2"
          >
            <FormField label="Bed Number" required>
              <input
                type="text"
                required
                value={quickBed.bedNumber}
                onChange={(e) => setQuickBed({ ...quickBed, bedNumber: e.target.value })}
                placeholder="e.g. BED-101, B103"
                className={inputCls}
              />
            </FormField>
            <FormField label="Ward" required>
              <select
                value={quickBed.wardId}
                onChange={(e) => setQuickBed({ ...quickBed, wardId: e.target.value })}
                className={inputCls}
              >
                {db.wards.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Camera ID">
              <input
                type="text"
                value={quickBed.cameraId}
                onChange={(e) => setQuickBed({ ...quickBed, cameraId: e.target.value })}
                placeholder="CAM-GMA-01"
                className={inputCls}
              />
            </FormField>
            <div className="flex items-end justify-end">
              <Button type="submit" size="sm" className="w-full">
                <Plus className="h-4 w-4" />
                Register Bed
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {/* 3. Configure Camera Sources */}
      <Card
        title="3. Configure Camera Sources"
        subtitle="Add or update Laptop Webcams, USB Cameras, CCTV RTSP Streams, or Test Videos"
      >
        <form onSubmit={handleSaveCamera} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormField label="Camera ID" required>
            <input
              type="text"
              required
              value={camForm.cameraId}
              onChange={(e) => setCamForm({ ...camForm, cameraId: e.target.value })}
              className={inputCls}
            />
          </FormField>
          <FormField label="Display Name" required>
            <input
              type="text"
              required
              value={camForm.name}
              onChange={(e) => setCamForm({ ...camForm, name: e.target.value })}
              className={inputCls}
            />
          </FormField>
          <FormField label="Ward" required>
            <select
              value={camForm.wardId}
              onChange={(e) => setCamForm({ ...camForm, wardId: e.target.value })}
              className={inputCls}
            >
              {db.wards.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Source Type" required>
            <select
              value={camForm.sourceType}
              onChange={(e) =>
                setCamForm({
                  ...camForm,
                  sourceType: e.target.value as AiCameraConfig['sourceType'],
                })
              }
              className={inputCls}
            >
              <option value="webcam">Laptop Webcam</option>
              <option value="usb">USB Camera</option>
              <option value="rtsp">CCTV RTSP Stream</option>
              <option value="video">Prerecorded Video Path</option>
            </select>
          </FormField>
          <FormField
            label={
              camForm.sourceType === 'rtsp'
                ? 'RTSP URL'
                : camForm.sourceType === 'video'
                ? 'Video File Path'
                : 'Device Index (e.g. 0 or 1)'
            }
            required
          >
            <input
              type="text"
              required
              value={camForm.sourceValue}
              onChange={(e) => setCamForm({ ...camForm, sourceValue: e.target.value })}
              placeholder={
                camForm.sourceType === 'rtsp'
                  ? 'rtsp://user:pass@192.168.1.50:554/stream1'
                  : camForm.sourceType === 'video'
                  ? 'dataset/ur_fall_rgb/fall-04-cam0.mp4'
                  : '0'
              }
              className={inputCls}
            />
          </FormField>
          <FormField label="Optional Demo Bed Sign">
            <input
              type="text"
              value={camForm.demoSignLabel || ''}
              onChange={(e) => setCamForm({ ...camForm, demoSignLabel: e.target.value })}
              placeholder="e.g. BED-101 (video demo)"
              className={inputCls}
            />
          </FormField>
          <div className="flex items-end gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={camForm.flipHorizontal}
                onChange={(e) => setCamForm({ ...camForm, flipHorizontal: e.target.checked })}
              />
              Mirror Horizontal
            </label>
            {camForm.sourceType !== 'video' && (
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={camForm.autoStart ?? false}
                  onChange={(e) => setCamForm({ ...camForm, autoStart: e.target.checked })}
                />
                Start monitoring automatically
              </label>
            )}
          </div>
          <div className="flex items-end justify-end">
            <Button type="submit" disabled={!serviceConnected}>
              <Camera className="h-4 w-4" />
              Save Camera
            </Button>
          </div>
        </form>

        <div className="mt-5">
          <DataTable
            data={cameras}
            rowKey={(c) => c.camera.cameraId}
            emptyTitle="No cameras synced"
            emptyDescription="Start the FastAPI AI service to view and control registered cameras."
            columns={[
              {
                key: 'id',
                header: 'Camera',
                render: (c) => (
                  <div>
                    <p className="font-mono text-xs font-bold text-slate-900">{c.camera.cameraId}</p>
                    <p className="text-xs text-slate-500">{c.camera.name}</p>
                  </div>
                ),
              },
              {
                key: 'source',
                header: 'Source',
                render: (c) => (
                  <span className="text-xs">
                    {c.camera.sourceType.toUpperCase()} ({c.camera.sourceValue})
                  </span>
                ),
              },
              {
                key: 'ward',
                header: 'Ward',
                render: (c) => <span className="text-xs">{c.camera.wardName}</span>,
              },
              {
                key: 'status',
                header: 'Status',
                render: (c) => (
                  <Badge tone={c.online ? 'green' : c.running ? 'amber' : 'slate'}>
                    {c.online ? `Online (${c.fps.toFixed(1)} FPS)` : c.statusMessage}
                  </Badge>
                ),
              },
              {
                key: 'actions',
                header: 'Controls',
                render: (c) => (
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant={c.running ? 'outline' : 'primary'}
                      onClick={() =>
                        void (c.running
                          ? stopAiCamera(c.camera.cameraId)
                          : startAiCamera(c.camera.cameraId)
                        ).then(loadAll)
                      }
                    >
                      <Video className="h-3.5 w-3.5" />
                      {c.running ? 'Stop' : 'Start'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void removeAiCamera(c.camera.cameraId).then(loadAll)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        </div>
      </Card>

      {/* 4. Configure Bed Monitoring Zones */}
      <Card
        title="4. Configure Bed Monitoring Zones"
        subtitle="Define normalized camera zones (0.0 to 1.0) per bed to prevent multi-bed swaps and separate normal bed lying from floor falls"
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <form onSubmit={handleAddZone} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Camera ID" required>
                <select
                  value={zoneForm.cameraId}
                  onChange={(e) => setZoneForm({ ...zoneForm, cameraId: e.target.value })}
                  className={inputCls}
                >
                  {cameras.map((c) => (
                    <option key={c.camera.cameraId} value={c.camera.cameraId}>
                      {c.camera.cameraId}
                    </option>
                  ))}
                  {cameras.length === 0 && <option value="CAM-GMA-01">CAM-GMA-01</option>}
                </select>
              </FormField>
              <FormField label="Registered Bed Number" required>
                <input
                  type="text"
                  required
                  value={zoneForm.bedNumber}
                  onChange={(e) => setZoneForm({ ...zoneForm, bedNumber: e.target.value })}
                  placeholder="BED-101"
                  className={inputCls}
                />
              </FormField>
              <FormField label="Zone Left (0–1)">
                <input
                  type="number"
                  step="0.05"
                  min={0}
                  max={0.95}
                  value={zoneForm.left}
                  onChange={(e) => setZoneForm({ ...zoneForm, left: Number(e.target.value) })}
                  className={inputCls}
                />
              </FormField>
              <FormField label="Zone Top (0–1)">
                <input
                  type="number"
                  step="0.05"
                  min={0}
                  max={0.95}
                  value={zoneForm.top}
                  onChange={(e) => setZoneForm({ ...zoneForm, top: Number(e.target.value) })}
                  className={inputCls}
                />
              </FormField>
              <FormField label="Zone Right (0–1)">
                <input
                  type="number"
                  step="0.05"
                  min={0.05}
                  max={1}
                  value={zoneForm.right}
                  onChange={(e) => setZoneForm({ ...zoneForm, right: Number(e.target.value) })}
                  className={inputCls}
                />
              </FormField>
              <FormField label="Zone Bottom (0–1)">
                <input
                  type="number"
                  step="0.05"
                  min={0.05}
                  max={1}
                  value={zoneForm.bottom}
                  onChange={(e) => setZoneForm({ ...zoneForm, bottom: Number(e.target.value) })}
                  className={inputCls}
                />
              </FormField>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={zoneForm.hasBedSurface}
                onChange={(e) => setZoneForm({ ...zoneForm, hasBedSurface: e.target.checked })}
              />
              Specify bed mattress surface rectangle (prevents lying in bed from triggering false fall alerts)
            </label>

            {zoneForm.hasBedSurface && (
              <div className="grid gap-2 sm:grid-cols-4">
                <FormField label="Bed Left">
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={zoneForm.surfLeft}
                    onChange={(e) => setZoneForm({ ...zoneForm, surfLeft: Number(e.target.value) })}
                    className={inputCls}
                  />
                </FormField>
                <FormField label="Bed Top">
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={zoneForm.surfTop}
                    onChange={(e) => setZoneForm({ ...zoneForm, surfTop: Number(e.target.value) })}
                    className={inputCls}
                  />
                </FormField>
                <FormField label="Bed Right">
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={zoneForm.surfRight}
                    onChange={(e) => setZoneForm({ ...zoneForm, surfRight: Number(e.target.value) })}
                    className={inputCls}
                  />
                </FormField>
                <FormField label="Bed Bottom">
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={zoneForm.surfBottom}
                    onChange={(e) => setZoneForm({ ...zoneForm, surfBottom: Number(e.target.value) })}
                    className={inputCls}
                  />
                </FormField>
              </div>
            )}

            <Button type="submit" disabled={!serviceConnected}>
              <Plus className="h-4 w-4" />
              Save Bed Monitoring Zone
            </Button>
          </form>

          <div className="space-y-3">
            <div className="relative h-56 overflow-hidden rounded-xl border border-slate-300 bg-slate-900">
              {cameras.find((c) => c.camera.cameraId === zoneForm.cameraId && c.online) ? (
                <img
                  src={getCameraSnapshotUrl(zoneForm.cameraId)}
                  alt="Camera zone preview"
                  className="h-full w-full object-contain opacity-80"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-slate-400">
                  Zone layout preview (start {zoneForm.cameraId} to overlay on live image)
                </div>
              )}
              <div
                className="pointer-events-none absolute border-2 border-teal-400 bg-teal-400/15"
                style={{
                  left: `${zoneForm.left * 100}%`,
                  top: `${zoneForm.top * 100}%`,
                  width: `${Math.max(2, (zoneForm.right - zoneForm.left) * 100)}%`,
                  height: `${Math.max(2, (zoneForm.bottom - zoneForm.top) * 100)}%`,
                }}
              >
                <span className="bg-teal-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {zoneForm.bedNumber || 'ZONE'}
                </span>
              </div>
              {zoneForm.hasBedSurface && (
                <div
                  className="pointer-events-none absolute border-2 border-dashed border-amber-300 bg-amber-300/15"
                  style={{
                    left: `${zoneForm.surfLeft * 100}%`,
                    top: `${zoneForm.surfTop * 100}%`,
                    width: `${Math.max(2, (zoneForm.surfRight - zoneForm.surfLeft) * 100)}%`,
                    height: `${Math.max(2, (zoneForm.surfBottom - zoneForm.surfTop) * 100)}%`,
                  }}
                />
              )}
            </div>

            <div className="space-y-1.5">
              {zones.map((z) => (
                <div
                  key={z.zoneId}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <span>
                    <strong className="font-mono">{z.bedNumber}</strong> on {z.cameraId} [
                    {z.region.map((v) => v.toFixed(2)).join(', ')}]
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteZone(z.zoneId)}
                    className="text-rose-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {/* 5. Assign Nurses to Wards */}
      <Card
        title="5. Assign Nurses to Wards"
        subtitle="Alerts detected in a ward automatically route to the ward's assigned nurses"
        noPadding
      >
        <DataTable
          data={db.staff.filter((s) => s.role === 'nurse' && s.status === 'Active')}
          rowKey={(n) => n.id}
          columns={[
            {
              key: 'nurse',
              header: 'Nurse',
              render: (n) => (
                <div>
                  <p className="font-medium text-slate-900">{n.name}</p>
                  <p className="text-xs text-slate-500">
                    {n.employeeCode} • {n.shift || 'Morning'} Shift
                  </p>
                </div>
              ),
            },
            {
              key: 'ward',
              header: 'Assigned Ward',
              render: (n) => (
                <select
                  value={n.assignedWardId || ''}
                  onChange={(e) => {
                    assignNurseToWard(n.id, e.target.value);
                    void syncAiRegistry();
                  }}
                  className={`${inputCls} max-w-xs`}
                >
                  <option value="">Unassigned</option>
                  {db.wards.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              ),
            },
            {
              key: 'status',
              header: 'Availability',
              render: (n) => (
                <Badge tone={n.availability === 'Available' ? 'green' : 'amber'}>
                  <UserCheck className="h-3 w-3" />
                  {n.availability}
                </Badge>
              ),
            },
          ]}
        />
      </Card>

      {/* 6. Adjust Detection Settings */}
      <Card
        title="6. Adjust AI Detection & OCR Thresholds"
        subtitle="Configure fall sensitivity, multi-frame confirmation, PaddleOCR consensus, and ByteTrack"
      >
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FormField label="Person Confidence (0.2–0.9)">
              <input
                type="number"
                step="0.05"
                min={0.2}
                max={0.9}
                value={settings.person_conf_threshold}
                onChange={(e) =>
                  setSettings({ ...settings, person_conf_threshold: Number(e.target.value) })
                }
                className={inputCls}
              />
            </FormField>
            <FormField label="Sudden Drop Velocity (h/s)">
              <input
                type="number"
                step="0.05"
                min={0.3}
                max={2.5}
                value={settings.sudden_drop_velocity_norm}
                onChange={(e) =>
                  setSettings({ ...settings, sudden_drop_velocity_norm: Number(e.target.value) })
                }
                className={inputCls}
              />
            </FormField>
            <FormField label="Sudden Drop Displacement (h)">
              <input
                type="number"
                step="0.02"
                min={0.1}
                max={0.8}
                value={settings.sudden_drop_displacement_norm}
                onChange={(e) =>
                  setSettings({ ...settings, sudden_drop_displacement_norm: Number(e.target.value) })
                }
                className={inputCls}
              />
            </FormField>
            <FormField label="Height Collapse Ratio">
              <input
                type="number"
                step="0.02"
                min={0.3}
                max={0.85}
                value={settings.height_collapse_ratio}
                onChange={(e) =>
                  setSettings({ ...settings, height_collapse_ratio: Number(e.target.value) })
                }
                className={inputCls}
              />
            </FormField>
            <FormField label="Fall Confirm Frames">
              <input
                type="number"
                min={2}
                max={20}
                value={settings.fall_confirm_frames}
                onChange={(e) =>
                  setSettings({ ...settings, fall_confirm_frames: Number(e.target.value) })
                }
                className={inputCls}
              />
            </FormField>
            <FormField label="OCR Min Confidence (0.3–0.95)">
              <input
                type="number"
                step="0.05"
                min={0.3}
                max={0.95}
                value={settings.ocr_min_confidence}
                onChange={(e) =>
                  setSettings({ ...settings, ocr_min_confidence: Number(e.target.value) })
                }
                className={inputCls}
              />
            </FormField>
            <FormField label="OCR Consensus Frames">
              <input
                type="number"
                min={1}
                max={8}
                value={settings.ocr_consensus_frames}
                onChange={(e) =>
                  setSettings({ ...settings, ocr_consensus_frames: Number(e.target.value) })
                }
                className={inputCls}
              />
            </FormField>
            <FormField label="Alert Cooldown (Seconds)">
              <input
                type="number"
                min={2}
                max={120}
                value={settings.alert_cooldown_seconds}
                onChange={(e) =>
                  setSettings({ ...settings, alert_cooldown_seconds: Number(e.target.value) })
                }
                className={inputCls}
              />
            </FormField>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={settings.suppress_bed_lying_false_positives}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    suppress_bed_lying_false_positives: e.target.checked,
                  })
                }
              />
              Distinguish calm lying on bed surface from floor-level falls
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={settings.use_bytetrack}
                onChange={(e) => setSettings({ ...settings, use_bytetrack: e.target.checked })}
              />
              Use ByteTrack multi-object tracking
            </label>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={!serviceConnected}>
              <Sliders className="h-4 w-4" />
              <Save className="h-4 w-4" />
              Apply Detection Settings
            </Button>
          </div>
        </form>
      </Card>

      {/* 7. Admin Alert History */}
      <Card
        title="7. System-Wide Fall Alert History"
        action={
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={alertSearch}
              onChange={(e) => setAlertSearch(e.target.value)}
              placeholder="Filter history..."
              className={`${inputCls} w-48`}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                exportToCsv(
                  'nexcare-fall-alert-history.csv',
                  ['Alert ID', 'Bed', 'Ward', 'Camera', 'Time', 'Detection Conf', 'Bed Assoc Conf', 'Status', 'Nurse'],
                  filteredAlerts.map((a) => [
                    a.id,
                    a.recognizedBedNumber || a.bedNumber,
                    a.wardName,
                    a.cameraId,
                    a.eventTime,
                    a.confidence,
                    a.bedAssociationConfidence ?? '',
                    a.status,
                    a.assignedNurseName || '',
                  ]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
        }
        noPadding
      >
        <DataTable
          data={filteredAlerts}
          rowKey={(a) => a.id}
          emptyTitle="No alerts logged yet"
          emptyDescription="Fall detection alerts across all wards and cameras will appear here."
          columns={[
            { key: 'id', header: 'Alert ID', render: (a) => <span className="font-mono text-xs">{a.id}</span> },
            {
              key: 'bed',
              header: 'Recognized Bed & Ward',
              render: (a) => (
                <div className="text-xs">
                  <p className="font-mono font-bold text-slate-900">
                    {a.recognizedBedNumber || a.observedBed || a.bedNumber}
                  </p>
                  <p className="text-slate-500">{a.wardName}</p>
                </div>
              ),
            },
            { key: 'cam', header: 'Camera', render: (a) => <span className="font-mono text-xs">{a.cameraId}</span> },
            { key: 'time', header: 'Timestamp', render: (a) => <span className="text-xs">{formatDateTime(a.eventTime)}</span> },
            {
              key: 'conf',
              header: 'Confidence',
              render: (a) => (
                <span className="text-xs">
                  {Math.round(a.confidence * 100)}%
                  {typeof a.bedAssociationConfidence === 'number' &&
                    ` / Bed ${Math.round(a.bedAssociationConfidence * 100)}%`}
                </span>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (a) => (
                <Badge tone={a.status === 'Unacknowledged' ? 'red' : a.status === 'Resolved' ? 'green' : 'amber'}>
                  {a.status}
                </Badge>
              ),
            },
            { key: 'nurse', header: 'Assigned Nurse', render: (a) => <span className="text-xs">{a.assignedNurseName || '—'}</span> },
          ]}
        />
      </Card>
    </div>
  );
};
