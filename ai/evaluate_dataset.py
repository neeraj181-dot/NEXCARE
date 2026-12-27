"""Extract YOLO Pose trajectories from UR Fall videos and evaluate fall detection."""

from __future__ import annotations

import argparse
from collections import Counter
import csv
import json
from pathlib import Path
from typing import Optional

import numpy as np

from camera import VideoFileSource
from config import MonitorConfig
from fall_detector import FallDetector
from pose_detector import PoseDetector
from posture_classifier import PostureClassifier


def evaluate_dataset(
    videos_dir: Path = Path("dataset/ur_fall_rgb"),
    output_dir: Path = Path("dataset/extracted"),
    config: Optional[MonitorConfig] = None,
    save_poses: bool = True,
) -> dict[str, object]:
    """Run YOLO Pose + PostureClassifier + FallDetector across all videos in videos_dir."""
    cfg = config or MonitorConfig()
    pose_detector = PoseDetector(
        model_path=cfg.model_path,
        conf_threshold=cfg.person_conf_threshold,
        keypoint_conf_threshold=cfg.keypoint_conf_threshold,
        min_valid_keypoints=cfg.min_valid_keypoints,
        min_core_keypoints=cfg.min_core_keypoints,
        min_mean_keypoint_conf=cfg.min_mean_keypoint_conf,
        min_box_size_px=cfg.min_person_box_size_px,
        imgsz=cfg.inference_imgsz,
        device=cfg.device,
    )
    posture_classifier = PostureClassifier(config=cfg)

    video_paths = sorted(videos_dir.glob("*.mp4"))
    if not video_paths:
        raise FileNotFoundError(f"No .mp4 videos found in {videos_dir}")

    output_dir.mkdir(parents=True, exist_ok=True)
    report_rows: list[dict[str, object]] = []

    # Arrays for extracted keypoint dataset
    seq_video_names: list[str] = []
    seq_frame_indices: list[int] = []
    seq_timestamps: list[float] = []
    seq_bboxes: list[list[float]] = []
    seq_keypoints: list[np.ndarray] = []
    seq_keypoint_confs: list[np.ndarray] = []
    seq_postures: list[str] = []
    seq_fall_flags: list[int] = []

    detected_videos = 0

    for video_path in video_paths:
        fall_detector = FallDetector(config=cfg)
        posture_counts: Counter[str] = Counter()
        first_fall_frame: Optional[int] = None
        first_fall_time: Optional[float] = None
        fall_reason = ""
        max_drop_vel = 0.0
        frames_total = 0
        frames_with_person = 0

        with VideoFileSource(video_path, loop=False) as source:
            while True:
                ok, frame = source.read()
                if not ok:
                    break
                frames_total += 1
                ts = source.current_timestamp()

                detections = pose_detector.detect(frame)
                if not detections:
                    continue

                frames_with_person += 1
                posture_results = [
                    posture_classifier.classify(det, frame_shape=frame.shape)
                    for det in detections
                ]
                statuses = fall_detector.update(
                    detections=detections,
                    posture_results=posture_results,
                    timestamp=ts,
                )

                # Primary person (highest detection confidence) for dataset trajectory export
                primary = max(statuses, key=lambda s: s.detection.confidence)
                posture_counts[primary.effective_posture.value] += 1
                max_drop_vel = max(max_drop_vel, primary.drop_velocity_norm)

                if save_poses:
                    seq_video_names.append(video_path.name)
                    seq_frame_indices.append(source.frame_index)
                    seq_timestamps.append(round(ts, 4))
                    seq_bboxes.append(list(primary.detection.bbox))
                    seq_keypoints.append(primary.detection.keypoints)
                    seq_keypoint_confs.append(primary.detection.keypoint_confidences)
                    seq_postures.append(primary.effective_posture.value)
                    seq_fall_flags.append(1 if primary.fall_detected else 0)

                if any(s.fall_detected for s in statuses) and first_fall_frame is None:
                    fallen = next(s for s in statuses if s.fall_detected)
                    first_fall_frame = source.frame_index
                    first_fall_time = ts
                    fall_reason = fallen.fall_reason

        fall_detected_in_clip = first_fall_frame is not None
        if fall_detected_in_clip:
            detected_videos += 1

        report_rows.append(
            {
                "video": video_path.name,
                "frames_total": frames_total,
                "frames_with_person": frames_with_person,
                "fall_detected": fall_detected_in_clip,
                "first_fall_frame": first_fall_frame if first_fall_frame is not None else "",
                "first_fall_time_sec": round(first_fall_time, 3) if first_fall_time is not None else "",
                "max_drop_vel_norm": round(max_drop_vel, 3),
                "fall_reason": fall_reason,
                "standing_frames": posture_counts.get("Standing", 0),
                "sitting_frames": posture_counts.get("Sitting", 0),
                "lying_frames": posture_counts.get("Lying down", 0),
                "fallen_frames": posture_counts.get("Possible fallen position", 0),
            }
        )
        status_tag = (
            f"FALL @ frame {first_fall_frame} ({first_fall_time:.2f}s)"
            if fall_detected_in_clip
            else "NO FALL"
        )
        print(
            f"{video_path.name:18s} | frames={frames_total:3d} person={frames_with_person:3d} "
            f"| max_v={max_drop_vel:4.2f}h/s | {status_tag}"
        )

    # Save CSV report
    csv_path = output_dir / "evaluation_report.csv"
    fieldnames = list(report_rows[0].keys())
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(report_rows)

    # Save extracted pose dataset (.npz)
    npz_path = output_dir / "ur_fall_poses.npz"
    if save_poses and seq_keypoints:
        np.savez_compressed(
            npz_path,
            video_names=np.asarray(seq_video_names),
            frame_indices=np.asarray(seq_frame_indices, dtype=np.int32),
            timestamps=np.asarray(seq_timestamps, dtype=np.float32),
            bboxes=np.asarray(seq_bboxes, dtype=np.float32),
            keypoints=np.stack(seq_keypoints).astype(np.float32),
            keypoint_confs=np.stack(seq_keypoint_confs).astype(np.float32),
            postures=np.asarray(seq_postures),
            fall_flags=np.asarray(seq_fall_flags, dtype=np.int32),
        )

    recall = detected_videos / len(video_paths)
    summary = {
        "total_videos": len(video_paths),
        "falls_detected": detected_videos,
        "fall_recall": round(recall, 4),
        "extracted_pose_frames": len(seq_keypoints),
        "poses_npz": str(npz_path.as_posix()) if save_poses else "",
        "report_csv": str(csv_path.as_posix()),
    }
    summary_path = output_dir / "evaluation_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(
        f"\nSummary: detected falls in {detected_videos}/{len(video_paths)} "
        f"({recall * 100:.1f}%) clips. Extracted {len(seq_keypoints)} pose frames -> {npz_path}"
    )
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Extract YOLO Pose trajectories and evaluate fall detection on dataset videos."
    )
    parser.add_argument("--videos-dir", type=Path, default=Path("dataset/ur_fall_rgb"))
    parser.add_argument("--output-dir", type=Path, default=Path("dataset/extracted"))
    parser.add_argument("--model", type=str, default="yolo11n-pose.pt")
    parser.add_argument("--conf", type=float, default=0.35)
    parser.add_argument("--no-save-poses", action="store_true")
    args = parser.parse_args()

    cfg = MonitorConfig(model_path=args.model, person_conf_threshold=args.conf)
    evaluate_dataset(
        videos_dir=args.videos_dir,
        output_dir=args.output_dir,
        config=cfg,
        save_poses=not args.no_save_poses,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
