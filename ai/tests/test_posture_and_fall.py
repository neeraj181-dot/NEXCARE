"""Unit tests for posture classification and multi-frame fall detection logic."""

from __future__ import annotations

import unittest

import numpy as np

from config import MonitorConfig
from fall_detector import FallDetector, FallState
from pose_detector import PoseDetection
from posture_classifier import Posture, PostureClassifier


def make_detection(
    points: dict[int, tuple[float, float]],
    bbox: tuple[float, float, float, float],
    confidence: float = 0.95,
) -> PoseDetection:
    kps = np.zeros((17, 2), dtype=np.float32)
    confs = np.zeros((17,), dtype=np.float32)
    for idx, (x, y) in points.items():
        kps[idx] = [x, y]
        confs[idx] = 0.95
    return PoseDetection(
        bbox=bbox,
        confidence=confidence,
        keypoints=kps,
        keypoint_confidences=confs,
    )


def standing_pose(offset_y: float = 0.0) -> PoseDetection:
    pts = {
        0: (300.0, 100.0 + offset_y),   # nose
        5: (270.0, 160.0 + offset_y),   # left_shoulder
        6: (330.0, 160.0 + offset_y),   # right_shoulder
        11: (275.0, 280.0 + offset_y),  # left_hip
        12: (325.0, 280.0 + offset_y),  # right_hip
        13: (275.0, 390.0 + offset_y),  # left_knee
        14: (325.0, 390.0 + offset_y),  # right_knee
        15: (275.0, 500.0 + offset_y),  # left_ankle
        16: (325.0, 500.0 + offset_y),  # right_ankle
    }
    return make_detection(pts, bbox=(250.0, 80.0 + offset_y, 350.0, 515.0 + offset_y))


def sitting_pose() -> PoseDetection:
    # Upright torso, knees bent forward (thighs near horizontal, ~90 deg knee bend)
    pts = {
        0: (300.0, 160.0),
        5: (275.0, 220.0),
        6: (325.0, 220.0),
        11: (280.0, 340.0),
        12: (320.0, 340.0),
        13: (355.0, 350.0),
        14: (375.0, 350.0),
        15: (360.0, 455.0),
        16: (380.0, 455.0),
    }
    return make_detection(pts, bbox=(260.0, 140.0, 395.0, 465.0))


def lying_pose(offset_y: float = 360.0) -> PoseDetection:
    # Horizontal body near lower region of frame
    pts = {
        0: (160.0, offset_y),
        5: (220.0, offset_y - 10.0),
        6: (220.0, offset_y + 15.0),
        11: (340.0, offset_y - 5.0),
        12: (340.0, offset_y + 15.0),
        13: (430.0, offset_y),
        14: (430.0, offset_y + 15.0),
        15: (520.0, offset_y + 5.0),
        16: (520.0, offset_y + 18.0),
    }
    return make_detection(pts, bbox=(140.0, offset_y - 30.0, 535.0, offset_y + 40.0))


class TestPostureAndFallDetection(unittest.TestCase):
    def setUp(self) -> None:
        self.config = MonitorConfig()
        self.classifier = PostureClassifier(self.config)
        self.fall_detector = FallDetector(self.config)

    def test_posture_classifications(self) -> None:
        self.assertEqual(
            self.classifier.classify(standing_pose(), (720, 1280, 3)).posture,
            Posture.STANDING,
        )
        self.assertEqual(
            self.classifier.classify(sitting_pose(), (720, 1280, 3)).posture,
            Posture.SITTING,
        )
        self.assertEqual(
            self.classifier.classify(lying_pose(), (720, 1280, 3)).posture,
            Posture.LYING_DOWN,
        )

    def test_single_frame_lying_is_not_immediately_fall(self) -> None:
        det = lying_pose()
        res = self.classifier.classify(det, (720, 1280, 3))
        statuses = self.fall_detector.update([det], [res], timestamp=1.0)
        self.assertEqual(len(statuses), 1)
        self.assertFalse(statuses[0].fall_detected)
        self.assertEqual(statuses[0].effective_posture, Posture.LYING_DOWN)

    def test_sudden_drop_followed_by_sustained_lying_triggers_possible_fall(self) -> None:
        t = 0.0
        # Establish baseline standing over several frames
        for _ in range(5):
            det = standing_pose()
            res = self.classifier.classify(det, (720, 1280, 3))
            statuses = self.fall_detector.update([det], [res], timestamp=t)
            self.assertFalse(statuses[0].fall_detected)
            t += 0.1

        # Sudden drop into horizontal posture sustained over multiple frames
        for i in range(7):
            det = lying_pose(offset_y=450.0)
            res = self.classifier.classify(det, (720, 1280, 3))
            statuses = self.fall_detector.update([det], [res], timestamp=t)
            t += 0.1

        final_status = statuses[0]
        self.assertTrue(final_status.fall_detected)
        self.assertEqual(final_status.fall_state, FallState.POSSIBLE_FALL)
        self.assertEqual(final_status.effective_posture, Posture.POSSIBLE_FALLEN)

    def test_brief_bend_and_recovery_does_not_trigger_fall(self) -> None:
        t = 0.0
        for _ in range(4):
            det = standing_pose()
            res = self.classifier.classify(det, (720, 1280, 3))
            self.fall_detector.update([det], [res], timestamp=t)
            t += 0.1

        # Brief low posture for 1 frame, then immediate recovery to standing
        det_low = lying_pose(offset_y=430.0)
        res_low = self.classifier.classify(det_low, (720, 1280, 3))
        self.fall_detector.update([det_low], [res_low], timestamp=t)
        t += 0.1

        for _ in range(4):
            det_up = standing_pose()
            res_up = self.classifier.classify(det_up, (720, 1280, 3))
            statuses = self.fall_detector.update([det_up], [res_up], timestamp=t)
            t += 0.1

        self.assertFalse(statuses[0].fall_detected)
        self.assertEqual(statuses[0].fall_state, FallState.MONITORING)
        self.assertEqual(statuses[0].effective_posture, Posture.STANDING)

    def test_recovery_clears_possible_fall_after_sustained_standing(self) -> None:
        t = 0.0
        for _ in range(4):
            det = standing_pose()
            res = self.classifier.classify(det, (720, 1280, 3))
            self.fall_detector.update([det], [res], timestamp=t)
            t += 0.1

        for _ in range(7):
            det = lying_pose(offset_y=450.0)
            res = self.classifier.classify(det, (720, 1280, 3))
            statuses = self.fall_detector.update([det], [res], timestamp=t)
            t += 0.1

        self.assertTrue(statuses[0].fall_detected)

        for _ in range(self.config.recovery_confirm_frames):
            det = standing_pose()
            res = self.classifier.classify(det, (720, 1280, 3))
            statuses = self.fall_detector.update([det], [res], timestamp=t)
            t += 0.1

        self.assertFalse(statuses[0].fall_detected)
        self.assertEqual(statuses[0].fall_state, FallState.MONITORING)
        self.assertEqual(statuses[0].effective_posture, Posture.STANDING)

    def test_foreshortened_horizontal_bbox_classifies_as_lying_down(self) -> None:
        # Person collapsed toward camera: wide bbox without straight vertical legs
        pts = {
            0: (200.0, 150.0),
            5: (185.0, 155.0),
            6: (215.0, 158.0),
            11: (190.0, 175.0),
            12: (210.0, 178.0),
        }
        det = make_detection(pts, bbox=(155.0, 140.0, 245.0, 200.0))
        res = self.classifier.classify(det, (240, 320, 3))
        self.assertEqual(res.posture, Posture.LYING_DOWN)

    def test_empty_detections_never_generate_fall_alert(self) -> None:
        statuses = self.fall_detector.update([], [], timestamp=0.0)
        self.assertEqual(statuses, [])
        statuses = self.fall_detector.update([], [], timestamp=0.5)
        self.assertEqual(statuses, [])

    def test_unreliable_unknown_poses_never_trigger_fall(self) -> None:
        t = 0.0
        for _ in range(5):
            det = standing_pose()
            res = self.classifier.classify(det, (720, 1280, 3))
            self.fall_detector.update([det], [res], timestamp=t)
            t += 0.1

        # Simulate background / edge-crop noise with < 5 visible keypoints (Posture.UNKNOWN)
        for _ in range(8):
            noisy = make_detection(
                {9: (280.0, 460.0), 10: (390.0, 465.0)},
                bbox=(260.0, 430.0, 410.0, 495.0),
            )
            res = self.classifier.classify(noisy, (720, 1280, 3))
            self.assertEqual(res.posture, Posture.UNKNOWN)
            statuses = self.fall_detector.update([noisy], [res], timestamp=t)
            self.assertFalse(statuses[0].fall_detected)
            t += 0.1

    def test_person_disappearance_resets_candidate_and_never_triggers_fall(self) -> None:
        t = 0.0
        for _ in range(5):
            det = standing_pose()
            res = self.classifier.classify(det, (720, 1280, 3))
            self.fall_detector.update([det], [res], timestamp=t)
            t += 0.1

        # One downward frame puts track in FALL_CANDIDATE
        det_low = lying_pose(offset_y=450.0)
        res_low = self.classifier.classify(det_low, (720, 1280, 3))
        st_cand = self.fall_detector.update([det_low], [res_low], timestamp=t)[0]
        self.assertEqual(st_cand.fall_state, FallState.FALL_CANDIDATE)
        t += 0.1

        # Person leaves frame completely -> update([]) returns [] and resets candidate after gap
        for _ in range(5):
            empty_statuses = self.fall_detector.update([], [], timestamp=t)
            self.assertEqual(empty_statuses, [])
            t += 0.1

        # Returning later should start cleanly in MONITORING with no fall alert
        det_back = lying_pose(offset_y=450.0)
        res_back = self.classifier.classify(det_back, (720, 1280, 3))
        statuses = self.fall_detector.update([det_back], [res_back], timestamp=t)
        self.assertFalse(statuses[0].fall_detected)
        self.assertEqual(statuses[0].fall_state, FallState.MONITORING)

    def test_insufficient_baseline_frames_does_not_trigger_fall(self) -> None:
        # Only 1 standing frame (< min_baseline_frames) followed by lying should not trigger
        det_stand = standing_pose()
        res_stand = self.classifier.classify(det_stand, (720, 1280, 3))
        self.fall_detector.update([det_stand], [res_stand], timestamp=0.0)

        t = 0.1
        for _ in range(7):
            det_lie = lying_pose(offset_y=450.0)
            res_lie = self.classifier.classify(det_lie, (720, 1280, 3))
            statuses = self.fall_detector.update([det_lie], [res_lie], timestamp=t)
            self.assertFalse(statuses[0].fall_detected)
            t += 0.1


if __name__ == "__main__":
    unittest.main()
