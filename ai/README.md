# AI-Based Patient Fall Detection (NEXCARE Module)

A modular computer-vision and FastAPI service integrated with the NEXCARE Smart Inpatient Management System. It monitors live CCTV RTSP streams, laptop/USB webcams, or prerecorded/uploaded test videos to:

1. **Track people continuously** using **YOLO11n Pose + ByteTrack** (with IoU/centroid fallback), with optional configured zones for fall evaluation.
2. **Detect possible falls** by analyzing 17 COCO body landmarks, torso angle, movement speed, and downward collapse across frames—distinguishing normal standing, walking, sitting, bending, and lying in bed from sudden floor-level falls.
3. **Stream live annotated video & alerts** via **FastAPI** to the React Nurse Dashboard and persist alerts in **Firebase Firestore** (with local JSON fallback in demo mode).

> **Important Disclaimer:** This system is an assistive prototype requiring human nurse verification. It does **not** claim clinical reliability and must **not** replace professional patient monitoring or certified medical devices.

---

## Architecture & Modules

```text
ai/
├── api_server.py            # FastAPI REST + MJPEG streaming server
├── monitoring_pipeline.py   # Multi-camera orchestrator (YOLO Pose + ByteTrack + Fall Detector)
├── patient_tracker.py       # ByteTrack ID mapping, sticky bed zones & multi-bed ambiguity guard
├── pose_detector.py         # Ultralytics YOLO Pose (yolo11n-pose.pt) + ByteTrack wrapper
├── posture_classifier.py    # Standing, Walking, Sitting, Bending, Lying down classification
├── fall_detector.py         # Temporal fall candidate -> Possible Fall state machine
├── firestore_store.py       # Firebase Admin Firestore persistence + local JSON demo fallback
├── alert_reporter.py        # Deduplicated alert generator (Alert ID, Bed, Ward, Nurse, Confidences)
├── camera.py                # Webcam, USB, RTSP CCTV (auto-reconnect), video file & low-light CLAHE
├── config.py                # Configurable thresholds & BedZoneConfig schemas
├── main.py                  # Standalone OpenCV CLI monitor
├── requirements.txt         # Python dependencies
├── .env.example             # Environment variable template (no credentials committed)
└── tests/                   # Unit & FastAPI integration tests
```

---

## Firebase Firestore Database Structure

When `FIREBASE_SERVICE_ACCOUNT_PATH` (or `GOOGLE_APPLICATION_CREDENTIALS`) is configured on the Python FastAPI server (and optionally `VITE_FIREBASE_*` on the React frontend), the system stores operational records in Firestore:

| Collection | Document ID | Key Fields |
|---|---|---|
| `fall_alerts` | `alertId` (e.g. `ALT-...`) | `alertId`, `recognizedBedNumber`, `wardNumber`, `cameraId`, `detectedAt`, `detectionConfidence`, `bedAssociationConfidence`, `bedAssociationUncertain`, `status` (`Unacknowledged` \| `Acknowledged` \| `Verified Fall` \| `False Alarm` \| `Resolved`), `assignedNurseId`, `assignedNurseName`, `outcome` |
| `hospital_wards` | `id` | `id`, `name`, `code`, `department`, `floor` |
| `hospital_beds` | `bedNumber` | `bedNumber`, `wardId`, `wardName`, `cameraId`, `status` |
| `ai_cameras` | `cameraId` | `cameraId`, `name`, `wardId`, `wardName`, `sourceType`, `sourceValue`, `enabled` |
| `bed_zones` | `zoneId` | `zoneId`, `cameraId`, `bedNumber`, `region` `[l,t,r,b]`, `bedSurfaceRegion` |
| `nurse_assignments` | `wardId` | `wardId`, `wardName`, `nurseId`, `nurseName` |
| `detection_settings` | `default` | `person_conf_threshold`, `sudden_drop_velocity_norm`, `fall_confirm_frames`, etc. |

Raw video streams and frames are **never** stored in Firestore.

---

## Installation & Startup

### 1. Python AI Service

```powershell
Set-Location -LiteralPath 'D:\NexCare\ai'
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Start the FastAPI AI server:

```powershell
.\.venv\Scripts\python.exe -m uvicorn api_server:app --host 127.0.0.1 --port 8000
```

### 2. React Frontend (NEXCARE)

```powershell
Set-Location -LiteralPath 'D:\NexCare'
npm install
Copy-Item .env.example .env
npm run dev
```

Open `http://127.0.0.1:3000`.

---

## FastAPI AI Service Endpoints

- `GET /health` & `GET /api/system/status` — YOLO Pose, ByteTrack, OpenCV, and Firestore readiness
- `GET /api/cameras`, `POST /api/cameras`, `DELETE /api/cameras/{camera_id}` — Camera CRUD
- `POST /api/cameras/{camera_id}/start`, `POST /api/cameras/{camera_id}/stop` — Start/stop camera AI loop
- `GET /api/cameras/{camera_id}/stream` — Live annotated MJPEG video stream
- `GET /api/cameras/{camera_id}/snapshot` & `GET /api/cameras/{camera_id}/telemetry` — Snapshot & live JSON telemetry
- `POST /api/demo/start`, `POST /api/demo/upload-video`, `GET /api/demo/sample-videos` — Safe video demo controls
- `GET /api/alerts` — List fall alerts
- `POST /api/alerts/{alert_id}/acknowledge|verify|false-alarm|resolve` — Alert lifecycle actions
- `GET/PUT /api/config/wards|beds|zones|nurse-assignments|detection-settings` — Admin configuration
- `POST /api/sync/nexcare` — Sync NEXCARE wards, beds, and nurse assignments

---

## Live Camera Monitoring in NEXCARE

1. Start the AI service and NEXCARE frontend using the commands above.
2. In the Administrator Portal, open **AI Cameras & Zones**. Select the configured ward and save the camera. Enable **Start monitoring automatically** if the camera should open on save and service startup.
3. In the Nurse Portal, open **Patient Safety Monitoring** and select the camera. A possible fall carries the configured ward and camera ID. The compatibility fields display `Unknown Bed` and `Unassigned`.

## Offline prerecorded check

```powershell
.\.venv\Scripts\python.exe main.py --source 'videos/gemini_generated_video_fc12f4fa.mp4' --headless --no-report
```

## Testing

```powershell
# Python unit & FastAPI integration suite
Set-Location -LiteralPath 'D:\NexCare\ai'
.\.venv\Scripts\python.exe -m unittest discover -s tests -v

# Frontend TypeScript & Vite production build
Set-Location -LiteralPath 'D:\NexCare'
npm run build
```
