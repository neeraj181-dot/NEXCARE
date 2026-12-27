"""Main entry point for the AI Patient Monitoring System."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys
import time
from typing import Optional

import cv2
import numpy as np

from alert_reporter import FallAlertReporter, PatientCameraContext
from camera import CameraError, RTSPCameraSource, VideoFileSource, WebcamCamera
from config import MonitorConfig
from fall_detector import FallDetector, FallState, TrackedPersonStatus
from patient_tracker import PatientBedTracker
from pose_detector import PoseDetector, PoseDetectorError
from posture_classifier import Posture, PostureClassifier


POSTURE_COLORS: dict[Posture, tuple[int, int, int]] = {
    Posture.STANDING: (60, 210, 90),           # Green
    Posture.WALKING: (110, 230, 140),          # Light green
    Posture.SITTING: (230, 180, 50),           # Cyan-blue (BGR)
    Posture.BENDING: (220, 140, 60),           # Steel blue-orange
    Posture.LYING_DOWN: (0, 200, 255),         # Amber-yellow
    Posture.POSSIBLE_FALLEN: (40, 40, 245),    # Red
    Posture.UNKNOWN: (160, 160, 160),          # Gray
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Camera-based AI patient posture and fall monitoring system (OpenCV + YOLO Pose)."
    )
    parser.add_argument(
        "--camera",
        type=int,
        default=0,
        help="Webcam device index (default: 0 for built-in laptop webcam).",
    )
    parser.add_argument(
        "--source",
        type=str,
        default=None,
        help="Optional video file path or RTSP stream URL. Overrides --camera.",
    )
    parser.add_argument(
        "--loop",
        action="store_true",
        help="Loop video file playback when using --source.",
    )
    parser.add_argument(
        "--save-output",
        type=str,
        default=None,
        help="Optional path to save annotated output video (.mp4).",
    )
    parser.add_argument(
        "--model",
        type=str,
        default="yolo11n-pose.pt",
        help="Ultralytics YOLO Pose model path or name (default: yolo11n-pose.pt).",
    )
    parser.add_argument(
        "--conf",
        type=float,
        default=0.45,
        help="Person detection confidence threshold (default: 0.45).",
    )
    parser.add_argument(
        "--width",
        type=int,
        default=1280,
        help="Requested webcam frame width (default: 1280).",
    )
    parser.add_argument(
        "--height",
        type=int,
        default=720,
        help="Requested webcam frame height (default: 720).",
    )
    parser.add_argument(
        "--device",
        type=str,
        default=None,
        help="Inference device, e.g. 'cpu' or '0' (default: auto).",
    )
    parser.add_argument(
        "--api-url",
        type=str,
        default=os.environ.get("NEXCARE_API_URL", "http://localhost:3000"),
        help="NEXCARE backend base URL for real-time fall alerts (default: http://localhost:3000).",
    )
    parser.add_argument(
        "--api-key",
        type=str,
        default=os.environ.get("NEXCARE_AI_KEY", ""),
        help="Optional shared secret sent via X-Nexcare-AI-Key header.",
    )
    parser.add_argument(
        "--camera-id",
        type=str,
        default=os.environ.get("NEXCARE_CAMERA_ID", "CAM-3B-14"),
        help="Camera identifier attached to fall alert events (default: CAM-3B-14).",
    )
    parser.add_argument(
        "--patient-id",
        type=str,
        default=os.environ.get("NEXCARE_PATIENT_ID", "PAT-1055"),
        help="Patient ID monitored by this camera feed (default: PAT-1055).",
    )
    parser.add_argument(
        "--patient-name",
        type=str,
        default=os.environ.get("NEXCARE_PATIENT_NAME", "Thomas Gallagher"),
        help="Patient name monitored by this camera feed.",
    )
    parser.add_argument(
        "--ward",
        type=str,
        default=os.environ.get("NEXCARE_WARD", "Ward 3B"),
        help="Hospital ward label for this camera feed (default: Ward 3B).",
    )
    parser.add_argument(
        "--bed",
        type=str,
        default=os.environ.get("NEXCARE_BED"),
        help="Legacy camera bed setting. Fall-only alerts leave the bed unassigned.",
    )
    parser.add_argument(
        "--assigned-nurse-id",
        type=str,
        default=os.environ.get("NEXCARE_ASSIGNED_NURSE_ID", ""),
        help="Optional assigned nurse staff ID (resolved automatically by NEXCARE if omitted).",
    )
    parser.add_argument(
        "--no-report",
        action="store_true",
        help="Disable sending fall detection alerts to the NEXCARE backend.",
    )
    parser.add_argument('--flip-horizontal', action='store_true', help='Correct a source that arrives mirrored.')
    parser.add_argument('--headless', action='store_true', help='Run inference without opening a video window.')
    return parser.parse_args()


def compute_ui_scale(frame_width: int, frame_height: int) -> float:
    """Compute a resolution-adaptive UI scale factor for 320x240 through 1920x1080."""
    return max(0.45, min(1.35, min(frame_width / 1280.0, frame_height / 720.0)))


def _fit_text_to_width(
    text: str,
    font: int,
    font_scale: float,
    thickness: int,
    max_width: int,
) -> str:
    """Truncate text cleanly with '...' if it exceeds max_width pixels."""
    if max_width <= 0:
        return ""
    (tw, _), _ = cv2.getTextSize(text, font, font_scale, thickness)
    if tw <= max_width:
        return text
    ellipsis = "..."
    trimmed = text
    while len(trimmed) > 1:
        trimmed = trimmed[:-1]
        candidate = trimmed.rstrip() + ellipsis
        (cw, _), _ = cv2.getTextSize(candidate, font, font_scale, thickness)
        if cw <= max_width:
            return candidate
    return ""


def draw_person_overlay(
    frame: np.ndarray,
    pose_detector: PoseDetector,
    status: TrackedPersonStatus,
    banner_height: int = 48,
    footer_height: int = 28,
) -> None:
    """Draw accurately positioned skeleton, bounding box, and compact status label."""
    frame_h, frame_w = frame.shape[:2]
    scale = compute_ui_scale(frame_w, frame_h)

    color = POSTURE_COLORS.get(status.effective_posture, (200, 200, 200))
    if status.fall_state == FallState.FALL_CANDIDATE and not status.fall_detected:
        color = (0, 140, 255)  # Orange highlight while verifying drop

    line_thick = max(1, int(round(2 * scale)))
    point_rad = max(2, int(round(3.5 * scale)))
    pose_detector.draw_pose(
        frame=frame,
        detection=status.detection,
        skeleton_color=color,
        keypoint_color=(255, 255, 255),
        line_thickness=line_thick,
        point_radius=point_rad,
    )

    x1 = max(0, min(frame_w - 1, int(round(status.detection.bbox[0]))))
    y1 = max(0, min(frame_h - 1, int(round(status.detection.bbox[1]))))
    x2 = max(0, min(frame_w - 1, int(round(status.detection.bbox[2]))))
    y2 = max(0, min(frame_h - 1, int(round(status.detection.bbox[3]))))

    box_thick = max(1, int(round((3 if status.fall_detected else 2) * scale)))
    cv2.rectangle(frame, (x1, y1), (x2, y2), color, box_thick)

    posture_text = status.effective_posture.value
    if status.fall_detected:
        posture_text = "POSSIBLE FALL DETECTED"
    bed_tag = status.bed_number if status.bed_number and status.bed_number != "Unknown Bed" else "Unknown Bed"
    label = f"ID {status.track_id} | {bed_tag} | {posture_text}"
    if status.fall_state == FallState.FALL_CANDIDATE and not status.fall_detected and frame_w >= 640:
        label += " (Checking)"

    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = max(0.36, min(0.68, 0.50 * scale))
    text_thickness = 1 if scale < 0.85 else 2

    label = _fit_text_to_width(label, font, font_scale, text_thickness, max(40, frame_w - 20))
    if not label:
        return

    (tw, th), baseline = cv2.getTextSize(label, font, font_scale, text_thickness)
    pad_x = max(5, int(round(7 * scale)))
    pad_y = max(3, int(round(5 * scale)))
    pill_w = tw + pad_x * 2
    pill_h = th + baseline + pad_y * 2

    # Prefer placing pill just above bbox; fall back inside top of bbox if near top banner
    safe_top = banner_height + 4
    safe_bottom = max(safe_top + pill_h, frame_h - footer_height - 4)
    if y1 - pill_h - 4 >= safe_top:
        pill_y1 = y1 - pill_h - 4
    else:
        pill_y1 = min(safe_bottom - pill_h, max(safe_top, y1 + 4))
    pill_y2 = pill_y1 + pill_h

    pill_x1 = max(4, min(frame_w - pill_w - 4, x1))
    pill_x2 = min(frame_w - 4, pill_x1 + pill_w)

    cv2.rectangle(frame, (pill_x1, pill_y1), (pill_x2, pill_y2), color, -1)
    text_org = (pill_x1 + pad_x, pill_y1 + pad_y + th)
    cv2.putText(
        frame,
        label,
        text_org,
        font,
        font_scale,
        (15, 15, 15),
        text_thickness,
        lineType=cv2.LINE_AA,
    )


def draw_status_banner(
    frame: np.ndarray,
    statuses: list[TrackedPersonStatus],
    fps: float,
) -> tuple[int, int]:
    """Draw a single non-overlapping top status banner and footer; return their heights."""
    frame_h, frame_w = frame.shape[:2]
    scale = compute_ui_scale(frame_w, frame_h)
    banner_h = max(34, int(round(50 * scale)))
    footer_h = max(20, int(round(28 * scale)))
    pad = max(10, int(round(14 * scale)))

    any_fall = any(s.fall_detected for s in statuses)

    if any_fall:
        banner_color = (35, 35, 210)
        primary_status = "POSSIBLE FALL"
        detail = ""
    elif statuses:
        banner_color = (38, 130, 58)
        primary_status = "PERSON DETECTED"
        postures = ", ".join(s.effective_posture.value for s in statuses)
        detail = f"  |  {postures}"
    else:
        banner_color = (52, 56, 62)
        primary_status = "MONITORING"
        detail = "  |  No person detected" if frame_w >= 640 else ""

    overlay = frame.copy()
    cv2.rectangle(overlay, (0, 0), (frame_w, banner_h), banner_color, -1)
    cv2.rectangle(overlay, (0, frame_h - footer_h), (frame_w, frame_h), (25, 25, 28), -1)
    cv2.addWeighted(overlay, 0.78, frame, 0.22, 0, frame)

    font = cv2.FONT_HERSHEY_SIMPLEX
    right_scale = max(0.38, min(0.72, 0.54 * scale))
    right_thick = 1 if scale < 1.1 else 2
    right_text = f"Persons: {len(statuses)} | FPS: {fps:.1f}"
    (rw, rh), _ = cv2.getTextSize(right_text, font, right_scale, right_thick)
    right_x = max(pad, frame_w - rw - pad)
    right_y = (banner_h + rh) // 2
    cv2.putText(
        frame,
        right_text,
        (right_x, right_y),
        font,
        right_scale,
        (235, 235, 235),
        right_thick,
        lineType=cv2.LINE_AA,
    )

    left_scale = max(0.42, min(0.84, 0.62 * scale))
    left_thick = 1 if scale < 0.75 else 2
    max_left_w = max(40, right_x - pad * 2)

    headline = primary_status + detail
    fitted = _fit_text_to_width(headline, font, left_scale, left_thick, max_left_w)
    if not fitted or (detail and len(fitted) < len(primary_status)):
        fitted = _fit_text_to_width(primary_status, font, left_scale, left_thick, max_left_w)

    (_, lh), _ = cv2.getTextSize(fitted or primary_status, font, left_scale, left_thick)
    left_y = (banner_h + lh) // 2
    cv2.putText(
        frame,
        fitted or primary_status,
        (pad, left_y),
        font,
        left_scale,
        (255, 255, 255),
        left_thick,
        lineType=cv2.LINE_AA,
    )

    footer_scale = max(0.32, min(0.60, 0.45 * scale))
    footer = _fit_text_to_width(
        "Prototype monitor only (not medically reliable) | Press Q or ESC to quit",
        font,
        footer_scale,
        1,
        frame_w - pad * 2,
    )
    if footer:
        (_, fh), _ = cv2.getTextSize(footer, font, footer_scale, 1)
        footer_y = frame_h - max(4, (footer_h - fh) // 2)
        cv2.putText(
            frame,
            footer,
            (pad, footer_y),
            font,
            footer_scale,
            (210, 210, 210),
            1,
            lineType=cv2.LINE_AA,
        )

    return banner_h, footer_h


def run_monitor(
    config: MonitorConfig,
    video_source_path: Optional[str] = None,
    loop_video: bool = False,
    save_output_path: Optional[str] = None,
    alert_reporter: Optional[FallAlertReporter] = None,
    headless: bool = False,
    flip_horizontal: bool = False,
) -> int:
    """Initialize video source, YOLO Pose model, and run the live monitoring loop."""
    print(f"Loading YOLO Pose model '{config.model_path}'...")
    try:
        pose_detector = PoseDetector(
            model_path=config.model_path,
            conf_threshold=config.person_conf_threshold,
            keypoint_conf_threshold=config.keypoint_conf_threshold,
            min_valid_keypoints=config.min_valid_keypoints,
            min_core_keypoints=config.min_core_keypoints,
            min_mean_keypoint_conf=config.min_mean_keypoint_conf,
            min_box_size_px=config.min_person_box_size_px,
            imgsz=config.inference_imgsz,
            device=config.device,
        )
    except PoseDetectorError as exc:
        print(f"[ERROR] {exc}", file=sys.stderr)
        return 1

    posture_classifier = PostureClassifier(config=config)
    fall_detector = FallDetector(config=config)
    patient_tracker = PatientBedTracker(config=config)

    is_rtsp = bool(video_source_path and video_source_path.lower().startswith(("rtsp://", "http://", "https://")))
    is_video_file = video_source_path is not None and not is_rtsp
    if is_rtsp:
        source = RTSPCameraSource(rtsp_url=video_source_path)  # type: ignore[arg-type]
    elif is_video_file:
        source = VideoFileSource(video_path=video_source_path, loop=loop_video)
    else:
        source = WebcamCamera(
            camera_index=config.camera_index,
            width=config.frame_width,
            height=config.frame_height,
            fps=config.target_fps,
            max_consecutive_failures=config.max_camera_read_failures,
        )

    writer: Optional[cv2.VideoWriter] = None

    try:
        with source:
            actual_w, actual_h = source.get_actual_resolution()
            if is_video_file:
                print(
                    f"Opened video '{video_source_path}' (resolution={actual_w}x{actual_h}). "
                    "Press 'q' or ESC in the video window to exit."
                )
            else:
                print(
                    f"Webcam opened (index={config.camera_index}, resolution={actual_w}x{actual_h}). "
                    "Press 'q' or ESC in the video window to exit."
                )

            if save_output_path:
                out_path = Path(save_output_path)
                out_path.parent.mkdir(parents=True, exist_ok=True)
                out_fps = source.get_fps() if isinstance(source, VideoFileSource) else float(config.target_fps)
                fourcc = cv2.VideoWriter_fourcc(*"mp4v")
                writer = cv2.VideoWriter(str(out_path), fourcc, out_fps, (actual_w, actual_h))

            if not headless:
                cv2.namedWindow(config.window_name, cv2.WINDOW_NORMAL)

            prev_time = time.monotonic()
            prev_frame_idx = 0
            smoothed_fps = 0.0

            while True:
                ok, frame = source.read()
                if not ok:
                    if isinstance(source, VideoFileSource) and source.is_end_of_stream:
                        print("Reached end of video file.")
                        break
                    continue

                if isinstance(source, VideoFileSource):
                    # Reset fall tracker when a looped clip restarts from frame 1
                    if source.frame_index <= prev_frame_idx:
                        fall_detector = FallDetector(config=config)
                        patient_tracker.reset()
                        pose_detector.reset_tracker()
                        if alert_reporter is not None:
                            alert_reporter.reset()
                    prev_frame_idx = source.frame_index
                    detection_ts = source.current_timestamp()
                else:
                    detection_ts = time.monotonic()

                wall_now = time.monotonic()
                dt = max(wall_now - prev_time, 1e-6)
                prev_time = wall_now
                instant_fps = 1.0 / dt
                smoothed_fps = instant_fps if smoothed_fps == 0.0 else (0.85 * smoothed_fps + 0.15 * instant_fps)

                if flip_horizontal:
                    frame = cv2.flip(frame, 1)
                detections = pose_detector.detect(frame, use_tracking=config.use_bytetrack)
                track_ids = patient_tracker.assign_track_ids(detections, detection_ts)
                associations = patient_tracker.associate_patients(
                    detections=detections,
                    track_ids=track_ids,
                    frame_shape=frame.shape,
                    now=detection_ts,
                )
                posture_results = [
                    posture_classifier.classify(det, frame_shape=frame.shape)
                    for det in detections
                ]
                statuses = fall_detector.update(
                    detections=detections,
                    posture_results=posture_results,
                    timestamp=detection_ts,
                    track_ids=track_ids,
                    associations=associations,
                    frame_shape=frame.shape,
                )
                if alert_reporter is not None:
                    alert_reporter.process_statuses(
                        statuses, require_confirmed_bed=True,
                    )

                banner_h, footer_h = draw_status_banner(frame, statuses, smoothed_fps)
                for status in statuses:
                    draw_person_overlay(
                        frame,
                        pose_detector,
                        status,
                        banner_height=banner_h,
                        footer_height=footer_h,
                    )
                if writer is not None:
                    writer.write(frame)
                if headless:
                    continue
                cv2.imshow(config.window_name, frame)

                wait_ms = int(round(1000.0 / source.get_fps())) if isinstance(source, VideoFileSource) else 1
                key = cv2.waitKey(max(1, wait_ms)) & 0xFF
                if key in (ord("q"), ord("Q"), 27):
                    break

                if key in (ord("m"), ord("M")):
                    flip_horizontal = not flip_horizontal
                    fall_detector = FallDetector(config=config)
                    patient_tracker.reset()
                    pose_detector.reset_tracker()
                    if alert_reporter is not None:
                        alert_reporter.reset()
                if cv2.getWindowProperty(config.window_name, cv2.WND_PROP_VISIBLE) < 1:
                    break

    except CameraError as exc:
        print(f"[CAMERA ERROR] {exc}", file=sys.stderr)
        return 1
    except PoseDetectorError as exc:
        print(f"[POSE MODEL ERROR] {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nInterrupted by user.")
    finally:
        if alert_reporter is not None:
            alert_reporter.close()
        if writer is not None:
            writer.release()
        source.release()
        if not headless:
            cv2.destroyAllWindows()

    return 0


def main() -> int:
    args = parse_args()
    config = MonitorConfig(
        camera_index=args.camera,
        model_path=args.model,
        person_conf_threshold=args.conf,
        frame_width=args.width,
        frame_height=args.height,
        device=args.device,
    )
    reporter = FallAlertReporter(
        api_url=args.api_url,
        api_key=args.api_key,
        context=PatientCameraContext(
            camera_id=args.camera_id,
            patient_id=args.patient_id,
            patient_name=args.patient_name,
            ward=args.ward,
            bed=args.bed or "Unknown Bed",
            assigned_nurse_id=args.assigned_nurse_id,
        ),
        enabled=not args.no_report,
    )
    return run_monitor(
        config=config,
        video_source_path=args.source,
        loop_video=args.loop,
        save_output_path=args.save_output,
        alert_reporter=reporter,
        headless=args.headless,
        flip_horizontal=args.flip_horizontal,
    )


if __name__ == "__main__":
    raise SystemExit(main())
