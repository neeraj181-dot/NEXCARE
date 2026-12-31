import time
import unittest
import threading
from types import SimpleNamespace
import numpy as np

from config import MonitorConfig
from posture_classifier import Posture
from live_fast_path import AdaptiveLivePose, LatestWebcamSource


class FakePose:
    def __init__(self, outputs):
        self.outputs = iter(outputs)
        self.calls = []
        self.imgsz = 640
        self.use_bytetrack = True
        self.bytetrack_active = True
    def detect(self, frame, use_tracking):
        self.calls.append((self.imgsz, use_tracking, frame.copy()))
        return next(self.outputs)


class FakeClassifier:
    def classify(self, person, frame_shape=None):
        return SimpleNamespace(posture=person)


class FastTests(unittest.TestCase):
    def test_dark_frame_single_pass_contrast_and_no_extra_model(self):
        p = FakePose([[Posture.SITTING], [Posture.UNKNOWN]])
        pipe = AdaptiveLivePose(p, FakeClassifier(), MonitorConfig())
        dark = np.full((120, 120, 3), 20, np.uint8)
        self.assertEqual(pipe.detect(dark, 0)[0], [Posture.SITTING])
        self.assertEqual(len(p.calls), 1)
        self.assertTrue(pipe.using_contrast)
        self.assertEqual(p.calls[0][:2], (640, True))
        self.assertEqual(pipe.detect(dark, .1)[0], [Posture.UNKNOWN])
        self.assertEqual(len(p.calls), 2)

    def test_recovery_uses_next_frame_only_if_budget_allows(self):
        p = FakePose([[], [Posture.STANDING], [], []])
        pipe = AdaptiveLivePose(p, FakeClassifier(), MonitorConfig(), allow_high_detail=True)
        light = np.full((120, 120, 3), 140, np.uint8)
        pipe.detect(light, 0)
        pipe.last_duration = .03
        self.assertEqual(pipe.detect(light, .2)[0], [Posture.STANDING])
        self.assertEqual(p.calls[1][0], 832)
        self.assertEqual(p.imgsz, 640)
        pipe.detect(light, .4)
        pipe.last_duration = 1
        pipe.detect(light, 2)
        self.assertEqual([c[0] for c in p.calls], [640,832,640,640])
        self.assertEqual(len(p.calls), 4)

    def test_default_fixed_resolution_even_when_uncertain(self):
        p = FakePose([[], [], []])
        pipe = AdaptiveLivePose(p, FakeClassifier(), MonitorConfig())
        frame = np.full((120, 120, 3), 140, np.uint8)
        for elapsed in (0, 2, 4):
            pipe.last_duration = .01
            pipe.detect(frame, elapsed)
        self.assertEqual([c[0] for c in p.calls], [640, 640, 640])

    def test_tracker_error_disables_repeat_attempt(self):
        p = FakePose([[], []])
        p.bytetrack_active = False
        pipe = AdaptiveLivePose(p, FakeClassifier(), MonitorConfig())
        pipe.detect(np.full((100,100,3),120,np.uint8), 0)
        self.assertFalse(p.use_bytetrack)

    def test_latest_frame_drops_backlog_and_closes(self):
        class Camera:
            closed = False
            i = 0
            def __enter__(self): return self
            def __exit__(self,*_): self.closed=True
            def read(self):
                time.sleep(.008)
                self.i += 1
                return True, self.i
        cam=Camera()
        with LatestWebcamSource(cam) as src:
            self.assertTrue(src.read()[0])
            first=src.capture_timestamp
            time.sleep(.065)
            ok, frame=src.read()
            self.assertTrue(ok)
            self.assertGreater(frame, 2)
            self.assertGreater(src.dropped_frames,0)
            self.assertGreater(src.capture_timestamp,first)
        self.assertTrue(cam.closed)

    def test_camera_failure_is_not_replayed(self):
        class Broken:
            def __enter__(self): return self
            def __exit__(self,*_): pass
            def read(self): raise ValueError("fixture")
        with LatestWebcamSource(Broken(),read_timeout=.3) as src:
            with self.assertRaisesRegex(RuntimeError,"capture failed"):
                src.read()


if __name__ == '__main__':
    unittest.main()
