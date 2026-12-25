# NexCare

NexCare is an academic inpatient management prototype. Six role-specific portals use the local Firebase Auth and Firestore emulators with fictional records.

- **Reception and Head Nurse** handle registration, manual clinical admission instructions, bed allocation, and staffing.
- **Nurse and Doctor** record observations, release measurements, and manage fictional prescriptions.
- **Pharmacy and Patient** track dispensing and provide access to released records, prescription PDFs, and scheduled nurse administration times.
- **Ward safety** supports recorded and synthetic possible-fall alerts scoped to the nurse's ward. Recorded replay requires a separately supplied detector and model files.

The welcome page leads to the six core portals. Laboratory and Administrator remain preview modules outside the chooser. Cloud sign-in requires approved pilot provisioning, and cloud patient activation is unavailable until a trusted backend is in place. The separate email delivery test uses a developer-designated inbox and has no access to patient records.

## Run locally

Use Node.js 22, npm, and Java 21. From the repository root, install dependencies and initialize fictional data on the first run.

```powershell
npm ci
npm run firebase:new
```

For normal restarts, use `npm run firebase:start` to restore saved local data. Once the terminal reports **NexCare ready**, open a second terminal in the repository root.

```powershell
npm run dev
```

Open [NexCare](http://127.0.0.1:5173/) and select **Get Started**. Press Ctrl+C once in the Firebase terminal and wait for the export to complete when shutting down.

- [Local workflows, accounts, and backups](FIREBASE-LOCAL.md)
- [Cloud pilot requirements](FIREBASE-CLOUD.md)

Run `npm run build` for the standard local application bundle. Use fictional data in every demo.
