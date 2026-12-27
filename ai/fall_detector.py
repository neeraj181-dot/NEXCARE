"""Multi-frame movement tracking and rule-based possible fall detection."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from enum import Enum
import time
from typing import Any, Optional

import numpy as np

from config import MonitorConfig
from fall_model import FallPoseClassifierModel, extract_fall_features
from pose_detector import PoseDetection
from posture_classifier import Posture, PostureResult


class FallState(str, Enum):
    """Multi-frame temporal state for fall detection."""

    MONITORING = "Monitoring"
    FALL_CANDIDATE = "Fall Candidate"
    POSSIBLE_FALL = "Possible Fall"


@dataclass
class FrameObservation:
    """Single-frame kinematic and posture snapshot for a tracked person."""

    timestamp: float
    center: tuple[float, float]
    hip_y: float
    bbox: tuple[float, float, float, float]
    body_height_px: float
    torso_angle_deg: Optional[float]
    posture: Posture
    visible_keypoints: int
    reliable: bool


@dataclass
class PersonTrack:
    """Rolling temporal state for a tracked person across video frames."""

    track_id: int
    last_seen: float
    history: deque[FrameObservation] = field(default_factory=deque)
    baseline_upright_height: Optional[float] = None
    reliable_frames_count: int = 0
    upright_frames_count: int = 0
    state: FallState = FallState.MONITORING
    candidate_since: Optional[float] = None
    down_frames_count: int = 0
    upright_streak: int = 0
    unreliable_streak: int = 0
    recovery_frames_count: int = 0
    fall_triggered_at: Optional[float] = None
    fall_reason: str = ""


@dataclass
class TrackedPersonStatus:
    """Per-frame output combining pose, posture classification, and fall status."""

    track_id: int
    detection: PoseDetection
    raw_posture: Posture
    effective_posture: Posture
    posture_result: PostureResult
    fall_state: FallState
    fall_detected: bool
    fall_reason: str
    drop_velocity_norm: float
    frames_tracked: int
    bed_number: str = "Unknown Bed"
    bed_association_confidence: float = 0.0
    association_uncertain: bool = False
    association_reason: str = ""
    away_from_bed: bool = False
    ward_name: str = ""
    patient_id: str = ""
    patient_name: str = ""
    assigned_nurse_id: str = ""
    assigned_nurse_name: str = ""


class FallDetector:
    """Tracks people across frames and detects possible falls from sudden motion + posture."""

    def __init__(self, config: Optional[MonitorConfig] = None, use_ml_model: bool = True) -> None:
        self.config = config or MonitorConfig()
        self._tracks: dict[int, PersonTrack] = {}
        self._next_track_id: int = 1
        self._ml_model: Optional[FallPoseClassifierModel] = (
            FallPoseClassifierModel() if use_ml_model else None
        )

    def update(
        self,
        detections: list[PoseDetection],
        posture_results: list[PostureResult],
        timestamp: Optional[float] = None,
        track_ids: Optional[list[int]] = None,
        associations: Optional[list[Any]] = None,
        frame_shape: Optional[tuple[int, ...]] = None,
    ) -> list[TrackedPersonStatus]:
        """Update multi-frame tracks and evaluate possible falls for current detections."""
        if len(detections) != len(posture_results):
            raise ValueError("detections and posture_results must have the same length")
        if track_ids is not None and len(track_ids) != len(detections):
            raise ValueError("track_ids and detections must have the same length")
        if associations is not None and len(associations) != len(detections):
            raise ValueError("associations and detections must have the same length")

        now = time.monotonic() if timestamp is None else float(timestamp)
        self._prune_stale_tracks(now)

        if not detections:
            self._handle_missing_tracks(now, matched_track_ids=set())
            return []

        if track_ids is not None:
            assignments = {idx: int(tid) for idx, tid in enumerate(track_ids)}
        else:
            assignments = self._match_detections_to_tracks(detections)
        self._handle_missing_tracks(now, matched_track_ids=set(assignments.values()))
        statuses: list[TrackedPersonStatus] = []

        for det_idx, (det, posture_res) in enumerate(zip(detections, posture_results)):
            track_id = assignments.get(det_idx)
            if track_id is None:
                track_id = self._next_track_id
                self._next_track_id += 1
                track = PersonTrack(track_id=track_id, last_seen=now)
                self._tracks[track_id] = track
            elif track_id not in self._tracks:
                track = PersonTrack(track_id=track_id, last_seen=now)
                self._tracks[track_id] = track
            else:
                track = self._tracks[track_id]
                track.last_seen = now

            assoc = associations[det_idx] if associations is not None else None

            is_reliable = (
                posture_res.posture != Posture.UNKNOWN
                and posture_res.metrics.visible_keypoint_count >= self.config.min_visible_keypoints
                and det.width >= self.config.min_person_box_size_px
                and det.height >= self.config.min_person_box_size_px
            )

            hip_y = (
                posture_res.metrics.hip_center[1]
                if posture_res.metrics.hip_center is not None
                else det.center[1]
            )
            obs = FrameObservation(
                timestamp=now,
                center=det.center,
                hip_y=hip_y,
                bbox=det.bbox,
                body_height_px=max(posture_res.metrics.body_height_px, det.height, 1.0),
                torso_angle_deg=posture_res.metrics.torso_angle_deg,
                posture=posture_res.posture,
                visible_keypoints=posture_res.metrics.visible_keypoint_count,
                reliable=is_reliable,
            )
            track.history.append(obs)
            self._prune_track_history(track, now)

            status = self._evaluate_track(track, det, posture_res, now, assoc=assoc, frame_shape=frame_shape)
            statuses.append(status)

        return statuses

    def _prune_stale_tracks(self, now: float) -> None:
        expired = [
            tid
            for tid, tr in self._tracks.items()
            if (now - tr.last_seen) > self.config.max_track_lost_seconds
        ]
        for tid in expired:
            del self._tracks[tid]

    def _handle_missing_tracks(self, now: float, matched_track_ids: set[int]) -> None:
        """Reset transient fall-candidate state and stale history when a person disappears."""
        for tid, track in self._tracks.items():
            if tid in matched_track_ids:
                continue
            missing_for = now - track.last_seen
            if missing_for >= self.config.candidate_reset_missing_seconds:
                if track.state == FallState.FALL_CANDIDATE:
                    self._reset_to_monitoring(track)
                # Clear pre-gap history so re-entering view requires a fresh reliable baseline
                if track.state == FallState.MONITORING and track.history:
                    track.history.clear()
                    track.reliable_frames_count = 0
                    track.upright_frames_count = 0

    def _prune_track_history(self, track: PersonTrack, now: float) -> None:
        cutoff = now - self.config.history_seconds
        while len(track.history) > 2 and track.history[0].timestamp < cutoff:
            track.history.popleft()

    def _match_detections_to_tracks(
        self, detections: list[PoseDetection]
    ) -> dict[int, int]:
        """Greedy nearest-centroid + IoU matching between detections and active tracks."""
        if not self._tracks:
            return {}

        track_ids = list(self._tracks.keys())
        candidates: list[tuple[float, int, int]] = []

        for det_idx, det in enumerate(detections):
            det_cx, det_cy = det.center
            for tid in track_ids:
                track = self._tracks[tid]
                if not track.history:
                    continue
                last_obs = track.history[-1]
                dist = float(np.hypot(det_cx - last_obs.center[0], det_cy - last_obs.center[1]))
                iou = self._compute_iou(det.bbox, last_obs.bbox)
                max_dist = max(self.config.track_match_max_distance_px, last_obs.body_height_px * 0.85)
                if dist <= max_dist or iou >= 0.15:
                    # Lower score is better: distance penalized, IoU rewarded
                    score = dist - (iou * 100.0)
                    candidates.append((score, det_idx, tid))

        candidates.sort(key=lambda item: item[0])
        matched_dets: set[int] = set()
        matched_tracks: set[int] = set()
        assignments: dict[int, int] = {}

        for _, det_idx, tid in candidates:
            if det_idx in matched_dets or tid in matched_tracks:
                continue
            assignments[det_idx] = tid
            matched_dets.add(det_idx)
            matched_tracks.add(tid)

        return assignments

    def _evaluate_track(
        self,
        track: PersonTrack,
        detection: PoseDetection,
        posture_res: PostureResult,
        now: float,
        assoc: Optional[Any] = None,
        frame_shape: Optional[tuple[int, ...]] = None,
    ) -> TrackedPersonStatus:
        current = track.history[-1]
        raw_posture = posture_res.posture

        if current.reliable:
            track.reliable_frames_count += 1
            track.unreliable_streak = 0
        else:
            track.unreliable_streak += 1

        if raw_posture in (Posture.STANDING, Posture.WALKING, Posture.SITTING, Posture.BENDING) and current.reliable:
            track.upright_frames_count += 1

        # Update rolling upright height baseline while calmly standing or sitting reliably
        if (
            track.state == FallState.MONITORING
            and current.reliable
            and raw_posture in (Posture.STANDING, Posture.WALKING, Posture.SITTING)
        ):
            if track.baseline_upright_height is None:
                track.baseline_upright_height = current.body_height_px
            else:
                track.baseline_upright_height = (
                    0.85 * track.baseline_upright_height + 0.15 * current.body_height_px
                )

        baseline_h = self._get_baseline_height(track)
        drop_disp_norm, drop_vel_norm, angle_delta, was_upright_recently = (
            self._compute_window_kinematics(track, now, baseline_h)
        )

        # Refine Standing -> Walking when sustained horizontal movement is observed
        if raw_posture == Posture.STANDING and current.reliable and len(track.history) >= 3:
            horiz_speed = self._recent_horizontal_speed_norm(track, baseline_h)
            if horiz_speed >= self.config.walking_speed_norm:
                raw_posture = Posture.WALKING

        is_horizontal_or_collapsed = self._is_down_posture(current, baseline_h)
        recent_speed = self._recent_motion_speed_norm(track, baseline_h)
        ml_fall_prob: Optional[float] = None
        if self._ml_model is not None and self._ml_model.available:
            frame_h = float(frame_shape[0]) if frame_shape and len(frame_shape) >= 2 else 720.0
            feat = extract_fall_features(
                torso_angle_deg=current.torso_angle_deg,
                aspect_ratio=detection.aspect_ratio,
                body_height_px=current.body_height_px,
                baseline_h=baseline_h,
                drop_disp_norm=drop_disp_norm,
                drop_vel_norm=drop_vel_norm,
                angle_delta=angle_delta,
                hip_y=current.hip_y,
                bbox_bottom=detection.bbox[3],
                frame_height=frame_h,
                recent_motion_speed_norm=recent_speed,
            )
            ml_fall_prob = self._ml_model.predict_probability(feat)

        ml_down_cue = (
            ml_fall_prob is not None
            and ml_fall_prob >= 0.80
            and current.reliable
            and (
                (current.torso_angle_deg is not None and current.torso_angle_deg >= 45.0)
                or detection.aspect_ratio >= 1.10
                or current.body_height_px <= baseline_h * 0.72
            )
        )
        is_down_confirmed = is_horizontal_or_collapsed or ml_down_cue

        is_upright_now = current.reliable and raw_posture in (
            Posture.STANDING,
            Posture.WALKING,
            Posture.SITTING,
        ) and not ml_down_cue
        # If patient is lying calmly on a configured bed surface without sudden drop, do not flag a fall
        in_bed_surface = bool(getattr(assoc, "in_bed_surface", False))
        bed_protected = (
            self.config.suppress_bed_lying_false_positives
            and in_bed_surface
            and drop_vel_norm < self.config.sudden_drop_velocity_norm
        )

        # Require consistent reliable detection & upright baseline before triggering fall checks
        has_reliable_baseline = (
            track.reliable_frames_count >= self.config.min_baseline_frames
            and track.upright_frames_count >= 2
            and current.reliable
        )

        # Trigger condition requires multi-frame history + reliable baseline + sudden motion/transition
        sudden_drop = (
            has_reliable_baseline
            and not bed_protected
            and drop_disp_norm >= self.config.sudden_drop_displacement_norm
            and drop_vel_norm >= self.config.sudden_drop_velocity_norm
        )
        rapid_collapse = (
            has_reliable_baseline
            and not bed_protected
            and was_upright_recently
            and is_down_confirmed
            and (
                drop_disp_norm >= 0.18
                or angle_delta >= self.config.rapid_angle_change_deg
                or current.body_height_px <= baseline_h * self.config.height_collapse_ratio
                or ml_down_cue
            )
        )

        if track.state == FallState.MONITORING:
            if sudden_drop or rapid_collapse:
                track.state = FallState.FALL_CANDIDATE
                track.candidate_since = now
                track.down_frames_count = 1 if is_down_confirmed else 0
                track.upright_streak = 0
                track.unreliable_streak = 0
                track.fall_reason = self._build_trigger_reason(
                    drop_disp_norm, drop_vel_norm, angle_delta
                )

        elif track.state == FallState.FALL_CANDIDATE:
            if bed_protected:
                self._reset_to_monitoring(track)
            elif not current.reliable:
                track.down_frames_count = 0
                if track.unreliable_streak >= 3:
                    self._reset_to_monitoring(track)
            elif is_down_confirmed:
                track.down_frames_count += 1
                track.upright_streak = 0
            else:
                track.down_frames_count = 0
                track.upright_streak = track.upright_streak + 1 if is_upright_now else 0

            if track.state == FallState.FALL_CANDIDATE:
                candidate_elapsed = now - track.candidate_since if track.candidate_since is not None else 0.0
                post_fall_speed_norm = self._recent_motion_speed_norm(track, baseline_h)
                low_motion_ok = post_fall_speed_norm <= self.config.post_fall_low_motion_norm * 2.5
                sustained_down_ok = track.down_frames_count >= (self.config.fall_confirm_frames * 2)

                if (
                    is_down_confirmed
                    and track.down_frames_count >= self.config.fall_confirm_frames
                    and candidate_elapsed >= self.config.fall_confirm_min_seconds
                    and (low_motion_ok or sustained_down_ok)
                ):
                    track.state = FallState.POSSIBLE_FALL
                    track.fall_triggered_at = now
                    track.recovery_frames_count = 0
                    if not track.fall_reason:
                        track.fall_reason = "Sudden downward motion followed by floor-level posture"
                elif track.upright_streak >= 3:
                    self._reset_to_monitoring(track)
                elif candidate_elapsed > self.config.fall_candidate_timeout_seconds:
                    self._reset_to_monitoring(track)

        elif track.state == FallState.POSSIBLE_FALL:
            if is_upright_now:
                track.recovery_frames_count += 1
                if track.recovery_frames_count >= self.config.recovery_confirm_frames:
                    self._reset_to_monitoring(track)
            elif not current.reliable and track.unreliable_streak >= 5:
                # Clear alert if reliable pose detection is lost instead of holding a phantom alert
                self._reset_to_monitoring(track)
            else:
                track.recovery_frames_count = 0

        fall_detected = track.state == FallState.POSSIBLE_FALL
        effective_posture = Posture.POSSIBLE_FALLEN if fall_detected else raw_posture

        return TrackedPersonStatus(
            track_id=track.track_id,
            detection=detection,
            raw_posture=raw_posture,
            effective_posture=effective_posture,
            posture_result=posture_res,
            fall_state=track.state,
            fall_detected=fall_detected,
            fall_reason=track.fall_reason if track.state != FallState.MONITORING else "",
            drop_velocity_norm=drop_vel_norm,
            frames_tracked=len(track.history),
            bed_number=getattr(assoc, "bed_number", "Unknown Bed") if assoc is not None else "Unknown Bed",
            bed_association_confidence=float(getattr(assoc, "bed_association_confidence", 0.0)) if assoc is not None else 0.0,
            association_uncertain=bool(getattr(assoc, "association_uncertain", False)) if assoc is not None else False,
            association_reason=str(getattr(assoc, "association_reason", "")) if assoc is not None else "",
            away_from_bed=bool(getattr(assoc, "away_from_bed", False)) if assoc is not None else False,
            ward_name=str(getattr(assoc, "ward_name", "")) if assoc is not None else "",
            patient_id=str(getattr(assoc, "patient_id", "")) if assoc is not None else "",
            patient_name=str(getattr(assoc, "patient_name", "")) if assoc is not None else "",
            assigned_nurse_id=str(getattr(assoc, "assigned_nurse_id", "")) if assoc is not None else "",
            assigned_nurse_name=str(getattr(assoc, "assigned_nurse_name", "")) if assoc is not None else "",
        )

    def _get_baseline_height(self, track: PersonTrack) -> float:
        if track.baseline_upright_height is not None and track.baseline_upright_height > 1.0:
            return track.baseline_upright_height
        return max(obs.body_height_px for obs in track.history)

    def _compute_window_kinematics(
        self,
        track: PersonTrack,
        now: float,
        baseline_h: float,
    ) -> tuple[float, float, float, bool]:
        """Compute normalized downward displacement, velocity, angle shift, and recent uprightness."""
        current = track.history[-1]
        window_start = now - self.config.drop_window_seconds

        best_disp_norm = 0.0
        best_vel_norm = 0.0
        max_angle_delta = 0.0
        was_upright_recently = False

        for past in track.history:
            if past is current or past.timestamp < window_start:
                continue
            dt = current.timestamp - past.timestamp
            if dt < 1e-3:
                continue

            if past.posture in (Posture.STANDING, Posture.SITTING):
                was_upright_recently = True

            # Image Y increases downward; check both hip drop and upper-body (bbox top) drop
            # so rotational falls from sitting/kneeling are also captured.
            hip_dy_down = current.hip_y - past.hip_y
            top_dy_down = current.bbox[1] - past.bbox[1]
            dy_down = max(hip_dy_down, top_dy_down * 0.85)
            if dy_down > 0.0:
                disp_norm = dy_down / max(baseline_h, 1.0)
                vel_norm = disp_norm / dt
                if disp_norm > best_disp_norm:
                    best_disp_norm = disp_norm
                if vel_norm > best_vel_norm:
                    best_vel_norm = vel_norm

            if current.torso_angle_deg is not None and past.torso_angle_deg is not None:
                delta = current.torso_angle_deg - past.torso_angle_deg
                if delta > max_angle_delta:
                    max_angle_delta = delta

        return best_disp_norm, best_vel_norm, max_angle_delta, was_upright_recently

    def _is_down_posture(self, obs: FrameObservation, baseline_h: float) -> bool:
        if not obs.reliable or obs.posture == Posture.UNKNOWN:
            return False
        if obs.posture == Posture.LYING_DOWN:
            return True
        height_collapsed = obs.body_height_px <= baseline_h * self.config.height_collapse_ratio
        tilted_or_wide = (
            (obs.torso_angle_deg is not None and obs.torso_angle_deg >= 45.0)
            or ((obs.bbox[2] - obs.bbox[0]) >= (obs.bbox[3] - obs.bbox[1]) * 0.95)
        )
        return height_collapsed and tilted_or_wide

    def _recent_horizontal_speed_norm(self, track: PersonTrack, baseline_h: float) -> float:
        """Compute average normalized horizontal centroid speed over recent frames."""
        if len(track.history) < 2:
            return 0.0
        recent = list(track.history)[-min(4, len(track.history)):]
        speeds: list[float] = []
        for idx in range(1, len(recent)):
            prev_obs = recent[idx - 1]
            curr_obs = recent[idx]
            dt = curr_obs.timestamp - prev_obs.timestamp
            if dt < 1e-3:
                continue
            dx = abs(curr_obs.center[0] - prev_obs.center[0])
            speeds.append((dx / max(baseline_h, 1.0)) / dt)
        return float(np.mean(speeds)) if speeds else 0.0

    def _recent_motion_speed_norm(self, track: PersonTrack, baseline_h: float) -> float:
        """Compute average normalized centroid speed over the most recent frames."""
        if len(track.history) < 2:
            return 0.0
        # Use up to the last 3 frames so post-landing stillness is not skewed by the initial drop.
        recent = list(track.history)[-min(3, len(track.history)):]
        speeds: list[float] = []
        for idx in range(1, len(recent)):
            prev_obs = recent[idx - 1]
            curr_obs = recent[idx]
            dt = curr_obs.timestamp - prev_obs.timestamp
            if dt < 1e-3:
                continue
            dist = float(
                np.hypot(
                    curr_obs.center[0] - prev_obs.center[0],
                    curr_obs.center[1] - prev_obs.center[1],
                )
            )
            speeds.append((dist / max(baseline_h, 1.0)) / dt)
        return float(np.mean(speeds)) if speeds else 0.0

    @staticmethod
    def _build_trigger_reason(
        drop_disp_norm: float, drop_vel_norm: float, angle_delta: float
    ) -> str:
        parts: list[str] = []
        if drop_vel_norm > 0.0:
            parts.append(f"drop {drop_disp_norm:.2f}h @ {drop_vel_norm:.2f}h/s")
        if angle_delta > 10.0:
            parts.append(f"torso shift +{angle_delta:.0f} deg")
        return ", ".join(parts) if parts else "Sudden posture collapse"

    @staticmethod
    def _reset_to_monitoring(track: PersonTrack) -> None:
        track.state = FallState.MONITORING
        track.candidate_since = None
        track.down_frames_count = 0
        track.upright_streak = 0
        track.unreliable_streak = 0
        track.recovery_frames_count = 0
        track.fall_triggered_at = None
        track.fall_reason = ""

    @staticmethod
    def _compute_iou(
        box_a: tuple[float, float, float, float],
        box_b: tuple[float, float, float, float],
    ) -> float:
        x1 = max(box_a[0], box_b[0])
        y1 = max(box_a[1], box_b[1])
        x2 = min(box_a[2], box_b[2])
        y2 = min(box_a[3], box_b[3])

        inter_w = max(0.0, x2 - x1)
        inter_h = max(0.0, y2 - y1)
        inter_area = inter_w * inter_h
        if inter_area <= 0.0:
            return 0.0

        area_a = max(0.0, box_a[2] - box_a[0]) * max(0.0, box_a[3] - box_a[1])
        area_b = max(0.0, box_b[2] - box_b[0]) * max(0.0, box_b[3] - box_b[1])
        union = area_a + area_b - inter_area
        return inter_area / union if union > 1e-6 else 0.0
