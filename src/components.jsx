import React,{createContext,useContext,useEffect,useRef} from 'react';
import {ArrowUpRight,ArrowLeft,LayoutDashboard,ClipboardList,BedDouble,Bell,FileText,Pill,Settings} from 'lucide-react';
import { PortalArt, PortalPage, ThemeToggle, useTheme } from './PortalPage.jsx';
import {clearPortalScroll, usePortalScroll} from './portal-scroll.js';
export const slug=s=>s.toLowerCase().replaceAll(' ','-');
export const SectionContext=createContext('overview');

export function SelectPortal({ roles }) {
  const heading=useRef(null);
  useEffect(()=>heading.current?.focus({preventScroll:true}),[]);
  return (
    <PortalPage className="chooser" header={
      <a href="#/" aria-label="NexCare home"><img src="/nexcare-wordmark.svg" alt="NexCare" width="154" /></a>
    }>
      <div className="chooser-background" aria-hidden="true">
        <div className="chooser-pattern">
          <span /><span /><span /><span />
        </div>
      </div>
      <section aria-labelledby="portal-title">
        <h1 id="portal-title" ref={heading} tabIndex={-1}>Choose your portal</h1>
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

export function Shell({role,section,children,firebase=false,cloud=false,onSignOut,notifications,scrollReady=true}) {
  const [theme,toggleTheme]=useTheme();
  const frame=usePortalScroll(role.id+'/'+section,scrollReady);
  return <div ref={frame} className="frame" data-theme={theme}>
    <aside className="sidebar">
      <img className="workspace-brand" src="/nexcare-wordmark.svg" alt="NexCare" width="112" height="26" />
      <div className="role-name">{role.name}</div>
      <nav aria-label="Portal navigation">
        {role.sections.map((s,i)=>{
          const I=s.includes('alert')?Bell:s.includes('bed')?BedDouble:s.includes('record')||s.includes('result')?FileText:s.includes('cription')?Pill:s.includes('config')?Settings:i===0?LayoutDashboard:ClipboardList;
          return <a key={s} href={'#/'+role.id+'/'+slug(s)} aria-current={section===slug(s)?'page':undefined}>
            <I size={17} aria-hidden="true" />{s}
          </a>;
        })}
      </nav>
      <a className="back" href="#/portals" onClick={event=>{clearPortalScroll();onSignOut?.(event);}}><ArrowLeft size={17} aria-hidden="true" />All portals</a>
      <p className="side-foot">{cloud?'NexCare · Cloud pilot':firebase?"NexCare · Local Firebase":"NexCare · Frontend only"}</p>
    </aside>
    <main className="workspace" data-section={section}>
      <header className="topline">
        <span>Inpatient management <b>/ {role.name}</b></span>
        <div className="workspace-toolbar">
          <span className="flag">{cloud?'Cloud Firebase · fictional pilot':firebase?"Local Firebase · fictional data":"Sample records"}</span>
          {notifications}<ThemeToggle theme={theme} onToggle={toggleTheme} />
        </div>
      </header>
      <div className="content">
        <div className="page-heading" id="overview">
          <h1>{section==='overview'?role.name+' workspace':role.sections.find(s=>slug(s)===section)}</h1>
          <p>{role.info}</p>
        </div>
        {children}
        <footer>{cloud?'Cloud pilot · Fictional records only · No live monitoring':firebase
          ? `Local emulator · Fictional records only · ${role.id==='nurse'?'Demo monitoring only':'No live monitoring'}`
          : 'Frontend only · Data resets on page refresh · No live monitoring'}</footer>
      </div>
    </main>
  </div>;
}
export function Panel({title,id,sub,children}){const section=useContext(SectionContext),panelId=id||slug(title);if(section!=='overview'&&section!==panelId)return null;return <section className="panel" id={panelId}><div className="panel-head"><h2>{title}</h2>{sub&&<p>{sub}</p>}</div>{children}</section>}
export function Table({headers,rows,empty='No records to display'}){return rows.length?<div className="table-scroll"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>:<p className="empty">{empty}</p>}
export function Tag({children,tone='blue'}){return <span className={'tag '+tone}>{children}</span>}
export function Field({label,children}){return <label>{label}{children}</label>}
export function Notice({children}){return <p role="status" className="notice">{children}</p>}
