"""Rule-based geometric posture classification from 2D COCO pose keypoints."""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Optional

import numpy as np

from config import COCO_KEYPOINTS, MonitorConfig
from pose_detector import PoseDetection


class Posture(str, Enum):
    """Supported patient posture classifications."""

    STANDING = "Standing"
    WALKING = "Walking"
    SITTING = "Sitting"
    BENDING = "Bending"
    LYING_DOWN = "Lying down"
    POSSIBLE_FALLEN = "Possible fallen position"
    UNKNOWN = "Unknown"


@dataclass
class PostureMetrics:
    """Geometric measurements extracted from a detected skeleton."""

    torso_angle_deg: Optional[float]
    aspect_ratio: float
    knee_angle_deg: Optional[float]
    body_height_px: float
    hip_center: Optional[tuple[float, float]]
    shoulder_center: Optional[tuple[float, float]]
    knee_center: Optional[tuple[float, float]]
    ankle_center: Optional[tuple[float, float]]
    torso_length_px: Optional[float]
    visible_keypoint_count: int


@dataclass
class PostureResult:
    """Output of single-frame geometric posture classification."""

    posture: Posture
    confidence: float
    reason: str
    metrics: PostureMetrics


class PostureClassifier:
    """Classifies human posture (Standing, Sitting, Lying down) from YOLO Pose keypoints."""

    def __init__(self, config: Optional[MonitorConfig] = None) -> None:
        self.config = config or MonitorConfig()

    def classify(
        self,
        detection: PoseDetection,
        frame_shape: Optional[tuple[int, ...]] = None,
    ) -> PostureResult:
        """Classify a single person's posture using visible keypoint geometry."""
        kps = detection.keypoints
        confs = detection.keypoint_confidences
        thr = self.config.keypoint_conf_threshold

        visible = detection.visible_mask(thr)
        visible_count = int(np.count_nonzero(visible))

        shoulder_center = self._pair_center(
            kps, visible, COCO_KEYPOINTS["left_shoulder"], COCO_KEYPOINTS["right_shoulder"]
        )
        hip_center = self._pair_center(
            kps, visible, COCO_KEYPOINTS["left_hip"], COCO_KEYPOINTS["right_hip"]
        )
        knee_center = self._pair_center(
            kps, visible, COCO_KEYPOINTS["left_knee"], COCO_KEYPOINTS["right_knee"]
        )
        ankle_center = self._pair_center(
            kps, visible, COCO_KEYPOINTS["left_ankle"], COCO_KEYPOINTS["right_ankle"]
        )

        torso_angle_deg = self._compute_torso_angle(shoulder_center, hip_center)
        torso_length_px = self._compute_distance(shoulder_center, hip_center)
        knee_angle_deg = self._compute_average_knee_angle(kps, visible)

        body_height_px = self._compute_body_height(detection, visible)
        aspect_ratio = detection.aspect_ratio

        metrics = PostureMetrics(
            torso_angle_deg=torso_angle_deg,
            aspect_ratio=aspect_ratio,
            knee_angle_deg=knee_angle_deg,
            body_height_px=body_height_px,
            hip_center=hip_center,
            shoulder_center=shoulder_center,
            knee_center=knee_center,
            ankle_center=ankle_center,
            torso_length_px=torso_length_px,
            visible_keypoint_count=visible_count,
        )

        if visible_count < self.config.min_visible_keypoints:
            return PostureResult(
                posture=Posture.UNKNOWN,
                confidence=0.2,
                reason=f"Insufficient visible keypoints ({visible_count})",
                metrics=metrics,
            )

        # 1. Horizontal / Lying down checks
        if torso_angle_deg is not None and torso_angle_deg >= self.config.lying_torso_min_deg:
            return PostureResult(
                posture=Posture.LYING_DOWN,
                confidence=0.88,
                reason=f"Horizontal torso ({torso_angle_deg:.0f} deg from vertical)",
                metrics=metrics,
            )

        if (
            torso_angle_deg is not None
            and torso_angle_deg >= 45.0
            and aspect_ratio >= 1.10
        ):
            return PostureResult(
                posture=Posture.LYING_DOWN,
                confidence=0.82,
                reason=f"Tilted torso ({torso_angle_deg:.0f} deg) and wide box ({aspect_ratio:.2f})",
                metrics=metrics,
            )

        # Foreshortened horizontal/collapsed pose (e.g., falling toward or away from camera)
        if aspect_ratio >= self.config.lying_aspect_ratio_min and (
            knee_angle_deg is None or knee_angle_deg < 150.0
        ):
            return PostureResult(
                posture=Posture.LYING_DOWN,
                confidence=0.76,
                reason=f"Horizontal bounding box (aspect {aspect_ratio:.2f}) without straight standing legs",
                metrics=metrics,
            )

        if torso_angle_deg is None and aspect_ratio >= self.config.lying_aspect_ratio_min:
            return PostureResult(
                posture=Posture.LYING_DOWN,
                confidence=0.70,
                reason=f"Wide horizontal bounding box (aspect {aspect_ratio:.2f})",
                metrics=metrics,
            )

        # 2. Upright torso: distinguish Sitting vs Standing
        if torso_angle_deg is not None and torso_angle_deg <= self.config.sitting_torso_max_deg:
            return self._classify_upright_posture(
                detection=detection,
                metrics=metrics,
                frame_shape=frame_shape,
            )

        # 3. Moderate forward lean (between sitting_torso_max_deg and lying_torso_min_deg)
        if torso_angle_deg is not None:
            if knee_angle_deg is not None and knee_angle_deg <= self.config.sitting_knee_angle_max_deg:
                return PostureResult(
                    posture=Posture.SITTING,
                    confidence=0.72,
                    reason=f"Forward-leaning torso ({torso_angle_deg:.0f} deg) with bent knees",
                    metrics=metrics,
                )
            if torso_angle_deg >= self.config.bending_torso_min_deg:
                return PostureResult(
                    posture=Posture.BENDING,
                    confidence=0.74,
                    reason=f"Forward-bending torso ({torso_angle_deg:.0f} deg)",
                    metrics=metrics,
                )
            return PostureResult(
                posture=Posture.STANDING,
                confidence=0.60,
                reason=f"Leaning upright posture ({torso_angle_deg:.0f} deg)",
                metrics=metrics,
            )

        return PostureResult(
            posture=Posture.UNKNOWN,
            confidence=0.35,
            reason="Torso landmarks occluded",
            metrics=metrics,
        )

    def _classify_upright_posture(
        self,
        detection: PoseDetection,
        metrics: PostureMetrics,
        frame_shape: Optional[tuple[int, ...]],
    ) -> PostureResult:
        """Distinguish Sitting vs Standing when torso is upright."""
        torso_len = metrics.torso_length_px
        hip = metrics.hip_center
        knee = metrics.knee_center
        ankle = metrics.ankle_center
        knee_angle = metrics.knee_angle_deg
        torso_angle = metrics.torso_angle_deg or 0.0

        sitting_signals = 0
        standing_signals = 0
        reasons: list[str] = []

        # Cue A: 2D knee flexion angle
        if knee_angle is not None:
            if knee_angle <= self.config.sitting_knee_angle_max_deg:
                sitting_signals += 2
                reasons.append(f"bent knees ({knee_angle:.0f} deg)")
            elif knee_angle >= 152.0:
                standing_signals += 2
                reasons.append(f"straight legs ({knee_angle:.0f} deg)")

        # Cue B: Vertical thigh compression (works even when facing camera head-on)
        if hip is not None and knee is not None and torso_len is not None and torso_len > 10.0:
            thigh_dy = knee[1] - hip[1]
            thigh_ratio = thigh_dy / torso_len
            if thigh_ratio <= self.config.sitting_thigh_vertical_ratio_max:
                sitting_signals += 2
                reasons.append(f"compressed thigh drop ({thigh_ratio:.2f}x torso)")
            elif thigh_ratio >= 0.72:
                standing_signals += 2
                reasons.append(f"extended thigh drop ({thigh_ratio:.2f}x torso)")

        # Cue C: Hip-to-ankle vertical span relative to torso length
        if hip is not None and ankle is not None and torso_len is not None and torso_len > 10.0:
            leg_dy = ankle[1] - hip[1]
            leg_ratio = leg_dy / torso_len
            if leg_ratio <= self.config.sitting_leg_vertical_ratio_max:
                sitting_signals += 1
                reasons.append(f"short hip-ankle span ({leg_ratio:.2f}x torso)")
            elif leg_ratio >= 1.35:
                standing_signals += 2
                reasons.append(f"full leg extension ({leg_ratio:.2f}x torso)")

        if sitting_signals > standing_signals:
            conf = min(0.92, 0.65 + 0.08 * sitting_signals)
            return PostureResult(
                posture=Posture.SITTING,
                confidence=conf,
                reason="Upright torso with " + (", ".join(reasons) or "sitting leg geometry"),
                metrics=metrics,
            )

        if standing_signals > sitting_signals and torso_angle <= self.config.standing_torso_max_deg:
            conf = min(0.95, 0.68 + 0.08 * standing_signals)
            return PostureResult(
                posture=Posture.STANDING,
                confidence=conf,
                reason="Upright torso with " + (", ".join(reasons) or "standing leg geometry"),
                metrics=metrics,
            )

        # Fallback when knees/ankles are occluded (e.g., behind a desk or out of frame)
        if hip is not None and torso_len is not None and torso_len > 10.0:
            below_hip_ratio = (detection.bbox[3] - hip[1]) / torso_len
            frame_h = float(frame_shape[0]) if frame_shape and len(frame_shape) >= 2 else None
            clipped_bottom = frame_h is not None and detection.bbox[3] >= frame_h * 0.92

            if not clipped_bottom and below_hip_ratio < 0.75:
                return PostureResult(
                    posture=Posture.SITTING,
                    confidence=0.62,
                    reason="Upright torso with lower body tucked/occluded above frame bottom",
                    metrics=metrics,
                )

        if torso_angle <= self.config.standing_torso_max_deg:
            return PostureResult(
                posture=Posture.STANDING,
                confidence=0.65,
                reason=f"Upright torso ({torso_angle:.0f} deg)",
                metrics=metrics,
            )

        if torso_angle >= self.config.bending_torso_min_deg and standing_signals >= sitting_signals:
            return PostureResult(
                posture=Posture.BENDING,
                confidence=0.72,
                reason=f"Forward-bending torso ({torso_angle:.0f} deg) with extended legs",
                metrics=metrics,
            )

        return PostureResult(
            posture=Posture.SITTING,
            confidence=0.58,
            reason=f"Leaning upright torso ({torso_angle:.0f} deg)",
            metrics=metrics,
        )

    @staticmethod
    def _pair_center(
        kps: np.ndarray,
        visible: np.ndarray,
        idx_a: int,
        idx_b: int,
    ) -> Optional[tuple[float, float]]:
        vis_a = bool(visible[idx_a])
        vis_b = bool(visible[idx_b])
        if vis_a and vis_b:
            return (
                float((kps[idx_a, 0] + kps[idx_b, 0]) * 0.5),
                float((kps[idx_a, 1] + kps[idx_b, 1]) * 0.5),
            )
        if vis_a:
            return (float(kps[idx_a, 0]), float(kps[idx_a, 1]))
        if vis_b:
            return (float(kps[idx_b, 0]), float(kps[idx_b, 1]))
        return None

    @staticmethod
    def _compute_torso_angle(
        shoulder_center: Optional[tuple[float, float]],
        hip_center: Optional[tuple[float, float]],
    ) -> Optional[float]:
        """Compute torso angle from vertical axis in degrees [0, 90]."""
        if shoulder_center is None or hip_center is None:
            return None
        dx = abs(hip_center[0] - shoulder_center[0])
        dy = abs(hip_center[1] - shoulder_center[1])
        if dx < 1e-6 and dy < 1e-6:
            return None
        return float(np.degrees(np.arctan2(dx, max(dy, 1e-6))))

    @staticmethod
    def _compute_distance(
        pt_a: Optional[tuple[float, float]],
        pt_b: Optional[tuple[float, float]],
    ) -> Optional[float]:
        if pt_a is None or pt_b is None:
            return None
        return float(np.hypot(pt_a[0] - pt_b[0], pt_a[1] - pt_b[1]))

    @staticmethod
    def _compute_average_knee_angle(
        kps: np.ndarray,
        visible: np.ndarray,
    ) -> Optional[float]:
        angles: list[float] = []
        for hip_name, knee_name, ankle_name in (
            ("left_hip", "left_knee", "left_ankle"),
            ("right_hip", "right_knee", "right_ankle"),
        ):
            hi = COCO_KEYPOINTS[hip_name]
            ki = COCO_KEYPOINTS[knee_name]
            ai = COCO_KEYPOINTS[ankle_name]
            if visible[hi] and visible[ki] and visible[ai]:
                angle = PostureClassifier._three_point_angle(kps[hi], kps[ki], kps[ai])
                if angle is not None:
                    angles.append(angle)
        if not angles:
            return None
        return float(np.mean(angles))

    @staticmethod
    def _three_point_angle(
        pt_a: np.ndarray,
        pt_b: np.ndarray,
        pt_c: np.ndarray,
    ) -> Optional[float]:
        v1 = pt_a - pt_b
        v2 = pt_c - pt_b
        norm1 = float(np.linalg.norm(v1))
        norm2 = float(np.linalg.norm(v2))
        if norm1 < 1e-5 or norm2 < 1e-5:
            return None
        cos_theta = float(np.dot(v1, v2) / (norm1 * norm2))
        cos_theta = float(np.clip(cos_theta, -1.0, 1.0))
        return float(np.degrees(np.arccos(cos_theta)))

    @staticmethod
    def _compute_body_height(
        detection: PoseDetection,
        visible: np.ndarray,
    ) -> float:
        visible_pts = detection.keypoints[visible]
        if len(visible_pts) >= 2:
            kp_span = float(np.max(visible_pts[:, 1]) - np.min(visible_pts[:, 1]))
            return max(kp_span, detection.height * 0.6)
        return detection.height
