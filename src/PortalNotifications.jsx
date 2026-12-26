import React,{useEffect,useRef,useState} from 'react';
import {Bell,Check,ChevronRight,X,AlertTriangle,ArrowUpRight,Clock3} from 'lucide-react';
import {collection,doc,limit,onSnapshot,orderBy,query,where} from 'firebase/firestore';
import {db} from './firebase-local.js';
import './portal-notifications.css';
import {useHomeReminders,nextOccurrence,recentOccurrence} from './home-reminders.js';

const ts=t=>typeof t?.toMillis==='function'?t.toMillis():0;
const labelDate=t=>t?new Date(t).toLocaleString():'';
const nameOf=r=>r.patientName||r.patient||'Patient';
const item=(id,title,detail,to,time=0,urgent=false)=>({id,title,detail,to,time,urgent});
const snapshotRows=snap=>snap.docs.map(d=>({...d.data(),id:d.id}));

function useRoleFeed(role,profile){
  const [feed,setFeed]=useState({rows:[],error:false,ready:false});
  const uid=profile?.uid,ward=profile?.ward;
  useEffect(()=>{
    setFeed({rows:[],error:false,ready:false});
    if(role==='nurse'&&!ward)return;
    let ref;
    if(role==='nurse')ref=query(collection(db,'wardMonitoring',ward,'alerts'),orderBy('detectedAt','desc'),limit(50));
    else if(role==='pharmacy')ref=collection(db,'pharmacyHandwritten');
    else return;
    let active=true;
    const stop=onSnapshot(ref,{includeMetadataChanges:true},snap=>{if(active&&!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites)setFeed({rows:snapshotRows(snap),ready:true,error:false});},()=>active&&setFeed({rows:[],ready:true,error:true}));
    return()=>{active=false;stop();};
  },[role,uid,ward]);
  return feed;
}

function usePatientFeed(role,profile){
  const patient=role==='patient'?profile?.patient:null;
  const [admission,setAdmission]=useState(null),[chart,setChart]=useState({stayId:null,orders:[],sheets:[],ready:false,error:false}),[dispensing,setDispensing]=useState({});
  useEffect(()=>{setAdmission(null);if(!patient)return;return onSnapshot(doc(db,'patientAdmissions',patient),{includeMetadataChanges:true},snap=>{
    if(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites){const r=snap.data();setAdmission({patient,stayId:r?.status==='occupied'?r.stayId:null,ready:true});}
  },()=>setAdmission({patient,error:true,ready:true}));},[patient]);
  const stayId=admission?.patient===patient?admission.stayId:null;
  useEffect(()=>{
    setChart({stayId,orders:[],sheets:[],ready:false,error:false});if(!patient||!stayId)return;
    let active=true;
    const chartRef=kind=>collection(db,'clinical',patient,'admissions',stayId,kind);
    function watch(key,ref){return onSnapshot(ref,{includeMetadataChanges:true},snap=>{
      if(active&&!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites)setChart(old=>({...old,[key]:snapshotRows(snap),[key+'Ready']:true,stayId,ready:true}));
    },()=>active&&setChart(old=>({...old,error:true,ready:true}))); }
    const a=watch('orders',query(chartRef('prescriptions'),where('status','in',['Issued','Dispensed'])));
    const b=watch('sheets',query(chartRef('handwrittenPrescriptions'),where('status','==','Signed')));
    return()=>{active=false;a();b();};
  },[patient,stayId]);
  const sheetIds=chart.stayId===stayId?chart.sheets.map(s=>s.id).join('|'):'';
  useEffect(()=>{
    setDispensing({});if(!patient||!stayId||!sheetIds)return;let active=true;
    const stops=sheetIds.split('|').map(id=>onSnapshot(collection(db,'pharmacyHandwritten',id,'dispensing'),{includeMetadataChanges:true},snap=>{
      if(active&&!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites)setDispensing(old=>({...old,[id]:snapshotRows(snap)}));
    },()=>{if(active)setDispensing(old=>({...old,[id]:[]}));}));return()=>{active=false;stops.forEach(s=>s());};
  },[patient,stayId,sheetIds]);
  const ready=!!(patient&&admission?.patient===patient&&admission.ready&&(!stayId||(chart.stayId===stayId&&chart.ordersReady&&chart.sheetsReady&&chart.sheets.every(s=>Object.prototype.hasOwnProperty.call(dispensing,s.id)))));
  return {admission:admission?.patient===patient?admission:null,orders:chart.stayId===stayId?chart.orders:[],sheets:chart.stayId===stayId?chart.sheets:[],dispensing,ready,error:admission?.error||chart.error};
}

export function buildPortalNotifications(role,data,feed,patientFeed,now,homeFeed){
  const list=[];const link=page=>'#/'+role+'/'+page;
  if(role==='reception'){
    for(const r of data.requests||[])if(['occupied','released','cancelled','verified','reserved'].includes(r.status)){
      const title={occupied:'Admission confirmed',released:'Patient discharged',cancelled:'Admission request cancelled',verified:'Placement verified',reserved:'Bed reserved'}[r.status];
      list.push(item('reception-'+r.id+'-'+r.status,title,nameOf(r)+(r.bed?' � '+r.bed:''),link('admissions'),ts(r.releasedAt)||ts(r.admittedAt)||ts(r.verifiedAt)||ts(r.createdAt)));
    }
  }else if(role==='head-nurse'){
    for(const r of data.requests||[]){
      if(['waiting','verified','reserved'].includes(r.status))list.push(item('bed-'+r.id+'-'+r.status,'Bed allocation needs review',nameOf(r)+' � '+(r.status==='waiting'?'Awaiting placement verification':r.status==='verified'?'Verified placement':'Reserved bed'),link('bed-allocation'),ts(r.createdAt)));
      else if(r.status==='occupied'&&(!r.nurseUid||!r.doctorUid))list.push(item('staff-'+r.id+'-'+(!r.nurseUid?'n':'')+(!r.doctorUid?'d':''),'Care team assignment needed',nameOf(r)+' � '+(r.ward||'Ward pending'),link('ward-staffing'),ts(r.admittedAt)));
    }
    for(const b of data.beds||[])if(b.status==='cleaning')list.push(item('clean-'+b.id,'Bed awaiting cleaning',b.id+' � '+(b.ward||''),link('bed-allocation')));
  }else if(role==='nurse'){
    for(const a of feed.rows||[])if(!a.acknowledgedAt)list.push(item('fall-'+a.id,'Possible fall detected',data.profile?.ward+' � Review alert and respond',link('safety-alerts'),ts(a.detectedAt),true));
    for(const a of data.assigned||[])list.push(item('nurse-assigned-'+a.stayId,'Assigned patient',nameOf(a)+' � '+(a.bed||a.ward||''),link('assigned-patients')));
  }else if(role==='doctor'){
    for(const a of data.assigned||[])list.push(item('doctor-assigned-'+a.stayId,'Patient assigned to you',nameOf(a)+' � '+(a.bed||a.ward||''),link('assigned-patients')));
  }else if(role==='pharmacy'){
    for(const r of feed.rows||[])if(r.status==='Needs review')list.push(item('handwritten-'+r.id,'New prescription to review',nameOf(r),link('overview'),ts(r.signedAt)));
    for(const r of data.orders||[])if(r.status==='Issued')list.push(item('order-'+r.id,'Medication order awaiting dispensing',nameOf(r)+' � '+r.medicine,link('overview'),ts(r.issuedAt)));
  }else if(role==='patient'){
    if(homeFeed?.ready&&!homeFeed.error){
      for(const r of homeFeed.rows){
        const med=homeFeed.meds?.[r.medicineIndex];if(!med)continue;
        const due=recentOccurrence(r,now),next=nextOccurrence(r,now);
        if(due)list.push(item('home-due-'+r.id+'-'+due,'Home medicine reminder',med.name+' - Check your doctor-approved instructions',link('medicine-reminders'),due));
        else if(next)list.push(item('home-reminder-'+r.id+'-'+next,'Upcoming home medicine reminder',med.name+' - '+labelDate(next),link('medicine-reminders'),next));
      }
    }
    for(const s of patientFeed.sheets||[]){
      list.push(item('patient-sheet-'+s.id,'Prescription available','Signed by '+s.authorName,link('my-prescriptions'),ts(s.recordedAt)));
      for(const d of patientFeed.dispensing?.[s.id]||[])list.push(item('dispensing-'+s.id+'-'+d.id+'-'+d.given+'-'+ts(d.recordedAt),'Pharmacy update',d.medicine+' � '+d.given+' of '+d.prescribed+' units given',link('my-prescriptions'),ts(d.recordedAt)));
    }
    for(const o of patientFeed.orders||[]){
      list.push(item('patient-order-'+o.id+'-'+o.status,o.status==='Dispensed'?'Medicine supplied':'Prescription available',o.medicine,link('my-prescriptions'),ts(o.dispensedAt)||ts(o.issuedAt)));
      for(const time of o.scheduledTimes||[]){const when=ts(time);if(when>=now)list.push(item('reminder-'+o.id+'-'+when,'Scheduled medicine reminder',o.medicine+' � '+labelDate(when)+' � Nurse administration',link('medicine-reminders'),when));else if(when>0&&now-when<=15*60*1000)list.push(item('due-'+o.id+'-'+when,'Scheduled medicine time',o.medicine+' � Nurse administration due; check with your nurse',link('medicine-reminders'),when));}
    }
  }
  return list.sort((a,b)=>Number(b.urgent)-Number(a.urgent)||b.time-a.time||a.id.localeCompare(b.id)).slice(0,60);
}

function useNotificationToasts(notices,ready){
  const known=useRef(new Set()),initialized=useRef(false),[toasts,setToasts]=useState([]);
  const signature=notices.map(n=>n.id).join('|');
  useEffect(()=>{
    if(!ready)return;
    let newly;
    if(!initialized.current){
      initialized.current=true;
      // Existing ordinary records belong in the bell, not a flood of popups on sign-in.
      newly=notices.filter(n=>n.urgent);
    }else newly=notices.filter(n=>!known.current.has(n.id));
    notices.forEach(n=>known.current.add(n.id));
    const active=new Set(notices.map(n=>n.id));
    setToasts(old=>[...newly.map(n=>({...n,shownAt:Date.now()})),...old.filter(n=>active.has(n.id)&&!newly.some(m=>m.id===n.id))].sort((a,b)=>Number(b.urgent)-Number(a.urgent)||b.shownAt-a.shownAt).slice(0,8));
  },[signature,ready]);
  useEffect(()=>{const timer=setInterval(()=>setToasts(old=>old.filter(n=>n.urgent||Date.now()-n.shownAt<12000)),1000);return()=>clearInterval(timer);},[]);
  return {toasts,dismiss:id=>setToasts(old=>old.filter(n=>n.id!==id)),dismissAll:()=>setToasts([])};
}
function NotificationToasts({toasts,dismiss,onRead}){
  return <div className="nc-toast-stack" aria-label="New notifications">{toasts.map(n=><article key={n.id} role={n.urgent?'alert':'status'} className={'nc-toast '+(n.urgent?'nc-toast-urgent':'')}><span className="nc-toast-icon">{n.urgent?<AlertTriangle size={24}/>:n.id.startsWith('due-')||n.id.startsWith('reminder-')?<Clock3 size={23}/>:<Bell size={23}/>}</span><div className="nc-toast-message"><div className="nc-toast-kicker">{n.urgent?'URGENT � WARD SAFETY':'NEW NOTIFICATION'}</div><strong>{n.title}</strong><p>{n.detail}</p><a href={n.to} onClick={()=>{onRead(n.id);dismiss(n.id);}}>View details <ArrowUpRight size={15}/></a></div><button type="button" className="nc-toast-close" aria-label={'Dismiss '+n.title} onClick={()=>dismiss(n.id)}><X size={19}/></button>{!n.urgent&&<i className="nc-toast-timer" aria-hidden="true"/>}</article>)}</div>;
}

export function PortalNotifications({role,data,uid}){
  const feed=useRoleFeed(role,data.profile);
  const patientFeed=usePatientFeed(role,data.profile);
  const homeFeed=useHomeReminders(data.profile,role==='patient'&&patientFeed.ready&&!patientFeed.admission?.stayId&&!patientFeed.error);
  const [open,setOpen]=useState(false),[seen,setSeen]=useState(()=>new Set()),[now,setNow]=useState(Date.now),wrap=useRef(null);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(timer);},[]);
  useEffect(()=>{if(!open)return;function outside(e){if(!wrap.current?.contains(e.target))setOpen(false);}function escape(e){if(e.key==='Escape')setOpen(false);}document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);}},[open]);
  const notices=buildPortalNotifications(role,data,feed,patientFeed,now,homeFeed);
  const liveReady=role==='patient'?patientFeed.ready&&(patientFeed.admission?.stayId||homeFeed.ready||homeFeed.error||patientFeed.error):role==='nurse'||role==='pharmacy'?feed.ready:true;
  const {toasts,dismiss,dismissAll}=useNotificationToasts(notices,liveReady);
  const unread=notices.filter(n=>!seen.has(n.id)).length;
  function mark(id){setSeen(old=>new Set([...old,id]));}
  return <div className="notification-wrap" ref={wrap}><button type="button" className="notification-bell outline" title="Notifications" aria-label={'Notifications'+(unread?', '+unread+' unread':'')} aria-expanded={open} onClick={()=>setOpen(x=>!x)}><Bell size={20} aria-hidden="true"/>{unread>0&&<span className="notification-count">{Math.min(unread,60)}</span>}</button>
    {open&&<section className="notification-popover" aria-label="Notifications"><header><div><h3>Notifications</h3><p>{unread?unread+' unread updates':'You are up to date'}</p></div><button type="button" className="outline" aria-label="Close notifications" onClick={()=>setOpen(false)}><X size={18}/></button></header>
      {notices.length>0&&<button type="button" className="outline notification-mark" onClick={()=>{setSeen(new Set(notices.map(n=>n.id)));dismissAll();}}><Check size={15}/> Mark all read</button>}
      {(feed.error||patientFeed.error)&&<p role="status" className="notification-empty">Some notifications are unavailable. Check your connection.</p>}
      {!notices.length&&<p className="notification-empty">No notifications right now.{role==='patient'?' Medicine reminders appear when your doctor records a schedule.':''}</p>}
      <div className="notification-list">{notices.map(n=><a key={n.id} href={n.to} className={'notification-entry'+(!seen.has(n.id)?' unread':'')+(n.urgent?' urgent':'')} onClick={()=>{mark(n.id);setOpen(false);}}><div><strong>{n.title}</strong><p>{n.detail}</p>{n.time>0&&<small>{labelDate(n.time)}</small>}</div><ChevronRight size={17} aria-hidden="true"/></a>)}</div>
      <p className="notification-footer">In-app updates only. Reading a notice does not acknowledge a clinical alert.</p></section>}
    <NotificationToasts toasts={toasts} dismiss={dismiss} onRead={mark}/>
  </div>;
}
