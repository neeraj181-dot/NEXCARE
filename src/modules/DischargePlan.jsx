import React,{useState} from 'react';
import {Field,Notice,Table} from '../components.jsx';
import {CheckCircle2, Circle, Clock3, Plus, Trash2} from 'lucide-react';
import './discharge-plan.css';

const fields=[['name','Medicine name',80],['dose','Dose and route',80],['timing','Frequency / timing',120],['duration','Duration / stop date',80],['instructions','Additional instructions (optional)',200]];
export function MedicinePlanEditor({rows,setRows,noMedicines,setNoMedicines}){
 const empty=()=>Object.fromEntries(fields.map(([k])=>[k,'']));
 return <section className="discharge-plan"><h3>Medicines after discharge</h3>
 <p>Reconcile the home medication list before authorizing. Do not copy inpatient orders automatically.</p>
 <label className="discharge-check"><input type="checkbox" checked={noMedicines} onChange={e=>setNoMedicines(e.target.checked)}/> No home medicines prescribed</label>
 {!noMedicines&&<>{rows.map((m,index)=><div className="discharge-med-row" key={index}>
 <header><strong>Medicine {index+1}</strong><button type="button" className="outline" aria-label={'Remove medicine '+(index+1)} onClick={()=>setRows(old=>old.filter((_,i)=>i!==index))}><Trash2 size={16}/> Remove</button></header>
 <div className="discharge-med-fields">{fields.map(([key,label,max])=><Field key={key} label={label}><input name={'discharge-'+key+'-'+index} maxLength={max} required={key!=='instructions'} value={m[key]} onChange={e=>{const value=e.target.value;setRows(old=>old.map((r,i)=>i===index?{...r,[key]:value}:r))}}/></Field>)}</div>
 </div>)}<button type="button" className="outline" disabled={rows.length>=8} onClick={()=>setRows(old=>[...old,empty()])}><Plus size={16}/> Add discharge medicine</button></>}
 </section>;
}
export function DischargeMedicines({medications}){
 return <section className="discharge-plan"><h3>Doctor-approved home medicines</h3>
 {medications===undefined?<p className="empty">This older discharge has no separate medication list. Confirm instructions with your clinician.</p>:!medications.length?<p>No home medicines prescribed in this discharge plan.</p>:
 <Table headers={['Medicine','Dose / route','Timing','Duration','Instructions']} rows={medications.map(m=>[m.name,m.dose,m.timing,m.duration,m.instructions||'-'])}/>}</section>;
}
export function DischargeProgress({status}){
 const level={authorized:1,ready:2,discharged:3}[status]??0;
 const steps=['Doctor authorization','Nursing readiness','Head Nurse finalization'];
 return <ol className="discharge-progress" aria-label="Discharge progress">{steps.map((label,i)=><li key={label} className={level>i?'done':level===i?'current':'pending'}>{level>i?<CheckCircle2 size={19}/>:level===i?<Clock3 size={19}/>:<Circle size={19}/>}<span><strong>{label}</strong><small>{level>i?'Complete':level===i?'Next step':'Pending'}</small></span></li>)}</ol>;
}

