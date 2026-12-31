"""YOLO Pose detection, ByteTrack tracking integration, and skeleton visualization module."""

from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
import tempfile
from typing import Optional

import cv2
import numpy as np

from config import COCO_KEYPOINTS, SKELETON_CONNECTIONS

CORE_BODY_INDICES: tuple[int, ...] = (
    COCO_KEYPOINTS["nose"],
    COCO_KEYPOINTS["left_shoulder"],
    COCO_KEYPOINTS["right_shoulder"],
    COCO_KEYPOINTS["left_hip"],
    COCO_KEYPOINTS["right_hip"],
    COCO_KEYPOINTS["left_knee"],
    COCO_KEYPOINTS["right_knee"],
)


class PoseDetectorError(RuntimeError):
    """Raised when the YOLO Pose model cannot be loaded or fails inference."""


@dataclass
class PoseDetection:
    """Single detected person with bounding box, optional tracker ID, and 17 COCO keypoints."""

    bbox: tuple[float, float, float, float]  # (x1, y1, x2, y2)
    confidence: float
    keypoints: np.ndarray              # shape (17, 2) float32
    keypoint_confidences: np.ndarray   # shape (17,) float32
    tracker_id: Optional[int] = None

    @property
    def width(self) -> float:
        return max(0.0, self.bbox[2] - self.bbox[0])

    @property
    def height(self) -> float:
        return max(0.0, self.bbox[3] - self.bbox[1])

    @property
    def center(self) -> tuple[float, float]:
        return (
            (self.bbox[0] + self.bbox[2]) * 0.5,
            (self.bbox[1] + self.bbox[3]) * 0.5,
        )

    @property
    def aspect_ratio(self) -> float:
        h = self.height
        return self.width / h if h > 1e-6 else 0.0

    def visible_mask(self, conf_threshold: float) -> np.ndarray:
        """Return boolean mask of keypoints above the confidence threshold."""
        return (self.keypoint_confidences >= conf_threshold) & (
            (self.keypoints[:, 0] > 0.0) | (self.keypoints[:, 1] > 0.0)
        )


def resolve_inference_device(requested: Optional[str] = None) -> tuple[str, bool]:
    """Select compatible CUDA GPU when available (with FP16), otherwise fall back to CPU."""
    choice = (requested or os.environ.get("NEXCARE_AI_DEVICE", "auto")).strip().lower()
    if choice in ("", "auto"):
        try:
            import torch

            if torch.cuda.is_available():
                probe = torch.zeros((1, 1), device="cuda:0")
                _ = (probe + 1).item()
                return "cuda:0", True
        except Exception:
            pass
        return "cpu", False
    if choice.startswith("cuda") or choice == "gpu":
        target = "cuda:0" if choice in ("cuda", "gpu") else choice
        try:
            import torch

            if torch.cuda.is_available():
                probe = torch.zeros((1, 1), device=target)
                _ = (probe + 1).item()
                return target, True
        except Exception:
            pass
        return "cpu", False
    return "cpu", False


class PoseDetector:
    """Wraps Ultralytics YOLO Pose (with optional ByteTrack) for person & keypoint detection."""

    def __init__(
        self,
        model_path: str = "yolo11n-pose.pt",
        conf_threshold: float = 0.45,
        keypoint_conf_threshold: float = 0.35,
        min_valid_keypoints: int = 5,
        min_core_keypoints: int = 2,
        min_mean_keypoint_conf: float = 0.38,
        min_box_size_px: float = 24.0,
        imgsz: int = 640,
        device: Optional[str] = None,
        use_bytetrack: bool = True,
        bytetrack_config: str = "bytetrack.yaml",
    ) -> None:
        self.model_path = model_path
        self.conf_threshold = conf_threshold
        self.keypoint_conf_threshold = keypoint_conf_threshold
        self.min_valid_keypoints = min_valid_keypoints
        self.min_core_keypoints = min_core_keypoints
        self.min_mean_keypoint_conf = min_mean_keypoint_conf
        self.min_box_size_px = min_box_size_px
        self.imgsz = imgsz
        self.device, self.use_half = resolve_inference_device(device)
        self.use_bytetrack = use_bytetrack
        self.bytetrack_config = bytetrack_config
        self.bytetrack_active = False

        if "YOLO_CONFIG_DIR" not in os.environ:
            roaming_cfg = Path(os.environ.get("APPDATA", "")) / "Ultralytics"
            try:
                roaming_cfg.mkdir(parents=True, exist_ok=True)
                probe = roaming_cfg / ".write_test"
                probe.touch()
                probe.unlink()
            except OSError:
                fallback_dir = Path(tempfile.gettempdir()) / "Ultralytics"
                fallback_dir.mkdir(parents=True, exist_ok=True)
                os.environ["YOLO_CONFIG_DIR"] = str(fallback_dir)

        try:
            from ultralytics import YOLO
        except ImportError as exc:
            raise PoseDetectorError(
                "ultralytics is not installed. Run: pip install -r requirements.txt"
            ) from exc

        try:
            self._model = YOLO(model_path)
        except Exception as exc:
            raise PoseDetectorError(
                f"Failed to load YOLO Pose model '{model_path}': {exc}"
            ) from exc

    @property
    def device_label(self) -> str:
        return "GPU (CUDA)" if str(self.device).startswith("cuda") else "CPU"

    def warmup(self) -> None:
        """Run a single fixed-resolution warmup pass so live frame 1 does not stall."""
        dummy = np.zeros((self.imgsz, self.imgsz, 3), dtype=np.uint8)
        try:
            self.detect(dummy, use_tracking=False)
        except Exception:
            if str(self.device).startswith("cuda"):
                self.device = "cpu"
                self.use_half = False
                self.detect(dummy, use_tracking=False)
            else:
                raise
        self.reset_tracker()

    def reset_tracker(self) -> None:
        """Reset ByteTrack predictor state when switching or looping video sources."""
        predictor = getattr(self._model, "predictor", None)
        if predictor is not None and hasattr(predictor, "trackers"):
            predictor.trackers = []

    def detect(self, frame: np.ndarray, use_tracking: bool = False) -> list[PoseDetection]:
        """Run YOLO Pose on a BGR image and return validated person detections."""
        if frame is None or not isinstance(frame, np.ndarray) or frame.size == 0:
            return []

        extra_kwargs = {"half": True} if self.use_half else {}
        results = None
        if use_tracking and self.use_bytetrack:
            try:
                results = self._model.track(
                    source=frame,
                    conf=self.conf_threshold,
                    imgsz=self.imgsz,
                    device=self.device,
                    persist=True,
                    tracker=self.bytetrack_config,
                    verbose=False,
                    **extra_kwargs,
                )
                self.bytetrack_active = True
            except Exception:
                # Fall back to predict + local multi-object tracker if ByteTrack fails
                self.bytetrack_active = False
                results = None

        if results is None:
            try:
                results = self._model.predict(
                    source=frame,
                    conf=self.conf_threshold,
                    imgsz=self.imgsz,
                    device=self.device,
                    verbose=False,
                    **extra_kwargs,
                )
            except Exception as exc:
                if str(self.device).startswith("cuda"):
                    # Reliable CPU fallback if CUDA runtime fails mid-run.
                    self.device = "cpu"
                    self.use_half = False
                    results = self._model.predict(
                        source=frame,
                        conf=self.conf_threshold,
                        imgsz=self.imgsz,
                        device="cpu",
                        verbose=False,
                    )
                else:
                    raise PoseDetectorError(f"YOLO Pose inference failed: {exc}") from exc

        if not results:
            return []

        result = results[0]
        if result.boxes is None or result.keypoints is None or len(result.boxes) == 0:
            return []

        boxes_xyxy = result.boxes.xyxy.cpu().numpy()
        box_confs = result.boxes.conf.cpu().numpy()
        track_ids = (
            result.boxes.id.cpu().numpy()
            if getattr(result.boxes, "id", None) is not None
            else None
        )
        kps_xy = result.keypoints.xy.cpu().numpy()

        if result.keypoints.conf is not None:
            kps_conf = result.keypoints.conf.cpu().numpy()
        else:
            kps_conf = np.ones((kps_xy.shape[0], kps_xy.shape[1]), dtype=np.float32)

        detections: list[PoseDetection] = []
        for idx in range(len(boxes_xyxy)):
            x1, y1, x2, y2 = (float(v) for v in boxes_xyxy[idx][:4])
            det_conf = float(box_confs[idx])
            keypoints = np.asarray(kps_xy[idx], dtype=np.float32)
            keypoint_confs = np.asarray(kps_conf[idx], dtype=np.float32)
            tid = int(track_ids[idx]) if track_ids is not None else None

            if keypoints.shape != (17, 2) or keypoint_confs.shape != (17,):
                continue

            det = PoseDetection(
                bbox=(x1, y1, x2, y2),
                confidence=det_conf,
                keypoints=keypoints,
                keypoint_confidences=keypoint_confs,
                tracker_id=tid,
            )
            if self.is_valid_pose(det):
                detections.append(det)

        return detections

    def is_valid_pose(self, detection: PoseDetection) -> bool:
        """Return True only when detection has a valid bounding box and reliable body keypoints."""
        if (
            detection.width < self.min_box_size_px
            or detection.height < self.min_box_size_px
            or detection.confidence < self.conf_threshold
        ):
            return False

        visible = detection.visible_mask(self.keypoint_conf_threshold)
        visible_count = int(np.count_nonzero(visible))
        if visible_count < self.min_valid_keypoints:
            return False

        core_visible = sum(1 for idx in CORE_BODY_INDICES if bool(visible[idx]))
        if core_visible < self.min_core_keypoints:
            return False

        mean_kp_conf = float(np.mean(detection.keypoint_confidences[visible]))
        if mean_kp_conf < self.min_mean_keypoint_conf:
            return False

        return True

    def draw_pose(
        self,
        frame: np.ndarray,
        detection: PoseDetection,
        skeleton_color: tuple[int, int, int] = (0, 220, 120),
        keypoint_color: tuple[int, int, int] = (255, 255, 255),
        line_thickness: int = 2,
        point_radius: int = 4,
    ) -> None:
        """Draw detected keypoints and skeleton limbs onto the frame in-place."""
        kps = detection.keypoints
        visible = detection.visible_mask(self.keypoint_conf_threshold)

        for idx_a, idx_b in SKELETON_CONNECTIONS:
            if visible[idx_a] and visible[idx_b]:
                pt_a = (int(round(kps[idx_a, 0])), int(round(kps[idx_a, 1])))
                pt_b = (int(round(kps[idx_b, 0])), int(round(kps[idx_b, 1])))
                cv2.line(frame, pt_a, pt_b, skeleton_color, line_thickness, lineType=cv2.LINE_AA)

        for idx in range(kps.shape[0]):
            if visible[idx]:
                pt = (int(round(kps[idx, 0])), int(round(kps[idx, 1])))
                cv2.circle(frame, pt, point_radius, keypoint_color, -1, lineType=cv2.LINE_AA)
                cv2.circle(frame, pt, point_radius + 1, skeleton_color, 1, lineType=cv2.LINE_AA)
