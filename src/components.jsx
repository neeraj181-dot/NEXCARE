import React,{createContext,useContext} from 'react';
import {Activity,ArrowUpRight,ArrowLeft,LayoutDashboard,ClipboardList,BedDouble,Bell,FileText,Pill,Settings} from 'lucide-react';
import { PortalArt, PortalPage } from './PortalPage.jsx';
export const slug=s=>s.toLowerCase().replaceAll(' ','-');
export const SectionContext=createContext('overview');
export function Brand(){return <div className="brand"><span className="mark"><Activity size={23}/></span><span><strong>NexCare</strong><small>Inpatient care</small></span></div>}

export function SelectPortal({ roles }) {
  return (
    <PortalPage className="chooser" header={
      <img src="/nexcare-wordmark.svg" alt="NexCare" width="154" />
    }>
      <div className="chooser-background" aria-hidden="true">
        <div className="chooser-pattern">
          <span /><span /><span /><span />
        </div>
      </div>
      <section aria-labelledby="portal-title">
        <h1 id="portal-title">Choose your portal</h1>
        <p>Sign in to explore a workspace with sample records.</p>
        <div className="portal-grid">
          {roles.map(role => (
            <a className="portal-card" href={'#/' + role.id + '/login'} key={role.id}>
              <PortalArt role={role} />
              <h2>{role.name}<ArrowUpRight size={20} aria-hidden="true" /></h2>
              <p>{role.info}</p>
            </a>
          ))}
        </div>
      </section>
    </PortalPage>
  );
}

export function Shell({role,section,children,firebase=false,onSignOut}){return <div className="frame"><aside className="sidebar"><Brand/><div><p className="side-label">Workspace</p><div className="role-name">{role.name}</div></div><nav aria-label="Portal navigation">{role.sections.map((s,i)=>{const I=s.includes('alert')?Bell:s.includes('bed')?BedDouble:s.includes('record')||s.includes('result')?FileText:s.includes('cription')?Pill:s.includes('config')?Settings:i===0?LayoutDashboard:ClipboardList;return <a key={s} href={'#/'+role.id+'/'+slug(s)} aria-current={section===slug(s)?'page':undefined}><I size={17}/>{s}</a>})}</nav><a className="back" href="#/" onClick={onSignOut}><ArrowLeft size={17}/>All portals</a><p className="side-foot">{firebase?"NexCare · Local Firebase":"NexCare · Frontend only"}</p></aside><main className="workspace" data-section={section}><header className="topline"><span>Inpatient management <b>/ {role.name}</b></span><span className="flag">{firebase?"Local Firebase · fictional data":"Sample records"}</span></header><div className="content"><div className="page-heading" id="overview"><p className="eyebrow">{role.name} portal</p><h1>{section==='overview'?role.name+' workspace':role.sections.find(s=>slug(s)===section)}</h1><p>{role.info}</p></div>{children}<footer>{firebase?"Local emulator · Fictional records only · No live monitoring":"Frontend only · Data resets on page refresh · No live monitoring"}</footer></div></main></div>}
export function Panel({title,id,sub,children}){const section=useContext(SectionContext),panelId=id||slug(title);if(section!=='overview'&&section!==panelId)return null;return <section className="panel" id={panelId}><div className="panel-head"><h2>{title}</h2>{sub&&<p>{sub}</p>}</div>{children}</section>}
export function Table({headers,rows,empty='No records to display'}){return rows.length?<div className="table-scroll"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>:<p className="empty">{empty}</p>}
export function Tag({children,tone='blue'}){return <span className={'tag '+tone}>{children}</span>}
export function Field({label,children}){return <label>{label}{children}</label>}
export function Notice({children}){return <p role="status" className="notice">{children}</p>}
