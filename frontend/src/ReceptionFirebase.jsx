import React, { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, query, runTransaction, where } from 'firebase/firestore';
import { db, receptionRef, cloudMode, cloudStage, cloudRegisteredPatients, cloudActivationEndpoint } from './firebase-local.js';
import { defaultRouteForRole } from './authSession.js';
import { roles } from './data.js';
import { PortalPage } from './PortalPage.jsx';
import { Shell, SectionContext } from './components.jsx';
import { PortalNotifications } from './PortalNotifications.jsx';
import { Reception, HeadNurse, Nurse, Doctor, Pharmacy, Patient } from './Portals.jsx';

function receptionData(data, registrationOnly) {
  const patients = [...(data.private.patients ?? []), ...(data.registrations ?? [])];
  if (registrationOnly) return {patients, beds:[], admissions:[]};
  // Migrated active records replace their legacy versions by ID, never by patient.
  const stays = new Map((data.private.admissions ?? []).map(a => [a.id, a]));
  for (const stay of data.stays) stays.set(stay.id, stay);
  const admissions = [...stays.values()].map(stay => {
    const request = data.requests.find(q => q.id === stay.id);
    return { ...stay, request };
  }).sort((a,b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  return { patients, beds: data.beds, admissions };
}

export function RoleMismatchBlock({ assignedRoleId, requestedRoleName, onSignOut }) {
  const assignedRole = roles.find(r => r.id === assignedRoleId);
  return <PortalPage className="signin" header={<a href={defaultRouteForRole(assignedRoleId)}>Return to {assignedRole?.name || 'your'} workspace</a>}>
    <section className="unified-signin-card" role="alert" style={{ margin: 'auto' }}>
      <img className="signin-brand" src="/nexcare-wordmark.svg" alt="NexCare" width="154" />
      <h1>Access denied</h1>
      <p>
        Your signed-in account belongs to <strong>{assignedRole?.name || assignedRoleId}</strong> and cannot open the{' '}
        <strong>{requestedRoleName}</strong> portal.
      </p>
      <div className="overview-actions" style={{ marginTop: 20 }}>
        <a className="overview-action overview-action--primary" href={defaultRouteForRole(assignedRoleId)}>
          Open {assignedRole?.name || 'my'} workspace
        </a>
        <button type="button" className="overview-action" onClick={onSignOut}>Sign out</button>
      </div>
    </section>
  </PortalPage>;
}

export default function ReceptionFirebase({ role, section, sample, updateSample, session, onSignOut }) {
  const [data, setData] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const reception = role.id === 'reception';
  const pilotRegistration = reception && cloudStage === 'patient-verification';
  const normalRegistration = reception && cloudRegisteredPatients;
  const registrationOnly = reception && ['patient-verification', 'patient-registration'].includes(cloudStage);
  const portalSection = registrationOnly ? 'patient-registration' : section;
  const portalRole = registrationOnly ? {...role, sections:['Patient registration']} : role;
  const clinician = ['doctor', 'nurse'].includes(role.id);
  const { user, roleId, identity } = session;
  const authorized = roleId === role.id;

  useEffect(() => {
    setData({});
    setError('');
    if (!user || !authorized) return;

    const listeners = [];
    let active = true;
    function watch(key, ref) {
      listeners.push(onSnapshot(ref, { includeMetadataChanges: true }, snap => {
        if (!active || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        const value = snap.docs ? snap.docs.map(row => row.data()) : snap.data() ??
          (key === 'private' && (registrationOnly || normalRegistration) ? {patients:[]} : null);
        if (!value || (key === 'beds' && !value.length)) {
          setError(cloudMode ? 'The required account records are incomplete.' :
            'Local admission data is incomplete. Check the Firebase terminal and restore a saved session before continuing.');
          return;
        }
        setData(previous => ({ ...previous, [key]: value }));
      }, () => {
        if (active) setError(cloudMode ? 'Cloud Firestore is unavailable or access was denied.' :
          'Firestore unavailable or access denied. Check the local emulators.');
      }));
    }

    if (normalRegistration) watch('registrations', collection(db, 'patientRegistrations'));
    if (registrationOnly) {
      watch('private', receptionRef);
    } else if (clinician || role.id === 'pharmacy' || role.id === 'patient') {
      setData({ profile: identity });
      if (role.id === 'pharmacy') {
        watch('orders', collection(db, 'pharmacyOrders'));
        watch('inventory', collection(db, 'inventory'));
      } else if (clinician) {
        watch('assigned', query(collection(db, role.id + 'Assignments'),
          where(role.id + 'Uid', '==', user.uid),
          ...(role.id === 'nurse' ? [where('ward', '==', identity.ward)] : []),
          where('status', '==', 'occupied')));
      }
    } else {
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

    return () => {
      active = false;
      listeners.forEach(stop => stop());
    };
  }, [user?.uid, role.id, roleId, authorized, reception, registrationOnly, normalRegistration, clinician, identity]);

  async function registrationAction(action, data) {
    const response = await fetch(cloudActivationEndpoint(action), {
      method:'POST', body:JSON.stringify(data), redirect:'error',
      headers:{'Content-Type':'application/json', Authorization:'Bearer ' + await user.getIdToken()},
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'The registration could not be saved.');
    return result.id;
  }

  async function updatePatients(transform) {
    if (busy) throw Error('Please wait for the previous save.');
    setBusy(true);
    try {
      return await runTransaction(db, async tx => {
        const snapshot = await tx.get(receptionRef);
        if (pilotRegistration) {
          if (snapshot.exists()) throw Error('The patient registration is already saved.');
          const {patients, id} = transform([]);
          tx.set(receptionRef,{patients});
          return id;
        }
        const current = snapshot.data();
        if (!Array.isArray(current?.patients)) throw Error('The patient registry is unavailable. Try again after it loads.');
        const { patients, id } = transform(current.patients);
        tx.update(receptionRef, { patients });
        return id;
      });
    } finally {
      setBusy(false);
    }
  }

  if (!authorized) {
    return <RoleMismatchBlock assignedRoleId={roleId} requestedRoleName={role.name} onSignOut={onSignOut} />;
  }

  const loaded = registrationOnly ? data.private && (!normalRegistration || data.registrations)
    : role.id === 'patient' ? data.profile?.uid === user.uid
    : role.id === 'pharmacy' ? data.profile?.uid === user.uid && data.orders && data.inventory
    : clinician ? data.profile?.uid === user.uid && data.assigned
    : data.beds && data.requests && (reception ? data.private && data.stays && (!normalRegistration || data.registrations) : data.roster && data.doctors);

  return <SectionContext.Provider value={portalSection}>
    <Shell role={portalRole} section={portalSection} firebase cloud={cloudMode} scrollReady={!!loaded && !error}
      notifications={loaded && !error && !registrationOnly ? <PortalNotifications key={user.uid + ':' + role.id} uid={user.uid} role={role.id} data={data} /> : null}
      onSignOut={onSignOut}>
      {error ? <p role="alert" className="notice">{error}</p>
        : !loaded ? <p role="status">{cloudMode ? 'Connecting to cloud Firestore…' : 'Connecting to local Firestore...'}</p>
        : role.id === 'nurse' ? <Nurse profile={data.profile} assigned={data.assigned} />
        : role.id === 'doctor' ? <Doctor profile={data.profile} assigned={data.assigned} />
        : role.id === 'pharmacy' ? <Pharmacy {...data} />
        : role.id === 'patient' ? <Patient key={user.uid} profile={data.profile} />
        : reception ? <Reception s={receptionData(data, registrationOnly)} update={updatePatients} staffId={user.uid}
          registrationOnly={registrationOnly} registerPatient={normalRegistration ? values => registrationAction('register',values) : null}
          correctEmail={normalRegistration ? values => registrationAction('correctEmail',values) : null} />
        : <HeadNurse s={cloudMode ? { alerts: [] } : sample} update={updateSample} placement={data} staffId={user.uid} />}
      {busy && <p role="status">Saving to Firestore...</p>}
    </Shell>
  </SectionContext.Provider>;
}
