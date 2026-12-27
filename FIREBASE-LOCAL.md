# NexCare 3 local inpatient handoff

Reception, Head Nurse, Nurse, Doctor, Pharmacy and Patient use local Firebase Auth and Firestore emulators. Use fictional records only. The local baseline was created from the demo seed.

## Daily startup and shutdown

Use the saved-data launcher below for project `demo-nexcare3`. It uses Firebase CLI 15.0.0, checks Auth (9099), Firestore (8080), the hub (14410) and Emulator UI (14000), imports the newest verified working export or snapshot and gives each shutdown a new destination. Do not run a raw `firebase emulators:start` command. It can start an empty session without automatic saving.

PowerShell terminal 1:
```
cd D:\NEXCARE3
npm run firebase:start
```
Wait for **NexCare ready** after the Firebase banner. **NexCare already running** means a verified backend is available and the command did not launch another copy. If the frontend is already running, use its existing tab. Otherwise open terminal 2.
```
cd D:\NEXCARE3
npm run dev
```
Open http://127.0.0.1:5173/ and select **Get Started**. Enter the locally provisioned credentials for Reception and Head Nurse. Use **All portals** to sign out between roles.

Only for a new installation with no working data or snapshots, explicitly run `npm run firebase:new` instead of `npm run firebase:start`. This starts an empty local suite and provisions the fictional accounts once. Do not seed during a normal restart. If an export is incomplete, preserve it and choose a known-good snapshot below.

### If sign-in fails

- **Unavailable** means the local services have not answered. Check terminal 1 and wait for the NexCare readiness message. Start the saved-data launcher if it is stopped.
- **Empty, incomplete or incompatible** means the local checks could not verify a matching project and demo records. If a session contains edits, snapshot it before stopping. If the snapshot command refuses the session, keep it running until its data can be backed up from the owning project. Stop only a verified conflicting session using Ctrl+C in its terminal. Keep the configured ports.
- **Wrong portal** means authentication succeeded but the role did not match. Choose the correct portal. **Check your demo email and password** means authentication failed. Use the locally provisioned password for the selected fictional account.
- The development server checks Firebase at startup and again at sign-in. After upgrading from an older Vite process, restart Vite once with `npm run dev` to enable the new checks. The endpoint returns only readiness status. Standalone static builds do not run this development middleware.

Stop Vite in terminal 2. In terminal 1 press **Ctrl+C once**. Wait for **Export complete** and shutdown to finish. Windows may report an interrupted process even after a successful export. If needed, run `node scripts/firebase-data.mjs start` directly in PowerShell for the same startup without the outer npm process. Closing the window, pressing Ctrl+C twice or losing power can lose unsaved changes.

## Private snapshots and recovery

While the emulators are running, pause edits and run `npm run firebase:snapshot` from a separate terminal in this project. Wait for **Saved Auth and Firestore snapshot**. If the CLI times out, retry and keep both folders. Each snapshot gets a unique name. The launcher also checkpoints automatically every 30 seconds after Firebase is ready. If Windows blocks the final export rename, the launcher copies the exact temporary export and verifies its files. The next startup selects the most recent valid backup. Do not force-close the terminal: a hard interruption can lose changes since the last completed checkpoint.

Keep `.firebase-local` private. It contains Auth credentials and Firestore data. Both it and temporary `firebase-export-*` folders are Git-ignored. These local copies do not protect against disk failure.

To restore, first snapshot the running session if available, then stop it gracefully. List saved folders and choose a complete export from this project. Run the following in PowerShell, replacing the example folder with the selected name.

```powershell
Get-ChildItem .firebase-local\snapshots -Directory
Get-ChildItem .firebase-local\working -Directory
npm run firebase:start -- snapshots/REPLACE_WITH_FOLDER_NAME
```

Use `working/REPLACE_WITH_FOLDER_NAME` for an earlier shutdown export. Keep Auth and Firestore together so staff IDs still match. Verify a login and a known record before editing. Ctrl+C writes a new working export and leaves the source untouched. The next normal startup uses the newest complete export or snapshot. To return to the previous session, explicitly select its saved folder the same way.

## Local workflow

Fresh fictional emulator accounts use passwords derived from a private seed secret, never committed to this repository. Set a strong secret in your private PowerShell terminal before running the new-installation seed. Keep it out of files and repositories. Do not reseed an existing export using a different secret.

```powershell
$env:NEXCARE_SEED_SECRET = Read-Host 'Enter your private local test seed secret (16+ characters)'
npm run firebase:new
```

For a fresh seed, get the password of a particular fictional account locally in a terminal with the same secret set:

```powershell
node scripts/local-demo-password.mjs nurse-a@nexcare.example
```

Use reception@nexcare.example, head-nurse@nexcare.example, nurse-a through nurse-j, doctor-a through doctor-c, pharmacist-a or pharmacist-b, and patient-a or patient-b with the corresponding local password. Patient test records are synthetic fixtures only. Existing exports retain their previously provisioned credentials; no reset or reseed is required to restart them. The web client never includes seed secrets or prefilled passwords.

## Patient access

Patients sign in using their linked fictional account email or hospital ID. New patients receive a separate account activation flow.

### First-time patient activation

1. In Reception, register a fictional patient with a unique email address and note the hospital-issued patient ID. Patients without a recorded email can still be registered.
2. Go to Patient sign-in, choose **Activate your account**, and enter the patient ID. A request always shows the same confirmation.
3. In PowerShell, retrieve the pending link for the fictional address from the local Auth emulator. Replace the sample address below with the one used in Reception. Open the returned link in a browser with NexCare running.

   ```powershell
   $outbox = Invoke-RestMethod 'http://127.0.0.1:9099/emulator/v1/projects/demo-nexcare3/oobCodes'
   $outbox.oobCodes | Where-Object { $_.email -eq 'fictional-patient@nexcare.example' -and $_.requestType -eq 'EMAIL_SIGNIN' } | Select-Object -ExpandProperty oobLink
   ```

4. Choose **Verify email**, set a password, and return to Patient sign-in. Links expire after 15 minutes and work once. The completion screen returns the patient to sign-in using the hospital-issued ID and chosen password.

The emulator queues links locally without delivering email. The activation service runs with the existing local Vite server or local preview. It links only the verified Firebase account to the registered patient record.

### Real email delivery test

This opt-in developer test uses a separate Firebase Auth app and a separate local port. Regular NexCare and its emulator activation remain available on port 5173. The test uses `DEMO-EMAIL-01`, which is independent of demo patient records. It does not read or write either Firestore instance.

Configure the ignored `.env.email-test.local` file with the test inbox and the Firebase Web SDK settings. The required names are `NEXCARE_EMAIL_TEST_INBOX`, `NEXCARE_EMAIL_TEST_API_KEY`, `NEXCARE_EMAIL_TEST_AUTH_DOMAIN`, `NEXCARE_EMAIL_TEST_PROJECT_ID`, and `NEXCARE_EMAIL_TEST_APP_ID`. The Firebase project must have Email/Password and Email link sign-in enabled, with `localhost` in Authorized Domains.

1. Run `npm run email:test` from `D:\NEXCARE3` and open `http://localhost:5174/email-activation-test/`.
2. Enter `DEMO-EMAIL-01` and click **Request activation link**. The result uses a generic message. Only the configured inbox is eligible, and another send is allowed after one minute.
3. Open the link from that inbox on the same computer within 15 minutes. Keep the email-test terminal running, and re-enter the inbox address on the verification page.
4. Set a test password. Firebase may create the cloud test user when the email link is verified. The test signs the user out after setting the password. This account cannot sign into the local portals.

The actual send and link redemption are manual. Use an inbox reserved for this test. A production activation flow would need separate server-side patient eligibility and account mapping, authorization rules, auditing, and end-to-end validation.

Only the current admission is shown. A treating doctor selects **Release readings** in Clinical records to share measurements without nursing notes. Issuing a prescription also releases it to the patient. The optional nurse schedule accepts up to three explicit future dates and times per order. The portal shows local times and the PDF uses UTC. Times are informational and do not confirm administration or trigger external notifications. Keep downloaded fictional PDFs private. They remain on disk after sign-out.

## Staff workflow

1. In Reception → Patient registration, search or register, record manual clinical authorization and send the bed request.
2. In Head Nurse → Bed allocation, review the hospital ID and verify the external placement instruction. After verification, NexCare recommends the first ready, unoccupied bed in the approved ward and room, using room and bed ID order. Select **Allocate recommended bed and admit**, or choose another eligible bed from the list or map and confirm it. The recommendation updates as beds change, and the final transaction checks the current placement and occupancy. Leave the request waiting if placement is unclear or no suitable bed is ready.
3. In Reception → Admissions, view the confirmation automatically. Notify the ward team separately. Head Nurse opens Ward staffing and assigns the receiving nurse from the matching ward. Reception can view the assignment and discharge status.
4. In Head Nurse → Ward staffing, select the treating doctor named by the medical team and confirm the instruction. Repeat to record a change of doctor.
5. In Nurse → Nursing records, choose an active assignment and save the readings. The emulator timestamps each entry at save time. Input limits are prototype data checks. The application does not interpret values or trigger clinical alerts.
6. In Doctor → Clinical records, review the current stay and record notes. In Prescriptions, save a fictional draft. Its author can enter 1–100 whole units and select **Sign and issue** while still assigned. Signing records the authenticated account and server time. Older drafts outside the fictional catalog stay visible but cannot be issued.
7. In Pharmacy → Prescription queue, verify the batch and quantity before dispensing. Each order can be filled once, in full, during the active admission. Stock, the pharmacy order and the doctor's chart update together. Test item X starts with zero stock. Repeating the seed preserves stock counts. In Nurse → Nursing records, the assigned nurse can open a dispensed order, enter the units actually given and confirm administration. The record stores the nurse and server time. The total recorded cannot exceed the dispensed quantity. Schedules and dispensing never create an administration record. Laboratory and clinical monitoring remain disconnected.
8. Reassignment or discharge removes the previous clinician's active access. After discharge, Head Nurse confirms ward readiness in Bed allocation before reuse.

### Discharge

1. In the assigned Doctor's **Discharge** screen, choose the current admission and write the fictional discharge summary and follow-up instructions. Authorizing the discharge saves both sections and the doctor's audit information.
2. The assigned Nurse chooses the admission under **Discharge**. Review each pending checklist item and explicitly confirm readiness. The checklist records a human review, including coordination of outstanding orders. It does not mark any order or care task complete in another portal.
3. In Head Nurse → **Discharge**, choose the admission. After recording that the patient has left the ward, finalize the discharge. The bed changes to **Awaiting cleaning** and active assignments close together. Use **Confirm ready** in Bed allocation only after the bed is ready for reuse.
4. Reception → **Admissions** shows completed discharges. Pharmacy retains any unfilled orders and labels them as belonging to a discharged stay. The patient opens **Discharge history** to see and download the released summary and review previously released observations and issued prescriptions. Inpatient reminders stop for a discharged stay.

Existing releases from before the discharge workflow are kept as historical records. They have no clinician-entered discharge summary unless one was created through this workflow. The system does not generate instructions, cancel outstanding orders, or support amending a signed summary.

Assignment records and the limited patient admission view update atomically with placements. Observations and notes are append-only under `clinical/{patient}/admissions/{stayId}`. Only the current treating doctor can read notes and draft prescriptions. The current assigned nurse and treating doctor can read original observations. Patients can read only their own released measurements and issued or dispensed prescriptions for the active stay. Pharmacy reads orders in `pharmacyOrders` and stock in `inventory`. It can apply dispensing metadata without reading the chart.

The original beds and admissions in `receptionData/demo` are historical snapshots. Inspect current `wardBeds`, `placements` and private `stays` at http://127.0.0.1:14000/firestore. Refresh preserves records. Shutting down the emulators without export clears their data.

The Doctor Portal does not authorize these manual requests electronically. The prototype rules and demo credentials are for local testing only.

## Nurse ward safety demo

Start the saved-data emulator and frontend as described above. The bridge runs as a separate Python process using the copied project-relative detector environment and existing trained model weights (`yolo11n-pose.pt` and `fall_pose_model.pt`) in `.\Ai patient recognitation`. Recorded replay does not open a camera. Neither mode displays, saves, or uploads frames, or uses OCR, face recognition, or patient identity. All alerts are fictional local demo events requiring human verification.

Run the recorded fictional video test using the project launcher or PowerShell command:

```powershell
cd D:\NEXCARE3
npm run ai:recorded
```

Or invoke the Python bridge directly with project-relative paths (note `--detector-dir` now defaults to `.\Ai patient recognitation` and can still be overridden explicitly):

```powershell
cd D:\NEXCARE3
$detector = '.\Ai patient recognitation'
& "$detector\.venv\Scripts\python.exe" -B scripts/fall-alert-bridge.py --detector-dir "$detector" --source demo-a --video "$detector\videos\Actor_falling_in_hospital_ward_aa656199.mp4"
```

Open the Nurse Portal as Nurse A (or Head Nurse → Safety alerts) and choose **Safety alerts**. `demo-a` maps to Ward A, `demo-b` to Ward B, and `demo-icu` to ICU (`--source demo-b` or `--source demo-icu`). The overview shows the count among the latest 50 alerts for the signed-in nurse's ward. The page distinguishes recorded replay, live camera tests, and disconnected monitoring. The source holds one lease per ward, clears it on exit, and stops being shown as active within 15 seconds after loss of the heartbeat. Acknowledgment records that a ward nurse saw the alert.

For an opt-in controlled staged test only (when ready to show a prerecorded clip or safe demonstration to the camera; never ask anyone to physically fall), explicitly select a local camera index and confirm. Add `--preview` to open a local OpenCV preview window on the same stream (shows live frame, detector overlays, ward, monitoring/possible-fall status, and confirmed alert result; press `Q`, `Esc`, close the window, or `Ctrl+C` to stop and release the camera).

```powershell
node scripts/run-fall-detector.mjs webcam --confirm-webcam --source demo-a --camera-index 0 --preview
# or via npm:
node scripts/run-fall-detector.mjs webcam --confirm-webcam --source demo-a --camera-index 0 --preview
```

To try the same Firestore and dashboard path without running the model, send a synthetic event. Repeating the command with the same `$event` keeps one alert and preserves its acknowledgment. Replaying the same clip also deduplicates its detected episodes by clip hash (`Already recorded: ...`) within that ward.

```powershell
$event = [guid]::NewGuid()
& "$detector\.venv\Scripts\python.exe" -B scripts/fall-alert-bridge.py --source demo-a --synthetic $event
```

The bridge writes directly to the loopback emulator. Firestore rules limit browser reads and acknowledgments to the authenticated nurse's roster ward. The test feed is for fictional data only.
