import React, { useState } from 'react';
import {signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {getDoc} from 'firebase/firestore';
import {auth,staffRef} from './firebase-local.js';
import { ArrowLeft, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { PortalArt, PortalPage } from './PortalPage.jsx';

export default function SignIn({ role }) {
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy,setBusy]=useState(false);
  const demoId = role.id + '@nexcare.example';
  const individual = ['doctor','nurse','pharmacy','patient'].includes(role.id);

  async function signIn(event) {
    event.preventDefault();
    const fields = event.currentTarget.elements;
    if(role.id==='reception'||role.id==='head-nurse'||individual){
      setBusy(true);setError('');
      try{const result=await signInWithEmailAndPassword(auth,fields.email.value,fields.password.value);
        const profile=await getDoc(staffRef(result.user.uid));
        if(profile.data()?.role!==role.id){await signOut(auth);throw Error('Incorrect staff role.');}
        location.hash='/'+role.id+'/overview';
      }catch(e){setError('Unable to sign in. Start Firebase and run npm run firebase:seed, then check credentials.');}finally{setBusy(false)}
      return;
    }
    if (fields.email.value !== demoId || fields.password.value !== 'nexcare') {
      setError('Use '+demoId+' with the password nexcare.');
      return;
    }
    location.hash = '/' + role.id + '/overview';
  }

  return (
    <PortalPage className="signin" header={<a href="#/"><ArrowLeft size={18} /> All portals</a>}>
      <div className="signin-layout">
        <PortalArt role={role} portrait />
        <form onSubmit={signIn} autoComplete="off">
          <img className="signin-brand" src="/nexcare-wordmark.svg" alt="NexCare" width="154" />
          <h1>{role.name} portal</h1>
          <p>{individual ? 'Sign in with your assigned '+role.id+' demo account.' : 'Sign in with the prefilled demo details.'}</p>
          <label htmlFor="email">Email address</label>
          <input id="email" type="email" defaultValue={individual ? '' : demoId} required />
          <label htmlFor="password">Password</label>
          <div className="signin-password">
            <input id="password" type={visible ? 'text' : 'password'} defaultValue={individual ? '' : 'nexcare'} required />
            <button type="button" onClick={() => setVisible(!visible)}
              aria-label={visible ? 'Hide password' : 'Show password'}>
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          <button disabled={busy} type="submit">{busy?'Signing in…':'Sign in'} <ArrowRight size={19} /></button>
        </form>
      </div>
    </PortalPage>
  );
}
