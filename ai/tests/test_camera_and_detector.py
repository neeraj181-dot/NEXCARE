"""Tests for camera error handling and pose detector empty-input behavior."""

from __future__ import annotations

from pathlib import Path
import unittest

import numpy as np

from camera import CameraError, VideoFileSource, WebcamCamera


class TestCameraErrorHandling(unittest.TestCase):
    def test_negative_camera_index_raises_value_error(self) -> None:
        with self.assertRaises(ValueError):
            WebcamCamera(camera_index=-1)

    def test_read_before_open_raises_camera_error(self) -> None:
        cam = WebcamCamera(camera_index=0)
        with self.assertRaises(CameraError):
            cam.read()

    def test_invalid_camera_index_raises_camera_error(self) -> None:
        cam = WebcamCamera(camera_index=99)
        with self.assertRaises(CameraError):
            cam.open()

    def test_actual_resolution_when_closed_is_zero(self) -> None:
        cam = WebcamCamera(camera_index=0)
        self.assertEqual(cam.get_actual_resolution(), (0, 0))
        self.assertFalse(cam.is_opened())


class TestVideoFileSource(unittest.TestCase):
    def test_missing_video_raises_camera_error(self) -> None:
        src = VideoFileSource("dataset/does_not_exist.mp4")
        with self.assertRaises(CameraError):
            src.open()

    def test_reads_extracted_dataset_video(self) -> None:
        sample = Path("dataset/ur_fall_rgb/fall-01-cam0.mp4")
        if not sample.exists():
            self.skipTest("Extracted UR Fall RGB dataset not present")
        with VideoFileSource(sample) as src:
            self.assertEqual(src.get_actual_resolution(), (320, 240))
            ok, frame = src.read()
            self.assertTrue(ok)
            self.assertEqual(frame.shape, (240, 320, 3))
            self.assertAlmostEqual(src.current_timestamp(), 0.0, places=4)


class TestUltralyticsImport(unittest.TestCase):
    def test_ultralytics_available(self) -> None:
        from pose_detector import PoseDetector
        import cv2

        detector = PoseDetector()
        import ultralytics

        self.assertTrue(hasattr(cv2, "VideoCapture"))
        self.assertTrue(hasattr(ultralytics, "YOLO"))
        self.assertIsNotNone(detector)
        self.assertEqual(np.zeros((2, 2)).shape, (2, 2))


class TestPoseValidationAndUI(unittest.TestCase):
    def test_pose_detector_empty_and_blank_frame_returns_no_detections(self) -> None:
        from pose_detector import PoseDetector

        detector = PoseDetector()
        self.assertEqual(detector.detect(np.empty((0, 0, 3), dtype=np.uint8)), [])
        blank = np.zeros((480, 640, 3), dtype=np.uint8)
        self.assertEqual(detector.detect(blank), [])

    def test_pose_validation_rejects_sparse_or_tiny_detections(self) -> None:
        from pose_detector import PoseDetection, PoseDetector

        detector = PoseDetector()
        # Only 2 keypoints -> invalid
        kps = np.zeros((17, 2), dtype=np.float32)
        confs = np.zeros((17,), dtype=np.float32)
        kps[0] = [100.0, 100.0]
        kps[5] = [110.0, 140.0]
        confs[0] = 0.9
        confs[5] = 0.9
        sparse = PoseDetection((80.0, 80.0, 180.0, 300.0), 0.85, kps, confs)
        self.assertFalse(detector.is_valid_pose(sparse))

        # Tiny 10x10 bounding box -> invalid even with keypoints
        kps_full = np.full((17, 2), 50.0, dtype=np.float32)
        confs_full = np.full((17,), 0.9, dtype=np.float32)
        tiny = PoseDetection((45.0, 45.0, 55.0, 55.0), 0.9, kps_full, confs_full)
        self.assertFalse(detector.is_valid_pose(tiny))

    def test_hud_renders_cleanly_at_720p_1080p_and_320x240(self) -> None:
        from main import _fit_text_to_width, draw_status_banner
        import cv2

        truncated = _fit_text_to_width(
            "PERSON DETECTED | Very Long Status String",
            cv2.FONT_HERSHEY_SIMPLEX,
            0.62,
            2,
            140,
        )
        self.assertTrue(truncated.endswith("..."))

        for w, h in ((320, 240), (1280, 720), (1920, 1080)):
            frame = np.zeros((h, w, 3), dtype=np.uint8)
            banner_h, footer_h = draw_status_banner(frame, [], fps=30.0)
            self.assertGreater(banner_h, 0)
            self.assertGreater(footer_h, 0)


if __name__ == "__main__":
    unittest.main()
