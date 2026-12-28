import React, { useState } from 'react';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { ArrowLeft, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { auth, cloudBlocked, cloudMode, cloudProvisioned, cloudReviewRecorded } from './firebase-local.js';
import { patientAccount } from './PatientActivation.jsx';
import { PortalPage } from './PortalPage.jsx';

const offline = 'Local Firebase is unavailable. Run npm run firebase:start and wait for NexCare ready.';
const missing = 'Local demo data is missing or incomplete. Check the Firebase terminal and preserve any changes before restoring the saved session with npm run firebase:start.';
const invalidCredentials = 'Sign-in failed. Check your email, username or patient ID, and password.';

async function startupError() {
  if (typeof __NEXCARE_LOCAL_CHECK__ === 'undefined') return '';
  try {
    const response = await fetch('/__nexcare/ready', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    const { state } = await response.json();
    if (state === 'ready') return '';
    if (state === 'empty' || state === 'incomplete') return missing;
    if (state === 'incompatible') {
      return 'Wrong local Firebase session. Check the Firebase terminal and start the saved NexCare session with npm run firebase:start.';
    }
  } catch {}
  return offline;
}

function resolveIdentifier(raw) {
  const value = raw.trim();
  if (!value) return { kind: 'empty', value: '' };
  if (value.includes('@')) return { kind: 'email', value: value.toLowerCase() };
  if (/^P-[0-9]{1,15}$/i.test(value)) return { kind: 'patientId', value: value.toUpperCase() };
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*$/i.test(value) && value.length <= 64) return { kind: 'username', value: value.toLowerCase() };
  return { kind: 'invalid', value };
}

export default function SignIn({ externalError = '', verifying = false, onClearExternalError }) {
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = cloudMode && !cloudReviewRecorded;
  const submitting = busy || verifying;
  const displayedError = error || externalError;

  async function signIn(event) {
    event.preventDefault();
    if (submitting || locked) return;

    const fields = event.currentTarget.elements;
    const rawIdentifier = fields.identifier.value;
    const password = fields.password.value;
    const parsed = resolveIdentifier(rawIdentifier);

    if (parsed.kind === 'empty' || !password) {
      setError('Enter your email, username, or patient ID and your password.');
      return;
    }
    if (parsed.kind === 'invalid' || (parsed.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parsed.value))) {
      setError('Enter a valid email address, staff username, or hospital patient ID (e.g., P-1001).');
      return;
    }
    if (cloudMode && parsed.kind !== 'email') {
      setError('Enter the email address registered with your cloud pilot account.');
      return;
    }

    setBusy(true);
    setError('');
    onClearExternalError?.();

    try {
      const issue = cloudMode ? (await cloudProvisioned() ? '' : cloudBlocked) : await startupError();
      if (issue) {
        setError(issue);
        return;
      }

      let address = parsed.value;
      if (parsed.kind === 'patientId') {
        address = (await patientAccount('login', { id: parsed.value, password })).email;
      } else if (parsed.kind === 'username') {
        address = parsed.value.includes('.') ? `${parsed.value}@example.com` : `${parsed.value}@nexcare.example`;
      }

      await signInWithEmailAndPassword(auth, address, password);
    } catch (e) {
      const unavailable = ['auth/network-request-failed', 'auth/timeout', 'unavailable', 'deadline-exceeded'].includes(e?.code);
      if (cloudMode) {
        setError(unavailable ? 'Cloud Firebase is unavailable. Check the connection.' : 'Sign-in failed. Check your provisioned cloud email and password.');
        return;
      }
      if (unavailable) {
        setError(offline);
        return;
      }
      const readinessIssue = await startupError();
      if (readinessIssue) {
        setError(readinessIssue);
        return;
      }
      if (e?.code === 'auth/too-many-requests') {
        setError('Too many sign-in attempts. Try again later.');
        return;
      }
      setError(invalidCredentials);
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalPage
      className="signin unified-signin"
      header={<a className="signin-home" href="#/"><ArrowLeft size={17} aria-hidden="true" /> NexCare home</a>}
    >
      <div className="unified-signin-backdrop" aria-hidden="true" />
      <section className="unified-signin-stage" aria-labelledby="signin-heading">
        <div className="unified-signin-card">
          <div className="unified-signin-head">
            <img className="signin-brand" src="/nexcare-wordmark.svg" alt="NexCare" width="136" height="31" />
            <h1 id="signin-heading">Welcome back</h1>
            <p className="unified-signin-subtitle">
              {cloudMode
                ? 'Sign in with your provisioned cloud email and password.'
                : 'Sign in with your email, username, or patient ID to open your workspace.'}
            </p>
          </div>

          <form className="unified-signin-form" onSubmit={signIn} autoComplete="off" noValidate>
            <div className="signin-field">
              <label htmlFor="identifier">{cloudMode ? 'Email address' : 'Email, username, or patient ID'}</label>
              <input
                id="identifier"
                name="identifier"
                type={cloudMode ? 'email' : 'text'}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={cloudMode ? 'name@nexcare.example' : 'name@nexcare.example or P-1001'}
                disabled={submitting || locked}
                onChange={() => { if (error) setError(''); onClearExternalError?.(); }}
                required
              />
            </div>

            <div className="signin-field">
              <label htmlFor="password">Password</label>
              <div className="signin-password">
                <input
                  id="password"
                  name="password"
                  type={visible ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  disabled={submitting || locked}
                  onChange={() => { if (error) setError(''); onClearExternalError?.(); }}
                  required
                />
                <button
                  type="button"
                  className="signin-toggle-pw"
                  onClick={() => setVisible(v => !v)}
                  aria-label={visible ? 'Hide password' : 'Show password'}
                  disabled={submitting}
                >
                  {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
            </div>

            {locked && <p role="status" className="signin-status">{cloudBlocked}</p>}
            {displayedError && <p role="alert" className="signin-error">{displayedError}</p>}

            <button className="signin-submit" disabled={submitting || locked} type="submit">
              <span>{submitting ? 'Signing in…' : 'Sign in'}</span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </form>

          <footer className="unified-signin-foot">
            <a className="signin-secondary" href="#/patient/activate">First-time patient? Activate your account</a>
          </footer>
        </div>
      </section>
    </PortalPage>
  );
}
