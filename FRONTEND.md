# NexCare 3 — frontend first

Reception, Head Nurse, Nurse, Doctor, Pharmacy and Patient use local Firebase Auth and Firestore. Use fictional data only. See [the local guide](FIREBASE-LOCAL.md) for first-time setup, sign-in, snapshots and recovery.

For normal restarts, run the following in PowerShell.
```powershell
cd D:\NEXCARE3
npm run firebase:start
```
Wait for **NexCare ready** or **NexCare already running**. Open a second terminal if Vite is stopped.
```powershell
cd D:\NEXCARE3
npm run dev
```
Open http://127.0.0.1:5173/ and select **Get Started** to choose a portal. Stop Vite first, then press Ctrl+C once in the Firebase terminal and wait for **Export complete**.
