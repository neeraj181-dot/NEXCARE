# NexCare hosted academic prototype
The Python detector remains on the camera-connected workstation; Firebase is the shared alert data source. This configuration is for fictional records only and is not a clinically validated hospital installation.

## Configuration
Use a Vercel Hobby project with repository root as project root, npm ci as the install command, npm run build:hosted as the build command, and frontend/dist as the output directory. Hosted clients use the same-origin /api/cloud-activation?action= endpoint; local clients retain the existing middleware path. Vercel runs the Node.js function directly. The local dev:cloud and emulator commands are unchanged.

Set these variables for the **Production** environment only, using the existing Firebase web app configuration:
- NEXCARE_HOSTED_API_KEY
- NEXCARE_HOSTED_AUTH_DOMAIN (nexcare-33d19.firebaseapp.com)
- NEXCARE_HOSTED_PROJECT_ID (nexcare-33d19)
- NEXCARE_HOSTED_APP_ID
- NEXCARE_HOSTED_ORIGIN (exact verified HTTPS *.vercel.app origin, no trailing slash)
- NEXCARE_HOSTED_PROVISIONING_VERIFIED (nexcare-33d19, only after verifying the existing readiness marker)

Add that exact domain to Firebase Authentication Authorized Domains and verify the API key's browser restrictions. Never put private keys, staff passwords, real patient records or Firebase CLI tokens into public build variables or Git.

## Server identity
Use Vercel OIDC production workload identity federation with Google Cloud, not a downloaded service account key. The dedicated service account must be nexcare-hosting@nexcare-33d19.iam.gserviceaccount.com. After explicit authorization, assign only the custom Auth user lookup/create/update role and Firestore data-user access conditioned to the default database. Bind workload identity impersonation to the exact verified Vercel team, project and production environment; never grant access to arbitrary previews or other projects. Configure the provider's default audience and google.subject from assertion.sub, with an attribute condition restricting the exact production subject and team issuer.

Set NEXCARE_HOSTED_AUTH_MODE=oidc only when the dedicated federation configuration is available. Google documents billing as a prerequisite for federation; do not change Spark billing.

Production server-side settings:
- NEXCARE_GCP_PROJECT_NUMBER
- NEXCARE_GCP_POOL_ID
- NEXCARE_GCP_PROVIDER_ID
- NEXCARE_GCP_SERVICE_ACCOUNT_EMAIL
Do not enable paid plans or billable resources without explicit authorization. No IAM changes are made by the application.

If billing-free OIDC is unavailable and the owner explicitly authorizes a dedicated server credential, set NEXCARE_HOSTED_AUTH_MODE=service-account and store the dedicated service account JSON in NEXCARE_FIREBASE_ADMIN_CREDENTIAL as a sensitive Production-only Vercel variable. Never expose the value in build-time client definitions, source control, logs or chat. Do not use a general-purpose Firebase Admin SDK key. Revoke the dedicated key when the deployment ends or if compromised.

## Verification
Run node backend/scripts/cloud-activation/verify-hosted.mjs and both npm run build and npm run build:hosted with a fictional configuration before publishing. Verify live HTTPS origin, staff sign-in and role isolation, same-origin registration and activation endpoints, refresh/drafts, and Ward A/B/ICU read-only supervisory alerts. Test registration and activation with one controlled fictional inbox; use emulated mail for other scenarios. Firebase Spark limits email-link sign-in sends to five per day across local and hosted use; check the current official limits before testing. An accepted send request alone is not proof of delivery.
