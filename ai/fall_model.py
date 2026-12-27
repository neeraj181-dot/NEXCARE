"""Lightweight PyTorch pose-kinematic fall classifier trained on UR Fall + hospital bed videos."""

from __future__ import annotations

from pathlib import Path
from typing import Optional

import numpy as np


DEFAULT_FALL_MODEL_PATH = Path(__file__).resolve().parent / "fall_pose_model.pt"

FEATURE_NAMES: tuple[str, ...] = (
    "torso_angle_norm",
    "aspect_ratio_norm",
    "height_ratio",
    "drop_disp_norm",
    "drop_vel_norm",
    "angle_delta_norm",
    "hip_y_frame",
    "bbox_bottom_frame",
    "recent_speed_norm",
    "is_horizontal_cue",
)


def extract_fall_features(
    torso_angle_deg: Optional[float],
    aspect_ratio: float,
    body_height_px: float,
    baseline_h: float,
    drop_disp_norm: float,
    drop_vel_norm: float,
    angle_delta: float,
    hip_y: float,
    bbox_bottom: float,
    frame_height: float,
    recent_motion_speed_norm: float,
) -> np.ndarray:
    """Build a 10-element normalized kinematic feature vector for fall classification."""
    t_angle = float(torso_angle_deg) if torso_angle_deg is not None else 0.0
    fh = max(1.0, float(frame_height))
    bh = max(1.0, float(baseline_h))
    is_horiz = 1.0 if (t_angle >= 50.0 or aspect_ratio >= 1.15) else 0.0
    return np.asarray(
        [
            min(1.0, max(0.0, t_angle / 90.0)),
            min(1.0, max(0.0, float(aspect_ratio) / 3.0)),
            min(2.0, max(0.0, float(body_height_px) / bh)),
            min(1.5, max(0.0, float(drop_disp_norm))),
            min(1.0, max(0.0, float(drop_vel_norm) / 4.0)),
            max(-1.0, min(1.0, float(angle_delta) / 90.0)),
            min(1.0, max(0.0, float(hip_y) / fh)),
            min(1.0, max(0.0, float(bbox_bottom) / fh)),
            min(1.0, max(0.0, float(recent_motion_speed_norm) / 3.0)),
            is_horiz,
        ],
        dtype=np.float32,
    )


class FallPoseClassifierModel:
    """Loads and runs the trained PyTorch MLP fall classifier on CPU."""

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self.model_path = Path(model_path or DEFAULT_FALL_MODEL_PATH)
        self.available = False
        self._model = None
        self._mean: Optional[np.ndarray] = None
        self._std: Optional[np.ndarray] = None
        self._torch = None
        self._load()

    def _load(self) -> None:
        if not self.model_path.exists():
            return
        try:
            import torch
            import torch.nn as nn

            ckpt = torch.load(str(self.model_path), map_location="cpu", weights_only=False)
            in_dim = int(ckpt.get("in_dim", len(FEATURE_NAMES)))
            net = nn.Sequential(
                nn.Linear(in_dim, 32),
                nn.ReLU(),
                nn.Linear(32, 16),
                nn.ReLU(),
                nn.Linear(16, 1),
            )
            net.load_state_dict(ckpt["state_dict"])
            net.eval()
            self._model = net
            self._mean = np.asarray(ckpt["mean"], dtype=np.float32)
            self._std = np.maximum(np.asarray(ckpt["std"], dtype=np.float32), 1e-5)
            self._torch = torch
            self.available = True
        except Exception:
            self.available = False

    def predict_probability(self, features: np.ndarray) -> Optional[float]:
        """Return fall probability in [0, 1], or None if model weights are not loaded."""
        if not self.available or self._model is None or self._torch is None:
            return None
        normed = (features - self._mean) / self._std
        with self._torch.no_grad():
            tensor = self._torch.from_numpy(normed).unsqueeze(0)
            logit = self._model(tensor).squeeze().item()
            return float(1.0 / (1.0 + np.exp(-logit)))
