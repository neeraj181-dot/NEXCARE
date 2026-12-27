"""Tests for Tesseract bed recognition, patient-bed zone tracking, bed-surface protection, and FastAPI endpoints."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import tempfile
import unittest

from fastapi.testclient import TestClient
import numpy as np

from config import BedZoneConfig, MonitorConfig
from fall_detector import FallDetector, FallState
from firestore_store import FirestoreMonitorStore
from patient_tracker import PatientBedTracker
from posture_classifier import Posture, PostureClassifier
from tests.test_posture_and_fall import lying_pose, make_detection, standing_pose
import api_server


class TestPatientBedTrackerAndPostureDistinction(unittest.TestCase):
    def test_sticky_association_when_patient_moves_away_and_multi_bed_ambiguity(self) -> None:
        config = MonitorConfig(zone_sticky_seconds=10.0)
        tracker = PatientBedTracker(config=config)
        tracker.set_zones([
            BedZoneConfig(
                bed_number="BED-101",
                ward_name="Ward A",
                camera_id="CAM-1",
                region=(0.05, 0.1, 0.40, 0.9),
                assigned_nurse_id="NRS-001",
                assigned_nurse_name="Priya Nair, RN",
            ),
            BedZoneConfig(
                bed_number="BED-102",
                ward_name="Ward A",
                camera_id="CAM-1",
                region=(0.60, 0.1, 0.95, 0.9),
                assigned_nurse_id="NRS-001",
                assigned_nurse_name="Priya Nair, RN",
            ),
        ])

        # Patient inside BED-101 zone (x ~ 200 on 1280px = 0.156)
        det_bed1 = standing_pose()
        det_bed1.bbox = (160.0, 80.0, 260.0, 515.0)
        tids = tracker.assign_track_ids([det_bed1], now=1.0)
        assoc1 = tracker.associate_patients([det_bed1], tids, (720, 1280, 3), now=1.0)
        self.assertEqual(assoc1[0].bed_number, "BED-101")
        self.assertFalse(assoc1[0].association_uncertain)

        # Patient walks smoothly into hallway center (x ~ 640 on 1280px = 0.50, outside both zones)
        det_step = standing_pose()
        det_step.bbox = (340.0, 80.0, 440.0, 515.0)
        tids_step = tracker.assign_track_ids([det_step], now=1.2)
        self.assertEqual(tids_step, tids)

        det_walk = standing_pose()
        det_walk.bbox = (590.0, 80.0, 690.0, 515.0)
        tids_mid = tracker.assign_track_ids([det_walk], now=1.5)
        self.assertEqual(tids_mid, tids)
        assoc2 = tracker.associate_patients([det_walk], tids_mid, (720, 1280, 3), now=1.5)
        self.assertEqual(assoc2[0].bed_number, "BED-101")
        self.assertTrue(assoc2[0].away_from_bed)

    def test_overlapping_zones_flag_manual_verification(self) -> None:
        tracker = PatientBedTracker(MonitorConfig())
        tracker.set_zones([
            BedZoneConfig(bed_number="BED-101", region=(0.1, 0.1, 0.6, 0.9)),
            BedZoneConfig(bed_number="BED-102", region=(0.4, 0.1, 0.9, 0.9)),
        ])
        det_overlap = standing_pose()
        det_overlap.bbox = (590.0, 100.0, 690.0, 500.0)  # x=0.50 inside both overlapping zones
        tids = tracker.assign_track_ids([det_overlap], now=1.0)
        assoc = tracker.associate_patients([det_overlap], tids, (720, 1280, 3), now=1.0)
        self.assertTrue(assoc[0].association_uncertain)

    def test_calm_lying_in_bed_surface_does_not_trigger_fall(self) -> None:
        config = MonitorConfig(suppress_bed_lying_false_positives=True)
        classifier = PostureClassifier(config)
        detector = FallDetector(config)
        tracker = PatientBedTracker(config)
        tracker.set_zones([
            BedZoneConfig(
                bed_number="BED-101",
                region=(0.05, 0.1, 0.7, 0.9),
                bed_surface_region=(0.1, 0.35, 0.6, 0.75),
            )
        ])

        t = 0.0
        for _ in range(5):
            det = standing_pose()
            tids = tracker.assign_track_ids([det], now=t)
            assoc = tracker.associate_patients([det], tids, (720, 1280, 3), now=t)
            res = classifier.classify(det, (720, 1280, 3))
            detector.update([det], [res], timestamp=t, track_ids=tids, associations=assoc)
            t += 0.25

        # Gentle transition to lying inside bed surface (slower than sudden_drop_velocity_norm)
        for _ in range(6):
            det = lying_pose(offset_y=360.0)
            tids = tracker.assign_track_ids([det], now=t)
            assoc = tracker.associate_patients([det], tids, (720, 1280, 3), now=t)
            res = classifier.classify(det, (720, 1280, 3))
            statuses = detector.update([det], [res], timestamp=t, track_ids=tids, associations=assoc)
            self.assertFalse(statuses[0].fall_detected)
            self.assertEqual(statuses[0].effective_posture, Posture.LYING_DOWN)
            t += 0.8

    def test_bending_posture_is_distinguished_from_fall(self) -> None:
        classifier = PostureClassifier(MonitorConfig())
        # Torso tilted ~42 deg (dx=72, dy=80), straight knees
        pts = {
            0: (360.0, 190.0),
            5: (332.0, 210.0),
            6: (372.0, 210.0),
            11: (270.0, 290.0),
            12: (290.0, 290.0),
            13: (270.0, 395.0),
            14: (295.0, 395.0),
            15: (270.0, 495.0),
            16: (295.0, 495.0),
        }
        det = make_detection(pts, bbox=(250.0, 170.0, 375.0, 505.0))
        res = classifier.classify(det, (720, 1280, 3))
        self.assertEqual(res.posture, Posture.BENDING)


class TestFirestoreStoreAndFastApiEndpoints(unittest.TestCase):
    def test_store_and_fastapi_alert_lifecycle(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = FirestoreMonitorStore(state_file=Path(tmpdir) / "state.json")
            store.save_alert({
                "alertId": "ALT-TEST-01",
                "recognizedBedNumber": "BED-101",
                "wardNumber": "Ward A",
                "cameraId": "CAM-TEST",
                "detectedAt": "2026-12-20T12:00:00+00:00",
                "detectionConfidence": 0.92,
                "bedAssociationConfidence": 0.88,
                "status": "Unacknowledged",
                "assignedNurseName": "Priya Nair, RN",
            })

            # Inject temporary manager/store into FastAPI server for isolated testing
            original_manager = api_server._manager
            try:
                api_server._manager = api_server.MonitoringManager(store=store, nexcare_api_url=None)
                client = TestClient(api_server.app)

                health = client.get("/health")
                self.assertEqual(health.status_code, 200)
                self.assertFalse(health.json()["capabilities"]["tesseractOcr"])
                cameras = client.get("/api/cameras").json()["cameras"]
                self.assertTrue(cameras)
                self.assertEqual(cameras[0]["recognizedBeds"], [])
                self.assertFalse(cameras[0]["ocrStatus"]["available"])

                samples = client.get("/api/demo/sample-videos")
                self.assertEqual(samples.status_code, 200)
                sample_paths = [v["path"] for v in samples.json()["videos"]]
                self.assertTrue(any(p.startswith("videos/") for p in sample_paths))

                alerts = client.get("/api/alerts")
                self.assertEqual(alerts.status_code, 200)
                self.assertEqual(len(alerts.json()["alerts"]), 1)

                ack = client.post("/api/alerts/ALT-TEST-01/acknowledge", json={"actor": "Priya Nair, RN"})
                self.assertEqual(ack.status_code, 200)
                self.assertEqual(ack.json()["alert"]["status"], "Acknowledged")

                verify = client.post("/api/alerts/ALT-TEST-01/verify", json={"actor": "Priya Nair, RN"})
                self.assertEqual(verify.status_code, 200)
                self.assertEqual(verify.json()["alert"]["status"], "Verified Fall")

                resolve = client.post(
                    "/api/alerts/ALT-TEST-01/resolve",
                    json={"actor": "Priya Nair, RN", "notes": "Assisted patient"},
                )
                self.assertEqual(resolve.status_code, 200)
                self.assertEqual(resolve.json()["alert"]["status"], "Resolved")
            finally:
                if api_server._manager is not None:
                    api_server._manager.shutdown()
                api_server._manager = original_manager


if __name__ == "__main__":
    unittest.main()
