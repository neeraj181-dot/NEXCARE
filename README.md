<div align="center">

<img src="frontend/public/nexcare-wordmark.svg" alt="NexCare" width="240"/>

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

This structured repository contains the React application (including an editorial welcome page with a simulated pose-monitoring clip), Firebase emulator and cloud pilot integrations, and the Python fall-detector bridge with recorded-video and opt-in webcam launchers. It uses fictional records. **It is not a clinically validated hospital deployment.**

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
| Authentication | Firebase Authentication (local emulator & guarded cloud pilot) |
| Database | Cloud Firestore (local emulator & scoped cloud rules, transactions) |
| Computer vision | Python, OpenCV, Ultralytics YOLO11n-Pose, trained fall classifier |
| Development | Node.js, npm, Java, Git and Python virtual environment |

## Getting started

Prerequisites: Node.js 20, npm, Java 21 for the Firebase emulator, and Python 3.11+ for AI. Use fictional records only.

```powershell
git clone https://github.com/neeraj181-dot/NEXCARE.git
cd NEXCARE
npm ci
```

### 1. Firebase emulators

Keep this terminal running. On a **fresh clone only**, set a private seed secret (at least 16 characters; choose your own, never commit it), then run:

```powershell
$env:NEXCARE_SEED_SECRET = Read-Host 'Private fictional seed secret'
npm run firebase:new
```

On later runs, use `npm run firebase:start` instead; it restores saved Auth and Firestore together. See [local Firebase guide](docs/FIREBASE-LOCAL.md) for snapshot and recovery instructions. Never reset a running emulator or reseed a restored export.

### 2. Staff accounts

In another terminal at the repository root:

```powershell
npm run staff:provision
```

This local-only script provisions the nine fictional staff profiles and generates unique initial passwords in the ignored `.env.staff-credentials.local` file. Read the file privately; do not share or commit it. The roster is defined in [staff-directory.mjs](backend/scripts/staff-directory.mjs). Reprovisioning rotates local credentials; do not run it casually on an existing working environment.

### 3. Start the frontend

```powershell
npm run dev
```

Open http://127.0.0.1:5173. The common login routes users by trusted Firebase role, and the welcome page embeds the approved simulated pose-analysis clip (`frontend/public/video1080.mp4`). Local patient accounts and cloud registered patients use the email-link activation workflow. Build using `npm run build`; compiled output is under `frontend/dist/`.

### 4. AI fall detection

The AI source and bridge are included; **model weights, datasets, private videos, credentials, and Python environments are intentionally not distributed**. Obtain the authorized original `yolo11n-pose.pt` and `fall_pose_model.pt` files, place them in `ai/`, and put a fictional staged test clip at `ai/videos/Actor_falling_in_hospital_ward_aa656199.mp4` (or supply a different clip with `--video`).

```powershell
python -m venv ai/.venv
.\ai\.venv\Scripts\python.exe -m pip install -r ai/requirements.txt
npm run ai:recorded
```

For an explicit opt-in webcam test, run from the repository root with the emulator running:

```powershell
node ai/run-fall-detector.mjs webcam --confirm-webcam --source demo-a --camera-index 0 --preview
```

For the configured cloud pilot (see [cloud pilot guide](docs/FIREBASE-CLOUD.md)), the launcher automatically decrypts the Windows DPAPI-protected ward credential from ignored `.env.cloud-detector-credentials.local` under the operator's Windows account with no password prompt:

```powershell
node ai/run-fall-detector.mjs recorded --cloud --source demo-a
node ai/run-fall-detector.mjs webcam --cloud --confirm-webcam --source demo-a --camera-index 0 --preview
```

Ward camera source IDs: `demo-a` (Ward A), `demo-b` (Ward B), `demo-icu` (ICU). Stop with Q/Esc in the preview or Ctrl+C in its terminal. No live monitoring should occur without consent. Possible-fall alerts require human verification.

## Project structure

```text
NEXCARE/
├── frontend/    React, Vite, assets and six role-based portals
├── backend/     Firebase config, security rules, local provisioning scripts
├── ai/          Existing Python fall detector, bridge, launcher and tests
├── docs/        Design, product, frontend and Firebase guides
├── package.json
├── README.md
└── LICENSE
```

## Security and data persistence

The default application is local-only and uses Firebase Auth and Firestore emulators. Saved accounts and data are automatically backed up to ignored local directories. Keep private exports, secrets, real patient records and generated dependencies outside version control. Before stopping Firebase, run `npm run firebase:snapshot` from another terminal and stop the emulator with Ctrl+C to finish its export.

## Roadmap

- Complete final clinical workflow validation on the guarded cloud Firebase pilot.
- Prepare AWS hosting after verifying college requirements and authentication/security settings.
- Future laboratory integration remains separate; lab menus are hidden. Medicine reminders remain separate from clinician prescriptions.

## Documentation

- [Local Firebase](docs/FIREBASE-LOCAL.md)
- [Cloud pilot](docs/FIREBASE-CLOUD.md)
- [Frontend](docs/FRONTEND.md)
- [Design](docs/DESIGN.md) and [product scope](docs/PRODUCT.md)
- [AI detector](ai/README.md)

## Academic project

NexCare is an end-to-end academic mini-project, not certified clinical monitoring software.

## License

Original NexCare project code is under the [MIT License](LICENSE). Third-party dependencies and model weights have their own licenses.
