"""Multi-camera AI monitoring pipeline combining YOLO Pose, ByteTrack, and fall detection."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
import threading
import time
from typing import Any, Optional

import cv2
import numpy as np

from alert_reporter import FallAlertReporter, PatientCameraContext
from camera import CameraError, VideoFileSource, assess_frame_lighting, create_video_source
from config import BedZoneConfig, MonitorConfig
from fall_detector import FallDetector, FallState, TrackedPersonStatus
from firestore_store import FirestoreMonitorStore
from patient_tracker import PatientBedTracker
from pose_detector import PoseDetector, PoseDetectorError
from posture_classifier import Posture, PostureClassifier


OCR_DISABLED_STATUS = {
    "available": False, "initialized": False, "error": None,
    "registeredBedCount": 0, "activeSignCount": 0,
}


POSTURE_COLORS: dict[Posture, tuple[int, int, int]] = {
    Posture.STANDING: (60, 210, 90),
    Posture.WALKING: (110, 230, 140),
    Posture.SITTING: (230, 180, 50),
    Posture.BENDING: (220, 140, 60),
    Posture.LYING_DOWN: (0, 200, 255),
    Posture.POSSIBLE_FALLEN: (40, 40, 245),
    Posture.UNKNOWN: (160, 160, 160),
}


@dataclass
class CameraDefinition:
    """Configuration for a monitored camera feed."""

    camera_id: str
    name: str
    ward_id: str = ""
    ward_name: str = "General Medical Ward A"
    source_type: str = "webcam"   # webcam | usb | rtsp | video
    source_value: str = "0"
    flip_horizontal: bool = False
    loop_video: bool = True
    demo_sign_label: str = ""     # Legacy field for dashboard compatibility
    enabled: bool = True
    auto_start: bool = False

    def starts_automatically(self) -> bool:
        return self.enabled and self.auto_start and self.source_type in {"webcam", "usb", "rtsp"}

    def to_dict(self) -> dict[str, Any]:
        return {
            "cameraId": self.camera_id,
            "name": self.name,
            "wardId": self.ward_id,
            "wardName": self.ward_name,
            "sourceType": self.source_type,
            "sourceValue": self.source_value,
            "flipHorizontal": self.flip_horizontal,
            "loopVideo": self.loop_video,
            "demoSignLabel": self.demo_sign_label,
            "enabled": self.enabled,
            "autoStart": self.auto_start,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> CameraDefinition:
        return cls(
            camera_id=str(data.get("cameraId") or data.get("camera_id") or "CAM-01").strip(),
            name=str(data.get("name") or data.get("cameraId") or "Ward Camera").strip(),
            ward_id=str(data.get("wardId") or ""),
            ward_name=str(data.get("wardName") or "General Medical Ward A"),
            source_type=str(data.get("sourceType") or "webcam").lower(),
            source_value=str(data.get("sourceValue") if data.get("sourceValue") is not None else "0"),
            flip_horizontal=bool(data.get("flipHorizontal", False)),
            loop_video=bool(data.get("loopVideo", True)),
            demo_sign_label=str(data.get("demoSignLabel") or "").strip().upper(),
            enabled=bool(data.get("enabled", True)),
            auto_start=bool(data.get("autoStart", False)),
        )


class CameraMonitorWorker:
    """Background vision worker running YOLO Pose, ByteTrack, Tesseract, and Fall Detection."""

    def __init__(
        self,
        camera_def: CameraDefinition,
        config: MonitorConfig,
        pose_detector: Optional[PoseDetector],
        pose_error: Optional[str],
        store: FirestoreMonitorStore,
        zones: list[BedZoneConfig],
        nexcare_api_url: Optional[str] = None,
    ) -> None:
        self.camera_def = camera_def
        self.config = config
        self.pose_detector = pose_detector
        self.pose_error = pose_error
        self.store = store
        self.nexcare_api_url = nexcare_api_url

        self._lock = threading.RLock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None

        self.posture_classifier = PostureClassifier(config=config)
        self.patient_tracker = PatientBedTracker(config=config)
        self.patient_tracker.set_zones(zones)
        self.fall_detector = FallDetector(config=config)
        self.alert_reporter = FallAlertReporter(
            api_url=nexcare_api_url or "http://127.0.0.1:3000",
            context=PatientCameraContext(
                camera_id=camera_def.camera_id,
                patient_id="UNASSIGNED",
                patient_name="Monitored Patient",
                ward=camera_def.ward_name,
                bed="Unknown Bed",
            ),
            cooldown_seconds=config.alert_cooldown_seconds,
            enabled=True,
            store=store,
            http_post_enabled=bool(nexcare_api_url),
        )

        self.online: bool = False
        self.running: bool = False
        self.status_message: str = "Idle"
        self.error_message: Optional[str] = None
        self.fps: float = 0.0
        self.low_light: bool = False
        self.mean_luma: float = 0.0
        self.resolution: tuple[int, int] = (0, 0)
        self.latest_tracks: list[dict[str, Any]] = []
        self._latest_jpeg: Optional[bytes] = None
        self._last_frame_at: float = 0.0
        self._pose_condition = threading.Condition()
        self._pose_pending_frame: Optional[tuple[np.ndarray, float]] = None
        self._pose_thread: Optional[threading.Thread] = None
        self._pose_snapshot: tuple[float, list[TrackedPersonStatus]] = (float("-inf"), [])
    def update_config(
        self,
        config: MonitorConfig,
        zones: list[BedZoneConfig],
    ) -> None:
        with self._lock:
            self.config = config
            self.posture_classifier.config = config
            self.fall_detector.config = config
            self.patient_tracker.config = config
            self.patient_tracker.set_zones(zones)
            self.alert_reporter.cooldown_seconds = config.alert_cooldown_seconds

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        self.running = True
        self.error_message = None
        self.status_message = "Connecting to camera..."
        self._thread = threading.Thread(
            target=self._run_loop,
            name=f"cam-worker-{self.camera_def.camera_id}",
            daemon=True,
        )
        self._thread.start()
    def stop(self) -> None:
        self._stop_event.set()
        with self._pose_condition:
            self._pose_condition.notify_all()
        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=3.0)
        if self._pose_thread is not None:
            self._pose_thread.join(timeout=3.0)
        self.running = False
        self.online = False
        self.status_message = "Stopped"
        self.alert_reporter.close(timeout=1.0)

    def get_latest_jpeg(self) -> Optional[bytes]:
        with self._lock:
            return self._latest_jpeg

    def get_telemetry(self) -> dict[str, Any]:
        with self._lock:
            return {
                "camera": self.camera_def.to_dict(),
                "online": self.online,
                "running": self.running,
                "statusMessage": self.status_message,
                "error": self.error_message,
                "fps": round(self.fps, 1),
                "resolution": list(self.resolution),
                "lowLight": self.low_light,
                "meanLuma": round(self.mean_luma, 1),
                "poseModelAvailable": self.pose_detector is not None,
                "poseError": self.pose_error,
                "bytetrackActive": bool(self.pose_detector and self.pose_detector.bytetrack_active),
                "ocrStatus": OCR_DISABLED_STATUS.copy(),
                "recognizedBeds": [],
                "trackedPatients": list(self.latest_tracks),
                "lastFrameAt": self._last_frame_at,
            }

    def _analyze_pose(
        self, frame: np.ndarray, detection_ts: float,
    ) -> list[TrackedPersonStatus]:
        statuses: list[TrackedPersonStatus] = []
        if self.pose_detector is not None:
            detections = self.pose_detector.detect(frame, use_tracking=True)
            track_ids = self.patient_tracker.assign_track_ids(detections, detection_ts)
            associations = self.patient_tracker.associate_patients(
                detections=detections,
                track_ids=track_ids,
                frame_shape=frame.shape,
                now=detection_ts,
            )
            posture_results = [
                self.posture_classifier.classify(det, frame_shape=frame.shape)
                for det in detections
            ]
            statuses = self.fall_detector.update(
                detections=detections,
                posture_results=posture_results,
                timestamp=detection_ts,
                track_ids=track_ids,
                associations=associations,
                frame_shape=frame.shape,
            )

            self.alert_reporter.process_statuses(
                statuses,
                detected_at_iso=datetime.now(timezone.utc).isoformat(),
                require_confirmed_bed=True,
            )
        return statuses

    def _pose_worker_loop(self) -> None:
        while True:
            with self._pose_condition:
                self._pose_condition.wait_for(
                    lambda: self._stop_event.is_set() or self._pose_pending_frame is not None
                )
                if self._stop_event.is_set():
                    return
                frame, timestamp = self._pose_pending_frame
                self._pose_pending_frame = None

            try:
                statuses = self._analyze_pose(frame, timestamp)
            except Exception as exc:
                with self._lock:
                    self.pose_error = f"Pose analysis failed: {exc}"
                    self.status_message = "Live video active; pose analysis unavailable"
                    self._pose_snapshot = (timestamp, [])
                return

            with self._lock:
                self._pose_snapshot = (timestamp, statuses)

    def _run_loop(self) -> None:
        source = None
        try:
            source = create_video_source(
                source_type=self.camera_def.source_type,
                source_value=self.camera_def.source_value,
                width=self.config.frame_width,
                height=self.config.frame_height,
                fps=self.config.target_fps,
                loop=self.camera_def.loop_video,
                max_failures=self.config.max_camera_read_failures,
                rtsp_reconnect_delay=self.config.rtsp_reconnect_delay_seconds,
                rtsp_max_reconnects=self.config.rtsp_max_reconnect_attempts,
            )
            source.open()
            self.resolution = source.get_actual_resolution()
            self.online = True
            self.status_message = "Monitoring active"

            is_video_file = isinstance(source, VideoFileSource)
            if not is_video_file and self.pose_detector is not None:
                self._pose_thread = threading.Thread(
                    target=self._pose_worker_loop,
                    name=f"cam-pose-{self.camera_def.camera_id}",
                    daemon=True,
                )
                self._pose_thread.start()

            prev_time = time.monotonic()
            prev_frame_idx = 0

            while not self._stop_event.is_set():
                ok, frame = source.read()
                if not ok:
                    if isinstance(source, VideoFileSource) and source.is_end_of_stream:
                        self.status_message = "Video playback completed"
                        break
                    time.sleep(0.02)
                    continue

                if isinstance(source, VideoFileSource):
                    if source.frame_index <= prev_frame_idx:
                        self.fall_detector = FallDetector(config=self.config)
                        self.patient_tracker.reset()
                        self.alert_reporter.reset()
                        if self.pose_detector is not None:
                            self.pose_detector.reset_tracker()
                    prev_frame_idx = source.frame_index
                    detection_ts = source.current_timestamp()
                else:
                    detection_ts = time.monotonic()

                if self.camera_def.flip_horizontal:
                    frame = cv2.flip(frame, 1)

                wall_now = time.monotonic()
                dt = max(wall_now - prev_time, 1e-6)
                prev_time = wall_now
                inst_fps = 1.0 / dt
                self.fps = inst_fps if self.fps == 0.0 else (0.85 * self.fps + 0.15 * inst_fps)

                lighting = assess_frame_lighting(frame, self.config.low_light_luma_threshold)
                self.low_light = lighting.is_low_light
                self.mean_luma = lighting.mean_luma

                if is_video_file:
                    statuses = self._analyze_pose(frame, detection_ts)
                else:
                    if self._pose_thread is not None and self._pose_thread.is_alive():
                        with self._pose_condition:
                            # Keep only the newest frame while the model is busy.
                            self._pose_pending_frame = (frame, detection_ts)
                            self._pose_condition.notify()
                    with self._lock:
                        pose_ts, statuses = self._pose_snapshot
                    if detection_ts - pose_ts > 0.75:
                        statuses = []

                annotated = self._annotate_frame(frame, statuses)
                ok_jpg, buf = cv2.imencode(".jpg", annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 80])

                with self._lock:
                    if ok_jpg:
                        self._latest_jpeg = buf.tobytes()
                    self._last_frame_at = wall_now
                    self.latest_tracks = [self._status_to_dict(s) for s in statuses]

                if isinstance(source, VideoFileSource):
                    target_delay = 1.0 / max(1.0, source.get_fps())
                    elapsed = time.monotonic() - wall_now
                    if elapsed < target_delay:
                        time.sleep(min(0.05, target_delay - elapsed))

        except (CameraError, PoseDetectorError, ValueError) as exc:
            self.online = False
            self.error_message = str(exc)
            self.status_message = "Camera offline"
            self._publish_offline_frame(str(exc))
        except Exception as exc:
            self.online = False
            self.error_message = f"Monitoring error: {exc}"
            self.status_message = "Error"
            self._publish_offline_frame(self.error_message)
        finally:
            self._stop_event.set()
            with self._pose_condition:
                self._pose_condition.notify_all()
            if source is not None:
                source.release()
            self.online = False
            self.running = False

    def _publish_offline_frame(self, message: str) -> None:
        canvas = np.zeros((420, 760, 3), dtype=np.uint8)
        canvas[:] = (24, 28, 36)
        cv2.putText(
            canvas,
            f"CAMERA OFFLINE: {self.camera_def.camera_id}",
            (32, 180),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.85,
            (80, 95, 245),
            2,
            lineType=cv2.LINE_AA,
        )
        cv2.putText(
            canvas,
            message[:78],
            (32, 225),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.52,
            (210, 215, 225),
            1,
            lineType=cv2.LINE_AA,
        )
        ok_jpg, buf = cv2.imencode(".jpg", canvas)
        if ok_jpg:
            with self._lock:
                self._latest_jpeg = buf.tobytes()

    def _annotate_frame(
        self,
        frame: np.ndarray,
        statuses: list[TrackedPersonStatus],
    ) -> np.ndarray:
        canvas = frame.copy()
        h, w = canvas.shape[:2]

        # Draw configured bed monitoring zones
        for zone in self.patient_tracker._zones:
            l, t, r, b = zone.region
            x1, y1, x2, y2 = int(l * w), int(t * h), int(r * w), int(b * h)
            cv2.rectangle(canvas, (x1, y1), (x2, y2), (180, 140, 40), 1)
            cv2.putText(
                canvas,
                f"Zone: {zone.bed_number}",
                (x1 + 6, min(h - 10, y1 + 18)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.48,
                (220, 190, 80),
                1,
                lineType=cv2.LINE_AA,
            )

        # Draw pose skeletons & tracking boxes
        if self.pose_detector is not None:
            for st in statuses:
                color = POSTURE_COLORS.get(st.effective_posture, (200, 200, 200))
                if st.fall_state == FallState.FALL_CANDIDATE and not st.fall_detected:
                    color = (0, 140, 255)
                self.pose_detector.draw_pose(canvas, st.detection, skeleton_color=color)
                x1, y1, x2, y2 = (int(round(v)) for v in st.detection.bbox)
                cv2.rectangle(canvas, (x1, y1), (x2, y2), color, 3 if st.fall_detected else 2)
                bed_tag = st.bed_number if st.bed_number != "Unknown Bed" else "Unknown Bed"
                if st.association_uncertain and bed_tag != "Unknown Bed":
                    bed_tag += "?"
                posture_lbl = "POSSIBLE FALL DETECTED" if st.fall_detected else st.effective_posture.value
                pill = f"ID {st.track_id} | {bed_tag} | {posture_lbl}"
                (tw, th), baseline = cv2.getTextSize(pill, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
                py = max(th + 8, y1 - 6)
                cv2.rectangle(canvas, (x1, py - th - 6), (min(w - 4, x1 + tw + 10), py + baseline), color, -1)
                cv2.putText(
                    canvas,
                    pill,
                    (x1 + 5, py - 2),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.5,
                    (15, 15, 15),
                    1,
                    lineType=cv2.LINE_AA,
                )

        # Top banner
        any_fall = any(s.fall_detected for s in statuses)
        banner_color = (35, 35, 215) if any_fall else (38, 125, 65) if statuses else (48, 52, 60)
        cv2.rectangle(canvas, (0, 0), (w, 38), banner_color, -1)
        left_txt = (
            "POSSIBLE FALL DETECTED"
            if any_fall
            else f"MONITORING {self.camera_def.camera_id} | Persons: {len(statuses)}"
        )
        if self.low_light:
            left_txt += " | LOW LIGHT"
        if self.pose_detector is None:
            left_txt += " | AI MODEL UNAVAILABLE"
        cv2.putText(
            canvas,
            left_txt,
            (10, 25),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            (255, 255, 255),
            2 if any_fall else 1,
            lineType=cv2.LINE_AA,
        )
        right_txt = f"FPS: {self.fps:.1f}"
        (rw, _), _ = cv2.getTextSize(right_txt, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
        cv2.putText(
            canvas,
            right_txt,
            (max(10, w - rw - 12), 25),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            (235, 235, 235),
            1,
            lineType=cv2.LINE_AA,
        )
        return canvas

    @staticmethod
    def _status_to_dict(st: TrackedPersonStatus) -> dict[str, Any]:
        return {
            "trackId": st.track_id,
            "posture": st.effective_posture.value,
            "rawPosture": st.raw_posture.value,
            "fallState": st.fall_state.value,
            "fallDetected": st.fall_detected,
            "fallReason": st.fall_reason,
            "detectionConfidence": round(float(st.detection.confidence), 3),
            "bedNumber": st.bed_number,
            "bedAssociationConfidence": round(float(st.bed_association_confidence), 3),
            "associationUncertain": st.association_uncertain,
            "associationReason": st.association_reason,
            "awayFromBed": st.away_from_bed,
            "wardName": st.ward_name,
            "patientId": st.patient_id,
            "patientName": st.patient_name,
            "assignedNurseId": st.assigned_nurse_id,
            "assignedNurseName": st.assigned_nurse_name,
            "torsoAngleDeg": (
                round(float(st.posture_result.metrics.torso_angle_deg), 1)
                if st.posture_result.metrics.torso_angle_deg is not None
                else None
            ),
            "dropVelocityNorm": round(float(st.drop_velocity_norm), 3),
        }


class MonitoringManager:
    """Coordinates multiple camera monitoring workers, configuration, and shared AI models."""

    def __init__(self, store: Optional[FirestoreMonitorStore] = None, nexcare_api_url: Optional[str] = None) -> None:
        self.store = store or FirestoreMonitorStore()
        self.nexcare_api_url = nexcare_api_url
        self._lock = threading.RLock()

        stored_settings = self.store.get_detection_settings()
        self.config = MonitorConfig.from_updates(MonitorConfig(), stored_settings)

        self.pose_detector: Optional[PoseDetector] = None
        self.pose_error: Optional[str] = None
        self._init_pose_detector()

        self._workers: dict[str, CameraMonitorWorker] = {}
        self._seed_default_cameras()

    def _init_pose_detector(self) -> None:
        self.pose_detector, self.pose_error = self._create_pose_detector()

    def _create_pose_detector(self) -> tuple[Optional[PoseDetector], Optional[str]]:
        try:
            detector = PoseDetector(
                model_path=self.config.model_path,
                conf_threshold=self.config.person_conf_threshold,
                keypoint_conf_threshold=self.config.keypoint_conf_threshold,
                min_valid_keypoints=self.config.min_valid_keypoints,
                min_core_keypoints=self.config.min_core_keypoints,
                min_mean_keypoint_conf=self.config.min_mean_keypoint_conf,
                min_box_size_px=self.config.min_person_box_size_px,
                imgsz=self.config.inference_imgsz,
                device=self.config.device,
                use_bytetrack=self.config.use_bytetrack,
                bytetrack_config=self.config.bytetrack_config,
            )
            return detector, None
        except PoseDetectorError as exc:
            return None, str(exc)

    def _seed_default_cameras(self) -> None:
        if not self.store.get_cameras():
            default_cam = CameraDefinition(
                camera_id="CAM-GMA-01",
                name="Ward A Primary Monitor (Webcam / Demo)",
                ward_id="WARD-GEN-A",
                ward_name="General Medical Ward A",
                source_type="webcam",
                source_value="0",
            )
            self.store.upsert_camera(default_cam.to_dict())

    def _zones_for_camera(self, camera_id: str) -> list[BedZoneConfig]:
        nurse_map = {
            str(item.get("wardId") or ""): item
            for item in self.store.get_nurse_assignments()
        }
        bed_map = {
            str(b.get("bedNumber") or "").upper(): b
            for b in self.store.get_beds()
        }
        zones: list[BedZoneConfig] = []
        for raw in self.store.get_zones():
            if raw.get("cameraId") and raw.get("cameraId") != camera_id:
                continue
            bed_num = str(raw.get("bedNumber") or "").upper()
            bed_info = bed_map.get(bed_num, {})
            ward_id = str(raw.get("wardId") or bed_info.get("wardId") or "")
            nurse_info = nurse_map.get(ward_id, {})
            region = tuple(float(v) for v in raw.get("region", [0.0, 0.0, 1.0, 1.0]))
            surf = raw.get("bedSurfaceRegion")
            surface_region = tuple(float(v) for v in surf) if surf else None
            zones.append(
                BedZoneConfig(
                    bed_number=bed_num,
                    ward_id=ward_id,
                    ward_name=str(raw.get("wardName") or bed_info.get("wardName") or ""),
                    camera_id=str(raw.get("cameraId") or camera_id),
                    region=region,  # type: ignore[arg-type]
                    patient_id=str(raw.get("patientId") or bed_info.get("patientId") or ""),
                    patient_name=str(raw.get("patientName") or bed_info.get("patientName") or ""),
                    assigned_nurse_id=str(
                        raw.get("assignedNurseId")
                        or bed_info.get("assignedNurseId")
                        or nurse_info.get("nurseId")
                        or ""
                    ),
                    assigned_nurse_name=str(
                        raw.get("assignedNurseName")
                        or bed_info.get("assignedNurseName")
                        or nurse_info.get("nurseName")
                        or ""
                    ),
                    bed_surface_region=surface_region,  # type: ignore[arg-type]
                )
            )
        return zones

    def get_worker(self, camera_id: str) -> Optional[CameraMonitorWorker]:
        with self._lock:
            return self._workers.get(camera_id)

    def start_camera(self, camera_id: str) -> dict[str, Any]:
        with self._lock:
            cam_dict = next((c for c in self.store.get_cameras() if c.get("cameraId") == camera_id), None)
            if not cam_dict:
                raise KeyError(f"Camera '{camera_id}' is not registered.")
            cam_def = CameraDefinition.from_dict(cam_dict)
            existing = self._workers.get(camera_id)
            if existing is not None:
                existing.stop()
            detector, pose_error = self._create_pose_detector()
            worker = CameraMonitorWorker(
                camera_def=cam_def,
                config=self.config,
                pose_detector=detector,
                pose_error=pose_error,
                store=self.store,
                zones=self._zones_for_camera(camera_id),
                nexcare_api_url=self.nexcare_api_url,
            )
            self._workers[camera_id] = worker
            worker.start()
            return worker.get_telemetry()

    def stop_camera(self, camera_id: str) -> dict[str, Any]:
        with self._lock:
            worker = self._workers.get(camera_id)
            if worker is None:
                return {"cameraId": camera_id, "running": False, "online": False, "statusMessage": "Stopped"}
            worker.stop()
            return worker.get_telemetry()

    def start_configured_cameras(self) -> None:
        with self._lock:
            for record in self.store.get_cameras():
                camera = CameraDefinition.from_dict(record)
                if camera.starts_automatically():
                    self.start_camera(camera.camera_id)

    def upsert_camera(self, cam_data: dict[str, Any]) -> dict[str, Any]:
        cam_def = CameraDefinition.from_dict(cam_data)
        with self._lock:
            saved = self.store.upsert_camera(cam_def.to_dict())
            worker = self._workers.get(cam_def.camera_id)
            if cam_def.starts_automatically():
                if worker is None or not worker.running or worker.camera_def != cam_def:
                    self.start_camera(cam_def.camera_id)
            elif not cam_def.enabled and worker is not None:
                worker.stop()
            return saved

    def refresh_workers(self) -> None:
        with self._lock:
            for cam_id, worker in self._workers.items():
                worker.update_config(self.config, self._zones_for_camera(cam_id))

    def update_detection_settings(self, updates: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self.config = MonitorConfig.from_updates(self.config, updates)
            saved = self.store.set_detection_settings(self.config.to_dict())
            self.refresh_workers()
            return saved

    def list_camera_statuses(self) -> list[dict[str, Any]]:
        with self._lock:
            result: list[dict[str, Any]] = []
            for cam_dict in self.store.get_cameras():
                cam_id = str(cam_dict.get("cameraId"))
                worker = self._workers.get(cam_id)
                if worker is not None:
                    result.append(worker.get_telemetry())
                else:
                    result.append(
                        {
                            "camera": cam_dict,
                            "online": False,
                            "running": False,
                            "statusMessage": "Stopped",
                            "error": None,
                            "fps": 0.0,
                            "resolution": [0, 0],
                            "lowLight": False,
                            "meanLuma": 0.0,
                            "poseModelAvailable": self.pose_detector is not None,
                            "poseError": self.pose_error,
                            "bytetrackActive": False,
                            "ocrStatus": OCR_DISABLED_STATUS.copy(),
                            "recognizedBeds": [],
                            "trackedPatients": [],
                            "lastFrameAt": 0.0,
                        }
                    )
            return result

    def shutdown(self) -> None:
        with self._lock:
            for worker in self._workers.values():
                worker.stop()
            self._workers.clear()
