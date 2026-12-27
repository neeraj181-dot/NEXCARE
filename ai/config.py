"""Configuration constants, schemas, and thresholds for the AI Patient Monitoring System."""

from __future__ import annotations

from dataclasses import asdict, dataclass, fields
from typing import Any, Optional


# COCO 17-keypoint indices used by Ultralytics YOLO Pose models.
COCO_KEYPOINTS: dict[str, int] = {
    "nose": 0,
    "left_eye": 1,
    "right_eye": 2,
    "left_ear": 3,
    "right_ear": 4,
    "left_shoulder": 5,
    "right_shoulder": 6,
    "left_elbow": 7,
    "right_elbow": 8,
    "left_wrist": 9,
    "right_wrist": 10,
    "left_hip": 11,
    "right_hip": 12,
    "left_knee": 13,
    "right_knee": 14,
    "left_ankle": 15,
    "right_ankle": 16,
}

# Pairs of keypoint indices to draw skeleton connections on the video feed.
SKELETON_CONNECTIONS: tuple[tuple[int, int], ...] = (
    (0, 1), (0, 2), (1, 3), (2, 4),          # Head
    (5, 6),                                   # Shoulders
    (5, 7), (7, 9),                           # Left arm
    (6, 8), (8, 10),                          # Right arm
    (5, 11), (6, 12),                         # Torso sides
    (11, 12),                                 # Hips
    (11, 13), (13, 15),                       # Left leg
    (12, 14), (14, 16),                       # Right leg
)


@dataclass
class BedZoneConfig:
    """Normalized bed monitoring zone in a camera view mapped to a registered bed."""

    bed_number: str
    ward_id: str = ""
    ward_name: str = ""
    camera_id: str = ""
    # Normalized coordinates (left, top, right, bottom) in [0.0, 1.0]
    region: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 1.0)
    patient_id: str = ""
    patient_name: str = ""
    assigned_nurse_id: str = ""
    assigned_nurse_name: str = ""
    # Optional explicit bed surface region inside the zone to distinguish lying in bed vs floor
    bed_surface_region: Optional[tuple[float, float, float, float]] = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "bedNumber": self.bed_number,
            "wardId": self.ward_id,
            "wardName": self.ward_name,
            "cameraId": self.camera_id,
            "region": list(self.region),
            "patientId": self.patient_id,
            "patientName": self.patient_name,
            "assignedNurseId": self.assigned_nurse_id,
            "assignedNurseName": self.assigned_nurse_name,
            "bedSurfaceRegion": list(self.bed_surface_region) if self.bed_surface_region else None,
        }


@dataclass
class MonitorConfig:
    """Central configuration for camera capture, pose inference, tracking, and fall rules."""

    # Camera & streaming settings
    camera_index: int = 0
    frame_width: int = 1280
    frame_height: int = 720
    target_fps: int = 30
    max_camera_read_failures: int = 15
    rtsp_reconnect_delay_seconds: float = 2.0
    rtsp_max_reconnect_attempts: int = 5
    low_light_luma_threshold: float = 55.0

    # YOLO Pose & ByteTrack settings
    model_path: str = "yolo11n-pose.pt"
    person_conf_threshold: float = 0.45
    keypoint_conf_threshold: float = 0.35
    min_valid_keypoints: int = 5
    min_core_keypoints: int = 2
    min_mean_keypoint_conf: float = 0.38
    min_person_box_size_px: float = 24.0
    inference_imgsz: int = 640
    device: Optional[str] = None
    use_bytetrack: bool = True
    bytetrack_config: str = "bytetrack.yaml"

    # Posture classification thresholds
    min_visible_keypoints: int = 5
    standing_torso_max_deg: float = 35.0
    sitting_torso_max_deg: float = 48.0
    bending_torso_min_deg: float = 32.0
    lying_torso_min_deg: float = 55.0
    lying_aspect_ratio_min: float = 1.15
    sitting_knee_angle_max_deg: float = 140.0
    sitting_thigh_vertical_ratio_max: float = 0.55
    sitting_leg_vertical_ratio_max: float = 1.15
    walking_speed_norm: float = 0.35

    # Multi-frame tracking and fall detection thresholds
    history_seconds: float = 3.0
    max_track_lost_seconds: float = 0.60
    candidate_reset_missing_seconds: float = 0.35
    track_match_max_distance_px: float = 180.0
    min_baseline_frames: int = 4
    drop_window_seconds: float = 1.0
    sudden_drop_velocity_norm: float = 0.85
    sudden_drop_displacement_norm: float = 0.28
    rapid_angle_change_deg: float = 35.0
    height_collapse_ratio: float = 0.62
    fall_confirm_frames: int = 5
    fall_confirm_min_seconds: float = 0.40
    fall_candidate_timeout_seconds: float = 2.5
    post_fall_low_motion_norm: float = 0.40
    recovery_confirm_frames: int = 8
    suppress_bed_lying_false_positives: bool = True

    # Patient-to-bed association thresholds
    zone_sticky_seconds: float = 15.0
    ambiguous_zone_margin_norm: float = 0.06


    # Alert deduplication
    alert_cooldown_seconds: float = 15.0

    # Display settings
    window_name: str = "AI Patient Monitoring - Posture & Fall Detection"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_updates(cls, base: Optional[MonitorConfig], updates: dict[str, Any]) -> MonitorConfig:
        current = asdict(base or cls())
        valid_keys = {f.name for f in fields(cls)}
        for key, value in updates.items():
            if key in valid_keys and value is not None:
                current[key] = value
        return cls(**current)
