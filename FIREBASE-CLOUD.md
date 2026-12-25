# NexCare Firebase cloud pilot

The optional pilot needs an operator-approved Cloud Firestore Standard database in Native mode. The deployed rules, application records, and activation service need verification before provisioning. The independent email delivery test remains available separately.

## Local launch

Keep using `npm run firebase:start` and `npm run dev` for the saved emulator application. To open the cloud pilot, run `npm run dev:cloud` from the repository root, then open [localhost:5175](http://localhost:5175/). Create `.env.cloud.local` locally using the public Firebase Web SDK values for your approved project. This file is ignored by Git.

```dotenv
NEXCARE_CLOUD_API_KEY=YOUR_WEB_API_KEY
NEXCARE_CLOUD_PROJECT_ID=your-pilot-project-id
NEXCARE_CLOUD_AUTH_DOMAIN=your-pilot-project-id.firebaseapp.com
NEXCARE_CLOUD_APP_ID=YOUR_WEB_APP_ID
NEXCARE_CLOUD_PROVISIONING_VERIFIED=
```

The cloud pilot uses the same six portal layouts but a distinct, in-memory Firebase Auth session. A page reload requires sign-in again. All cloud sign-ins use provisioned email credentials. The cloud patient activation route explains the dependency and makes no email request. The regular production build still targets the local workflow.

Leave `NEXCARE_CLOUD_PROVISIONING_VERIFIED` blank until the approved fictional pilot is ready. After operator review it must equal `NEXCARE_CLOUD_PROJECT_ID`. The app then expects a server-confirmed `nexcareMeta/readiness` document with that project's `projectId`, `schemaVersion: 1`, `environment: 'fictional-pilot'`, and `status: 'ready'`. Missing, denied, or incompatible metadata blocks sign-in. The readiness document has no user details and needs an exact-path `get` exception for the pre-sign-in read, with listing and client writes denied. Treat the document as a final operational switch after independent rules verification.

## Rules and provisioning review

The repository rules cover the emulator prototype. Review the active cloud rules and data namespaces before any replacement or writes. Verify unauthenticated denial for every clinical collection, default denial for unmatched paths, and client denial of writes to staff roles, rosters, activation state, and the readiness document.

| Role or boundary | Required validation before cloud use |
| --- | --- |
| Reception and Head Nurse | Keep the registration and stay aggregates restricted to Reception. Verify minimal placement data for Head Nurse and test transaction invariants for admission, duplicate bed allocation, release, and staffing. Review splitting `receptionData/demo` before data volume or access needs grow. |
| Nurse and ward alerts | Match Auth UID, canonical roster email, current assignment and ward. Verify both historical records and alerts deny cross-ward access. Confirm that only a matching nurse can acknowledge and that a client cannot originate an alert. The current detector bridge stays on its emulator paths. |
| Doctor and Pharmacy | Check current doctor assignment for records and drafts. Only issued orders enter the Pharmacy queue. Test inventory changes and blocked repeat dispensing against cloud rules and indexes. |
| Patient | Require `email_verified`, matching UID and email in `patientRoster`, and the correct patient and active stay on every protected read. Review the current `owns` helper, which checks role and roster mapping and needs the explicit verified-email requirement for cloud use. Confirm no drafts, private notes, or another patient's records are visible. |
| Queries | Validate deployed indexes on the actual cloud database for nurse and doctor assignment filters, issued prescription filters, and the timestamp-ordered records and alerts. |

With separate approval, first inspect and preserve existing resources in the project. Prepare an idempotent fictional pilot with six individually provisioned Auth identities on approved test inboxes, trusted `staff/{uid}` roles and role rosters, and a minimal set of fictional wards, beds, registration records and stock. Preserve all existing documents and Auth accounts. Never import the emulator export, demo passwords, previous email-test account, or real patient data. Verify negative access cases and approved workflow writes before enabling the readiness record.

## Cloud patient activation dependency

The current emulator service uses privileged loopback endpoints. A cloud service needs a trusted runtime with scoped IAM via attached service identity or Application Default Credentials and a verified email delivery channel. Confirm the runtime, any billing requirement, and authorized callback domain before provisioning or deployment. Keep private credentials out of the browser and repository. [Firebase Admin ID token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens)

The activation service should accept an explicit patient ID, resolve exactly one eligible registration and its email server-side, and return a generic result for both eligible and ineligible IDs. Rate-limit requests and use a short-lived, random single-use challenge stored as a hash. Put only an opaque challenge in the callback. Verify the project's Firebase identity token, verified email, and reserved UID against the pending registration before advancing. Reject tokens from the emulator, another project, or an existing incompatible staff identity. Consume proof with a transaction, handle concurrent redemption, and give the verified patient a short-lived setup session. After password setup, create the role and roster with a trusted conditional write and consume the setup session. Make retries safe if Auth and Firestore writes complete separately. Keep patient IDs, addresses and tokens out of responses and logs.

The next approval is for a reviewed fictional pilot with named test identities, candidate rules, and an agreed trusted runtime for activation. Rules deployment, index changes, cloud data writes, and billing changes are separate authorization decisions.
