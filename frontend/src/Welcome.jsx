import React from 'react';
import { ArrowRight, BedDouble, Bell, Sparkle, Users } from 'lucide-react';
import { PortalPage } from './PortalPage.jsx';
import bedsideArt from './assets/illustrations/people/nurse.webp';
import './welcome.css';

export default function Welcome() {
  return <PortalPage className="welcome" header={
    <img src="/nexcare-wordmark.svg" alt="NexCare" width="154" height="35" />
  }>
    <section className="welcome-hero" aria-labelledby="welcome-title">
      <div className="welcome-copy">
        <h1 id="welcome-title">A clearer path <span>to inpatient care.</span></h1>
        <p>NexCare brings admissions, ward care, and patient updates together in six workspaces for hospital teams and patients.</p>
        <a className="welcome-cta" href="#/login">Get Started <ArrowRight size={20} aria-hidden="true" /></a>
        <p className="welcome-demo">Local prototype with fictional records</p>
      </div>
      <div className="welcome-art">
        <img src={bedsideArt} width="1536" height="1024"
          alt="Colored-pencil illustration of a nurse checking a patient's blood pressure at the bedside" />
        <Sparkle className="welcome-sparkle" size={25} strokeWidth={1.4} aria-hidden="true" />
      </div>
    </section>
    <section className="welcome-overview" aria-labelledby="welcome-overview-title">
      <h2 id="welcome-overview-title">Follow an inpatient stay</h2>
      <ul>
        <li>
          <Users size={23} aria-hidden="true" />
          <div><h3>Six role-specific portals</h3><p>One sign-in opens Reception, Head Nurse, Nurse, Doctor, Pharmacy, or Patient based on your account role.</p></div>
        </li>
        <li>
          <BedDouble size={23} aria-hidden="true" />
          <div><h3>From admission to medication</h3><p>Explore bed allocation, ward handover, clinical records, prescriptions, and patient updates.</p></div>
        </li>
        <li>
          <Bell size={23} aria-hidden="true" />
          <div><h3>Ward-only safety alerts</h3><p>Nurses can review and acknowledge demo possible-fall alerts for their own ward.</p></div>
        </li>
      </ul>
    </section>
  </PortalPage>;
}
