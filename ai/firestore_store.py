"""Firebase Firestore persistence layer with local JSON fallback for AI monitoring."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import threading
from typing import Any, Optional


DEFAULT_STATE_FILE = Path(__file__).resolve().parent / "data" / "ai_monitor_state.json"


class FirestoreMonitorStore:
    """Persists alerts, cameras, bed zones, wards/beds, nurse mappings, and thresholds.

    Uses Firebase Admin Firestore when server-side credentials are configured via
    FIREBASE_SERVICE_ACCOUNT_PATH or GOOGLE_APPLICATION_CREDENTIALS. Never exposes
    administrative credentials to clients. Falls back to local JSON storage in demo mode.
    """

    def __init__(self, state_file: Optional[Path] = None) -> None:
        self.state_file = state_file or DEFAULT_STATE_FILE
        self._lock = threading.RLock()
        self._db: Any = None
        self.firestore_enabled = False
        self.firestore_error: Optional[str] = None
        self.project_id: Optional[str] = os.environ.get("FIREBASE_PROJECT_ID") or None

        self._state: dict[str, Any] = {
            "wards": [],
            "beds": [],
            "cameras": [],
            "zones": [],
            "nurseAssignments": [],
            "detectionSettings": {},
            "alerts": [],
        }
        self._load_local_state()
        self._init_firestore()

    def _init_firestore(self) -> None:
        cred_path = (
            os.environ.get("FIREBASE_SERVICE_ACCOUNT_PATH")
            or os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
            or ""
        ).strip()
        if not cred_path:
            self.firestore_enabled = False
            self.firestore_error = (
                "Server-side Firebase credentials not configured "
                "(set FIREBASE_SERVICE_ACCOUNT_PATH or GOOGLE_APPLICATION_CREDENTIALS). "
                "Using local JSON persistence."
            )
            return

        cred_file = Path(cred_path)
        if not cred_file.exists():
            self.firestore_enabled = False
            self.firestore_error = f"Firebase credentials file not found at configured path."
            return

        try:
            import firebase_admin  # type: ignore
            from firebase_admin import credentials, firestore  # type: ignore

            if not firebase_admin._apps:
                cred = credentials.Certificate(str(cred_file))
                firebase_admin.initialize_app(
                    cred,
                    {"projectId": self.project_id} if self.project_id else None,
                )
            self._db = firestore.client()
            self.firestore_enabled = True
            self.firestore_error = None
            if not self.project_id:
                self.project_id = getattr(firebase_admin.get_app(), "project_id", None)
            self._hydrate_from_firestore()
        except Exception as exc:
            self.firestore_enabled = False
            self.firestore_error = f"Firebase Firestore unavailable: {exc}"

    def _load_local_state(self) -> None:
        if not self.state_file.exists():
            return
        try:
            data = json.loads(self.state_file.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                for key in self._state:
                    if key in data:
                        self._state[key] = data[key]
        except Exception:
            pass

    def _save_local_state(self) -> None:
        try:
            self.state_file.parent.mkdir(parents=True, exist_ok=True)
            self.state_file.write_text(
                json.dumps(self._state, indent=2),
                encoding="utf-8",
            )
        except Exception:
            pass

    def _hydrate_from_firestore(self) -> None:
        if not self._db:
            return
        try:
            collections = {
                "wards": "hospital_wards",
                "beds": "hospital_beds",
                "cameras": "ai_cameras",
                "zones": "bed_zones",
                "nurseAssignments": "nurse_assignments",
                "alerts": "fall_alerts",
            }
            for state_key, col_name in collections.items():
                docs = [doc.to_dict() for doc in self._db.collection(col_name).stream()]
                if docs:
                    if state_key == "alerts":
                        docs.sort(key=lambda item: str(item.get("detectedAt", "")), reverse=True)
                    self._state[state_key] = docs

            settings_doc = self._db.collection("detection_settings").document("default").get()
            if settings_doc.exists:
                self._state["detectionSettings"] = settings_doc.to_dict() or {}
            self._save_local_state()
        except Exception as exc:
            self.firestore_error = f"Firestore read warning: {exc}"

    def _write_doc(self, collection: str, doc_id: str, payload: dict[str, Any]) -> None:
        if not self.firestore_enabled or not self._db:
            return
        try:
            self._db.collection(collection).document(doc_id).set(payload, merge=True)
        except Exception as exc:
            self.firestore_error = f"Firestore write warning: {exc}"

    def _delete_doc(self, collection: str, doc_id: str) -> None:
        if not self.firestore_enabled or not self._db:
            return
        try:
            self._db.collection(collection).document(doc_id).delete()
        except Exception as exc:
            self.firestore_error = f"Firestore delete warning: {exc}"

    def status(self) -> dict[str, Any]:
        return {
            "mode": "firestore" if self.firestore_enabled else "local-demo",
            "firestoreConnected": self.firestore_enabled,
            "projectId": self.project_id,
            "message": (
                f"Connected to Firebase Firestore ({self.project_id or 'configured project'})"
                if self.firestore_enabled
                else self.firestore_error
            ),
        }

    # --- Alerts ---

    def list_alerts(self, limit: int = 200) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._state["alerts"][:limit])

    def save_alert(self, alert: dict[str, Any]) -> dict[str, Any]:
        alert_id = str(alert.get("alertId") or "")
        if not alert_id:
            raise ValueError("alertId is required")
        # Strip any accidental raw frame data before storage
        clean = {k: v for k, v in alert.items() if k not in ("frame", "image", "rawVideo")}
        with self._lock:
            alerts = [a for a in self._state["alerts"] if a.get("alertId") != alert_id]
            alerts.insert(0, clean)
            self._state["alerts"] = alerts[:500]
            self._save_local_state()
        self._write_doc("fall_alerts", alert_id, clean)
        return clean

    def update_alert_status(
        self,
        alert_id: str,
        status: str,
        actor: str = "Nurse",
        notes: str = "",
        verified_bed_number: Optional[str] = None,
    ) -> Optional[dict[str, Any]]:
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._lock:
            for idx, alert in enumerate(self._state["alerts"]):
                if alert.get("alertId") == alert_id:
                    updated = dict(alert)
                    updated["status"] = status
                    updated["updatedAt"] = now_iso
                    if status == "Acknowledged":
                        updated["acknowledgedBy"] = actor
                        updated["acknowledgedAt"] = now_iso
                    elif status in ("Verified Fall", "False Alarm"):
                        updated["verifiedBy"] = actor
                        updated["verifiedAt"] = now_iso
                        updated["verificationStatus"] = status
                    elif status == "Resolved":
                        updated["resolvedBy"] = actor
                        updated["resolvedAt"] = now_iso
                    if notes:
                        updated["outcome"] = notes
                    if verified_bed_number:
                        updated["recognizedBedNumber"] = verified_bed_number
                        updated["bedAssociationUncertain"] = False
                    self._state["alerts"][idx] = updated
                    self._save_local_state()
                    self._write_doc("fall_alerts", alert_id, updated)
                    return updated
        return None

    # --- Wards, Beds, Cameras, Zones, Nurse Assignments, Detection Settings ---

    def get_wards(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._state["wards"])

    def set_wards(self, wards: list[dict[str, Any]]) -> list[dict[str, Any]]:
        with self._lock:
            self._state["wards"] = list(wards)
            self._save_local_state()
        for w in wards:
            wid = str(w.get("id") or w.get("code") or "")
            if wid:
                self._write_doc("hospital_wards", wid, w)
        return list(wards)

    def get_beds(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._state["beds"])

    def set_beds(self, beds: list[dict[str, Any]]) -> list[dict[str, Any]]:
        with self._lock:
            self._state["beds"] = list(beds)
            self._save_local_state()
        for b in beds:
            bid = str(b.get("bedNumber") or b.get("id") or "")
            if bid:
                self._write_doc("hospital_beds", bid, b)
        return list(beds)

    def get_cameras(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._state["cameras"])

    def upsert_camera(self, camera: dict[str, Any]) -> dict[str, Any]:
        cam_id = str(camera.get("cameraId") or "").strip()
        if not cam_id:
            raise ValueError("cameraId is required")
        with self._lock:
            cams = [c for c in self._state["cameras"] if c.get("cameraId") != cam_id]
            cams.append(camera)
            self._state["cameras"] = cams
            self._save_local_state()
        self._write_doc("ai_cameras", cam_id, camera)
        return camera

    def delete_camera(self, camera_id: str) -> bool:
        with self._lock:
            before = len(self._state["cameras"])
            self._state["cameras"] = [c for c in self._state["cameras"] if c.get("cameraId") != camera_id]
            changed = len(self._state["cameras"]) != before
            if changed:
                self._save_local_state()
        if changed:
            self._delete_doc("ai_cameras", camera_id)
        return changed

    def get_zones(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._state["zones"])

    def set_zones(self, zones: list[dict[str, Any]]) -> list[dict[str, Any]]:
        with self._lock:
            self._state["zones"] = list(zones)
            self._save_local_state()
        for z in zones:
            zid = str(z.get("zoneId") or f"{z.get('cameraId', 'cam')}_{z.get('bedNumber', 'bed')}")
            self._write_doc("bed_zones", zid, z)
        return list(zones)

    def get_nurse_assignments(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._state["nurseAssignments"])

    def set_nurse_assignments(self, assignments: list[dict[str, Any]]) -> list[dict[str, Any]]:
        with self._lock:
            self._state["nurseAssignments"] = list(assignments)
            self._save_local_state()
        for item in assignments:
            aid = str(item.get("wardId") or item.get("bedNumber") or item.get("nurseId") or "")
            if aid:
                self._write_doc("nurse_assignments", aid, item)
        return list(assignments)

    def get_detection_settings(self) -> dict[str, Any]:
        with self._lock:
            return dict(self._state["detectionSettings"])

    def set_detection_settings(self, settings: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            merged = {**self._state["detectionSettings"], **settings}
            self._state["detectionSettings"] = merged
            self._save_local_state()
        self._write_doc("detection_settings", "default", merged)
        return dict(merged)
