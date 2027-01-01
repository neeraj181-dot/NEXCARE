import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Pause, Play, Sparkle } from 'lucide-react';
import { PortalPage } from './PortalPage.jsx';
import bedsideArt from './assets/illustrations/people/nurse.webp';
import './welcome.css';

export default function Welcome() {
  const videoRef = useRef(null);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const [playing, setPlaying] = useState(() =>
    !(typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  );

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => {
      const prefersReduced = media.matches;
      setReducedMotion(prefersReduced);
      const video = videoRef.current;
      if (!video) return;
      if (prefersReduced) {
        video.pause();
        setPlaying(false);
      }
    };
    media.addEventListener('change', syncMotion);
    return () => media.removeEventListener('change', syncMotion);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    if (reducedMotion) {
      video.pause();
      setPlaying(false);
      return;
    }
    const attempt = video.play();
    if (attempt && typeof attempt.catch === 'function') {
      attempt.catch(() => setPlaying(false));
    }
  }, [reducedMotion]);

  function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.muted = true;
      const attempt = video.play();
      if (attempt && typeof attempt.catch === 'function') {
        attempt.catch(() => setPlaying(false));
      }
      setPlaying(true);
    } else {
      video.pause();
      setPlaying(false);
    }
  }

  return <PortalPage className="welcome" header={
    <img src="/nexcare-wordmark.svg" alt="NexCare" width="154" height="35" />
  }>
    <section className="welcome-hero" aria-labelledby="welcome-title">
      <div className="welcome-copy">
        <h1 id="welcome-title">A clearer path <span>to inpatient care.</span></h1>
        <p>NexCare brings admissions, ward care, and patient updates together in six workspaces for hospital teams and patients.</p>
        <a className="welcome-cta" href="#/login">Sign in <ArrowRight size={20} aria-hidden="true" /></a>
        <p className="welcome-demo">Academic prototype · Fictional records only</p>
      </div>
      <div className="welcome-art">
        <img src={bedsideArt} width="1536" height="1024"
          alt="Colored-pencil illustration of a nurse checking a patient's blood pressure at the bedside" />
        <Sparkle className="welcome-sparkle" size={25} strokeWidth={1.4} aria-hidden="true" />
      </div>
    </section>

    <section className="welcome-monitoring" aria-labelledby="welcome-monitoring-title">
      <div className="welcome-monitoring-copy">
        <h2 id="welcome-monitoring-title">AI-powered fall monitoring</h2>
        <p>
          NexCare evaluates body posture transitions locally with OpenCV and YOLO pose estimation—keeping video
          on the monitoring workstation without storing or streaming patient footage.
        </p>
        <p>
          When a possible fall is detected, only ward-level alert metadata is sent to the assigned Nurse Portal for
          human verification and acknowledgement.
        </p>
      </div>

      <figure className="welcome-video-figure">
        <div className="welcome-video-frame" data-playing={playing ? 'true' : 'false'}>
          <video
            ref={videoRef}
            src="/video1080.mp4"
            autoPlay={!reducedMotion}
            muted
            loop
            playsInline
            preload="metadata"
            aria-label="Simulated hospital ward demonstration showing pose-based fall detection"
            onClick={togglePlayback}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
          <button
            type="button"
            className="welcome-video-toggle"
            onClick={togglePlayback}
            aria-pressed={!playing}
            aria-label={playing ? 'Pause simulated fall monitoring video' : 'Play simulated fall monitoring video'}
          >
            {playing
              ? <Pause size={22} aria-hidden="true" />
              : <Play size={22} className="welcome-video-play-icon" aria-hidden="true" />}
          </button>
        </div>
        <figcaption className="welcome-video-bar">
          <span>Illustrative footage · Simulated ward monitoring</span>
        </figcaption>
      </figure>
    </section>

    <footer className="welcome-footer" aria-label="NexCare footer">
      <img src="/nexcare-wordmark.svg" alt="NexCare" width="110" height="25" />
      <p>Academic inpatient management prototype · Fictional records only</p>
    </footer>
  </PortalPage>;
}
