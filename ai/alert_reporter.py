"""Non-blocking HTTP alert reporter that bridges Python AI fall detections to NEXCARE."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import json
import os
import queue
import sys
import threading
import time
from typing import Any, Callable, Optional
import urllib.error
import urllib.request
import uuid

from fall_detector import TrackedPersonStatus


@dataclass(frozen=True)
class PatientCameraContext:
    """Metadata attached to fall events emitted by a camera feed."""

    camera_id: str = "CAM-3B-14"
    patient_id: str = "PAT-1055"
    patient_name: str = "Thomas Gallagher"
    ward: str = "Ward 3B"
    bed: str = "3B-14"
    assigned_nurse_id: str = ""
    assigned_nurse_name: str = ""


class FallAlertReporter:
    """Dispatches deduplicated fall detection events to Firestore and NEXCARE backend."""

    def __init__(
        self,
        api_url: str = "http://localhost:3000",
        context: Optional[PatientCameraContext] = None,
        api_key: Optional[str] = None,
        cooldown_seconds: float = 10.0,
        enabled: bool = True,
        timeout_seconds: float = 3.5,
        sender: Optional[Callable[[dict[str, object]], None]] = None,
        store: Optional[Any] = None,
        http_post_enabled: bool = True,
    ) -> None:
        self.api_url = api_url.rstrip("/")
        self.endpoint = f"{self.api_url}/api/ai/fall-alerts"
        self.context = context or PatientCameraContext()
        self.api_key = (api_key or os.environ.get("NEXCARE_AI_KEY", "")).strip()
        self.cooldown_seconds = max(0.0, float(cooldown_seconds))
        self.enabled = enabled
        self.timeout_seconds = float(timeout_seconds)
        self._sender = sender
        self._store = store
        self._http_post_enabled = http_post_enabled

        self._active_fall_tracks: set[int] = set()
        self._last_sent_at: dict[int, float] = {}
        self._last_bed_sent_at: dict[str, float] = {}
        self._queue: queue.Queue[Optional[dict[str, object]]] = queue.Queue()
        self._worker: Optional[threading.Thread] = None

        if self.enabled and self._sender is None and self._http_post_enabled:
            self._worker = threading.Thread(
                target=self._worker_loop,
                name="nexcare-fall-reporter",
                daemon=True,
            )
            self._worker.start()

    def process_statuses(
        self,
        statuses: list[TrackedPersonStatus],
        detected_at_iso: Optional[str] = None,
        observed_bed: Optional[str] = None,
        *,
        require_confirmed_bed: bool = False,
    ) -> list[dict[str, object]]:
        """Inspect current frame fall statuses and emit at most one alert per fall onset."""
        if not self.enabled:
            return []

        now = time.monotonic()
        emitted: list[dict[str, object]] = []

        for status in statuses:
            tid = int(status.track_id)
            if status.fall_detected:
                if tid in self._active_fall_tracks:
                    continue

                last_sent = self._last_sent_at.get(tid)
                if last_sent is not None and (now - last_sent) < self.cooldown_seconds:
                    self._active_fall_tracks.add(tid)
                    continue

                bed_key = (
                    status.bed_number
                    if status.bed_number and status.bed_number != "Unknown Bed"
                    else (observed_bed or self.context.bed)
                )
                if require_confirmed_bed and (
                    not observed_bed or status.bed_number != observed_bed or status.association_uncertain
                ):
                    bed_key = "Unknown Bed"
                last_bed_sent = self._last_bed_sent_at.get(f"{self.context.camera_id}:{bed_key}")
                if (
                    bed_key != "Unknown Bed"
                    and last_bed_sent is not None
                    and (now - last_bed_sent) < self.cooldown_seconds
                ):
                    self._active_fall_tracks.add(tid)
                    continue

                self._active_fall_tracks.add(tid)
                self._last_sent_at[tid] = now
                if bed_key:
                    self._last_bed_sent_at[f"{self.context.camera_id}:{bed_key}"] = now

                timestamp_iso = detected_at_iso or datetime.now(timezone.utc).isoformat()
                payload = self._build_payload(
                    status, timestamp_iso, observed_bed=observed_bed,
                    anonymous=require_confirmed_bed and bed_key == "Unknown Bed",
                )
                emitted.append(payload)

                if self._store is not None:
                    try:
                        self._store.save_alert(payload)
                    except Exception as exc:
                        print(f"[FIRESTORE ALERT ERROR] {exc}", file=sys.stderr)

                if self._sender is not None:
                    self._sender(payload)
                elif self._http_post_enabled:
                    self._queue.put(payload)
            else:
                self._active_fall_tracks.discard(tid)

        return emitted

    def reset(self) -> None:
        """Reset active track onset state (e.g., when a looped test clip restarts)."""
        self._active_fall_tracks.clear()

    def close(self, timeout: float = 2.0) -> None:
        """Flush queued alerts and stop the background HTTP worker."""
        if self._worker is not None and self._worker.is_alive():
            self._queue.put(None)
            self._worker.join(timeout=timeout)

    def _build_payload(
        self,
        status: TrackedPersonStatus,
        detected_at_iso: str,
        observed_bed: Optional[str] = None,
        anonymous: bool = False,
    ) -> dict[str, object]:
        ctx = self.context
        recognized_bed = (
            status.bed_number
            if status.bed_number and status.bed_number != "Unknown Bed"
            else (observed_bed or "Unknown Bed")
        )
        if anonymous:
            recognized_bed = "Unknown Bed"
            observed_bed = None
        ward_name = ctx.ward if anonymous else (status.ward_name or ctx.ward)
        patient_id = "UNASSIGNED" if anonymous else (status.patient_id or ctx.patient_id)
        patient_name = "Unassigned" if anonymous else (status.patient_name or ctx.patient_name)
        assigned_nurse_id = (None if anonymous else status.assigned_nurse_id) or ctx.assigned_nurse_id or None
        assigned_nurse_name = (None if anonymous else status.assigned_nurse_name) or ctx.assigned_nurse_name or None
        event_uid = uuid.uuid4().hex[:12]
        alert_id = f"ALT-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{event_uid[:6].upper()}"
        det_conf = round(float(status.detection.confidence), 3)
        bed_assoc_conf = 0.0 if anonymous else round(float(status.bed_association_confidence), 3)

        payload: dict[str, object] = {
            "alertId": alert_id,
            "eventKey": f"{ctx.camera_id}:track-{status.track_id}:{event_uid}",
            "recognizedBedNumber": recognized_bed,
            "wardNumber": ward_name,
            "ward": ward_name,
            "bed": recognized_bed if anonymous or recognized_bed != "Unknown Bed" else ctx.bed,
            "cameraId": ctx.camera_id,
            "detectedAt": detected_at_iso,
            "detectionConfidence": det_conf,
            "confidence": det_conf,
            "bedAssociationConfidence": bed_assoc_conf,
            "bedAssociationUncertain": bool(status.association_uncertain or recognized_bed == "Unknown Bed"),
            "status": "Unacknowledged",
            "assignedNurseId": assigned_nurse_id,
            "assignedNurseName": assigned_nurse_name,
            "patientId": patient_id,
            "patientName": patient_name,
            "trackId": int(status.track_id),
            "dropVelocityNorm": round(float(status.drop_velocity_norm), 3),
            "fallReason": status.fall_reason or "Possible fall detected",
            "posture": status.effective_posture.value,
        }
        if observed_bed is not None:
            payload["observedBed"] = observed_bed
        elif recognized_bed != "Unknown Bed":
            payload["observedBed"] = recognized_bed
        return payload

    def _worker_loop(self) -> None:
        while True:
            payload = self._queue.get()
            if payload is None:
                self._queue.task_done()
                break
            try:
                self._post_payload(payload)
            except Exception as exc:
                print(
                    f"[NEXCARE ALERT REPORTER] Failed to deliver fall alert to {self.endpoint}: {exc}",
                    file=sys.stderr,
                )
            finally:
                self._queue.task_done()

    def _post_payload(self, payload: dict[str, object]) -> None:
        body = json.dumps(payload).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["X-Nexcare-AI-Key"] = self.api_key

        req = urllib.request.Request(
            self.endpoint,
            data=body,
            headers=headers,
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_seconds) as resp:
                resp.read()
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"HTTP {exc.code}: {detail}") from exc
