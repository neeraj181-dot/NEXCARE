import {clearPharmacySession} from './pharmacySession.js';
import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, doc, getDoc, getDocFromServer, onSnapshot, query, runTransaction, where } from 'firebase/firestore';
import { auth, db, receptionRef, staffRef, cloudMode, cloudProvisioned, cloudBlocked } from './firebase-local.js';
import { Shell, SectionContext } from './components.jsx';
import {PortalNotifications} from './PortalNotifications.jsx';
import { Reception, HeadNurse, Nurse, Doctor, Pharmacy, Patient } from './Portals.jsx';
import SignIn from './SignIn.jsx';

function receptionData(data) {
  // Migrated active records replace their legacy versions by ID, never by patient.
  const stays = new Map(data.private.admissions.map(a => [a.id, a]));
  for (const stay of data.stays) stays.set(stay.id, stay);
  const admissions = [...stays.values()].map(stay => {
    const request = data.requests.find(q => q.id === stay.id);
    return { ...stay, request };
  }).sort((a,b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  return { patients: data.private.patients, beds: data.beds, admissions };
}

export default function ReceptionFirebase({ role, section, sample, updateSample }) {
  const [user, setUser] = useState(undefined);
  const [data, setData] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const reception = role.id === 'reception';
  const clinician = ['doctor','nurse'].includes(role.id);

  useEffect(() => onAuthStateChanged(auth, account => {
    setUser(account);
    setData({});
    setError('');
  }), []);

  useEffect(() => {
    if (!user || section === 'login') return;
    const listeners = [];
    let active = true;
    const read = cloudMode ? getDocFromServer : getDoc;
    function watch(key, ref) {
      listeners.push(onSnapshot(ref, { includeMetadataChanges: true }, snap => {
        if (!active || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        const value = snap.docs ? snap.docs.map(row => row.data()) : snap.data();
        if (!value || (key === 'beds' && !value.length)) {
          setError(cloudMode ? 'Cloud pilot records are incomplete.' :
            'Local admission data is incomplete. Check the Firebase terminal and restore a saved session before continuing.');
          return;
        }
        setData(previous => ({ ...previous, [key]: value }));
      }, () => {
        if (active) setError(cloudMode ? 'Cloud Firestore is unavailable or access was denied.' :
          'Firestore unavailable or access denied. Check the local emulators.');
      }));
    }
    async function load() {
      if (cloudMode && !(await cloudProvisioned())) {
        if (active) setError(cloudBlocked);
        return;
      }
      if (!active) return;
      const profile = await read(staffRef(user.uid));
      if (!active) return;
      if (profile.data()?.role !== role.id || (cloudMode && role.id === 'patient' && !user.emailVerified)) {
        setError('Sign out and use the account for this portal.');
        return;
      }
      if (clinician || role.id === 'pharmacy' || role.id === 'patient') {
        const identity = (await read(doc(db, role.id+'Roster', user.uid))).data();
        if (!active) return;
        if (identity?.uid !== user.uid || identity.email !== user.email
            || (cloudMode && role.id === 'patient' && !/^P-[0-9]{1,15}$/.test(identity.patient ?? ''))) {
          setError(cloudMode ? 'Account does not match the cloud roster.' : 'Account does not match the local roster.');
          return;
        }
        setData({profile: identity});
        if (role.id === 'patient') return;
        if (role.id === 'pharmacy') {
          watch('orders', collection(db,'pharmacyOrders'));
          watch('inventory', collection(db,'inventory'));
          return;
        }
        watch('assigned', query(collection(db, role.id+'Assignments'),
          where(role.id+'Uid', '==', user.uid),
          ...(role.id === 'nurse' ? [where('ward', '==', identity.ward)] : []),
          where('status', '==', 'occupied')));
        return;
      }
      watch('requests', collection(db, 'placements'));
      watch('beds', collection(db, 'wardBeds'));
      if (reception) {
        watch('private', receptionRef);
        watch('stays', collection(db, 'stays'));
      } else {
        watch('roster', collection(db, 'nurseRoster'));
        watch('doctors', collection(db, 'doctorRoster'));
      }
    }
    load().catch(() => { if (active) setError(cloudMode ? 'Cloud portal access could not be checked.' : 'Cannot check local staff access.'); });
    return () => {
      active = false;
      listeners.forEach(stop => stop());
    };
  }, [user, role.id, reception, section === 'login']);

  async function updatePatients(transform) {
    if (busy) throw Error('Please wait for the previous save.');
    setBusy(true);
    try {
      return await runTransaction(db, async tx => {
        const current = (await tx.get(receptionRef)).data();
        if (!Array.isArray(current?.patients)) throw Error('The patient registry is unavailable. Try again after it loads.');
        const {patients, id} = transform(current.patients);
        tx.update(receptionRef, {patients});
        return id;
      });
    } finally {
      setBusy(false);
    }
  }

  if (user === undefined) return <p role="status">Checking Firebase sign-in...</p>;
  if (section === 'login' || !user) return <SignIn role={role} />;
  const loaded = role.id === 'patient' ? data.profile?.uid === user.uid
    : role.id === 'pharmacy' ? data.profile?.uid === user.uid && data.orders && data.inventory
    : clinician ? data.profile?.uid === user.uid && data.assigned
    : data.beds && data.requests && (reception ? data.private && data.stays : data.roster && data.doctors);
  return <SectionContext.Provider value={section}>
    <Shell role={role} section={section} firebase cloud={cloudMode} scrollReady={!!loaded&&!error} notifications={loaded&&!error?<PortalNotifications key={user.uid+":"+role.id} uid={user.uid} role={role.id} data={data}/>:null} onSignOut={() => {if(role.id==='pharmacy')clearPharmacySession(user.uid);return signOut(auth);}}>
      {error ? <p role="alert" className="notice">{error}</p>
        : !loaded ? <p role="status">{cloudMode ? 'Connecting to cloud Firestore…' : 'Connecting to local Firestore...'}</p>
        : role.id === 'nurse' ? <Nurse profile={data.profile} assigned={data.assigned} />
        : role.id === 'doctor' ? <Doctor profile={data.profile} assigned={data.assigned} />
        : role.id === 'pharmacy' ? <Pharmacy {...data} />
        : role.id === 'patient' ? <Patient key={user.uid} profile={data.profile} />
        : reception ? <Reception s={receptionData(data)} update={updatePatients} staffId={user.uid} />
        : <HeadNurse s={cloudMode ? {alerts:[]} : sample} update={updateSample} placement={data} staffId={user.uid} />}
      {busy && <p role="status">Saving to Firestore...</p>}
    </Shell>
  </SectionContext.Provider>;
}
