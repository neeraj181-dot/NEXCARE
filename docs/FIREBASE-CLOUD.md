# NexCare Firebase cloud pilot

## Cloud fall alerts · pending approval

The default `npm run ai:recorded` and `npm run ai:webcam` commands still use the local emulator. The cloud variant sends only a possible-fall alert, source type, timestamp and acknowledgement metadata. It renews a short ward lease with each alert and uses create-only event IDs to deduplicate a recording. Video, frames, poses and patient identifiers stay on the workstation. The detector and model weights are shared with the existing local workflow.

The proposed rules allow one dedicated Firebase Auth identity per ward. The Admin-created `wardDetectorWriters/{uid}` document must contain `uid`, `email`, `ward` and `enabled: true`. The first proposed identity is `detector-ward-a@example.com` for `Ward A`, with no staff profile, clinical access or cloud IAM grant. Provisioned detector credentials are stored in Windows DPAPI-encrypted `.env.cloud-detector-credentials.local` under the workstation operator's Windows account. The cloud detector launcher automatically decrypts the credential for the selected ward in memory with no manual password prompt. Disable the mapping to revoke writer access. Reception cannot assign this role in the app.

After direct approval, verify the current release against `.firebase-test/cloud-activation/detector/pre-detector-active.rules`, deploy only the reviewed detector candidate, and verify the deployed rules before provisioning the Ward A identity with `backend/scripts/cloud-activation/provision-detector.mjs` (dry-run via `--plan`, live via `--confirm-project=nexcare-33d19 --source demo-a`). Existing staff, readiness, clinic records, and activation are outside this rollout. The existing clinic deployment is backed up in the same ignored folder.

From PowerShell, run the launcher directly (or via `npm run` with `--` before flags):

```powershell
Set-Location D:\NexCare
node ai/run-fall-detector.mjs recorded --cloud --source demo-a
# or via npm:
npm run ai:cloud:recorded -- --source demo-a
```

The launcher automatically resolves the Python detector interpreter (`NEXCARE_PYTHON`, `ai\.venv`, or the workstation AI `.venv`), loads the public Firebase Web SDK configuration in `.env.cloud.local`, and decrypts the matching ward credential from `.env.cloud-detector-credentials.local` in memory. The recorded command defaults to the saved fictional clip under `ai/videos`. Keep the cloud portal open on `http://localhost:5175`. In Ward A Nurse → Safety alerts, verify the possible-fall entry, then verify it is denied to a Ward B nurse. Only run the webcam command if you explicitly want a staged live test:

```powershell
node ai/run-fall-detector.mjs webcam --cloud --confirm-webcam --source demo-a --camera-index 0 --preview
# or via npm:
npm run ai:cloud:webcam -- --confirm-webcam --source demo-a --camera-index 0 --preview
```

Use a separate approved identity per additional ward. The fixed source names `demo-a`, `demo-b` and `demo-icu` map to Ward A, Ward B and ICU, respectively. No service account key, hosting deployment or billing change is required.

## Full academic workflow · live rollout

The approved cloud stage is `ready`. It uses the reviewed rules and the localhost launcher with registered-patient activation. Reception, Head Nurse, Nurse, Doctor and Pharmacy use their existing role and assignment boundaries. Patients retain UID-linked access to their own records.

The dedicated emulator suite using the deployed rules passed 92 assertions, including an atomic Reception request, Head Nurse verification and admission, nurse and doctor assignment, recorded observations, prescription issue, pharmacy dispense, discharge and patient-specific access. It also tested rejected cross-role, cross-ward and incomplete writes. Fictional stock was provisioned with create-only transactions. The rollout did not deploy hosting, change billing, import patient data or enable the AI alert bridge.

For any approved full workflow test, compare the active rules to the backed-up deployment first. Keep the current staff and existing patient records. Use create-only fictional stock fixtures and verify their counts. Then set only the readiness status to `ready`, clear `NEXCARE_CLOUD_VERIFICATION`, set `NEXCARE_CLOUD_PROVISIONING_VERIFIED=nexcare-33d19`, and retain `NEXCARE_CLOUD_ACTIVATION=registered-patients`. Restart `npm run dev:cloud` under the authorized Windows operator. Test role views and record writes separately before calling the live workflow complete. To close the broader phase, restore the saved `reception-admission` marker and matching launcher settings.

The workstation pilot targets Firebase project **nexcare-33d19**, Web app **NEXCARE Web**, and Cloud Firestore **(default)** in Native mode, Standard edition, in **nam5**. The normal NexCare workflow uses the saved local emulator.

## Reception admission and bed allocation · active rollout (`reception-admission`)

The active `reception-admission` stage restores the full Reception (`Patient registration`, `Admissions`, `Assigned beds`) and Head Nurse (`Overview`, `Bed allocation`, `Ward staffing`) workflows alongside multi-patient registration and registered-email self-activation. Patient registrations go to `patientRegistrations/{id}` with confirmed email lookup, Reception can send independent inpatient bed requests (`stays/{id}` + `placements/{patient}`) without selecting a department or doctor, and Head Nurse verifies ward/ICU placement, approves recommended beds or manually selects from the 7 ready `wardBeds` (`A-101`–`A-103`, `B-101`–`B-102`, `ICU-01`–`ICU-02`), and confirms admissions while updating notifications on both portals. Unrelated clinical operations (`nurse`, `doctor`, `pharmacy` clinical records, prescriptions, dispensing, and discharge) remain closed at Firestore rules (`role() == ''` outside `reception`, `head-nurse`, and `patient`).

### Active settings and manual operator launch

Deployed ruleset: `nexcare-33d19` active `cloud.firestore` release from `.firebase-test/cloud-activation/admission/firestore.rules` (backed up prior release `projects/nexcare-33d19/rulesets/b9236c01-2aa2-4204-bb7d-2d49af11afa2` in `.firebase-test/cloud-activation/admission-checkpoint/`). `nexcareMeta/readiness.status` is set to `reception-admission`, and ignored `.env.cloud.local` uses:

```dotenv
NEXCARE_CLOUD_VERIFICATION=reception-admission
NEXCARE_CLOUD_ACTIVATION=registered-patients
```

`NEXCARE_CLOUD_PROVISIONING_VERIFIED` remains blank, and `NEXCARE_CLOUD_ACTIVATION_INBOX` / `NEXCARE_CLOUD_ACTIVATION_PATIENT_ID` remain unset so activation always uses the patient's own saved registration email. Start the cloud pilot from PowerShell on the workstation with the existing Firebase CLI sign-in:

```powershell
Set-Location D:\NexCare
npm run dev:cloud
```

Open [Reception sign-in](http://localhost:5175/#/login) with the existing Reception account. Enter fictional details and an unused inbox you control, confirm the email, and save. Record the assigned Hospital ID. Skip admission if you are testing registration and activation only. Sign out, open [patient activation](http://localhost:5175/#/patient/activate), enter the Hospital ID and request one link. Check receipt in the saved inbox as the delivery result. On the same computer, open the link, verify email, and choose a password privately. Then sign in with the registered email and new password and confirm the Patient portal opens. Verify delivery and password login independently. Stop the local server when it is no longer needed. If rollback is approved, restore the previous immutable rules release and saved marker and launcher settings. Preserve any registrations or Auth accounts already created.

### Isolated verification

The final normal integration suite passed two concurrent registrations, per-patient destination lookup, duplicate and wrong-email rejection, pre-activation correction, expiry and replay checks, password login, and cross-patient access denial. It verified that admission writes stay closed in registration mode and work for an enrolled patient in a separately enabled `ready` stage. The React browser suite registered two patients through Reception and logged the second into the Patient portal using their own simulated link. The prior single-patient emulator suite and local readiness and bed-matching checks also passed.

The normal integration suite uses the dedicated Auth port 39099 and Firestore port 38080, with the `demo-nexcare3-activation` project. It never sends real mail. From `D:\NexCare`, with the generated normal emulator config:

```powershell
firebase emulators:exec --config .firebase-test/cloud-activation/normal/firebase.emulator.json --project demo-nexcare3-activation --only auth,firestore 'node backend/scripts/cloud-activation/verify-registration-emulator.mjs'
```

## Startup

From separate PowerShell terminals:

```powershell
Set-Location D:\NexCare
npm run firebase:start
```

```powershell
Set-Location D:\NexCare
npm run dev
```

Open [local NexCare](http://localhost:5173/). For the separate cloud shell:

```powershell
Set-Location D:\NexCare
npm run dev:cloud
```

Open [cloud sign-in](http://localhost:5175/#/login). Vite binds to loopback on port 5175. Cloud Auth uses an in-memory session, so reloading signs the user out. The verified Web SDK settings and the current one-patient verification settings are in ignored `.env.cloud.local`. The final readiness flag remains unset. Keep Firebase Admin credentials, handoff data and activation settings out of source and chat.

## Cloud preflight and staff rollout

| Read-only check | Result |
| --- | --- |
| Project and Firestore | Authenticated CLI confirmed the default database and the registered Web app. |
| Firebase Authentication | At staff preflight, Email/Password was enabled and Email Link was disabled. Both `localhost` and the project's Firebase Auth domain were authorized. Firebase Auth signup alone provides no NexCare role. |
| Fictional staff identities | Preflight found no email collisions across the nine directory entries. The postcheck returned ten Auth accounts, including the original account with its state unchanged. |
| Firestore inventory | Preflight found an empty database and zero composite indexes. The approved rollout replaced the older `users`-based rules, and read-back verified the active rules match the reviewed candidate. The database now contains the readiness marker, nine staff profiles, and seven roster records. The audit found no clinical collections. |
| Admin access | Read-only checks confirmed that the existing Firebase CLI sign-in can also authenticate both Admin SDKs for the staff workflow. A private workstation operator script keeps the short-lived access token in memory. The standalone provisioning command uses ADC. |

The signed-in CLI principal is the sole direct project owner. The project has one registered Web app and one Firestore database. The owner confirmed the original Auth account as an earlier NexCare test identity. The original Firestore rules were saved verbatim and matched the earlier review. The local, ignored rollback checkpoint and instructions are under `.firebase-test/cloud-rules`.

All nine fictional staff accounts passed live verification through the unified login page. Each reached its assigned route and was denied another portal. Firestore served the matching staff and roster records and denied access to a different staff identity and clinical paths. Sign-out blocked access to the previous route, and a page reload required a fresh login. The three nurse rosters matched Ward A, Ward B, and ICU. Billing remains disabled.

## Candidate security rules

Generate the review copy and the separate deploy config from the workspace root:

```powershell
$reviewDir = Join-Path $PWD '.firebase-test/cloud-rules'
New-Item -ItemType Directory -Force -Path $reviewDir | Out-Null
$rules = node backend/scripts/cloud-activation/review-rules.mjs
if ($LASTEXITCODE -ne 0) { throw 'Cloud rules generation failed.' }
[IO.File]::WriteAllLines((Join-Path $reviewDir 'firestore.rules'), [string[]]$rules)
'{"firestore":{"rules":"firestore.rules"}}' | Set-Content -LiteralPath (Join-Path $reviewDir 'firebase.deploy.json') -Encoding ascii
node backend/scripts/provision-staff.mjs --target=cloud-plan
```

The cloud candidate requires an operator-created pilot profile tied to the Auth UID and email. Nurse and doctor record access follows their current assignments, with a ward match for nurses. Patients need verified email, a matching patient roster and a private hospital-ID binding. The candidate preserves the atomic prescription and discharge transitions and limits alert acknowledgements to a nurse in the matching ward. The readiness document exposes four rollout fields through a single document read. Clients cannot write readiness, roles, rosters, bindings, activation state or alert events.

The local prototype registry authorizes updates by list size. The revised cloud candidate only allows the trusted receptionist to create the one `P-1001` registration in `patient-verification`. It checks the record schema, requires an email, and denies client replacement, deletion, and second registrations. Cloud prescription issue still checks stock expiry, and handwritten dispensing requires a matching medicine line approved by the doctor. The local Reception workflow keeps its existing rules and form behavior.

### Isolated rules verification

The security suite uses `demo-nexcare-cloud-rules` on Firestore loopback port 28080 and constructs fictional fixtures in memory. It covers UID-linked roles, cross-ward access, patient ownership and email proof, prescription issue and dispensing, atomic discharge, and alert acknowledgement. It also verifies the cloud rollout states.

Verification passed 54 local-rule assertions and 68 cloud-candidate assertions. A separate Auth and Firestore emulator session passed patient email proof, password login, ownership, replay, expiry, concurrent setup and request throttling. The React build passed with a bundle-size advisory. Live patient email delivery and clinical query indexes remain unverified.

Start a fresh Firestore emulator process for each mode, using the installed emulator JAR:

```powershell
$jar = Join-Path $env:USERPROFILE '.cache/firebase/emulators/cloud-firestore-emulator-v1.22.0.jar'
java -jar $jar --host 127.0.0.1 --port 28080 --websocket_port 29150 --project_id demo-nexcare-cloud-rules --single_project_mode true --single_project_mode_error true --rules backend/firestore.rules
```

In a second terminal from `D:\NexCare`, run:

```powershell
node backend/scripts/cloud-activation/verify-rules.mjs local
```

Stop only that temporary Java process. Repeat with `--rules .firebase-test/cloud-rules/firestore.rules` and run `node backend/scripts/cloud-activation/verify-rules.mjs candidate`. No emulator export is needed.

## Approval 1 · Rules and nine staff accounts

Review the generated candidate against the active rules in [Firestore Rules](https://console.firebase.google.com/project/nexcare-33d19/firestore/rules). Approve replacing the default database rules and creating the nine directory identities. Confirm that no existing integration depends on the older rules. Recheck the database, Auth account collisions, and the exact project before any writes.

After approval and with a supported Node version, install the Admin dependencies and configure ADC for the authorized operator. An installed Google Cloud CLI can establish operator ADC with `gcloud auth application-default login`. Verify access before provisioning. Prefer keyless ADC. The Admin lockfile includes some modules that declare Node 24.12 or newer.

```powershell
npm ci --prefix backend/scripts/cloud-activation --ignore-scripts --no-audit --no-fund
firebase deploy --only firestore:rules --config .firebase-test/cloud-rules/firebase.deploy.json --project nexcare-33d19
```

Confirm the active release matches the candidate. In [Firestore Data](https://console.firebase.google.com/project/nexcare-33d19/firestore/data), create `nexcareMeta/readiness` with exactly these fields:

| Field | Type | Value |
| --- | --- | --- |
| projectId | string | nexcare-33d19 |
| schemaVersion | number | 2 |
| environment | string | fictional-pilot |
| status | string | staff-verification |

Run the approved provisioning command in a shell without Firebase emulator variables:

```powershell
node backend/scripts/provision-staff.mjs --target=cloud --confirm-project=nexcare-33d19
```

The provisioner reserves random UIDs, stores generated passwords in the Windows current-user encrypted `.env.cloud-staff-credentials.local` handoff, creates Auth accounts disabled, creates the trusted profiles and rosters with create-only writes, then enables the accounts. A rerun uses the existing encrypted handoff and refuses unrelated or inconsistent accounts. Keep that file on the provisioning workstation and transfer credentials privately through an approved password manager. The fictional `example.com` staff addresses are sign-in identifiers and cannot receive recovery mail for this pilot.

On the provisioning workstation, this copies one selected initial password to the local Windows clipboard without printing it. Run it in your own PowerShell from `D:\NexCare` under the same Windows account that provisioned the staff. Paste into the password manager or the NexCare login form, then clear the clipboard.

```powershell
Add-Type -AssemblyName System.Security
$selectedStaff = Read-Host 'Fictional staff email'
$encodedHandoff = Get-Content -LiteralPath .env.cloud-staff-credentials.local -Raw
$clearHandoff = [Security.Cryptography.ProtectedData]::Unprotect(
  [Convert]::FromBase64String($encodedHandoff), $null,
  [Security.Cryptography.DataProtectionScope]::CurrentUser)
$entry = ([Text.Encoding]::UTF8.GetString($clearHandoff) | ConvertFrom-Json).accounts |
  Where-Object email -EQ $selectedStaff
if (@($entry).Count -ne 1) { throw 'Choose a single fictional staff email from the directory.' }
Set-Clipboard -Value $entry.password
Remove-Variable entry,clearHandoff,encodedHandoff
```

Set `NEXCARE_CLOUD_VERIFICATION=staff-verification` in ignored `.env.cloud.local`, leave `NEXCARE_CLOUD_PROVISIONING_VERIFIED` blank and restart Vite. Use the unified login page for every account. Reception must open `#/reception/patient-registration`. Head Nurse, Nurse, Doctor and Pharmacy must open their own `#/ROLE/overview` routes. Verification shows the routed role without loading clinical data. Verify the three nurses' Ward A, Ward B and ICU rosters separately, and confirm a manual navigation to another portal shows the role mismatch. Record only account name, expected role, observed route and result.

## Approval 2 · One fictional patient and one designated inbox

The revised candidate passed 79 Firestore authorization assertions. The isolated browser test passed the Reception registration form, the Firebase Auth emulator handler callback to `http://localhost:5175/#/patient/activate`, removal of the callback query from the browser URL, one-time password setup, patient routing, UID binding, and denied access to another patient. The separate service suite passed expiry, replay, concurrent setup, throttling, and draft and private record denial. The Auth emulator does not deliver real email.

The replacement inbox was verified unused in Firebase Auth and recorded privately in `.env.cloud.local`. Preflight also confirmed that no pilot registration or binding existed. The workstation service will use the configured inbox only when it matches the single Reception registration. The earlier Auth account remains outside the activation workflow.

The approved rules-only deployment is active in `nexcare-33d19`. It permits one Reception registration and continues verified staff access to their own profiles and rosters. The prior active rules and staff marker are saved locally in `.firebase-test/cloud-activation/patient-checkpoint`. No app hosting is required.

Email Link is temporarily enabled in [Sign-in method](https://console.firebase.google.com/project/nexcare-33d19/authentication/providers). Email/Password remains enabled, and `localhost` is authorized. Firebase's managed handler uses the project domain and passes the action code to the local callback. Keep NexCare running on port 5175 when opening the link. This pilot allows one setup-link attempt, within Firebase's documented five-per-day Spark limit. [Firebase email-link setup](https://firebase.google.com/docs/auth/web/email-link-auth) [Firebase Auth limits](https://firebase.google.com/docs/auth/limits)

The readiness document is set to `patient-verification` for the test window. The phase permits staff sign-in and verification as before, and the receptionist gets the registration form. Clinical staff access remains closed. The following values are already configured in ignored `.env.cloud.local`:

```dotenv
NEXCARE_CLOUD_VERIFICATION=patient-verification
NEXCARE_CLOUD_ACTIVATION=fictional-pilot
NEXCARE_CLOUD_ACTIVATION_PATIENT_ID=P-1001
NEXCARE_CLOUD_ACTIVATION_INBOX=<approved-test-inbox>
```

Live readiness verification opened the Reception registration form and the patient activation form without submitting either. The patient record, email delivery and password setup are the operator’s manual test.

The trusted local server uses the existing authorized Firebase CLI sign-in. Its installed CLI path is already set in the ignored cloud settings. The operator token stays on the server. Start the test from PowerShell:

```powershell
Set-Location D:\NexCare
npm run dev:cloud
```

Sign in as Reception and register one fictional patient using the approved unused inbox, a fictional name, and a synthetic phone such as `2025550100`. The form creates `P-1001` and sends nothing. Sign out, open [patient activation](http://localhost:5175/#/patient/activate), enter `P-1001`, and request the link once. Open it on the same PC. Keep the URL and action code private. The service reserves one UID, validates Firebase email proof against that UID and the approved inbox, and uses hashed 15-minute challenges and one-time setup sessions. Choose a unique password of at least 15 characters, then verify that email and password open the Patient portal. An admission or prescription is outside this live registration test. The isolated fixture suite covers access to those records. If setup stalls, inspect the reserved UID, activation state and binding before recovery. Never send a second link without a new approval.

After the test, stop the launcher with Ctrl+C and run:

```powershell
node .firebase-test/cloud-activation/patient-rollout.mjs --close nexcare-33d19
```

This restores the `staff-verification` marker and local launcher, disables Email Link, and preserves any test identity or records you created. If the rules replacement must be rolled back, use the immutable release reference in `patient-checkpoint/staff-state.json` and the exact backed-up `staff-active.rules`. The previous pre-staff rollback checkpoint is separate.

## Final readiness and alerts

Before switching to `ready`, verify the live rules and allowed/denied query shapes, including nurse and doctor assignment filters, patient prescription status filters and ordered ward alerts. Confirm the required indexes in the actual database. The Firestore emulator does not validate cloud composite index requirements. Confirm the approved fictional pilot fixtures, staff routes and patient activation results. Then set `nexcareMeta/readiness.status` to `ready`, clear `NEXCARE_CLOUD_VERIFICATION`, set `NEXCARE_CLOUD_PROVISIONING_VERIFIED=nexcare-33d19` and restart the cloud launcher. Remove the activation settings after the one-inbox pilot is verified if further activation is out of scope. The operator can close access by changing or removing the server marker.

The Python model and local bridge keep their emulator configuration. A separate cloud bridge would need an authenticated producer, a server-owned ward/source allowlist, constrained writes of validated synthetic events, deduplication, retention and audit logging. Cloud credentials should belong to the bridge's own least-privilege service identity. An Admin SDK writer bypasses client Security Rules, so the bridge must enforce its own write and ward boundaries. [Firestore server access](https://firebase.google.com/docs/firestore/security/test-rules-emulator)
