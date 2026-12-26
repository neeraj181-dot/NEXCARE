import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {initializeApp} from 'firebase/app';
import {initializeAuth, inMemoryPersistence, isSignInWithEmailLink, signInWithEmailLink, signOut, updatePassword} from 'firebase/auth';
import {ArrowLeft, ArrowRight} from 'lucide-react';
import {PortalArt, PortalPage} from './PortalPage.jsx';
import './styles.css';

const path = '/email-activation-test/';
const testOrigin = 'http://localhost:5174';
const signIn = 'http://127.0.0.1:5173/#/patient/login';
const invalid = 'This link could not be used. Open the latest link on this computer, or request a new one.';

async function local(action, body) {
  const response = await fetch(path + action, body ? {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
  } : undefined);
  if (!response.ok) throw Error('Email test request failed');
  return response.json();
}

function readLink() {
  const url = new URL(window.location.href);
  if (!(url.searchParams.has('test') || url.searchParams.has('oobCode'))) return null;
  return {url:url.href, nonce:url.searchParams.get('test')};
}

function EmailDeliveryTest() {
  const [link] = useState(readLink);
  const [settings, setSettings] = useState();
  const [step, setStep] = useState(link ? 'verify' : 'request');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const authRef = useRef();

  useEffect(() => {
    if (link) window.history.replaceState(window.history.state, '', path);
    const load = async () => {
      try { setSettings(await local('settings')); }
      catch { setError('Start the configured email test server and open it at http://localhost:5174.'); }
    };
    load();
  }, [link]);

  async function submit(event) {
    event.preventDefault();
    if (busy || !settings) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    setError('');
    try {
      if (step === 'request') {
        const {message} = await local('request', {id:fields.get('id').trim().toUpperCase()});
        setMessage(message);
      } else if (step === 'verify') {
        const email = fields.get('email').trim().toLowerCase();
        if (!link?.nonce) throw Error(invalid);
        await local('authorize', {nonce:link.nonce, email});
        authRef.current ??= initializeAuth(initializeApp(settings.config, 'nexcare-email-test'), {persistence:inMemoryPersistence});
        const auth = authRef.current;
        if (!isSignInWithEmailLink(auth, link.url)) throw Error(invalid);
        const {user} = await signInWithEmailLink(auth, email, link.url);
        if (!user.emailVerified || user.email?.toLowerCase() !== email) {
          await signOut(auth);
          throw Error(invalid);
        }
        setStep('password');
      } else if (step === 'password') {
        const password = fields.get('password');
        if (password !== fields.get('confirm')) {
          setError('Enter the same password in both fields.');
          return;
        }
        await updatePassword(authRef.current.currentUser, password);
        await signOut(authRef.current);
        setStep('complete');
      }
    } catch {
      setError(step === 'request' ? 'The email test could not send a link. Check the local test configuration and Firebase Email link settings.' :
        step === 'password' ? 'The password could not be set. Check your Firebase password requirements or request a new link.' : invalid);
    } finally {
      setBusy(false);
    }
  }

  return <PortalPage className="signin" header={<a href={signIn}><ArrowLeft size={18} aria-hidden="true" /> Local patient sign-in</a>}>
    <div className="signin-layout">
      <PortalArt role={{id:'patient'}} portrait />
      <form onSubmit={submit} key={step}>
        <img className="signin-brand" src="/nexcare-wordmark.svg" alt="NexCare" width="154" />
        <h1>Email delivery test</h1>
        <p>Developer test · Separate cloud account · Fictional patient ID</p>
        {step === 'request' && <>
          <p>Enter <strong>{settings?.testId ?? 'DEMO-EMAIL-01'}</strong> to send a real link to the configured test inbox.</p>
          <label htmlFor="email-test-id">Fictional patient ID</label>
          <input id="email-test-id" name="id" autoCapitalize="characters" autoComplete="off" maxLength={30} required />
        </>}
        {step === 'verify' && <>
          <p>Enter the test inbox address that received this link.</p>
          <label htmlFor="email-test-inbox">Test inbox address</label>
          <input id="email-test-inbox" name="email" type="email" autoComplete="email" maxLength={254} required />
        </>}
        {step === 'password' && <>
          <p>Email verified. Choose a test password with at least eight characters.</p>
          <label htmlFor="email-test-password">New test password</label>
          <input id="email-test-password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
          <label htmlFor="email-test-confirm">Confirm test password</label>
          <input id="email-test-confirm" name="confirm" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
        </>}
        {step === 'complete' && <p role="status">Email verified and test password set. This account is signed out and has no access to the local Patient Portal.</p>}
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {step !== 'complete' && <button type="submit" disabled={busy || !settings}>
          {busy ? 'Please wait…' : step === 'request' ? 'Request activation link' : step === 'verify' ? 'Verify email' : 'Set test password'}
          <ArrowRight size={19} aria-hidden="true" />
        </button>}
        {(step === 'complete' || (error && link)) && <a className="signin-secondary" href={path}>Return to email test</a>}
      </form>
    </div>
  </PortalPage>;
}

if (import.meta.env.DEV && window.location.origin === testOrigin && window.location.pathname === path) {
  createRoot(document.getElementById('email-test')).render(<EmailDeliveryTest />);
}
