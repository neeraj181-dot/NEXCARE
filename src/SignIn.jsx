import {clearPharmacySession} from './pharmacySession.js';
import React, { useState } from 'react';
import {signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {getDocFromServer} from 'firebase/firestore';
import {auth,staffRef,cloudMode,cloudReviewRecorded,cloudProvisioned,cloudBlocked} from './firebase-local.js';
import {patientAccount} from './PatientActivation.jsx';
import { ArrowLeft, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { PortalArt, PortalPage } from './PortalPage.jsx';

const offline='Local Firebase is unavailable. Run npm run firebase:start and wait for NexCare ready.';
const missing='Local demo data is missing or incomplete. Check the Firebase terminal and preserve any changes before restoring the saved session with npm run firebase:start.';
const credentials='Sign-in failed. Check your demo email and password.';

async function startupError(){
  if(typeof __NEXCARE_LOCAL_CHECK__==='undefined') return '';
  try {
    const response=await fetch('/__nexcare/ready',{cache:'no-store',signal:AbortSignal.timeout(6000)});
    const {state}=await response.json();
    if(state==='ready') return '';
    if(state==='empty'||state==='incomplete') return missing;
    if(state==='incompatible') return 'Wrong local Firebase session. Check the Firebase terminal and start the saved NexCare session with npm run firebase:start.';
  } catch {}
  return offline;
}

export default function SignIn({ role }) {
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy,setBusy]=useState(false);
  const demoId = role.id + '@nexcare.example';
  const patient = role.id === 'patient';
  // Only the localhost Vite development server supplies these fictional accounts.
  const demo = import.meta.env.DEV && !cloudMode &&
    typeof __NEXCARE_DEMO_LOGIN__ !== 'undefined'
    ? __NEXCARE_DEMO_LOGIN__[role.id] : null;
  const localPatient = patient && !cloudMode;
  const locked = cloudMode && !cloudReviewRecorded;
  const patientFailure = 'Sign-in failed. Check your patient ID or email and password.';
  const individual = ['doctor','nurse','pharmacy','patient'].includes(role.id);

  async function signIn(event) {
    event.preventDefault();
    if(busy || locked) return;
    const fields = event.currentTarget.elements;
    let email=fields.email.value.trim().toLowerCase();
    let password=fields.password.value;
    if(demo && !email && !password) [email,password]=demo;
    if(!email || !password){setError('Enter both your email or ID and password, or leave both empty for local demo sign-in.');return;}
    if(role.id==='reception'||role.id==='head-nurse'||individual){
      setBusy(true);setError('');
      let signedIn=false;
      try{
        const issue=cloudMode ? (await cloudProvisioned() ? '' : cloudBlocked) : await startupError();
        if(issue){setError(issue);return;}
        const address = localPatient && !email.includes('@')
          ? (await patientAccount('login', { id: email.toUpperCase(), password })).email
          : email;
        const result=await signInWithEmailAndPassword(auth,address,password);
        signedIn=true;
        const profile=await getDocFromServer(staffRef(result.user.uid));
        if(!profile.exists() || profile.data()?.role!==role.id || (cloudMode && patient && !result.user.emailVerified)){
          await signOut(auth);
          setError(cloudMode ? 'This account cannot open this cloud portal.' :
            patient ? patientFailure : profile.exists() ? 'This account cannot open this portal. Choose the matching portal.' : missing);
          return;
        }
        if(role.id==='pharmacy')clearPharmacySession(result.user.uid);
        if(role.id==='reception') { try { sessionStorage.removeItem('nexcare.reception.selected.'+result.user.uid); } catch {} }
        location.hash='/'+role.id+(role.id==='reception'?'/patient-registration':'/overview');
      }catch(e){
        if(signedIn) await signOut(auth).catch(()=>{});
        const unavailable=['auth/network-request-failed','auth/timeout','unavailable','deadline-exceeded'].includes(e.code);
        if (cloudMode) {
          setError(unavailable ? 'Cloud Firebase is unavailable. Check the connection.' : signedIn
            ? 'Cloud role access could not be verified.' : 'Sign-in failed. Check your provisioned cloud account.');
          return;
        }
        const failure=signedIn?'Could not verify portal access. Check the local role records and Firestore rules.':
          e.code==='auth/too-many-requests'?'Too many sign-in attempts. Try again later.':credentials;
        setError(unavailable ? offline : (await startupError()) || (patient ? patientFailure : failure));
      }finally{setBusy(false)}
      return;
    }
    if (fields.email.value !== demoId || fields.password.value !== 'nexcare') {
      setError('Use '+demoId+' with the password nexcare.');
      return;
    }
    location.hash = '/' + role.id + '/overview';
  }

  return (
    <PortalPage className="signin" header={<a href="#/portals"><ArrowLeft size={18} aria-hidden="true" /> All portals</a>}>
      <div className="signin-layout">
        <PortalArt role={role} portrait />
        <form onSubmit={signIn} autoComplete="off">
          <img className="signin-brand" src="/nexcare-wordmark.svg" alt="NexCare" width="154" />
          <h1>{role.name} portal</h1>
          <p>{demo ? 'Local demo: leave both fields empty and click Sign in to open this portal.' : cloudMode ? 'Fictional cloud pilot · Sign in with your provisioned email address.' :
            patient ? 'Sign in with your hospital-issued patient ID or your existing account email.'
            : individual ? 'Sign in with your assigned '+role.id+' demo account.' : 'Sign in with the prefilled demo details.'}</p>
          <label htmlFor="email">{localPatient ? 'Patient ID or account email' : 'Email address'}</label>
          <input id="email" name="email" type={localPatient ? 'text' : 'email'} autoComplete="username"
            autoCapitalize="none" spellCheck={false} defaultValue={demo || cloudMode || individual ? '' : demoId} required={!demo} />
          <label htmlFor="password">Password</label>
          <div className="signin-password">
            <input id="password" name="password" type={visible ? 'text' : 'password'} autoComplete="current-password"
              defaultValue={demo || cloudMode || individual ? '' : 'nexcare'} required={!demo} />
            <button type="button" onClick={() => setVisible(!visible)}
              aria-label={visible ? 'Hide password' : 'Show password'}>
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {locked && <p role="status">{cloudBlocked}</p>}
          {error && <p role="alert">{error}</p>}
          <button disabled={busy || locked} type="submit">{busy?'Signing in…':'Sign in'} <ArrowRight size={19} /></button>
          {patient && <a className="signin-secondary" href="#/patient/activate">Activate your account</a>}
        </form>
      </div>
    </PortalPage>
  );
}
