"""Extract pose-kinematic features from dataset/ur_fall_rgb and videos/, then train FallPoseMLP."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn

from camera import VideoFileSource
from config import MonitorConfig
from fall_detector import FallDetector
from fall_model import DEFAULT_FALL_MODEL_PATH, FEATURE_NAMES, extract_fall_features
from pose_detector import PoseDetector
from posture_classifier import Posture, PostureClassifier


def collect_features_from_folder(
    folder: Path,
    pose_detector: PoseDetector,
    classifier: PostureClassifier,
    config: MonitorConfig,
    is_bed_fall_folder: bool = False,
) -> tuple[list[np.ndarray], list[int], list[str], list[dict[str, Any]]]:
    features: list[np.ndarray] = []
    labels: list[int] = []
    video_names: list[str] = []
    clip_summaries: list[dict[str, Any]] = []

    for vp in sorted(folder.glob("*.mp4")):
        pose_detector.reset_tracker()
        fd = FallDetector(config=config)
        had_upright = False
        clip_frames = 0
        clip_pos = 0
        clip_neg = 0

        with VideoFileSource(vp, loop=False) as src:
            _, frame_h = src.get_actual_resolution()
            while True:
                ok, frame = src.read()
                if not ok:
                    break
                clip_frames += 1
                ts = src.current_timestamp()
                dets = pose_detector.detect(frame, use_tracking=True)
                if not dets:
                    continue
                prs = [classifier.classify(d, frame.shape) for d in dets]
                sts = fd.update(dets, prs, timestamp=ts)
                st = max(sts, key=lambda s: s.detection.confidence)

                tr = fd._tracks.get(st.track_id)
                if tr is None or not tr.history:
                    continue
                baseline_h = fd._get_baseline_height(tr)
                drop_disp, drop_vel, angle_delta, _ = fd._compute_window_kinematics(tr, ts, baseline_h)
                recent_speed = fd._recent_motion_speed_norm(tr, baseline_h)
                curr = tr.history[-1]

                if st.raw_posture in (Posture.STANDING, Posture.WALKING, Posture.SITTING):
                    had_upright = True

                feat = extract_fall_features(
                    torso_angle_deg=curr.torso_angle_deg,
                    aspect_ratio=st.detection.aspect_ratio,
                    body_height_px=curr.body_height_px,
                    baseline_h=baseline_h,
                    drop_disp_norm=drop_disp,
                    drop_vel_norm=drop_vel,
                    angle_delta=angle_delta,
                    hip_y=curr.hip_y,
                    bbox_bottom=st.detection.bbox[3],
                    frame_height=float(max(1, frame_h)),
                    recent_motion_speed_norm=recent_speed,
                )

                label: int | None = None
                if is_bed_fall_folder:
                    # Inspected hospital bed clips: frames 1..135 = calm in bed (0), >=165 = fallen off bed (1)
                    if src.frame_index <= 135:
                        label = 0
                    elif src.frame_index >= 165:
                        label = 1
                else:
                    if st.fall_detected or (
                        had_upright
                        and st.raw_posture == Posture.LYING_DOWN
                        and (drop_disp >= 0.18 or (curr.hip_y / max(1, frame_h)) >= 0.55)
                    ):
                        label = 1
                    elif (
                        st.raw_posture in (Posture.STANDING, Posture.WALKING, Posture.SITTING)
                        and drop_disp < 0.15
                        and not st.fall_detected
                    ):
                        label = 0

                if label is not None:
                    features.append(feat)
                    labels.append(label)
                    video_names.append(vp.name)
                    if label == 1:
                        clip_pos += 1
                    else:
                        clip_neg += 1

        clip_summaries.append({
            "video": vp.name,
            "folder": folder.name,
            "frames": clip_frames,
            "posSamples": clip_pos,
            "negSamples": clip_neg,
        })
        print(f"Extracted {vp.name:36s} | frames={clip_frames:3d} | pos={clip_pos:3d} neg={clip_neg:3d}", flush=True)

    return features, labels, video_names, clip_summaries


def train_model() -> dict[str, Any]:
    base_dir = Path(__file__).resolve().parent
    cfg = MonitorConfig(person_conf_threshold=0.35)
    pose_detector = PoseDetector(model_path=cfg.model_path, conf_threshold=cfg.person_conf_threshold, use_bytetrack=True)
    classifier = PostureClassifier(config=cfg)

    all_features: list[np.ndarray] = []
    all_labels: list[int] = []
    all_names: list[str] = []
    summaries: list[dict[str, Any]] = []

    for folder, is_bed_fall in (
        (base_dir / "videos", True),
        (base_dir / "dataset" / "ur_fall_rgb", False),
    ):
        if not folder.exists():
            continue
        feats, lbls, names, sums = collect_features_from_folder(
            folder=folder,
            pose_detector=pose_detector,
            classifier=classifier,
            config=cfg,
            is_bed_fall_folder=is_bed_fall,
        )
        all_features.extend(feats)
        all_labels.extend(lbls)
        all_names.extend(names)
        summaries.extend(sums)

    X = np.stack(all_features).astype(np.float32)
    y = np.asarray(all_labels, dtype=np.float32)

    extracted_dir = base_dir / "dataset" / "extracted"
    extracted_dir.mkdir(parents=True, exist_ok=True)
    npz_path = extracted_dir / "combined_poses.npz"
    np.savez_compressed(
        npz_path,
        features=X,
        labels=y,
        video_names=np.asarray(all_names),
        feature_names=np.asarray(FEATURE_NAMES),
    )

    mean = X.mean(axis=0)
    std = np.maximum(X.std(axis=0), 1e-5)
    X_norm = (X - mean) / std

    torch.manual_seed(42)
    model = nn.Sequential(
        nn.Linear(X.shape[1], 32),
        nn.ReLU(),
        nn.Linear(32, 16),
        nn.ReLU(),
        nn.Linear(16, 1),
    )
    pos_count = float(np.sum(y == 1))
    neg_count = float(np.sum(y == 0))
    pos_weight = torch.tensor([neg_count / max(1.0, pos_count)], dtype=torch.float32)
    criterion = nn.BCEWithLogitsLoss(pos_weight=pos_weight)
    optimizer = torch.optim.AdamW(model.parameters(), lr=3e-3, weight_decay=1e-4)

    X_t = torch.from_numpy(X_norm)
    y_t = torch.from_numpy(y).unsqueeze(1)

    model.train()
    for _epoch in range(180):
        optimizer.zero_grad()
        logits = model(X_t)
        loss = criterion(logits, y_t)
        loss.backward()
        optimizer.step()

    model.eval()
    with torch.no_grad():
        probs = torch.sigmoid(model(X_t)).squeeze(1).numpy()
        preds = (probs >= 0.5).astype(np.float32)

    tp = int(np.sum((preds == 1) & (y == 1)))
    fp = int(np.sum((preds == 1) & (y == 0)))
    fn = int(np.sum((preds == 0) & (y == 1)))
    tn = int(np.sum((preds == 0) & (y == 0)))
    acc = (tp + tn) / max(1, len(y))
    prec = tp / max(1, tp + fp)
    rec = tp / max(1, tp + fn)
    f1 = 2 * prec * rec / max(1e-6, prec + rec)

    torch.save(
        {
            "in_dim": X.shape[1],
            "feature_names": list(FEATURE_NAMES),
            "mean": mean.tolist(),
            "std": std.tolist(),
            "state_dict": model.state_dict(),
            "metrics": {
                "samples": int(len(y)),
                "positive": int(pos_count),
                "negative": int(neg_count),
                "accuracy": round(acc, 4),
                "precision": round(prec, 4),
                "recall": round(rec, 4),
                "f1": round(f1, 4),
            },
        },
        str(DEFAULT_FALL_MODEL_PATH),
    )

    summary = {
        "modelPath": str(DEFAULT_FALL_MODEL_PATH.name),
        "datasetNpz": str(npz_path.as_posix()),
        "videosProcessed": len(summaries),
        "samples": int(len(y)),
        "positiveSamples": int(pos_count),
        "negativeSamples": int(neg_count),
        "accuracy": round(acc, 4),
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "f1": round(f1, 4),
        "clips": summaries,
    }
    (extracted_dir / "training_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(
        f"\nTrained FallPoseMLP on {len(y)} frames ({len(summaries)} videos): "
        f"acc={acc:.3f}, prec={prec:.3f}, recall={rec:.3f}, f1={f1:.3f} -> {DEFAULT_FALL_MODEL_PATH.name}",
        flush=True,
    )
    return summary


if __name__ == "__main__":
    train_model()
