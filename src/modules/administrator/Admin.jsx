import React,{useContext} from 'react';
import {Panel,Table,Field,SectionContext} from '../../components.jsx';
import {field} from '../shared.jsx';
import {OverviewCard, OverviewLink} from '../OverviewCard.jsx';

export function Admin({s,update}) {
  const section=useContext(SectionContext);
  if (section==='overview') {
    const occupied=s.beds.filter(b=>b.patient).length;
    return <div className="two">
      <OverviewCard title="Staff directory" sub="Local preview · Fictional staff"
        metrics={[["Staff entries", s.staff.length], ["Roles represented", new Set(s.staff.map(u=>u.role)).size]]}
        message={!s.staff.length && 'No staff entries recorded.'}>
        <OverviewLink role="admin" page="staff-accounts" primary>View staff accounts</OverviewLink>
      </OverviewCard>
      <OverviewCard title="Ward capacity" sub="Preview beds"
        metrics={[
          ['Wards', new Set(s.beds.map(b=>b.ward)).size],
          ['Available beds', s.beds.length-occupied],
          ['Occupied beds', occupied],
        ]} message={!s.beds.length && 'No beds configured in this preview.'}>
        <OverviewLink role="admin" page="ward-configuration">View ward configuration</OverviewLink>
      </OverviewCard>
    </div>;
  }
  return <><Panel title="Staff accounts" sub="Frontend-only staff directory, not real account creation."><Table headers={['Staff ID','Name','Role','Ward']} rows={s.staff.map(u=>[u.id,u.name,u.role,u.ward])}/><form onSubmit={e=>{e.preventDefault();const d=field(e);update(x=>({...x,staff:[...x.staff,{id:'S-'+(101+x.staff.length),...d}]}));e.currentTarget.reset()}}><Field label="Fictional staff name"><input name="name" required/></Field><Field label="Role"><select name="role">{['Reception','Nurse','Head nurse','Doctor','Laboratory','Pharmacy','Administrator'].map(r=><option key={r}>{r}</option>)}</select></Field><Field label="Ward"><select name="ward"><option>Ward A</option><option>Ward B</option></select></Field><button>Add staff to preview</button></form></Panel><Panel title="Ward configuration"><Table headers={['Ward','Bed','Status']} rows={s.beds.map(b=>[b.ward,b.id,b.patient?'Occupied':'Available'])}/></Panel></>
}
