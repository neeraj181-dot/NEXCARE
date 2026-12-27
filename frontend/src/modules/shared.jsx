import React from 'react';
import {Bell,ShieldCheck} from 'lucide-react';
import {Panel} from '../components.jsx';
export const uid=()=>String(Date.now())+'-'+Math.random().toString(16).slice(2,7);
export const field=(e)=>Object.fromEntries(new FormData(e.currentTarget));
export const patientName=(s,id)=>s.patients.find(p=>p.id===id)?.name||id;
export const PatientSelect=({patients,name='patient'})=><select name={name} required><option value="">Choose sample patient</option>{patients.map(p=><option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}</select>;
export function Safety({s,update,canAck}){return <Panel id="safety-alerts" title="Ward safety alerts" sub="The fall detector is not connected to this frontend."><div className="status-strip"><span><ShieldCheck size={17}/>Live camera: <b>Not connected</b></span><span>Alert feed: <b>Sample event</b></span></div>{s.alerts.map(a=><div key={a.id} className={'alert '+(a.ack?'quiet':'')}><Bell aria-hidden="true" size={23}/><div><strong>Possible fall · {a.ward}</strong><p>{a.time} · {a.ack?'Acknowledged — ward check not recorded':'Needs checking · sample alert'}</p></div>{canAck&&!a.ack&&<button className="amber" onClick={()=>update(x=>({...x,alerts:x.alerts.map(v=>v.id===a.id?{...v,ack:true}:v)}))}>Acknowledge</button>}</div>)}</Panel>}
