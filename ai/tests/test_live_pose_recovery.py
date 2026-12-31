"""Unit tests with fictional arrays and fake pose outputs; no camera or Firebase."""
import unittest
from types import SimpleNamespace
import numpy as np
from config import MonitorConfig
from posture_classifier import Posture
from live_pose_recovery import LivePoseRecovery


class FakePose:
    def __init__(self, results, **kwargs):
        self.results = results
        self.calls = []
        self.imgsz = kwargs.get("imgsz", 640)
    def detect(self, frame, use_tracking=False):
        self.calls.append((use_tracking, self.imgsz, frame.copy()))
        return self.results


class Classifier:
    def classify(self, person, frame_shape=None):
        return SimpleNamespace(posture=person)


class LiveRecoveryTests(unittest.TestCase):
    def build(self, primary, rescue):
        holder = {}
        def factory(**kwargs):
            holder["settings"] = kwargs
            holder["detector"] = FakePose(rescue, **kwargs)
            return holder["detector"]
        pipe = LivePoseRecovery(FakePose(primary), Classifier(), MonitorConfig(), "test.pt", factory=factory)
        return pipe, holder

    def test_valid_pose_is_never_replaced(self):
        pipe, holder = self.build([Posture.STANDING], [Posture.LYING_DOWN])
        poses, _ = pipe.detect(np.full((90, 120, 3), 130, np.uint8), 0)
        self.assertEqual(poses, [Posture.STANDING])
        self.assertFalse(holder)

    def test_normal_light_recovery_uses_832_and_unchanged_thresholds(self):
        pipe, holder = self.build([], [Posture.LYING_DOWN])
        poses, _ = pipe.detect(np.full((90, 120, 3), 120, np.uint8), 0)
        self.assertEqual(poses, [Posture.LYING_DOWN])
        self.assertEqual(holder["detector"].calls[0][:2], (False, 832))
        self.assertEqual(holder["settings"]["conf_threshold"], MonitorConfig().person_conf_threshold)
        self.assertEqual(holder["settings"]["min_valid_keypoints"], MonitorConfig().min_valid_keypoints)

    def test_dim_recovery_is_throttled_and_uses_standard_resolution(self):
        pipe, holder = self.build([], [Posture.SITTING])
        dark = np.full((90, 120, 3), 25, np.uint8)
        self.assertEqual(pipe.detect(dark, 0)[0], [Posture.SITTING])
        self.assertEqual(holder["detector"].calls[0][:2], (False, 640))
        self.assertEqual(pipe.detect(dark, .10)[0], [])
        self.assertEqual(len(holder["detector"].calls), 1)
        self.assertEqual(pipe.detect(dark, .40)[0], [Posture.SITTING])

    def test_uncertain_recovery_does_not_invent_a_posture(self):
        pipe, _ = self.build([Posture.UNKNOWN], [Posture.UNKNOWN])
        self.assertEqual(pipe.detect(np.zeros((90,120,3),np.uint8),0)[0], [Posture.UNKNOWN])

    def test_unavailable_recovery_falls_back_without_crashing(self):
        def fail(**kwargs):
            raise RuntimeError("fixture")
        pipe = LivePoseRecovery(FakePose([]), Classifier(), MonitorConfig(), "test.pt", factory=fail)
        self.assertEqual(pipe.detect(np.zeros((90,120,3),np.uint8),0)[0], [])
        self.assertTrue(pipe.recovery_disabled)

if __name__ == "__main__":
    unittest.main()
