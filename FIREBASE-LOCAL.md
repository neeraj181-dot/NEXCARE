# NexCare 3 local inpatient handoff

Reception, Head Nurse, Nurse, Doctor, Pharmacy and Patient use local Firebase Auth and Firestore emulators. Use fictional records only. The local baseline was created from the demo seed.

## Daily startup and shutdown

The launcher uses Firebase CLI 15.0.0 and project `demo-nexcare3`. It checks ports 9099, 8080 and 4400 before starting, imports the latest working export and gives each shutdown a new destination. It refuses an incomplete latest export. The launcher never clears previous folders.

Use PowerShell from the repository root. Install dependencies with `npm ci` before first use.

Terminal 1
```
npm run firebase:start
```
After the emulator is ready, terminal 2:
```
npm run dev
```
Open http://127.0.0.1:5173/ and use the prefilled local credentials for Reception and Head Nurse. Use **All portals** to sign out between roles.

Only on a brand-new setup showing **NEW fictional baseline**, run `npm run firebase:seed` once in terminal 2 before starting Vite. Seeding cannot recover earlier unsaved records.

Stop Vite in terminal 2. In terminal 1 press **Ctrl+C once**. Wait for **Export complete** and shutdown to finish. Windows may report an interrupted process even after a successful export. If needed, run `node scripts/firebase-data.mjs start` directly in PowerShell for the same startup without the outer npm process. Closing the window, pressing Ctrl+C twice or losing power can lose unsaved changes.

## Private snapshots and recovery

While the emulators are running, pause edits and run `npm run firebase:snapshot` from a separate terminal in this project. Wait for **Saved Auth and Firestore snapshot**. If the CLI times out, retry and keep both folders. Each snapshot gets a unique name. Manual snapshots are separate from the latest working export.

Keep `.firebase-local` private. It contains Auth credentials and Firestore data. Both it and temporary `firebase-export-*` folders are Git-ignored. These local copies do not protect against disk failure.

To restore, first snapshot the running session if available, then stop it gracefully. List saved folders and choose a complete export from this project. Run the following in PowerShell, replacing the example folder with the selected name.

```powershell
Get-ChildItem .firebase-local\snapshots -Directory
Get-ChildItem .firebase-local\working -Directory
npm run firebase:start -- snapshots/REPLACE_WITH_FOLDER_NAME
```

Use `working/REPLACE_WITH_FOLDER_NAME` for an earlier shutdown export. Keep Auth and Firestore together so staff IDs still match. Verify a login and a known record before editing. Ctrl+C writes a new working export and leaves the source untouched. The next normal startup uses that new export. To return to the previous session, explicitly select its saved folder the same way.

## Local workflow

For Nurse A through J, replace the lowercase letter in both `nurse-a@nexcare.example` and `nexcare-a`. Ward A has A, B, D and G. Ward B has C, E and H. ICU has F, I and J.

For Doctor A, B or C, use `doctor-a@nexcare.example` and `nexcare-dr-a`, changing the lowercase letter in both. Doctors start without assignments. No ward-wide access is granted.

Pharmacist A uses `pharmacist-a@nexcare.example` and `nexcare-rx-a`. Pharmacist B uses `pharmacist-b@nexcare.example` and `nexcare-rx-b`.

## Patient access

| Fictional registration | Demo email | Demo password |
|---|---|---|
| P-1001 · Sample Patient 01 | patient-a@nexcare.example | nexcare-pt-a |
| P-1002 · Sample Patient 02 | patient-b@nexcare.example | nexcare-pt-b |

When upgrading an older export, run `npm run firebase:seed` once after the persistent emulator starts. The trusted local script verifies the two sample registrations and links each account UID to its own patient ID. It does not enroll arbitrary patients. Login uses pre-provisioned passwords with no OTP or SMS.

Only the current admission is shown. A treating doctor selects **Release readings** in Clinical records to share measurements without nursing notes. Issuing a prescription also releases it to the patient. The optional nurse schedule accepts up to three explicit future dates and times per order. The portal shows local times and the PDF uses UTC. Times are informational and do not confirm administration or trigger external notifications. Keep downloaded fictional PDFs private. They remain on disk after sign-out.

## Staff workflow

1. In Reception → Patient registration, search or register, record manual clinical authorization and send the bed request.
2. In Head Nurse → Bed allocation, review the hospital ID, verify the external placement instruction and allocate a ready bed and confirm inpatient admission. Leave the request waiting if placement is unclear or no suitable bed is ready.
3. In Reception → Admissions, view the confirmation automatically. Notify the ward team separately. Head Nurse opens Ward staffing and assigns the receiving nurse from the matching ward. Reception can view that assignment but cannot edit it. Assigned beds also provides access to bed release.
4. In Head Nurse → Ward staffing, select the treating doctor named by the medical team and confirm the instruction. Repeat to record a change of doctor.
5. In Nurse → Nursing records, choose an active assignment and save the readings. The emulator timestamps each entry at save time. Input limits are prototype data checks. The application does not interpret values or trigger clinical alerts.
6. In Doctor → Clinical records, review the current stay and record notes. In Prescriptions, save a fictional draft. Its author can enter 1–100 whole units and select **Sign and issue** while still assigned. Signing records the authenticated account and server time. Older drafts outside the fictional catalog stay visible but cannot be issued.
7. In Pharmacy → Prescription queue, verify the batch and quantity before dispensing. Each order can be filled once, in full, during the active admission. Stock, the pharmacy order and the doctor's chart update together. Test item X starts with zero stock. Repeating the seed preserves stock counts. Laboratory, medication administration and monitoring remain disconnected.
8. Reassignment or release removes the previous clinician's access. After release, Head Nurse confirms ward readiness in Bed allocation before reuse.

Assignment records and the limited patient admission view update atomically with placements. Observations and notes are append-only under `clinical/{patient}/admissions/{stayId}`. Only the current treating doctor can read notes and draft prescriptions. The current assigned nurse and treating doctor can read original observations. Patients can read only their own released measurements and issued or dispensed prescriptions for the active stay. Pharmacy reads orders in `pharmacyOrders` and stock in `inventory`. It can apply dispensing metadata without reading the chart.

The original beds and admissions in `receptionData/demo` are historical snapshots. Inspect current `wardBeds`, `placements` and private `stays` at http://127.0.0.1:4000/firestore. Refresh preserves records. Shutting down the emulators without export clears their data.

The Doctor Portal does not authorize these manual requests electronically. The prototype rules and demo credentials are for local testing only.
