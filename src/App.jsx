import React,{useEffect,useState} from 'react';
import {roles,initial} from './data.js';
import SignIn from './SignIn.jsx';
import PatientActivation from './PatientActivation.jsx';
import Welcome from './Welcome.jsx';
import ReceptionFirebase from './ReceptionFirebase.jsx';
import {cloudMode} from './firebase-local.js';
import {SelectPortal,Shell,SectionContext,slug} from './components.jsx';
import {Reception,Nurse,Doctor,HeadNurse,Lab,Pharmacy,Patient,Admin} from './Portals.jsx';
const components={reception:Reception,nurse:Nurse,doctor:Doctor,'head-nurse':HeadNurse,lab:Lab,pharmacy:Pharmacy,patient:Patient,admin:Admin};
const activePortals=roles.filter(role=>['reception','head-nurse','nurse','doctor','pharmacy','patient'].includes(role.id));
function readRoute(){
  const [id,raw='overview']=location.hash.replace(/^#\//,'').split('/');
  const role=roles.find(r=>r.id===id);
  if (raw === 'login' || (id === 'patient' && raw === 'activate')) return {id, section: raw};
  const requested=id==='reception' ? (raw==='assign-bed' ? 'admissions' : raw==='overview' ? 'patient-registration' : raw) : raw;
  const page=id==='pharmacy' && ['prescription-queue','patient-prescriptions'].includes(requested)?'overview':requested;
  const section=role?.sections.some(s=>slug(s)===page)?page:(id==='reception'?'patient-registration':'overview');
  return {id,section};
}
export default function App(){
  const [route,setRoute]=useState(readRoute),[s,update]=useState(initial);
  useEffect(()=>{const onHash=()=>{setRoute(readRoute());window.scrollTo(0,0)};window.addEventListener('hashchange',onHash);return()=>window.removeEventListener('hashchange',onHash)},[]);
  const role=roles.find(r=>r.id===route.id);
  if(!route.id)return <Welcome/>;
  if(!role || (cloudMode && !activePortals.includes(role)))return <SelectPortal roles={activePortals}/>;
  if (route.section === 'activate') return <PatientActivation role={role} />;
  if(activePortals.includes(role))return <ReceptionFirebase key={role.id} sample={s} updateSample={update} role={role} section={route.section}/>;
  if (route.section === 'login') return <SignIn key={role.id} role={role} />;
  const Portal=components[role.id];
  return <SectionContext.Provider value={route.section}><Shell key={role.id} role={role} section={route.section}><Portal s={s} update={update}/></Shell></SectionContext.Provider>
}
