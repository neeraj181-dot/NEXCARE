import Allocation from './Allocation.jsx';
import React,{useState} from 'react';
import {Panel,Table,Tag,Field,Notice} from '../../components.jsx';
import {uid,field,patientName,PatientSelect,Safety} from '../shared.jsx';

export function HeadNurse({s,update,placement}){return <><Allocation placement={placement}/><Safety s={s} update={update}/><Panel title="Ward staffing" sub="Sample staffing preview · Separate from bed allocation."><Table headers={['Patient','Bed','Ward','Assigned nurse']} rows={s.beds.filter(b=>b.patient).map(b=>[patientName(s,b.patient),b.id,b.ward,<select aria-label={'Nurse for '+b.id} value={b.nurse} onChange={e=>{const nurse=e.target.value;update(x=>({...x,beds:x.beds.map(v=>v.id===b.id?{...v,nurse}:v)}))}}>{(b.ward==='Ward A'?['Nurse A','Nurse B']:['Nurse C']).map(n=><option key={n}>{n}</option>)}</select>])}/></Panel></>}
