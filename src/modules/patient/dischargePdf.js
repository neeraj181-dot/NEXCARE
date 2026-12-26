import {PDFDocument} from 'pdf-lib';
import {auth} from '../../firebase-local.js';

export async function saveDischargePdf(profile,stay,record){
  const pdf=await PDFDocument.create();
  pdf.setTitle('NexCare � Fictional discharge summary');
  const canvas=document.createElement('canvas');
  canvas.width=1190; canvas.height=1684;
  const ctx=canvas.getContext('2d');
  ctx.scale(2,2);
  let y=0;
  function line(text,size=12,bold=false){
    ctx.font=(bold?'bold ':'')+size+'px Arial, sans-serif';
    ctx.fillStyle='#222932';
    ctx.fillText(text,44,y);
    y+=size+7;
  }
  function header(){
    ctx.fillStyle='#fff';ctx.fillRect(0,0,595,842);
    y=55;
    line('NexCare � Discharge summary',22,true);
    line('FICTIONAL DEMO � NOT VALID FOR CLINICAL USE',11,true);
    line(profile.name+' � '+record.patient);
    line('Discharged '+stay.dischargedAt.toDate().toISOString());
    y+=12;
  }
  async function page(){
    const image=await pdf.embedPng(canvas.toDataURL('image/png'));
    pdf.addPage([595,842]).drawImage(image,{x:0,y:0,width:595,height:842});
  }
  async function paragraph(text){
    for(const part of text.split(/\r?\n/)){
      let row='';
      for(const ch of part){
        ctx.font='12px Arial, sans-serif';
        if(ctx.measureText(row+ch).width>500){
          if(y>780){await page();header();}
          line(row);row='';
        }
        row+=ch;
      }
      if(y>780){await page();header();}
      line(row);
    }
  }
  header();
  await paragraph('Admission '+stay.id+' � Authorized by '+record.doctor);
  y+=10;line('Discharge summary',15,true);
  await paragraph(record.summary);
  if(y>735){await page();header();}
  y+=10;line('Doctor-approved home medicines',15,true);
  if(record.medications===undefined)await paragraph('Separate home medication list not recorded.');
  else if(!record.medications.length)await paragraph('No home medicines prescribed in this discharge plan.');
  else for(const m of record.medications){await paragraph(m.name+' | Dose / route: '+m.dose+' | Timing: '+m.timing+' | Duration: '+m.duration+' | '+(m.instructions||''));}
  if(y>735){await page();header();}
  y+=10;line('Follow-up instructions',15,true);
  await paragraph(record.followUp);
  await page();
  const bytes=await pdf.save();
  if(auth.currentUser?.uid!==profile.uid) throw Error('Session changed');
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const link=document.createElement('a');
  link.href=url;link.download='NexCare-Discharge-'+stay.id+'.pdf';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
