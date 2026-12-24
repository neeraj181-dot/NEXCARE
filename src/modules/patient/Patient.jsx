import React,{useState} from 'react';
import {Panel,Table,Tag,Field,Notice} from '../../components.jsx';
import {uid,field,patientName,PatientSelect,Safety} from '../shared.jsx';

export function Patient({s}){const id='P-1001',b=s.beds.find(b=>b.patient===id);return <><Panel title="My admission" sub="Preview of the sample patient\u2019s own records"><Table headers={['Patient','Ward','Bed']} rows={[[patientName(s,id),b?.ward||'Not admitted',b?.id||'—']]}/></Panel><Panel title="My lab results"><Table headers={['Test','Result']} rows={s.labs.filter(l=>l.patient===id&&l.status==='Released').map(l=>[l.test,l.result])}/></Panel><Panel title="My prescriptions"><Table headers={['Medicine','Instructions','Status']} rows={s.prescriptions.filter(p=>p.patient===id).map(p=>[p.medicine,p.instructions,p.status])}/></Panel></>}
