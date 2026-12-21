/**
 * Firebase Integration Adapter
 * Checks whether Firebase environment variables are configured.
 * Never hardcodes API keys or administrative credentials.
 * When configured, initializes the client Firebase Firestore SDK; when unconfigured,
 * NEXCARE runs cleanly in local demonstration mode.
 */

import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { doc, getFirestore, setDoc, type Firestore } from 'firebase/firestore';
import type { SafetyAlert } from '../types/nexcare';

export interface FirebaseStatus {
  configured: boolean;
  mode: 'firebase' | 'demo';
  missingKeys: string[];
  projectId?: string;
}

const REQUIRED_ENV_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

let cachedApp: FirebaseApp | null = null;
let cachedFirestore: Firestore | null = null;

export function getFirebaseIntegrationStatus(): FirebaseStatus {
  const env = import.meta.env as Record<string, string | undefined>;
  const missingKeys = REQUIRED_ENV_KEYS.filter((k) => !env[k] || env[k]?.trim() === '');
  const configured = missingKeys.length === 0;

  return {
    configured,
    mode: configured ? 'firebase' : 'demo',
    missingKeys,
    projectId: configured ? env.VITE_FIREBASE_PROJECT_ID : undefined,
  };
}

export function getFirestoreClient(): Firestore | null {
  const status = getFirebaseIntegrationStatus();
  if (!status.configured) return null;
  if (cachedFirestore) return cachedFirestore;

  try {
    const env = import.meta.env as Record<string, string | undefined>;
    cachedApp =
      getApps()[0] ??
      initializeApp({
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
        messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
        appId: env.VITE_FIREBASE_APP_ID,
      });
    cachedFirestore = getFirestore(cachedApp);
    return cachedFirestore;
  } catch {
    return null;
  }
}

export async function syncSafetyAlertToFirestore(alert: SafetyAlert): Promise<boolean> {
  const db = getFirestoreClient();
  if (!db) return false;
  try {
    await setDoc(
      doc(db, 'fall_alerts', alert.id),
      {
        alertId: alert.id,
        recognizedBedNumber: alert.recognizedBedNumber || alert.bedNumber,
        wardNumber: alert.wardName,
        cameraId: alert.cameraId,
        detectedAt: alert.eventTime,
        detectionConfidence: alert.confidence,
        bedAssociationConfidence: alert.bedAssociationConfidence ?? 1,
        bedAssociationUncertain: Boolean(alert.bedAssociationUncertain),
        status: alert.status,
        assignedNurseId: alert.assignedNurseId ?? null,
        assignedNurseName: alert.assignedNurseName ?? null,
        verifiedBy: alert.verifiedBy ?? null,
        verifiedAt: alert.verifiedAt ?? null,
        acknowledgedBy: alert.acknowledgedBy ?? null,
        acknowledgedAt: alert.acknowledgedAt ?? null,
        outcome: alert.outcome ?? null,
      },
      { merge: true },
    );
    return true;
  } catch {
    return false;
  }
}

export function getAiMonitoringServiceUrl(): string | null {
  const env = import.meta.env as Record<string, string | undefined>;
  const url = env.VITE_AI_MONITORING_URL?.trim();
  return url ? url.replace(/\/$/, '') : 'http://127.0.0.1:8000';
}

export async function checkAiMonitoringServiceHealth(): Promise<{
  connected: boolean;
  mode: 'live-service' | 'demo';
  message: string;
}> {
  const url = getAiMonitoringServiceUrl();
  if (!url) {
    return {
      connected: false,
      mode: 'demo',
      message: 'No external camera AI service URL configured (VITE_AI_MONITORING_URL). Running in demonstration monitoring mode.',
    };
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    const response = await fetch(`${url}/health`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (response.ok) {
      return {
        connected: true,
        mode: 'live-service',
        message: `Connected to AI Patient Safety Monitoring service at ${url}.`,
      };
    }
    return {
      connected: false,
      mode: 'demo',
      message: `AI service responded with HTTP ${response.status}. Using demonstration interface.`,
    };
  } catch {
    return {
      connected: false,
      mode: 'demo',
      message: `AI monitoring service at ${url} is offline. Start FastAPI server to enable live camera & OCR inference.`,
    };
  }
}
