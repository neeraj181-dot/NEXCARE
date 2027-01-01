import React, { useEffect, useLayoutEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { roles, initial } from './data.js';
import { LAB_RESULTS_ENABLED } from './features.js';
import { auth, cloudMode, cloudStage } from './firebase-local.js';
import { defaultRouteForRole, resolveVerifiedAccount, safeSignOut } from './authSession.js';
import SignIn from './SignIn.jsx';
import PatientActivation from './PatientActivation.jsx';
import Welcome from './Welcome.jsx';
import ReceptionFirebase, { RoleMismatchBlock } from './ReceptionFirebase.jsx';
import { slug } from './components.jsx';
import { clearPortalScroll } from './portal-scroll.js';
import { SessionLoading } from './PortalPage.jsx';

const activePortals = roles.filter(role => ['reception', 'head-nurse', 'nurse', 'doctor', 'pharmacy', 'patient'].includes(role.id));

function hiddenLabRoute(id, raw) {
  return !LAB_RESULTS_ENABLED && ((id === 'doctor' && raw === 'lab-results') || (id === 'patient' && raw === 'my-lab-results'));
}

function readRoute() {
  const [id, raw = 'overview'] = location.hash.replace(/^#\//, '').split('/');
  if (!id) return { kind: 'welcome' };
  if (id === 'login' || id === 'portals' || raw === 'login') return { kind: 'login', id };
  if (raw === 'activate' && (id === 'patient' || id === 'activate')) return { kind: 'activate' };
  const role = activePortals.find(r => r.id === id);
  if (!role) return { kind: 'denied', id };
  const requested = id === 'reception' ? (raw === 'assign-bed' ? 'admissions' : raw === 'overview' ? 'patient-registration' : raw) : raw;
  const page = id === 'pharmacy' && ['prescription-queue', 'patient-prescriptions'].includes(requested) ? 'overview' : requested;
  const section = role.sections.some(s => slug(s) === page) ? page : (id === 'reception' ? 'patient-registration' : 'overview');
  return { kind: 'portal', id, role, section, redirected: hiddenLabRoute(id, raw) };
}

export default function App() {
  const [route, setRoute] = useState(readRoute);
  const [sample, updateSample] = useState(initial);
  const [authState, setAuthState] = useState({ status: 'checking', user: null, roleId: null, identity: null });
  const [authError, setAuthError] = useState('');

  useLayoutEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    const onHash = () => {
      clearPortalScroll();
      setRoute(readRoute());
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    let active = true;
    let generation = 0;
    const unsubscribe = onAuthStateChanged(auth, account => {
      const check = ++generation;
      if (!active) return;
      if (!account) {
        setAuthState({ status: 'signed-out', user: null, roleId: null, identity: null });
        return;
      }
      const isCurrent = () => active && check === generation && auth.currentUser?.uid === account.uid;
      setAuthState({ status: 'verifying', user: account, roleId: null, identity: null });
      resolveVerifiedAccount(account)
        .then(({ roleId, identity }) => {
          if (!isCurrent()) return;
          setAuthError('');
          setAuthState({ status: 'signed-in', user: account, roleId, identity });
        })
        .catch(async err => {
          if (!isCurrent()) return;
          const unavailable = ['auth/network-request-failed', 'auth/timeout', 'unavailable', 'deadline-exceeded'].includes(err?.code);
          setAuthError(
            unavailable
              ? (cloudMode ? 'Cloud Firestore is unavailable. Check the connection.' : 'Firestore unavailable. Check the local emulators.')
              : err?.message || 'Portal access could not be verified.'
          );
          await safeSignOut();
          if (active && !auth.currentUser) setAuthState({ status: 'signed-out', user: null, roleId: null, identity: null });
        });
    });
    return () => { active = false; generation++; unsubscribe(); };
  }, []);


  useEffect(() => {
    if (route.kind === 'portal' && route.redirected) {
      history.replaceState(history.state, '', '#/' + route.id + '/' + route.section);
    }
    if (authState.status === 'signed-out' && (route.kind === 'portal' || route.kind === 'denied' || (route.kind === 'login' && location.hash !== '#/login'))) {
      history.replaceState(history.state, '', '#/login');
      setRoute(readRoute());
    }
    if (authState.status === 'signed-in' && route.kind === 'login') {
      const target = defaultRouteForRole(authState.roleId);
      if (location.hash !== target) location.hash = target;
    }
  }, [authState.status, authState.roleId, route]);

  async function handleSignOut(event) {
    event?.preventDefault();
    clearPortalScroll();
    setAuthError('');
    await safeSignOut();
    location.hash = '#/login';
  }

  if (route.kind === 'welcome') return <Welcome />;
  if (route.kind === 'activate') {
    const patientRole = roles.find(r => r.id === 'patient');
    return <PatientActivation role={patientRole} />;
  }
  if (authState.status === 'checking' || (route.kind === 'portal' && authState.status === 'verifying')) {
    return <SessionLoading />;
  }
  if (authState.status !== 'signed-in') {
    return <SignIn
      externalError={authError}
      verifying={authState.status === 'verifying'}
      onClearExternalError={() => setAuthError('')}
    />;
  }
  if (route.kind === 'login') {
    return <SessionLoading opening />;
  }
  const verificationStage = ['staff-verification', 'patient-verification', 'patient-registration'].includes(cloudStage);
  const admissionStage = cloudStage === 'reception-admission';
  if (route.kind === 'denied' || ((verificationStage || admissionStage) && route.id !== authState.roleId)) {
    const requestedName = roles.find(r => r.id === route.id)?.name || 'requested';
    return <RoleMismatchBlock assignedRoleId={authState.roleId} requestedRoleName={requestedName} onSignOut={handleSignOut} />;
  }

  if (cloudStage === 'staff-verification' || (verificationStage && !['reception', 'patient'].includes(authState.roleId)) ||
      (admissionStage && !['reception', 'head-nurse', 'patient'].includes(authState.roleId))) return <main style={{ padding: 24 }}>
    <h1>{route.role.name}</h1>
    <p role="status">Staff identity and portal routing verified.</p>
    <button type="button" onClick={handleSignOut}>Sign out</button>
  </main>;

  return <ReceptionFirebase
    key={route.id + ':' + authState.user.uid}
    sample={sample}
    updateSample={updateSample}
    role={route.role}
    section={route.section}
    session={authState}
    onSignOut={handleSignOut}
  />;
}
