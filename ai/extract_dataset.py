"""Extract clean RGB video clips and metadata manifest from the UR Fall dataset."""

from __future__ import annotations

import csv
from pathlib import Path
from typing import Iterable

import cv2
import numpy as np


DATASET_DIR = Path("dataset")
RAW_UR_FALL_DIR = DATASET_DIR / "ur_fall"
RGB_UR_FALL_DIR = DATASET_DIR / "ur_fall_rgb"
SAMPLES_DIR = DATASET_DIR / "samples"
MANIFEST_PATH = DATASET_DIR / "manifest.csv"


def _is_depth_rgb_side_by_side(frame: np.ndarray) -> bool:
    """Detect UR Fall 640x240 frames where left half is grayscale depth and right half is RGB."""
    h, w = frame.shape[:2]
    if w != 640 or h != 240:
        return False
    left = frame[:, :320]
    right = frame[:, 320:]
    left_chroma = float(np.mean(np.abs(left[:, :, 0].astype(np.int16) - left[:, :, 1].astype(np.int16))))
    right_chroma = float(np.mean(np.abs(right[:, :, 0].astype(np.int16) - right[:, :, 1].astype(np.int16))))
    return left_chroma < 0.5 and right_chroma > 1.0


def extract_rgb_videos(
    raw_dir: Path = RAW_UR_FALL_DIR,
    out_dir: Path = RGB_UR_FALL_DIR,
) -> list[Path]:
    """Crop RGB camera half from side-by-side Depth+RGB UR Fall videos."""
    out_dir.mkdir(parents=True, exist_ok=True)
    raw_files = sorted(raw_dir.glob("*.mp4"))
    extracted: list[Path] = []

    for src_path in raw_files:
        dst_path = out_dir / src_path.name
        cap = cv2.VideoCapture(str(src_path))
        if not cap.isOpened():
            raise RuntimeError(f"Failed to open raw dataset video: {src_path}")

        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        ok, first_frame = cap.read()
        if not ok or first_frame is None:
            cap.release()
            raise RuntimeError(f"Failed to read first frame from: {src_path}")

        crop_rgb = _is_depth_rgb_side_by_side(first_frame)
        out_frame = first_frame[:, 320:] if crop_rgb else first_frame
        out_h, out_w = out_frame.shape[:2]

        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        writer = cv2.VideoWriter(str(dst_path), fourcc, float(fps), (out_w, out_h))
        if not writer.isOpened():
            cap.release()
            raise RuntimeError(f"Failed to create output video writer: {dst_path}")

        try:
            writer.write(out_frame)
            while True:
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                writer.write(frame[:, 320:] if crop_rgb else frame)
        finally:
            writer.release()
            cap.release()

        extracted.append(dst_path)

    return extracted


def build_manifest(
    video_groups: Iterable[tuple[str, Path]],
    manifest_path: Path = MANIFEST_PATH,
) -> list[dict[str, str | int | float]]:
    """Inspect extracted videos with OpenCV and write dataset/manifest.csv."""
    rows: list[dict[str, str | int | float]] = []
    for subset_name, folder in video_groups:
        if not folder.exists():
            continue
        for video_path in sorted(folder.glob("*.mp4")):
            cap = cv2.VideoCapture(str(video_path))
            if not cap.isOpened():
                continue
            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
            frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            cap.release()
            duration_sec = (frame_count / fps) if fps > 0 else 0.0
            rows.append(
                {
                    "subset": subset_name,
                    "filename": video_path.name,
                    "relative_path": video_path.as_posix(),
                    "width": width,
                    "height": height,
                    "fps": round(fps, 3),
                    "frame_count": frame_count,
                    "duration_sec": round(duration_sec, 3),
                }
            )

    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "subset",
        "filename",
        "relative_path",
        "width",
        "height",
        "fps",
        "frame_count",
        "duration_sec",
    ]
    with manifest_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)

    return rows


def main() -> int:
    extracted = extract_rgb_videos()
    rows = build_manifest(
        [
            ("ur_fall_rgb", RGB_UR_FALL_DIR),
            ("ur_fall_raw", RAW_UR_FALL_DIR),
            ("samples", SAMPLES_DIR),
        ]
    )
    print(f"Extracted {len(extracted)} clean RGB videos to {RGB_UR_FALL_DIR}/")
    print(f"Wrote {len(rows)} entries to {MANIFEST_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
