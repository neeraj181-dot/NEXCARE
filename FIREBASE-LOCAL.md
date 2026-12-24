# NexCare 3 local inpatient handoff

Reception and Head Nurse share admission requests and bed status through the local Auth and Firestore emulators. Use fictional records only. Ward staffing and safety alerts remain sample previews.

After running `npm ci`, start the emulators from the repository root.
```
npx -y firebase-tools@15.0.0 emulators:start --only auth,firestore --project demo-nexcare3
```
In a second terminal, seed the fictional records and start Vite.
```
npm run firebase:seed
npm run dev
```
Open http://127.0.0.1:5173/ and use the prefilled local credentials. Use **All portals** to sign out between roles.

1. In Reception → Patient registration, search or register, record manual clinical authorization and send the bed request.
2. In Head Nurse → Bed allocation, review the hospital ID, verify the external placement instruction and reserve a ready bed. Leave the request waiting if placement is unclear or no suitable bed is ready.
3. In Reception → Admissions, confirm the reservation. Record the handover after contacting ward staff separately. Assigned beds also provides access to the handover and bed release.
4. After release, Head Nurse confirms ward readiness in Bed allocation before reuse.

The seed provisions the two demo roles and migrates legacy occupancy and pending requests once. The original beds and admissions in `receptionData/demo` are historical snapshots. Inspect current `wardBeds`, `placements` and private `stays` at http://127.0.0.1:4000/firestore. Refresh preserves records. Shutting down the emulators without export clears their data.

The Doctor Portal does not authorize these manual requests electronically. The prototype rules and demo credentials are for local testing only.
