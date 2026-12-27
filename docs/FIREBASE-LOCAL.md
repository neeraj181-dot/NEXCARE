# Local Firebase Auth and Firestore

The root commands use the pinned Firebase CLI and the loopback-only fictional project `demo-nexcare3`. Auth: 9099; Firestore: 8080; emulator UI: 14000. Java 21 and Node.js 20 are required.

Run `npm ci`, then only on a fresh clone, set a private `NEXCARE_SEED_SECRET` (16+ characters) and run `npm run firebase:new`. The initial fictional seed credentials are derived per email; no default passwords are embedded in source. For named staff, run `npm run staff:provision` once in a separate terminal while the emulator is ready. It generates private initial credentials in `.env.staff-credentials.local` and maps existing staff UIDs where possible. Reprovisioning changes passwords; do not do this unnecessarily. Use the unified login at http://127.0.0.1:5173 after `npm run dev`.

## Persistence and restoration

Use `npm run firebase:start` on subsequent runs, never `firebase:new` when backups exist. Take an explicit checkpoint with `npm run firebase:snapshot`. The backup service checkpoints regularly and Ctrl+C allows export on exit. Auth and Firestore must be restored together. If moving to another checkout, copy a complete trusted saved export into its ignored `.firebase-local/snapshots/<folder>` or `.firebase-local/working/<folder>`, then run:

```powershell
npm run firebase:start -- snapshots/REPLACE_WITH_FOLDER_NAME
```

Do not start duplicate emulators on the same ports. Validate an existing fictional login and known record after restoration. Store private backups separately; do not commit or share them.

## Accounts and role routing

The common login accepts local email, supported usernames and patient IDs. The actual role is read from a trusted UID-linked profile. Passwords are never displayed from Firebase. The receptionist registers new patients and local activation can be tested with fictional accounts; no actual email is sent by the Auth emulator. The cloud pilot remains guarded and separate, see [FIREBASE-CLOUD.md](FIREBASE-CLOUD.md).

## AI

Use the root AI commands in the [README](../README.md). The bridge sends possible-fall events to the local emulator. It does not identify a patient by name and is not a substitute for a nurse's assessment.

## Tests

Legacy smoke scripts in backend/scripts were originally written for earlier portal-selector layouts; do not treat them as proof of the unified login. Use isolated fictional data for workflow tests. Never run destructive tests against an active restored session.
