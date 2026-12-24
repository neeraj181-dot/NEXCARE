export const roles = [
  {id:'reception',name:'Reception',info:'Register patients and confirm admissions.',sections:['Overview','Patient registration','Admissions','Assigned beds']},
  {id:'nurse',name:'Nurse',info:'Record bedside care and respond to ward alerts.',sections:['Overview','Safety alerts','Assigned patients','Nursing records']},
  {id:'doctor',name:'Doctor',info:'Review patient records and enter prescriptions.',sections:['Overview','Assigned patients','Lab results','Prescriptions']},
  {id:'head-nurse',name:'Head nurse',info:'Coordinate ward assignments and workload.',sections:['Overview','Bed allocation','Safety alerts','Ward staffing']},
  {id:'lab',name:'Laboratory',info:'Enter, verify and release lab results.',sections:['Overview','Enter result','Results']},
  {id:'pharmacy',name:'Pharmacy',info:'Review prescriptions and track stock.',sections:['Overview','Prescription queue','Inventory']},
  {id:'patient',name:'Patient',info:'View your own released records.',sections:['Overview','My admission','My lab results','My prescriptions']},
  {id:'admin',name:'Administrator',info:'Manage the hospital workspace.',sections:['Overview','Staff accounts','Ward configuration']},
];
export const initial = {
  patients:[{id:'P-1001',name:'Sample Patient 01',age:'43',ward:'Ward A'},{id:'P-1002',name:'Sample Patient 02',age:'62',ward:'Ward A'}],
  beds:[{id:'A-101',ward:'Ward A',patient:'P-1001',nurse:'Nurse A'},{id:'A-102',ward:'Ward A',patient:'',nurse:'Nurse A'},{id:'A-103',ward:'Ward A',patient:'',nurse:'Nurse B'},{id:'B-101',ward:'Ward B',patient:'',nurse:'Nurse C'}],
  notes:[],labs:[],prescriptions:[],alerts:[{id:'ALT-001',ward:'Ward A',time:'10:24 AM',ack:false}],
  medicines:[{name:'Sample medication',batch:'S-01',quantity:12,expiry:'2030-06-30'}],
  staff:roles.filter(r=>r.id!=='patient').map((r,i)=>({id:'S-'+(101+i),name:r.name+' 01',role:r.name,ward:'Ward A'}))
};
