import {PDFDocument} from 'pdf-lib';
import {auth} from '../../firebase-local.js';

// Render with browser fonts so names and instructions keep their Unicode characters.
export async function savePrescription(profile,rx) {
  const pdf=await PDFDocument.create();
  pdf.setTitle('NexCare · Fictional inpatient prescription');
  const canvas=document.createElement('canvas');
  canvas.width=1785;
  canvas.height=2526;
  const c=canvas.getContext('2d');
  c.scale(3,3);
  const ink='#222932',accent='#bf480e';
  function line(text,x,y,size=12,bold=false,color=ink){
    c.font=(bold?'bold ':'')+size+'px Arial, sans-serif';
    c.fillStyle=color;
    c.fillText(text,x,y);
  }
  c.fillStyle='white';
  c.fillRect(0,0,595,842);
  c.fillStyle=accent;
  c.fillRect(0,0,595,8);
  line('NexCare',44,57,25,true,accent);
  line('FICTIONAL DEMO  /  NOT VALID FOR USE',301,54,11,true,accent);
  line('Inpatient prescription',44,112,26,true);
  line('Prescription ID  '+rx.id,44,139);
  line('Patient',44,189,11,true,accent);
  line('Issuing doctor',305,189,11,true,accent);
  line(profile.name,44,212,15,true);
  line(rx.authorName,305,212,15,true);
  line('Hospital ID  '+rx.patient,44,235);
  line('Issued  '+rx.issuedAt.toDate().toISOString().slice(0,19).replace('T',' ')+' UTC',305,235,11);
  line('Admission  '+rx.stayId,44,272,10);
  c.fillStyle='#fff1e6';
  c.fillRect(44,306,507,90);
  line(rx.medicine,60,341,18,true);
  line('Units issued  '+rx.quantity,60,374);
  line('Status  '+rx.status,320,374,12,true);
  line('Fictional order instructions',44,438,13,true,accent);
  let y=464;
  let row='';
  c.font='12px Arial, sans-serif';
  for(const ch of rx.instructions.replace(/\s+/g,' ')){
    if(c.measureText(row+ch).width>500){
      line(row,44,y);
      row='';
      y+=18;
    }
    row+=ch;
  }
  line(row,44,y);
  line('Nurse administration schedule (UTC)',44,630,13,true,accent);
  const times=rx.scheduledTimes?.map(t=>t.toDate().toISOString().slice(0,16).replace('T',' '));
  (times?.length?times:['No schedule recorded']).forEach((t,i)=>line(t,44,655+i*19));
  line('For information only. Do not self-administer medicines.',44,762,13,true);
  line('Fictional training record. Not valid for treatment or dispensing.',44,787,11);
  const image=await pdf.embedPng(canvas.toDataURL('image/png'));
  pdf.addPage([595,842]).drawImage(image,{x:0,y:0,width:595,height:842});
  const bytes=await pdf.save();
  if(auth.currentUser?.uid!==profile.uid) throw Error('Session changed');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  link.download='NexCare-'+rx.id+'.pdf';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
