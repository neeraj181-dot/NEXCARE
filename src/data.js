import { LAB_RESULTS_ENABLED } from './features.js';

export const roles = [
  {id:'reception',name:'Reception',info:'Search existing patients, review their records, and register new patients.',sections:['Patient registration','Admissions','Assigned beds']},
  {id:'nurse',name:'Nurse',info:'View your active ward assignments.',sections:['Overview','Safety alerts','Assigned patients','Nursing records','Discharge']},
  {id:'doctor',name:'Doctor',info:'Review your active admissions and record fictional care notes.',sections:['Overview','Assigned patients','Clinical records',...(LAB_RESULTS_ENABLED?['Lab results']:[]),'Prescriptions','Discharge']},
  {id:'head-nurse',name:'Head nurse',info:'Coordinate ward assignments and workload.',sections:['Overview','Bed allocation','Safety alerts','Ward staffing','Discharge']},
  {id:'lab',name:'Laboratory',info:'Enter, verify and release lab results.',sections:['Overview','Enter result','Results']},
  {id:'pharmacy',name:'Pharmacy',info:'Review prescriptions and track stock.',sections:['Overview','Inventory']},
  {id:'patient',name:'Patient',info:'View your current admission and released records.',sections:['Overview','My admission','My observations',...(LAB_RESULTS_ENABLED?['My lab results']:[]),'My prescriptions','Discharge history']},
  {id:'admin',name:'Administrator',info:'Manage the hospital workspace.',sections:['Overview','Staff accounts','Ward configuration']},
];
export const initial = {
  patients:[{id:'P-1001',name:'Fictional Test Patient 01',age:'43',ward:'Ward A'},{id:'P-1002',name:'Fictional Test Patient 02',age:'62',ward:'Ward A'}],
  beds:[{id:'A-101',ward:'Ward A',patient:'P-1001',nurse:'Nurse A'},{id:'A-102',ward:'Ward A',patient:'',nurse:'Nurse A'},{id:'A-103',ward:'Ward A',patient:'',nurse:'Nurse B'},{id:'B-101',ward:'Ward B',patient:'',nurse:'Nurse C'}],
  notes:[],labs:[],prescriptions:[],alerts:[{id:'ALT-001',ward:'Ward A',time:'10:24 AM',ack:false}],
  medicines:[{name:'Sample medication',batch:'S-01',quantity:12,expiry:'2030-06-30'}],
  staff:roles.filter(r=>r.id!=='patient').map((r,i)=>({id:'S-'+(101+i),name:r.name+' 01',role:r.name,ward:'Ward A'}))
};
