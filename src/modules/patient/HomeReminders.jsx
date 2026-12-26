import React,{useEffect,useState} from 'react';
import {onSnapshot} from 'firebase/firestore';
import {dischargeRef} from '../../discharge.js';
import {Field,Notice,Table} from '../../components.jsx';
import {DischargeProgress,DischargeMedicines} from '../DischargePlan.jsx';
import {useHomeReminders,addHomeReminder,removeHomeReminder,nextOccurrence,recentOccurrence,timeValue} from '../../home-reminders.js';
export function PatientDischargeProgress({profile,stay}){
 const [state,setState]=useState();
 useEffect(()=>{setState(undefined);if(!stay)return;return onSnapshot(dischargeRef(profile.patient,stay.stayId),{includeMetadataChanges:true},s=>{if(!s.metadata.fromCache&&!s.metadata.hasPendingWrites)setState(s.data()?.status||null);},()=>setState(null));},[profile.patient,stay?.stayId]);
 return <DischargeProgress status={state}/>;
}
export function HomeReminders({profile}){
 const feed=useHomeReminders(profile,true);
 const [now,tick]=useState(Date.now),[repeat,setRepeat]=useState('once'),[busy,setBusy]=useState(false),[message,report]=useState('');
 useEffect(()=>{const t=setInterval(()=>tick(Date.now()),1000*30);return()=>clearInterval(t);},[]);
 async function save(e){
  e.preventDefault();if(busy||!feed.stay)return;
  const f=new FormData(e.currentTarget),index=Number(f.get('medicine')),start=new Date(f.get('start')).getTime();
  const end=repeat==='daily'?new Date(f.get('end')+'T'+String(f.get('start')).split('T')[1]).getTime():start;
  if(!feed.meds?.[index]||!f.has('verified'))return report('Confirm the time matches the written discharge instructions.');
  setBusy(true);report('');try{await addHomeReminder(profile.patient,feed.stay.id,index,start,end,repeat);report('Reminder saved. This does not change your prescription.');}catch(e){report(e.message||'Could not save reminder.');}finally{setBusy(false);}
 }
 if(feed.error)return <Notice>Home reminder records unavailable. Check your connection.</Notice>;
 if(!feed.ready)return <p role="status">Checking completed discharge records.</p>;
 if(!feed.stay)return <p className="empty">Personal reminders become available after a completed discharge.</p>;
 return <div className="home-reminders"><Notice>Use only the instructions in your latest clinician-approved discharge plan. Reminders are personal prompts, not medication orders or confirmation that a dose was taken. Alerts appear while NexCare is open. For time-zone changes or missed reminders, check with your clinician.</Notice>
 <DischargeMedicines medications={feed.meds}/>
 {feed.record?.followUp&&<div className="discharge-plan"><h3>Follow-up instructions</h3><p style={{whiteSpace:'pre-wrap'}}>{feed.record.followUp}</p></div>}
 {!!feed.meds?.length&&<form onSubmit={save}>
 <Field label="Medicine from your discharge plan"><select name="medicine" required defaultValue=""><option value="" disabled>Choose medicine</option>{feed.meds.map((m,i)=><option key={i} value={i}>{m.name} - {m.dose} - {m.timing}</option>)}</select></Field>
 <Field label="Reminder date and time"><input name="start" type="datetime-local" required/></Field>
 <Field label="Repeat"><select name="repeat" value={repeat} onChange={e=>setRepeat(e.target.value)}><option value="once">Once</option><option value="daily">Daily (every 24 hours)</option></select></Field>
 {repeat==='daily'&&<Field label="Last reminder date (as instructed by your doctor)"><input name="end" type="date" required/></Field>}
 <label className="discharge-check"><input type="checkbox" name="verified" required/> I checked these reminder times against my doctor's written instructions.</label>
 <button disabled={busy}>Save medicine reminder</button>
 </form>}
 {message&&<Notice>{message}</Notice>}
 <h3>My saved reminders</h3><Table headers={['Medicine','Next reminder','Repeat','Action']} empty="No personal reminders saved." rows={feed.rows.map(r=>{const next=nextOccurrence(r,now),due=recentOccurrence(r,now);return [feed.meds?.[r.medicineIndex]?.name||'Medicine',due?'Reminder time reached':next?new Date(next).toLocaleString():'Finished',r.repeat==='daily'?'Daily until '+new Date(timeValue(r.endAt)).toLocaleDateString():'Once',<button type="button" className="outline" onClick={async()=>{try{await removeHomeReminder(profile.patient,feed.stay.id,r.id)}catch{report('Unable to remove this reminder.')}}}>Remove</button>]})}/>
 </div>;
}

