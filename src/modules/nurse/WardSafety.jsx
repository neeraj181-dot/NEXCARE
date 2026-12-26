import React, {useEffect, useState} from 'react';
import {collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc} from 'firebase/firestore';
import {db} from '../../firebase-local.js';
import {Notice, Panel, Tag} from '../../components.jsx';

const sourceLabels = {recorded:'Recorded test', live:'Live camera test', synthetic:'Synthetic test'};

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
  const active = lease?.expiresAt?.toMillis() > now;
  const status = monitoring?.error ? 'Monitoring status unavailable'
    : active && lease.mode === 'live' ? 'Live camera active · Demo only'
    : active && lease.mode === 'recorded' ? 'Recorded replay active · Demo only'
    : lease === undefined ? 'Checking monitoring connection…' : 'Monitoring disconnected';
  return {alerts, status, feedError:feed?.ward === ward && feed.error};
}

export function WardSafety({profile, safety}) {
  const {alerts, status, feedError} = safety;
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

  return <Panel title="Safety alerts" sub="Local demonstration · Possible falls for your ward">
    <div className="status-strip" role="status"><span>{status}</span></div>
    {error && <Notice>{error}</Notice>}
    {feedError ? <Notice>Ward alerts are unavailable.</Notice> : !alerts ? <p className="empty">Checking ward alerts…</p>
      : !alerts.length && <p className="empty">No possible-fall alerts recorded for this ward.</p>}
    {alerts?.map(alert => <div className="status-strip" key={alert.id}>
      <span><b>Possible fall</b> · {sourceLabels[alert.source] ?? 'Unknown source'}</span>
      <span>{profile.ward}</span>
      <span><time dateTime={alert.detectedAt.toDate().toISOString()}>{alert.detectedAt.toDate().toLocaleString()}</time></span>
      <span><Tag>{alert.acknowledgedAt ? 'Acknowledged' : 'Unacknowledged'}</Tag></span>
      {!alert.acknowledgedAt && <button className="outline" disabled={busy !== null}
        onClick={() => acknowledge(alert.id)}>{busy === alert.id ? 'Saving…' : 'Acknowledge'}</button>}
    </div>)}
  </Panel>;
}
