"""Tests for the non-blocking Python-to-NEXCARE fall alert reporter."""

from __future__ import annotations

from dataclasses import replace
import unittest

import numpy as np

from alert_reporter import FallAlertReporter, PatientCameraContext
from fall_detector import FallState, TrackedPersonStatus
from pose_detector import PoseDetection
from posture_classifier import Posture, PostureMetrics, PostureResult


def _make_status(track_id: int, fall_detected: bool) -> TrackedPersonStatus:
    kps = np.full((17, 2), 100.0, dtype=np.float32)
    confs = np.full((17,), 0.9, dtype=np.float32)
    det = PoseDetection(bbox=(60.0, 120.0, 220.0, 210.0), confidence=0.91, keypoints=kps, keypoint_confidences=confs)
    metrics = PostureMetrics(
        torso_angle_deg=78.0,
        aspect_ratio=1.78,
        knee_angle_deg=155.0,
        body_height_px=90.0,
        hip_center=(140.0, 170.0),
        shoulder_center=(80.0, 160.0),
        knee_center=(175.0, 175.0),
        ankle_center=(205.0, 180.0),
        torso_length_px=60.8,
        visible_keypoint_count=17,
    )
    posture = Posture.POSSIBLE_FALLEN if fall_detected else Posture.STANDING
    posture_res = PostureResult(posture=posture, confidence=0.9, reason="test", metrics=metrics)
    return TrackedPersonStatus(
        track_id=track_id,
        detection=det,
        raw_posture=Posture.LYING_DOWN if fall_detected else Posture.STANDING,
        effective_posture=posture,
        posture_result=posture_res,
        fall_state=FallState.POSSIBLE_FALL if fall_detected else FallState.MONITORING,
        fall_detected=fall_detected,
        fall_reason="Sudden drop + sustained lying posture" if fall_detected else "",
        drop_velocity_norm=1.2 if fall_detected else 0.0,
        frames_tracked=12,
    )


class TestFallAlertReporter(unittest.TestCase):
    def test_ocr_guard_preserves_fall_without_guessing_identity(self) -> None:
        reporter = FallAlertReporter(
            api_url="http://localhost:3000",
            context=PatientCameraContext("CAM-TEST", "PAT-FICTIONAL", "Fictional Patient", "Ward Test", "BED-741"),
            sender=lambda _: None,
        )
        for track_id, observed_bed in enumerate((None, "BED-742"), start=1):
            status = replace(_make_status(track_id, True), bed_number="BED-741",
                             patient_id="PAT-FICTIONAL", patient_name="Fictional Patient",
                             ward_name="Another ward", assigned_nurse_id="NRS-FICTIONAL")
            payload, = reporter.process_statuses(
                [status], observed_bed=observed_bed, require_confirmed_bed=True,
            )
            self.assertEqual(payload["bed"], "Unknown Bed")
            self.assertEqual(payload["recognizedBedNumber"], "Unknown Bed")
            self.assertEqual(payload["patientId"], "UNASSIGNED")
            self.assertEqual(payload["patientName"], "Unassigned")
            self.assertEqual(payload["wardNumber"], "Ward Test")
            self.assertEqual(payload["cameraId"], "CAM-TEST")
            self.assertIsNone(payload["assignedNurseId"])
            self.assertNotIn("observedBed", payload)

    def test_emits_once_per_fall_onset_and_deduplicates_consecutive_frames(self) -> None:
        sent: list[dict[str, object]] = []
        reporter = FallAlertReporter(
            api_url="http://localhost:3000",
            context=PatientCameraContext(
                camera_id="CAM-3B-14",
                patient_id="PAT-1055",
                patient_name="Thomas Gallagher",
                ward="Ward 3B",
                bed="3B-14",
            ),
            cooldown_seconds=0.0,
            sender=sent.append,
        )

        # Standing frames -> no alert
        self.assertEqual(reporter.process_statuses([_make_status(1, False)]), [])
        # First fall frame -> emits 1 alert
        emitted = reporter.process_statuses([_make_status(1, True)], detected_at_iso="2026-12-14T16:46:32+00:00")
        self.assertEqual(len(emitted), 1)
        self.assertEqual(len(sent), 1)
        self.assertEqual(sent[0]["patientId"], "PAT-1055")
        self.assertEqual(sent[0]["patientName"], "Thomas Gallagher")
        self.assertEqual(sent[0]["ward"], "Ward 3B")
        self.assertEqual(sent[0]["bed"], "3B-14")
        self.assertEqual(sent[0]["cameraId"], "CAM-3B-14")
        self.assertEqual(sent[0]["detectedAt"], "2026-12-14T16:46:32+00:00")

        # Subsequent consecutive fallen frames -> suppressed
        self.assertEqual(reporter.process_statuses([_make_status(1, True)]), [])
        self.assertEqual(reporter.process_statuses([_make_status(1, True)]), [])
        self.assertEqual(len(sent), 1)

        # Simultaneous second person falls -> emits separate alert
        emitted2 = reporter.process_statuses([_make_status(1, True), _make_status(2, True)])
        self.assertEqual(len(emitted2), 1)
        self.assertEqual(len(sent), 2)
        self.assertEqual(sent[1]["trackId"], 2)

        # Recovery resets track 1 so a later new fall can emit again
        reporter.process_statuses([_make_status(1, False), _make_status(2, True)])
        emitted3 = reporter.process_statuses([_make_status(1, True), _make_status(2, True)])
        self.assertEqual(len(emitted3), 1)
        self.assertEqual(len(sent), 3)


if __name__ == "__main__":
    unittest.main()
