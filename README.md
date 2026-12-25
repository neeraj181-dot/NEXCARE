# NEXCARE 🏥

## NexCare  · Current local prototype

Six portals share local Firebase Authentication and Firestore. Reception records a manual admission instruction. Head Nurse verifies placement, admits the patient to a ready bed and records nurse and treating doctor assignments. Nurses record vital signs. Doctors release measurements, add notes and issue fictional prescriptions. Pharmacy dispenses against inventory. Patients can review their own released records, download prescription PDFs and see scheduled nurse administration times.

Laboratory and Administrator remain previews. This local academic prototype has no live detector, camera, OTP, external notifications or cloud deployment. Use fictional records only. The original project overview below describes broader goals and an earlier setup. No cloud configuration is needed here.

### Run locally

Use Node.js 22, npm and Java 21. From the repository root, install dependencies and start the emulators in one terminal.

```sh
npm ci
npm run firebase:start
```

Once the emulators are ready, open a second terminal in the repository root.

```sh
npm run firebase:seed
npm run dev
```

Open [NexCare](http://127.0.0.1:5173/) and follow the [local guide](FIREBASE-LOCAL.md) for demo accounts, workflows and snapshots. Press Ctrl+C once and wait for the emulator export before closing the terminal.

---

## Original project overview

### Smart Inpatient Management System with AI-Based Fall Detection

NEXCARE is a smart hospital inpatient management system designed to simplify patient management, improve hospital workflows, and enhance patient safety through AI-powered fall detection.

The system provides a centralized platform for managing patient admissions, hospital beds, wards, doctors, nurses, and medical records. It also incorporates an AI-based fall detection module that monitors patients through a camera and helps healthcare staff respond to potential fall incidents.

---

## 🎯 Project Objectives

- Digitize inpatient management and hospital workflows.
- Simplify patient admission and bed allocation.
- Maintain organized patient medical records.
- Improve coordination between doctors and nurses.
- Detect potential patient falls using computer vision.
- Generate emergency alerts to help healthcare staff respond quickly.
- Improve patient safety through intelligent monitoring.

## ✨ Key Features

### 1. Inpatient Management
- Patient registration and admission.
- Patient information management.
- Admission details and patient history.
- Centralized inpatient records.

### 2. Bed and Ward Management
- Manage hospital wards and beds.
- Monitor bed availability.
- Allocate beds to admitted patients.
- Organize inpatient distribution.

### 3. Doctor and Nurse Management
- Doctor and nurse profiles.
- Staff information management.
- Nurse assignment to patients.
- Improved staff coordination.

### 4. Medical Records
- Maintain patient medical information.
- Store treatment and clinical records.
- Access patient information through the management dashboard.

### 5. AI-Based Fall Detection
- Camera-based patient monitoring.
- Real-time human pose estimation.
- Detect potentially dangerous falling movements.
- Generate alerts when a fall is detected.
- Support faster emergency response.

### 6. Emergency Alert Management
- Display fall detection alerts.
- Notify responsible healthcare staff.
- Allow nurses to acknowledge alerts.
- Track alert resolution status.

---

## 🧠 AI Fall Detection Module

NEXCARE integrates computer vision technology to identify potential patient falls.

**AI processing workflow:**

1. Capture video frames using a webcam.
2. Process frames using OpenCV.
3. Detect human body keypoints using YOLO11n-Pose.
4. Analyze body posture and movement.
5. Identify potential falling events using Python-based detection logic.
6. Generate an alert for the hospital management system.

### AI Technologies

| Technology | Purpose |
|---|---|
| Python | AI processing |
| YOLO11n-Pose | Human pose estimation |
| OpenCV | Video capture and image processing |
| FastAPI | AI service API integration |

---

## 🛠️ Technology Stack

### Frontend
- React.js
- Vite
- JavaScript
- CSS

### Backend and Database
- Firebase Authentication
- Cloud Firestore
- Firebase Hosting

### Artificial Intelligence
- Python
- YOLO11n-Pose
- OpenCV
- FastAPI

### Development Tools
- Visual Studio Code
- Git
- GitHub
- npm
- Python Virtual Environment

---

## 🏗️ System Architecture

```text
             NEXCARE
                |
       React + Vite Frontend
                |
        Firebase Services
          /           \
 Authentication     Firestore
                         |
              Inpatient Management
                         |
       --------------------------------
       |              |               |
    Patients         Beds          Staff
       |              |               |
       --------------------------------
                         |
                  AI Fall Detection
                         |
                  Python + OpenCV
                         |
                    YOLO11n-Pose
                         |
                  Fall Detection Logic
                         |
                   Emergency Alerts
                         |
                  Nurse Dashboard
```

*Note: The AI-to-Firebase alert integration is a planned integration and should be updated when implemented.*

---

## 🚀 Getting Started

### Prerequisites

Install the following before running the project:

- Node.js and npm
- Python 3.10 or later
- Git
- Visual Studio Code
- A Firebase account

### 1. Clone the Repository

```bash
git clone https://github.com/neeraj181-dot/nexcare.git
```

### 2. Navigate to the Frontend

```bash
cd nexcare
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Firebase

Create a Firebase project and enable the required services:

- Firebase Authentication
- Cloud Firestore
- Firebase Hosting

Create a `.env` file in the frontend root directory:

```env
VITE_FIREBASE_API_KEY=your_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_auth_domain
VITE_FIREBASE_PROJECT_ID=nexcare-33d19
VITE_FIREBASE_STORAGE_BUCKET=your_storage_bucket
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id
```

Replace the placeholder values with your Firebase project configuration.

### 5. Start the Development Server

```bash
npm run dev
```

Open the local development URL displayed in the terminal.

### 6. Build for Production

```bash
npm run build
```

---

## 🤖 Running the AI Module

The AI fall detection module runs separately from the React frontend.

Navigate to the AI project directory and activate the Python virtual environment.

```bash
pip install ultralytics opencv-python fastapi uvicorn
```

Run the AI detection application using its configured Python entry point:

```bash
python main.py
```

**Note:** Ensure the YOLO11n-Pose model file (`yolo11n-pose.pt`) is available in the configured location. Additional dependencies may be required depending on the AI implementation.

---

## 🌐 Deployment

The React frontend is deployed using Firebase Hosting.

**Live deployment:**

https://nexcare-33d19.web.app

The Python-based AI service is designed to run separately from the frontend hosting environment.

---

## 🔮 Future Enhancements

- Complete Firebase integration for all inpatient management modules.
- Connect the AI detection service with Firebase.
- Implement automated emergency notifications.
- Improve fall detection accuracy.
- Add patient monitoring and activity history.
- Implement role-based access for doctors, nurses, and administrators.
- Deploy the AI service for remote access.
- Add additional patient monitoring capabilities.

---

## 🔒 Security and Privacy

NEXCARE is designed with patient information security in mind.

Future security enhancements include:

- Role-based access control.
- Secure authentication.
- Protected patient records.
- Restricted access to medical information.
- Secure communication between system modules.

---

## 🎓 Academic Project

**Project Title:** Smart Inpatient Management System with AI-Based Fall Detection

**Project Name:** NEXCARE

**Project Type:** Academic Mini Project

**Domain:** Healthcare Management System, Artificial Intelligence, Computer Vision

---

## 👨‍💻 Developer

**Developed as an academic project** focused on improving inpatient healthcare management through software automation and artificial intelligence.

---

⭐ If you find this project interesting, consider giving the repository a star!
