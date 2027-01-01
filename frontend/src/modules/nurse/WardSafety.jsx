import React, {useEffect, useState} from 'react';
import {collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc} from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileVideo,
  Info,
  Radio,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {db} from '../../firebase-local.js';
import {Panel} from '../../components.jsx';
import './ward-safety.css';

const sourceLabels = {recorded:'Recorded footage (test)', live:'Live camera', synthetic:'Simulated event'};

function formatTime(value) {
  return value?.toDate ? value.toDate().toLocaleString() : '—';
}

export function useWardSafety(ward) {
  const [feed, setFeed] = useState();
  const [monitoring, setMonitoring] = useState();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const watch = (ref, read, update) => onSnapshot(ref, {includeMetadataChanges:true}, snapshot => {
      if (snapshot.metadata.hasPendingWrites) return;
      update({ward, data:snapshot.metadata.fromCache ? undefined : read(snapshot)});
    }, () => update({ward, error:true}));
    const stopFeed = watch(query(collection(db,'wardMonitoring',ward,'alerts'),orderBy('detectedAt','desc'),limit(50)),
      snap => snap.docs.map(row => ({...row.data(), id:row.id})), setFeed);
    const stopMonitoring = watch(doc(db,'wardMonitoring',ward), snap => snap.data() ?? null, setMonitoring);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {stopFeed(); stopMonitoring(); clearInterval(timer);};
  }, [ward]);
  const alerts = feed?.ward === ward ? feed.data : undefined;
  const lease = monitoring?.ward === ward ? monitoring.data : undefined;
  const monitoringError = monitoring?.ward === ward && monitoring.error;
  const active = !monitoringError && lease?.expiresAt?.toMillis() > now;
  const mode = !active ? 'disconnected' : lease.mode;
  const status = monitoringError ? 'Monitoring status unavailable'
    : active && lease.mode === 'live' ? 'Live camera connected'
    : active && lease.mode === 'recorded' ? 'Recorded replay active'
    : lease === undefined ? 'Checking monitoring connection…' : 'Monitoring disconnected';
  const latestUpdate = alerts?.[0]?.detectedAt || (active ? lease?.expiresAt : null);
  return {
    alerts,
    lease,
    active,
    mode,
    status,
    latestUpdate,
    monitoringError,
    feedError:feed?.ward === ward && feed.error,
  };
}

function ConnectionBadge({safety}) {
  if (safety.monitoringError) {
    return <span className="ws-conn-pill ws-conn-pill--error" role="status">
      <AlertTriangle size={14} aria-hidden="true"/> Unavailable
    </span>;
  }
  if (safety.lease === undefined) {
    return <span className="ws-conn-pill" role="status">
      <Activity size={14} aria-hidden="true"/> Checking…
    </span>;
  }
  if (safety.active && safety.mode === 'live') {
    return <span className="ws-conn-pill ws-conn-pill--live" role="status">
      <Radio size={14} aria-hidden="true"/> Live
    </span>;
  }
  if (safety.active && safety.mode === 'recorded') {
    return <span className="ws-conn-pill ws-conn-pill--recorded" role="status">
      <FileVideo size={14} aria-hidden="true"/> Recorded test
    </span>;
  }
  return <span className="ws-conn-pill ws-conn-pill--disconnected" role="status">
    <WifiOff size={14} aria-hidden="true"/> Disconnected
  </span>;
}

export function WardSafety({profile, safety}) {
  const {alerts, active, mode, status, latestUpdate, monitoringError, feedError} = safety;
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');

  async function acknowledge(id) {
    setBusy(id);
    setError('');
    try {
      await updateDoc(doc(db,'wardMonitoring',profile.ward,'alerts',id), {
        acknowledgedAt:serverTimestamp(), acknowledgedBy:profile.uid,
      });
    } catch {
      setError('Could not acknowledge the alert. Check the connection and current status.');
    } finally {
      setBusy(null);
    }
  }

  const unacknowledged = (alerts || []).filter(alert => !alert.acknowledgedAt);
  const acknowledged = (alerts || []).filter(alert => !!alert.acknowledgedAt);
  const loading = alerts === undefined && !feedError;
  const latestLabel = alerts?.[0]?.detectedAt
    ? 'Alert at ' + formatTime(alerts[0].detectedAt)
    : active && latestUpdate
      ? 'Heartbeat active'
      : 'No recent events';
  const modeSummary = monitoringError
    ? 'Status unavailable'
    : active && mode === 'live'
      ? 'Live camera monitoring'
      : active && mode === 'recorded'
        ? 'Recorded test footage'
        : safety.lease === undefined
          ? 'Checking monitoring connection…'
          : 'Disconnected · Detector heartbeat inactive';

  return <Panel title="Safety alerts" sub="Patient safety monitoring · Human verification required">
    <div className="ward-safety">
      <section className="ws-status-card" aria-label="Ward monitoring status">
        <div className="ws-status-top">
          <div className="ws-ward-identity">
            <span className="ws-ward-icon"><ShieldAlert size={20} aria-hidden="true"/></span>
            <div>
              <h3>{profile.ward} monitoring</h3>
              <p>{status}</p>
            </div>
          </div>
          <ConnectionBadge safety={safety}/>
        </div>
        <dl className="ws-status-meta">
          <div>
            <dt>Assigned ward</dt>
            <dd>{profile.ward}</dd>
          </div>
          <div>
            <dt>Monitoring state</dt>
            <dd>{modeSummary}</dd>
          </div>
          <div>
            <dt>Latest update</dt>
            <dd>{latestLabel}</dd>
          </div>
        </dl>
      </section>


      {(error || feedError || monitoringError) && <div className="ws-error-box" role="alert">
        <AlertTriangle size={17} aria-hidden="true"/>
        <span>{error || (feedError ? 'Ward alerts are unavailable. Check your ward assignment and connection.' : 'Monitoring heartbeat status could not be loaded.')}</span>
      </div>}

      {loading ? <div className="ws-state-box" role="status">
        <Activity size={20} aria-hidden="true"/>
        <div>
          <strong>Checking ward alerts…</strong>
          <p>Loading the latest possible-fall alerts for {profile.ward}.</p>
        </div>
      </div> : !feedError && !alerts.length ? <div className="ws-state-box" role="status">
        <ShieldCheck size={20} aria-hidden="true"/>
        <div>
          <strong>No possible-fall alerts recorded for {profile.ward}</strong>
          <p>
            {active
              ? 'Monitoring is active for this ward. Any detected possible-fall events will appear here for nurse verification.'
              : 'Monitoring is currently disconnected. Historical and new ward-only alerts will appear here once reported.'}
          </p>
        </div>
      </div> : !feedError && <>
        <section className={unacknowledged.length ? 'ws-section ws-section--urgent' : 'ws-section'} aria-labelledby="ws-action-heading">
          <div className="ws-section-head">
            <h3 id="ws-action-heading">
              {unacknowledged.length
                ? <AlertTriangle size={18} aria-hidden="true"/>
                : <CheckCircle2 size={18} aria-hidden="true"/>}
              <span>Active safety alerts</span>
            </h3>
            <span className="ws-section-count">{unacknowledged.length} awaiting acknowledgement</span>
          </div>

          {unacknowledged.length ? <div className="ws-urgent-list">
            {unacknowledged.map(alert => {
              const iso = alert.detectedAt?.toDate ? alert.detectedAt.toDate().toISOString() : undefined;
              const formatted = formatTime(alert.detectedAt);
              const sourceText = sourceLabels[alert.source] ?? 'Unknown source';
              return <article className="ws-urgent-card" key={alert.id}>
                <span className="ws-alert-icon" aria-hidden="true"><ShieldAlert size={26}/></span>
                <div className="ws-urgent-body">
                  <div className="ws-urgent-title">
                    <strong>Possible fall detected</strong>
                    <span className="ws-urgent-pill"><span className="ws-priority-dot"/> Needs immediate review</span>
                  </div>
                  <dl className="ws-alert-details">
                    <div><dt>Location</dt><dd>{profile.ward}</dd></div>
                    <div><dt>Detected by</dt><dd>{sourceText}</dd></div>
                    <div><dt>Detected at</dt><dd><time dateTime={iso}>{formatted}</time></dd></div>
                  </dl>
                  <p className="ws-response-guidance">Verify the event in the ward. Acknowledging confirms receipt, not that the incident is resolved.</p>
                </div>
                <button
                  type="button"
                  className="ws-ack-button"
                  disabled={busy !== null}
                  aria-label={`Acknowledge possible fall detected in ${profile.ward} at ${formatted}`}
                  onClick={() => acknowledge(alert.id)}
                >
                  <CheckCircle2 size={16} aria-hidden="true"/>
                  <span>{busy === alert.id ? 'Acknowledging…' : 'Acknowledge'}</span>
                </button>
              </article>;
            })}
          </div> : <div className="ws-clear-strip" role="status">
            <CheckCircle2 size={17} aria-hidden="true"/>
            <span>No unacknowledged possible-fall alerts for {profile.ward}.</span>
          </div>}
        </section>

        <section className="ws-section" aria-labelledby="ws-history-heading">
          <div className="ws-section-head">
            <h3 id="ws-history-heading">
              <Clock size={17} aria-hidden="true"/>
              <span>Acknowledged alerts</span>
            </h3>
            <span className="ws-section-count">{acknowledged.length} acknowledged</span>
          </div>

          {acknowledged.length ? <div className="ws-history-scroll">
            <ul className="ws-history-list">
              {acknowledged.map(alert => {
                const detectedIso = alert.detectedAt?.toDate ? alert.detectedAt.toDate().toISOString() : undefined;
                const ackIso = alert.acknowledgedAt?.toDate ? alert.acknowledgedAt.toDate().toISOString() : undefined;
                return <li className="ws-history-row" key={alert.id}>
                  <div className="ws-history-main">
                    <strong>Possible fall detected · {sourceLabels[alert.source] ?? 'Unknown source'}</strong>
                    <div className="ws-history-meta">
                      <span>{profile.ward}</span>
                      <span>Detected <time dateTime={detectedIso}>{formatTime(alert.detectedAt)}</time></span>
                      <span>Acknowledged <time dateTime={ackIso}>{formatTime(alert.acknowledgedAt)}</time></span>
                    </div>
                  </div>
                  <span className="ws-ack-badge">
                    <CheckCircle2 size={14} aria-hidden="true"/>
                    <span>Acknowledged</span>
                  </span>
                </li>;
              })}
            </ul>
          </div> : <p className="empty">No acknowledged alerts in recent ward history yet.</p>}
        </section>
      </>}
      <aside className="ws-disclaimer" role="note"><Info size={15} aria-hidden="true"/><span>Academic prototype · Not clinically validated. Alerts indicate a possible fall and require staff verification; no patient identity or video is included.</span></aside>
    </div>
  </Panel>;
}
