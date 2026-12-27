# NexCare Firebase cloud pilot

The Firebase CLI identified `projects/nexcare-33d19/databases/(default)` as Cloud Firestore Standard edition, Native mode, in `nam5`. This was a metadata read. The deployed rules, application records, and activation service have not been verified. The independent email delivery test remains available separately.

## Local launch

Keep using `npm run firebase:start` and `npm run dev` for the saved emulator application. To open the cloud pilot, run `npm run dev:cloud` from `D:\NexCare`, then open [localhost:5175](http://localhost:5175/). The separate process uses the public Web SDK values `NEXCARE_CLOUD_API_KEY`, `NEXCARE_CLOUD_PROJECT_ID`, `NEXCARE_CLOUD_AUTH_DOMAIN`, and `NEXCARE_CLOUD_APP_ID` from ignored `.env.cloud.local`.

The cloud pilot uses the same six portal layouts and a distinct, in-memory Firebase Auth session. A page reload requires sign-in again. Cloud sign-in uses email and password. The regular production build still targets the local workflow.

Leave `NEXCARE_CLOUD_PROVISIONING_VERIFIED` blank until the approved fictional pilot is ready. After operator review it must equal `nexcare-33d19`. The app then expects a server-confirmed `nexcareMeta/readiness` document with `projectId: 'nexcare-33d19'`, `schemaVersion: 2`, `environment: 'fictional-pilot'`, and `status: 'ready'`. Missing, denied, or incompatible metadata blocks sign-in. The candidate rules grant only a single-document read of that exact four-field document. Treat it as the final operational switch after independent rules verification.

## Rules and provisioning review

The repository rules cover the emulator prototype. Review the active cloud rules and data namespaces before any replacement or writes. Verify unauthenticated denial for every clinical collection, default denial for unmatched paths, and client denial of writes to staff roles, rosters, activation state, and the readiness document.

| Role or boundary | Required validation before cloud use |
| --- | --- |
| Reception and Head Nurse | Keep the registration and stay aggregates restricted to Reception. Verify minimal placement data for Head Nurse and test transaction invariants for admission, duplicate bed allocation, release, and staffing. Review splitting `receptionData/demo` before data volume or access needs grow. |
| Nurse and ward alerts | Match Auth UID, canonical roster email, current assignment and ward. Verify both historical records and alerts deny cross-ward access. Confirm that only a matching nurse can acknowledge and that a client cannot originate an alert. The current detector bridge stays on its emulator paths. |
| Doctor and Pharmacy | Check current doctor assignment for records and drafts. Only issued orders enter the Pharmacy queue. Test inventory changes and blocked repeat dispensing against cloud rules and indexes. |
| Patient | The candidate requires `email_verified`, matching UID and email in `patientRoster`, and a matching trusted binding for the hospital ID. Existing active-stay and released-history checks still apply. Verify that drafts, private notes, and another patient's records are denied. Existing cloud patient accounts would need individually reviewed bindings before this rule change. |
| Queries | Validate deployed indexes on the actual cloud database for nurse and doctor assignment filters, issued prescription filters, and the timestamp-ordered records and alerts. |

With separate approval, first inspect and preserve existing resources in the project. Prepare an idempotent fictional pilot with six individually provisioned Auth identities on approved test inboxes, trusted `staff/{uid}` roles and role rosters, and a minimal set of fictional wards, beds, registration records and stock. Preserve all existing documents and Auth accounts. Never import the emulator export, demo passwords, previous email-test account, or real patient data. Verify negative access cases and approved workflow writes before enabling the readiness record.

## First-time cloud activation

The trusted server runs on this workstation alongside the cloud pilot at `http://localhost:5175`. Private Firebase Admin operations use Application Default Credentials (ADC). The server calls Firebase Auth to issue and redeem the email link. The approved inbox must be unused by other Auth accounts in this project. A prior standalone email-test account is never adopted or overwritten automatically.

- Reception records the fictional patient's hospital ID and email in the existing registry. The server only accepts one operator-approved ID and inbox and rejects duplicate registration matches. Activation requests always return the same acknowledgement.
- The link contains an opaque challenge. The challenge and setup session each expire after 15 minutes and are stored only as hashes. Redeeming the Firebase code must produce an email-verified token for the reserved UID. The server enforces a shared 20-request-per-minute limit and allows one outstanding link for the pilot patient.
- Password setup claims the session once. The server checks the account, sets its password, then atomically creates the patient role, roster and hospital-ID binding. If a write fails ambiguously after the session is claimed, the account stays locked for operator review. Inspect the reserved UID, account state, binding and roster before any recovery. Avoid blindly clearing the lock or changing an existing account.

### Review before enabling

1. Reauthenticate the Firebase CLI and separately confirm ADC for the approved operator. Inspect the current Auth settings, deployed rules and indexes, database usage, and existing documents/accounts. Confirm the Firebase password policy and that the approved inbox is free. Keep the test on the same PC so its callback reaches port 5175.
2. Run `node backend/scripts/cloud-activation/review-rules.mjs` to print the candidate. Compare with both the local rules and the currently deployed rules. The generator only adds the readiness exception, explicit client denial for the three server-only collections, and verified email plus by-UID and by-patient binding checks. It preserves existing role rules from the local source. Review any differences against the deployed rules before approving a rollout.
3. After approval, provision only the fictional staff identities and records needed for the pilot, including the Reception registry document and one new fictional patient. Keep the cloud gate closed until candidate rules, necessary indexes, and the data target have been verified. Never import an emulator export.
4. Install the server-only dependencies with `npm ci --prefix backend/scripts/cloud-activation --ignore-scripts`. In ignored `.env.cloud.local`, set `NEXCARE_CLOUD_ACTIVATION=fictional-pilot`, `NEXCARE_CLOUD_ACTIVATION_PATIENT_ID`, and `NEXCARE_CLOUD_ACTIVATION_INBOX` only after provisioning review. Add the existing review flag described above. Launch `npm run dev:cloud`, open `http://localhost:5175/#/patient/activate`, and manually request and open the link. No activation request runs during startup.

The workstation server has no hosted compute charge. Actual cloud use consumes Firestore reads and writes, including quota-limiter transactions and security-rule document lookups, and Firebase Auth email-link and sign-in quota. Check the project's current plan, usage and email-link limits before approving even one send. The current project plan and available quota could not be verified. No billing or runtime deployment is needed for the workstation path. [Cloud Firestore pricing](https://firebase.google.com/docs/firestore/pricing) · [Firebase Auth limits](https://firebase.google.com/docs/auth/limits)
