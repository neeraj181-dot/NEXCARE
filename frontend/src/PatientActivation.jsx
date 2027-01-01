import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { PortalArt, PortalPage } from './PortalPage.jsx';
import { cloudMode, cloudProvisioned, cloudActivationEndpoint } from './firebase-local.js';

export async function patientAccount(action, body) {
  if (cloudMode) throw new Error('Local patient account endpoints are unavailable in cloud mode.');
  const response = await fetch('/__nexcare/patient/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

async function activationAccount(action, body) {
  if (!cloudMode) return patientAccount(action, body);
  const payload = action === 'verify' ? {token:body.token, code:body.code}
    : action === 'finish' ? {session:body.session, password:body.password} : body;
  const response = await fetch(cloudActivationEndpoint(action), {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || invalid);
  return data;
}

function readLink() {
  const params = new URLSearchParams(location.search);
  const hasLink = ['activation', 'oobCode', 'mode', 'patient'].some(key => params.has(key));
  if (!hasLink) return null;
  return {
    id: params.get('patient'), token: params.get('activation'),
    code: params.get('mode') === 'signIn' ? params.get('oobCode') : null
  };
}

const invalid = 'This activation link could not be used. Request a new link and try again.';
const sent = 'If this patient ID is eligible, an activation link will go to the email registered with reception.';

function CloudActivationUnavailable({role, checking}) {
  return <PortalPage className="signin" header={<a href="#/login"><ArrowLeft size={18} aria-hidden="true" /> Sign in</a>}>
    <div className="signin-layout">
      <PortalArt role={role} portrait />
      <div>
        <h1>{checking ? 'Checking cloud activation' : 'Cloud patient activation unavailable'}</h1>
        <p role="status">{checking ? 'Checking account activation availability…' : 'Account activation is not available yet. Contact reception for assistance.'}</p>
      </div>
    </div>
  </PortalPage>;
}

export default function PatientActivation({ role }) {
  const [link, setLink] = useState(readLink);
  const [session, setSession] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);
  const [available, setAvailable] = useState(cloudMode ? null : true);

  useEffect(() => {
    if (!cloudMode) return;
    let active = true;
    async function check() {
      const reviewed = await cloudProvisioned();
      const result = reviewed && await fetch(cloudActivationEndpoint('status')).then(r => r.json());
      if (active) setAvailable(result?.enabled === true);
    }
    check().catch(() => { if (active) setAvailable(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (link) history.replaceState(history.state, '', location.pathname + location.hash);
  }, [link]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setStatus('');
    setError('');
    try {
      if (session) {
        const password = fields.get('password');
        if (password !== fields.get('confirm')) {
          setError('Enter the same password in both fields.');
          return;
        }
        await activationAccount('finish', { id: link.id, session, password });
        setSession('');
        setLink(null);
        setComplete(true);
      } else if (link) {
        if (!link.code || !link.token || (!cloudMode && !link.id)) { setError(invalid); return; }
        setSession((await activationAccount('verify', link)).session);
      } else {
        await activationAccount('start', { id: fields.get('id').trim().toUpperCase() });
        setStatus(sent);
      }
    } catch (failure) {
      setError(failure instanceof SyntaxError || failure instanceof TypeError
        ? 'The account service is unavailable. Try again when NexCare is ready.'
        : failure.message || invalid);
    } finally {
      setBusy(false);
    }
  }

  if (!available) return <CloudActivationUnavailable role={role} checking={available === null} />;
  return (
    <PortalPage className="signin" header={<a href="#/login"><ArrowLeft size={18} /> Sign in</a>}>
      <div className="signin-layout">
        <PortalArt role={role} portrait />
        <form onSubmit={submit} key={session ? 'password' : link ? 'link' : 'request'}>
          <img className="signin-brand" src="/nexcare-wordmark.svg" alt="NexCare" width="154" />
          <h1>{complete ? 'Patient account activated' : session ? 'Set your password' : 'Activate your patient account'}</h1>
          {complete ? <p>You can now sign in with your {cloudMode ? 'registered email' : 'patient ID'} and password.</p> :
            session ? <p>Email verified. Choose a password with at least {cloudMode ? 15 : 8} characters.</p> :
            link ? <p>Verify your email to continue activating your patient account.</p> :
            <p>Enter the patient ID issued by reception to request an activation link.</p>}
          {!complete && !link && <>
            <label htmlFor="activation-id">Patient ID</label>
            <input id="activation-id" name="id" placeholder="P-1001" autoComplete="username" maxLength={17}
              autoCapitalize="characters" spellCheck={false} required />
          </>}
          {session && <>
            <label htmlFor="activation-password">New password</label>
            <input id="activation-password" name="password" type="password" autoComplete="new-password"
              minLength={cloudMode ? 15 : 8} maxLength={128} required />
            <label htmlFor="activation-confirm">Confirm password</label>
            <input id="activation-confirm" name="confirm" type="password" autoComplete="new-password"
              minLength={cloudMode ? 15 : 8} maxLength={128} required />
          </>}
          {error && <p role="alert">{error}</p>}
          {status && <p role="status">{status}</p>}
          {complete ? <a className="signin-secondary" href="#/login">Go to sign in</a> :
            <button disabled={busy} type="submit">
              {busy ? 'Please wait…' : session ? 'Set password' : link ? 'Verify email' : 'Request activation link'}
              <ArrowRight size={19} />
            </button>}
          {error && link && <button type="button" className="signin-secondary" onClick={() => {
            setLink(null); setSession(''); setError('');
          }}>Request a new link</button>}
        </form>
      </div>
    </PortalPage>
  );
}

