<div align="center">

<img src="public/nexcare-wordmark.svg" alt="NexCare" width="240"/>

# Smart Inpatient Management & Patient Safety Monitoring

**A connected hospital workflow, from admission to discharge, with AI-assisted fall alerts.**

![React](https://img.shields.io/badge/React-JavaScript-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-Frontend-646CFF?logo=vite&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth%20%26%20Firestore-FFCA28?logo=firebase&logoColor=black)
![Python](https://img.shields.io/badge/Python-Computer%20Vision-3776AB?logo=python&logoColor=white)
![OpenCV](https://img.shields.io/badge/OpenCV-Pose%20Monitoring-5C3EE8?logo=opencv&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)

[Overview](#overview) · [Portals](#six-connected-portals) · [Workflow](#admission-to-discharge) · [AI fall detection](#ai-fall-detection) · [Run locally](#getting-started) · [Roadmap](#roadmap)

</div>

---

## Overview

NexCare is an academic inpatient management project designed to bring admissions, bed allocation, nursing observations, prescriptions, dispensing and discharge information into one role-based application. The AI module monitors a designated ward camera and sends a **possible-fall alert** to the responsible nursing team.

The December 27 workflow branch contains the React application, Firebase emulator integration, and existing Python fall-detector source with recorded-video and opt-in webcam launchers. It uses fictional records and local services. **It is not a clinically validated hospital deployment.**

## Project objectives

- Digitize and simplify inpatient admission, bed allocation and discharge.
- Connect patient care records across Reception, Head Nurse, Nurse, Doctor, Pharmacy and Patient portals.
- Preserve clinical records and role-based access using Firebase Authentication and Firestore.
- Help nursing staff respond to possible falls through ward-specific AI-assisted alerts, without identifying patients from camera footage.

## Six connected portals

| Portal | Core workflow |
|---|---|
| **Reception** | Search/register patients, send inpatient admission requests and view their progress. |
| **Head Nurse** | Verify clinical placement, review smart bed recommendations, confirm admission, assign/change nurses and treating doctors, coordinate discharge and bed cleaning. |
| **Nurse** | Assigned patients, vital signs, medication administration, ward safety alerts and discharge readiness. |
| **Doctor** | Review clinical readings, release patient-visible observations, write and sign prescriptions, issue Pharmacy orders and authorize discharge. |
| **Pharmacy** | Review prescription orders, record given/not-given medicines, confirm dispensing and manage stock. |
| **Patient** | Access own admission details, released observations, prescription history/PDFs and discharge summary/PDF. |

Laboratory integration is reserved for a later phase; disconnected Lab Results menus are hidden. There is no outpatient appointment workflow.

## Admission to discharge

```mermaid
flowchart TD
    A["Reception: register patient"] --> B["Inpatient admission request"]
    B --> C["Head Nurse: verify clinical placement"]
    C --> D["Recommend and confirm eligible bed"]
    D --> E["Assign nurse and treating doctor"]
    E --> F["Nurse: record observations"]
    F --> G["Doctor: review clinical records"]
    G --> H["Sign and issue prescription"]
    H --> I["Pharmacy: confirm dispensing"]
    I --> J["Nurse: document administration"]
    J --> K["Doctor: authorize discharge"]
    K --> L["Nurse: complete readiness checklist"]
    L --> M["Head Nurse: finalize discharge"]
    M --> N["Bed awaiting cleaning, then ready"]
    M --> O["Patient: discharge summary and history"]
```

This workflow keeps historic stays separate and prevents a bed being reused until cleaning is confirmed.

## AI fall detection

The computer-vision module runs as a **separate local Python process**. It uses YOLO11n-Pose, OpenCV and the existing trained fall classifier to track posture and movement over time.

```mermaid
flowchart LR
    A["Ward camera or fictional video"] --> B["OpenCV frames"]
    B --> C["YOLO pose estimation"]
    C --> D["Temporal fall classifier"]
    D --> E["Possible fall"]
    E --> F["Local Firestore ward alerts"]
    F --> G["Nurse Safety Alerts"]
    F --> H["Head Nurse"]
    G --> I["Acknowledge and clinically verify"]
```

- One configured source maps to a specific ward (Ward A, Ward B or ICU).
- Nurses receive possible-fall alerts for their authorized ward, not patient or bed identity.
- Recorded-video processing and the live webcam bridge use the existing trained model.
- Optional **local** webcam preview supports observation of the staged test; camera footage is not shown in the portals.
- The monitoring heartbeat distinguishes an active detector from a disconnected camera. Alerts have a ward, time, source and acknowledgment state.
- Replaying the same recorded clip may be deduplicated to avoid repeated alerts.

Possible falls are **assistive alerts requiring human verification**, not a medical diagnosis or proof that a specific patient has fallen.

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React JS, Vite, JavaScript/JSX, CSS |
| Authentication | Firebase Authentication (local emulator) |
| Database | Cloud Firestore Local Emulator, security rules and transactions |
| Computer vision | Python, OpenCV, Ultralytics YOLO11n-Pose, trained fall classifier |
| Development | Node.js, npm, Java, Git and Python virtual environment |

## Getting started

### Prerequisites

- Git
- Node.js and npm (Node.js 22 recommended) and Java 21 for the Firestore emulator
- Python 3.10+ for the AI module
- A webcam is optional for the live test; recorded videos work without a camera

### 1. Clone the December 27 workflow branch

```powershell
git clone --branch nexcare-workflow-dec27 https://github.com/neeraj181-dot/NEXCARE.git
cd NEXCARE
npm ci
```

### 2. Start local Firebase

For a **fresh installation only**, set a private local seed secret (16+ characters) and create the fictional demo data. Retain the secret privately to derive the seeded account passwords; never commit it.

```powershell
$env:NEXCARE_SEED_SECRET = Read-Host 'Enter a private local test seed secret'
npm run firebase:new
```

For subsequent startups with saved data, use:

```powershell
npm run firebase:start
```

Wait for NexCare readiness. Do not reseed or overwrite an existing patient database.

### 3. Start the frontend

In a second terminal at the project root:

```powershell
npm run dev
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/).

Choose the appropriate portal and sign in with its locally provisioned account. For fresh fictional accounts, the [local Firebase guide](FIREBASE-LOCAL.md) explains how to derive the corresponding password privately. Existing local accounts keep their existing passwords. In this branch, login requires the provisioned credentials; unified automatic role-based navigation is a future improvement.

### 4. Run the AI detector

Create the local Python environment in the AI folder:

```powershell
cd "Ai patient recognitation"
python -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..
```

Place your authorized copies of these weights in `Ai patient recognitation/`:

- `yolo11n-pose.pt`
- `fall_pose_model.pt`

Also provide a fictional fall-test video; model weights, private videos, datasets and virtual environments are deliberately excluded from Git. See the [AI module setup](Ai%20patient%20recognitation/README.md).

**Recorded video** (no camera):

```powershell
node scripts/run-fall-detector.mjs recorded --source demo-a --video "Ai patient recognitation/videos/your-fictional-fall-video.mp4"
```

**Live webcam preview** (explicit opt-in; run only when ready):

```powershell
node scripts/run-fall-detector.mjs webcam --confirm-webcam --source demo-a --camera-index 0 --preview
```

For a safe staged demonstration, play a fictional fall clip on a phone in front of the camera. Do not ask anyone to physically fall. Check **Safety Alerts** in the Ward A Nurse Portal. Press Ctrl+C in PowerShell, or use Q/Esc in the local preview, to stop.

## Data persistence and security

- Local emulator records are saved to private checkpoints and restored on a normal restart.
- Use `npm run firebase:snapshot` to save a manual snapshot. On shutdown, press **Ctrl+C once** and wait for export completion.
- Role-based authorization, patient ownership checks and Firestore transactions are part of the local implementation.
- Private enrollment secrets, patient records, Firebase exports, datasets, camera recordings and trained model binaries must stay out of Git.
- Never use the local emulator's privileged test writer in a production environment.

### Build

```powershell
npm run build
```

See [FIREBASE-LOCAL.md](FIREBASE-LOCAL.md) for detailed workflows, setup and recovery. [FIREBASE-CLOUD.md](FIREBASE-CLOUD.md) documents the separate cloud pilot approach; this branch is intended for local fictional-data testing.

## Project structure

```text
NEXCARE/
├── src/
│   ├── modules/                    # Role-based portals
│   ├── components.jsx              # Shared UI
│   └── firebase-local.js            # Emulator connectivity
├── scripts/
│   ├── firebase-data.mjs           # Startup, snapshots and restore
│   ├── fall-alert-bridge.py         # Ward-specific AI → Firestore
│   └── run-fall-detector.mjs        # Recorded / live launcher
├── Ai patient recognitation/       # Detector source and setup guide
├── public/                         # NexCare branding
├── firestore.rules                 # Role-aware Firestore rules
└── FIREBASE-LOCAL.md                # Setup and workflow guide
```

## Roadmap

- Unified login page with automatic role-based navigation.
- Secure patient activation through verified email in a real Firebase environment.
- Further AI evaluation using diverse fictional and professionally approved staged recordings.
- Complete Laboratory integration.
- Independent security, privacy, clinical and deployment validation.

## Academic project

**NexCare — Smart Inpatient Management System with AI-Based Fall Detection**  
Academic mini-project · Healthcare software · Computer vision  
Developed by **Neeraj V. V.**

## License

The NexCare source is licensed under the [MIT License](License). Third-party libraries and individually licensed model weights retain their respective licenses.

If you find this project useful, consider starring the repository. ⭐
