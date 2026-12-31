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

// One document per prescription sheet. Only already-issued records are supplied by Patient.jsx.
export async function savePrescriptionSheet(profile,rows) {
  if (!rows.length || rows.some(rx=>!['Issued','Dispensed'].includes(rx.status) || rx.patient!==profile.patient ||
    rx.stayId!==rows[0].stayId || rx.authorUid!==rows[0].authorUid || rx.sheetId!==rows[0].sheetId)) throw Error('Invalid prescription sheet');
  const pdf=await PDFDocument.create();
  pdf.setTitle('NexCare - Inpatient prescription sheet');
  const first=rows[0];
  const pageCount=Math.ceil(rows.length/2);
  for(let page=0;page<pageCount;page++){
    const canvas=document.createElement('canvas');canvas.width=1785;canvas.height=2526;
    const c=canvas.getContext('2d');c.scale(3,3);const ink='#252525',accent='#bd450e';
    function line(t,x,y,size=12,bold=false,color=ink){c.font=(bold?'bold ':'')+size+'px Arial, sans-serif';c.fillStyle=color;c.fillText(String(t??''),x,y);}
    function wrapped(t,x,y,width,size=12){c.font=size+'px Arial, sans-serif';let row='';for(const ch of String(t??'').replace(/\s+/g,' ')){if(c.measureText(row+ch).width>width){line(row,x,y,size);row='';y+=16;}row+=ch;}if(row)line(row,x,y,size);return y;}
    c.fillStyle='white';c.fillRect(0,0,595,842);c.fillStyle=accent;c.fillRect(0,0,595,8);
    line('NexCare',44,55,26,true,accent);line('FICTIONAL TRAINING RECORD',330,52,10,true,accent);
    line('Inpatient prescription',44,102,24,true);line('Sheet reference: '+(first.sheetId||first.id),44,127,10);
    c.strokeStyle='#b0b0b0';c.strokeRect(44,148,507,104);c.beginPath();c.moveTo(296,148);c.lineTo(296,252);c.stroke();
    line('PATIENT',56,169,10,true,accent);wrapped(profile.name,56,190,225,14);line('Hospital ID: '+first.patient,56,231,11);
    line('PRESCRIBING DOCTOR',308,169,10,true,accent);wrapped(first.authorName,308,190,228,14);line('Recorded '+first.recordedAt.toDate().toISOString().slice(0,10),308,231,11);
    line('℞',44,293,30,true,accent);line('Medicine orders',84,290,15,true);
    rows.slice(page*2,page*2+2).forEach((rx,index)=>{
      const y=310+index*191;c.strokeStyle='#ccc';c.strokeRect(44,y,507,183);c.fillStyle='#fff2e8';c.fillRect(45,y+1,505,32);
      line((page*2+index+1)+'. '+rx.medicine,56,y+22,15,true);
      line('Units: '+rx.quantity+'   |   '+rx.status+'   |   Issued '+rx.issuedAt.toDate().toISOString().slice(0,10),56,y+50,11);
      wrapped(rx.instructions,56,y+72,480,12);
      const times=(rx.scheduledTimes||[]).map(t=>t.toDate().toISOString().slice(0,16).replace('T',' '));
      wrapped('Nurse schedule (UTC): '+(times.length?times.join('; '):'Not scheduled'),56,y+151,480,10);
    });
    c.strokeStyle='#bbb';c.beginPath();c.moveTo(44,711);c.lineTo(551,711);c.stroke();
    line('Electronically issued by: '+first.authorName,44,737,12,true);
    line('For information only. Do not self-administer medicines.',44,765,12,true,accent);
    line('Not valid for treatment or dispensing.   Page '+(page+1)+' of '+pageCount,44,790,10);
    const image=await pdf.embedPng(canvas.toDataURL('image/png'));pdf.addPage([595,842]).drawImage(image,{x:0,y:0,width:595,height:842});
  }
  const bytes=await pdf.save();if(auth.currentUser?.uid!==profile.uid)throw Error('Session changed');
  const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));link.download='NexCare-Prescription-'+(first.sheetId||first.id)+'.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

export async function saveHandwrittenPrescription(profile,row){
  return saveHandwrittenPrescriptionHistory(profile,[row]);
}
export async function saveHandwrittenPrescriptionHistory(profile,rows){
  if(!rows.length||rows.some(row=>row.patient!==profile.patient||row.stayId!==rows[0].stayId||row.status!=='Signed')||auth.currentUser?.uid!==profile.uid)throw Error('Invalid sheets');
  const ordered=[...rows].sort((a,b)=>a.recordedAt.toMillis()-b.recordedAt.toMillis()||a.id.localeCompare(b.id));
  return renderHandwritingPdf(profile.uid,profile.name,ordered,ordered.length===1?'NexCare-Handwritten-'+ordered[0].id+'.pdf':'NexCare-Handwritten-History-'+ordered[0].stayId+'.pdf');
}
export async function savePharmacyHandwrittenHistory(profile,patient,rows){
  if(!rows.length||auth.currentUser?.uid!==profile.uid||rows.some(row=>row.patient!==patient.patient||!['Needs review','Reviewed'].includes(row.status)))throw Error('Invalid Pharmacy sheets');
  const ordered=[...rows].sort((a,b)=>b.signedAt.toMillis()-a.signedAt.toMillis()||b.id.localeCompare(a.id)).map(row=>({...row,recordedAt:row.signedAt}));
  return renderHandwritingPdf(profile.uid,patient.name||patient.patient,ordered,'NexCare-Pharmacy-'+patient.patient+'.pdf');
}
async function renderHandwritingPdf(uid,patientName,ordered,filename){
  const pdf=await PDFDocument.create();pdf.setTitle('NexCare - Handwritten prescriptions');
  for(const [i,row] of ordered.entries()){
  const canvas=document.createElement('canvas');canvas.width=1785;canvas.height=2526;
  const c=canvas.getContext('2d');c.scale(3,3);c.fillStyle='white';c.fillRect(0,0,595,842);c.fillStyle='#bd450e';c.fillRect(0,0,595,8);
  function line(t,x,y,size=12,bold=false,color='#252525'){c.font=(bold?'bold ':'')+size+'px Arial, sans-serif';c.fillStyle=color;const maxWidth=x>=309?551-x:y>=126&&y<=218?232:551-x;c.fillText(String(t??''),x,y,maxWidth);}
  line('NexCare',44,55,26,true,'#bd450e');line('INPATIENT CARE',411,48,10,true,'#6e2d0b');
  line('Academic prototype / fictional record',366,64,9,false,'#616161');
  c.strokeStyle='#bac0c5';c.beginPath();c.moveTo(44,76);c.lineTo(551,76);c.stroke();
  line('Handwritten inpatient prescription',44,108,22,true);
  c.strokeRect(44,126,507,92);c.beginPath();c.moveTo(298,126);c.lineTo(298,218);c.stroke();
  line('PATIENT NAME',55,143,10,true,'#616161');line(patientName,55,165,14,true);
  line('Hospital ID: '+row.patient,55,189,11);
  line('PRESCRIBING DOCTOR',309,143,10,true,'#616161');line(row.authorName,309,165,14,true);
  line('Signed: '+row.recordedAt.toDate().toLocaleString(),309,189,10);
  line('Rx',44,244,21,true,'#bd450e');line('Medicines and instructions',80,243,12,true);
  c.strokeStyle='#bac0c5';c.strokeRect(44,255,507,440);
  const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=row.image;});
  const ratio=Math.min(505/img.width,438/img.height);
  c.drawImage(img,45+(505-img.width*ratio)/2,256,img.width*ratio,img.height*ratio);
  c.beginPath();c.moveTo(347,719);c.lineTo(551,719);c.stroke();
  line(row.authorName,347,738,12,true);line('Electronically recorded',347,755,10);
  line('Fictional training record',44,732,12,true,'#bd450e');
  line('Not valid for real treatment or dispensing.',44,754,10);
  line('Page '+(i+1)+' of '+ordered.length,44,790,10);
  const page=await pdf.embedPng(canvas.toDataURL('image/png'));pdf.addPage([595,842]).drawImage(page,{x:0,y:0,width:595,height:842});
  }
  const bytes=await pdf.save();if(auth.currentUser?.uid!==uid)throw Error('Session changed');
  const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
