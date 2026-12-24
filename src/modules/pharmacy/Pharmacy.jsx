import React,{useState} from 'react';
import {Panel,Table,Tag,Field,Notice} from '../../components.jsx';
import {uid,field,patientName,PatientSelect,Safety} from '../shared.jsx';

export function Pharmacy({s,update}){return <><Panel title="Prescription queue"><Table headers={['Patient','Medicine','Instructions','Action']} rows={s.prescriptions.map(p=>{const batch=s.medicines.find(m=>m.name===p.medicine&&m.quantity>0);return [patientName(s,p.patient),p.medicine,p.instructions,p.status==='Dispensed'?<Tag>Dispensed</Tag>:batch?<button className="outline" onClick={()=>update(x=>({...x,prescriptions:x.prescriptions.map(v=>v.id===p.id?{...v,status:'Dispensed'}:v),medicines:x.medicines.map(m=>m.batch===batch.batch?{...m,quantity:m.quantity-1}:m)}))}>Dispense 1 test unit</button>:<Tag tone="amber">Unavailable</Tag>]})}/></Panel><Panel title="Inventory"><Table headers={['Medicine','Batch','Quantity','Expiry']} rows={s.medicines.map(m=>[m.name,m.batch,m.quantity,m.expiry])}/></Panel></>}
