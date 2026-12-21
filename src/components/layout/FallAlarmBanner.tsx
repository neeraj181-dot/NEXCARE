import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useNexCare } from '../../context/NexCareContext';
import type { RoleId } from '../../types/nexcare';
import { Button } from '../ui/NexCareUI';

function playAlarm(audio: AudioContext) {
  if (audio.state !== 'running') return;
  [880, 660, 880].forEach((frequency, index) => {
    const start = audio.currentTime + index * 0.24;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.15, start + 0.02);
    gain.gain.linearRampToValueAtTime(0, start + 0.18);
    tone.connect(gain).connect(audio.destination);
    tone.onended = () => { tone.disconnect(); gain.disconnect(); };
    tone.start(start);
    tone.stop(start + 0.18);
  });
}

export function FallAlarmBanner({ role }: { role: RoleId }) {
  const { db, session } = useNexCare();
  const audio = useRef<AudioContext | null>(null);
  const heard = useRef(new Set<string>());
  const [enabled, setEnabled] = useState(false);
  const [soundError, setSoundError] = useState(false);

  const alerts = db.safetyAlerts.filter((alert) => {
    if (alert.status !== 'Unacknowledged' || alert.eventType !== 'Possible fall detected') return false;
    if (role === 'head-nurse' || role === 'admin') return true;
    if (role === 'lab') {
      return db.monitoringSessions.some((item) => item.id === alert.sessionId &&
        item.reason.split(' · ').includes('After blood collection'));
    }
    return role === 'nurse' && (
      alert.assignedNurseId === session?.userId ||
      (!alert.assignedNurseId && !alert.admissionId) ||
      db.admissions.some((item) => item.id === alert.admissionId && item.assignedNurseId === session?.userId)
    );
  });

  useEffect(() => {
    if (!enabled || !audio.current) return;
    const incoming = alerts.filter((alert) => !heard.current.has(alert.id));
    if (!incoming.length) return;
    incoming.forEach((alert) => heard.current.add(alert.id));
    playAlarm(audio.current);
  }, [alerts, enabled]);

  useEffect(() => () => { void audio.current?.close(); }, []);

  async function toggleAlarm() {
    if (enabled) {
      setEnabled(false);
      return;
    }
    try {
      audio.current ??= new AudioContext();
      await audio.current.resume();
      if (audio.current.state !== 'running') throw new Error('Audio unavailable');
      alerts.forEach((alert) => heard.current.add(alert.id));
      playAlarm(audio.current);
      setEnabled(true);
      setSoundError(false);
    } catch {
      setSoundError(true);
    }
  }

  const link =
    role === 'lab'
      ? '/lab/fall-detection'
      : role === 'nurse'
      ? '/nurse/alerts'
      : role === 'admin'
      ? '/admin/alerts'
      : '/head-nurse/alerts';
  return (
    <section aria-label="Fall alarm" className="mb-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => void toggleAlarm()}>
          {enabled ? 'Mute Fall Alarm' : 'Enable Fall Alarm'}
        </Button>
        {soundError && <span role="status" className="text-sm text-amber-800">Sound could not start. Check browser audio permissions.</span>}
      </div>
      {alerts.length > 0 && (
        <div role="alert" className="rounded-xl border-2 border-rose-500 bg-rose-50 p-4 text-sm text-rose-950 shadow-sm">
          <p className="font-bold text-rose-700">POSSIBLE FALL DETECTED</p>
          {alerts.map((alert) => (
            <div key={alert.id} className="mt-1">
              <p>
                {alert.patientName} · {alert.wardName} · Bed{' '}
                <strong className="font-mono">{alert.recognizedBedNumber || alert.bedNumber}</strong>{' '}
                ({Math.round(alert.confidence * 100)}% conf)
              </p>
              {(alert.observedBed || alert.bedAssociationUncertain) && (
                <p className="text-xs text-rose-800">
                  OCR Bed: {alert.observedBed || alert.recognizedBedNumber || 'Unknown Bed'}
                  {alert.observedBed && alert.observedBed !== alert.bedNumber && ' · Verify against assigned bed'}
                  {alert.bedAssociationUncertain && ' · Uncertain patient-bed association (verify manually)'}
                </p>
              )}
            </div>
          ))}
          <Link className="mt-2 inline-block font-semibold text-rose-700 underline" to={link}>View Fall Alerts</Link>
        </div>
      )}
    </section>
  );
}