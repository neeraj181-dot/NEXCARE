"""Live-only recovery for uncertain pose frames, preserving the existing alert rules.

The recovery detector is separate from the tracked predictor; it shares the exact
same validation thresholds and never manufactures missing landmarks. Detections
without a reliable recovery stay unknown. No frames are persisted or transmitted.
"""
from __future__ import annotations

from camera import assess_frame_lighting, enhance_low_light
from posture_classifier import Posture
from pose_detector import PoseDetector


class LivePoseRecovery:
    def __init__(self, primary, classifier, config, weights, *, retry_interval=0.30, factory=PoseDetector):
        self.primary = primary
        self.classifier = classifier
        self.config = config
        self.weights = str(weights)
        self.retry_interval = retry_interval
        self.factory = factory
        self.recovery = None
        self.recovery_disabled = False
        self.last_retry = float("-inf")

    def reset(self):
        self.last_retry = float("-inf")

    @staticmethod
    def _reliable(postures):
        return any(p.posture != Posture.UNKNOWN for p in postures)

    def _classify(self, detections, frame):
        return [self.classifier.classify(person, frame_shape=frame.shape) for person in detections]

    def detect(self, frame, elapsed):
        detections = self.primary.detect(frame, use_tracking=True)
        postures = self._classify(detections, frame)
        if self.recovery_disabled or self._reliable(postures) or elapsed - self.last_retry < self.retry_interval:
            return detections, postures

        self.last_retry = elapsed
        lighting = assess_frame_lighting(frame, self.config.low_light_luma_threshold)
        candidate = enhance_low_light(frame) if lighting.is_low_light else frame
        size = self.config.inference_imgsz if lighting.is_low_light else max(self.config.inference_imgsz, 832)
        try:
            if self.recovery is None:
                c = self.config
                self.recovery = self.factory(
                    model_path=self.weights, device="cpu",
                    conf_threshold=c.person_conf_threshold, keypoint_conf_threshold=c.keypoint_conf_threshold,
                    min_valid_keypoints=c.min_valid_keypoints, min_core_keypoints=c.min_core_keypoints,
                    min_mean_keypoint_conf=c.min_mean_keypoint_conf, min_box_size_px=c.min_person_box_size_px,
                    imgsz=size, use_bytetrack=False,
                )
        except Exception:
            self.recovery_disabled = True
            print("Optional pose recovery could not initialize; continuing with the original detector.", flush=True)
            return detections, postures
        self.recovery.imgsz = size
        # Keep the primary output if recovery fails or yields an uncertain pose.
        # The unchanged local spatial tracker maps these temporary detections; no
        # person identity or association information leaves the workstation.
        try:
            recovered = self.recovery.detect(candidate, use_tracking=False)
            recovered_postures = self._classify(recovered, frame)
        except Exception:
            return detections, postures
        if self._reliable(recovered_postures):
            return recovered, recovered_postures
        return detections, postures
