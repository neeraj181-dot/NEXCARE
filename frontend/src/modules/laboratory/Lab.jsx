import React,{useContext,useState} from 'react';
import {Panel,Table,Tag,Field,Notice,SectionContext} from '../../components.jsx';
import {uid,field,patientName,PatientSelect} from '../shared.jsx';
import {OverviewCard, OverviewLink} from '../OverviewCard.jsx';

export function Lab({s,update}) {
  const [review,setReview]=useState(false);
  const section=useContext(SectionContext);
  if (section==='overview') {
    const pending=s.labs.filter(result=>result.status==='Pending').length;
    const released=s.labs.filter(result=>result.status==='Released').length;
    const latest=s.labs.at(-1);
    return <div className="two">
      <OverviewCard title="Result queue" sub="Local preview · Fictional results"
        metrics={[["Awaiting review", pending], ["Released results", released]]}
        message={latest ? <>Most recently entered · {latest.test} · {latest.status}</> : 'No laboratory results recorded.'}>
        <OverviewLink role="lab" page="results">View results</OverviewLink>
      </OverviewCard>
      <OverviewCard title="Result entry" message="Enter a result or switch to the reviewer view.">
        <OverviewLink role="lab" page="enter-result" primary>Open result entry</OverviewLink>
      </OverviewCard>
    </div>;
  }
  return <><Panel title="Enter result" sub="Laboratory work is independent of fall detection."><div className="tabs"><button className={review?'outline':'active'} onClick={()=>setReview(false)}>Technician view</button><button className={review?'active':'outline'} onClick={()=>setReview(true)}>Reviewer view</button></div>{!review?<form onSubmit={e=>{e.preventDefault();const d=field(e);update(x=>({...x,labs:[...x.labs,{id:uid(),...d,status:'Pending'}]}));e.currentTarget.reset()}}><Field label="Patient"><PatientSelect patients={s.patients.filter(p=>p.ward==='Ward A')}/></Field><Field label="Test"><input name="test" required placeholder="Fictional test"/></Field><Field label="Result"><input name="result" required placeholder="Sample result"/></Field><button>Save pending result</button></form>:<Notice>Preview of the separate authorized reviewer role. Authentication will be added later.</Notice>}</Panel><Panel title="Results"><Table headers={['Patient','Test','Result','Status','Action']} rows={s.labs.map(l=>[patientName(s,l.patient),l.test,l.result,<Tag>{l.status}</Tag>,review&&l.status==='Pending'?<button className="outline" onClick={()=>update(x=>({...x,labs:x.labs.map(v=>v.id===l.id?{...v,status:'Released'}:v)}))}>Verify & release</button>:'—'])}/></Panel></>
}
