# NexCare

Smart Inpatient Management System with Role-Based Portals, Firebase Auth/Firestore Integration, and Assistive AI Fall Detection.

## Project Structure

```text
NexCare/
├── frontend/     # React JS, Vite configs, styles, assets, and portal components
├── backend/      # Firebase config, Firestore rules, emulator/staff/activation scripts
├── ai/           # Existing Python YOLO pose + fall classifier and local Firebase bridge
├── docs/         # Local emulator, cloud pilot, frontend, and design documentation
├── package.json  # Root startup, build, emulator, staff, and AI commands
├── README.md
├── LICENSE
└── .gitignore
```

## Features

- **Unified Authentication & Role Routing**: Single shared login screen (`#/login`) authenticating via Firebase Auth (`staff/{uid}` + role rosters) and routing directly to Reception, Head Nurse, Nurse, Doctor, Pharmacy, or Patient portals while blocking cross-role access.
- **Clinical Inpatient Workflow**: Patient registration (unique hospital ID), bed allocation and ward staffing, nursing vital signs & medication administration, doctor clinical notes, structured & handwritten prescriptions, pharmacy dispensing/inventory tracking, multi-step discharge, and released patient record access.
- **Assistive Ward Fall Detection (`ai/`)**: Separate Python process using pretrained `yolo11n-pose.pt` and trained `fall_pose_model.pt` weights to publish ward-scoped (`Ward A`, `Ward B`, `ICU`) possible-fall alerts to the local Firebase emulator without displaying footage in portals or storing video.
- **Fictional Demo Only**: Intended for fictional test records and demonstration only; possible-fall alerts require human nurse verification.

---

## Exact Run Commands

### 1. Install Frontend & Tooling Dependencies

```powershell
cd D:\NexCare
npm install
```

### 2. Build Frontend for Production

```powershell
npm run build
```

Built output is written to `frontend/dist/`.

### 3. Run Local Firebase Emulators & Unified App

Terminal 1 — start a new isolated baseline (first run without saved `.firebase-local` data) or resume an existing saved session:

```powershell
# First run on a fresh workspace (creates demo baseline):
npm run firebase:new

# Normal subsequent restarts (imports latest saved snapshot/working export):
npm run firebase:start
```

Provision or refresh individual fictional staff accounts with private generated initial passwords (written only to ignored `.env.staff-credentials.local`):

```powershell
npm run staff:provision
```

Terminal 2 — start the local Vite dev server (`http://127.0.0.1:5173`):

```powershell
npm run dev
```

Press **Ctrl+C once** in Terminal 1 after stopping Vite to export and save emulator state cleanly. See [docs/FIREBASE-LOCAL.md](docs/FIREBASE-LOCAL.md) for backup, snapshot, and patient activation details.

### 4. Run Recorded AI Fall Detection (No Live Camera)

Set up the Python environment once inside `ai/`:

```powershell
cd D:\NexCare\ai
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

With the local Firebase emulators running, run the recorded test clip against Ward A (`demo-a`):

```powershell
cd D:\NexCare
npm run ai:recorded
```

Or run directly with an explicit Python interpreter / detector directory (`NEXCARE_PYTHON` can also point to an existing `.venv` Python executable):

```powershell
ai\.venv\Scripts\python.exe -B ai/fall-alert-bridge.py --detector-dir ai --source demo-a --video ai/videos/Actor_falling_in_hospital_ward_aa656199.mp4
```

Opt-in staged webcam demo with live preview window (`Q`, `Esc`, window close, or `Ctrl+C` to stop cleanly):

```powershell
npm run ai:webcam -- --confirm-webcam --source demo-a --camera-index 0 --preview
```

### 5. Cloud Pilot & Review Commands

- Preview proposed cloud staff provisioning without modifying `nexcare-33d19`:
  ```powershell
  npm run staff:cloud-plan
  ```
- Review candidate cloud Firestore rules:
  ```powershell
  node backend/scripts/cloud-activation/review-rules.mjs
  ```
- See [docs/FIREBASE-CLOUD.md](docs/FIREBASE-CLOUD.md) for `.env.cloud.local` setup and `npm run dev:cloud` (`http://localhost:5175`).

---

## Documentation

- [docs/FIREBASE-LOCAL.md](docs/FIREBASE-LOCAL.md) — Local Firebase emulators, snapshots, and AI bridge usage
- [docs/FIREBASE-CLOUD.md](docs/FIREBASE-CLOUD.md) — Cloud pilot configuration, security rules, and patient activation
- [docs/FRONTEND.md](docs/FRONTEND.md) — Frontend startup quickstart
- [docs/DESIGN.md](docs/DESIGN.md) & [docs/PRODUCT.md](docs/PRODUCT.md) — Design and product constraints
- [ai/README.md](ai/README.md) — Python AI detector architecture and CLI reference
