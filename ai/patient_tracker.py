"""Patient tracking and bed-zone association module with multi-bed disambiguation."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

import numpy as np

from config import BedZoneConfig, MonitorConfig
from pose_detector import PoseDetection


@dataclass
class PatientBedAssociation:
    """Resolved patient-to-bed mapping and confidence for a tracked person."""

    track_id: int
    bed_number: str                      # Registered bed number or "Unknown Bed"
    ward_id: str = ""
    ward_name: str = ""
    patient_id: str = ""
    patient_name: str = ""
    assigned_nurse_id: str = ""
    assigned_nurse_name: str = ""
    bed_association_confidence: float = 0.0
    association_uncertain: bool = True
    association_reason: str = "No bed zone matched"
    in_bed_zone: bool = False
    in_bed_surface: bool = False
    away_from_bed: bool = False


@dataclass
class _TrackAssociationState:
    track_id: int
    last_seen: float
    last_bbox: tuple[float, float, float, float]
    last_center: tuple[float, float]
    locked_bed: Optional[str] = None
    locked_ward_id: str = ""
    locked_ward_name: str = ""
    locked_patient_id: str = ""
    locked_patient_name: str = ""
    locked_nurse_id: str = ""
    locked_nurse_name: str = ""
    locked_confidence: float = 0.0
    locked_at: float = 0.0
    candidate_new_bed: Optional[str] = None
    candidate_frames: int = 0
    uncertain: bool = True
    reason: str = ""


class PatientBedTracker:
    """Maintains persistent track IDs and reliable patient-to-bed associations."""

    def __init__(self, config: Optional[MonitorConfig] = None) -> None:
        self.config = config or MonitorConfig()
        self._zones: list[BedZoneConfig] = []
        self._states: dict[int, _TrackAssociationState] = {}
        self._bytetrack_map: dict[int, int] = {}
        self._next_track_id: int = 1

    def set_zones(self, zones: list[BedZoneConfig]) -> None:
        self._zones = list(zones)

    def reset(self) -> None:
        self._states.clear()
        self._bytetrack_map.clear()

    def assign_track_ids(
        self,
        detections: list[PoseDetection],
        now: float,
    ) -> list[int]:
        """Resolve stable temporary track IDs using ByteTrack IDs with IoU+centroid fallback."""
        expired = [
            tid for tid, st in self._states.items() if (now - st.last_seen) > self.config.max_track_lost_seconds * 4.0
        ]
        for tid in expired:
            del self._states[tid]

        if not detections:
            return []

        assigned: dict[int, int] = {}
        used_tracks: set[int] = set()

        # First pass: honor ByteTrack IDs when provided
        for idx, det in enumerate(detections):
            if det.tracker_id is not None:
                bt_id = int(det.tracker_id)
                local_id = self._bytetrack_map.get(bt_id)
                if local_id is None:
                    local_id = bt_id if bt_id not in self._states else self._allocate_id()
                    self._bytetrack_map[bt_id] = local_id
                if local_id not in used_tracks:
                    assigned[idx] = local_id
                    used_tracks.add(local_id)

        # Second pass: fallback nearest-centroid + IoU for detections without ByteTrack ID
        candidates: list[tuple[float, int, int]] = []
        for idx, det in enumerate(detections):
            if idx in assigned:
                continue
            cx, cy = det.center
            for tid, st in self._states.items():
                if tid in used_tracks:
                    continue
                dist = float(np.hypot(cx - st.last_center[0], cy - st.last_center[1]))
                iou = self._compute_iou(det.bbox, st.last_bbox)
                max_dist = max(self.config.track_match_max_distance_px, det.height * 0.85)
                if dist <= max_dist or iou >= 0.15:
                    candidates.append((dist - iou * 100.0, idx, tid))

        candidates.sort(key=lambda item: item[0])
        for _, idx, tid in candidates:
            if idx in assigned or tid in used_tracks:
                continue
            assigned[idx] = tid
            used_tracks.add(tid)

        result_ids: list[int] = []
        for idx, det in enumerate(detections):
            tid = assigned.get(idx)
            if tid is None:
                tid = self._allocate_id()
            st = self._states.get(tid)
            if st is None:
                st = _TrackAssociationState(
                    track_id=tid,
                    last_seen=now,
                    last_bbox=det.bbox,
                    last_center=det.center,
                )
                self._states[tid] = st
            else:
                st.last_seen = now
                st.last_bbox = det.bbox
                st.last_center = det.center
            result_ids.append(tid)

        return result_ids

    def associate_patients(
        self,
        detections: list[PoseDetection],
        track_ids: list[int],
        frame_shape: tuple[int, ...],
        now: float,
    ) -> list[PatientBedAssociation]:
        """Associate each tracked person with a configured bed monitoring zone."""
        frame_h = max(1, int(frame_shape[0]))
        frame_w = max(1, int(frame_shape[1]))

        effective_zones = self._zones
        raw_matches: list[tuple[int, Optional[BedZoneConfig], float, bool, str, bool]] = []

        for det, tid in zip(detections, track_ids):
            norm_bbox = (
                det.bbox[0] / frame_w,
                det.bbox[1] / frame_h,
                det.bbox[2] / frame_w,
                det.bbox[3] / frame_h,
            )
            zone, conf, uncertain, reason, in_surface = self._match_zone(norm_bbox, effective_zones)
            raw_matches.append((tid, zone, conf, uncertain, reason, in_surface))

        # Multi-bed room guard: detect if multiple people are inside the exact same bed zone simultaneously
        zone_occupants: dict[str, int] = {}
        for _, zone, _, _, _, _ in raw_matches:
            if zone is not None:
                zone_occupants[zone.bed_number] = zone_occupants.get(zone.bed_number, 0) + 1

        associations: list[PatientBedAssociation] = []
        for (det, (tid, zone, conf, uncertain, reason, in_surface)) in zip(detections, raw_matches):
            st = self._states[tid]
            if zone is not None and zone_occupants.get(zone.bed_number, 0) > 1:
                # Multiple people inside the same zone (e.g. nurse visiting bedside or crowded room)
                if st.locked_bed != zone.bed_number:
                    uncertain = True
                    conf = min(conf, 0.45)
                    reason = f"Multiple people in {zone.bed_number} zone — verify manually"

            if zone is not None:
                if st.locked_bed is None:
                    st.locked_bed = zone.bed_number
                    st.locked_ward_id = zone.ward_id
                    st.locked_ward_name = zone.ward_name
                    st.locked_patient_id = zone.patient_id
                    st.locked_patient_name = zone.patient_name
                    st.locked_nurse_id = zone.assigned_nurse_id
                    st.locked_nurse_name = zone.assigned_nurse_name
                    st.locked_confidence = conf
                    st.locked_at = now
                    st.uncertain = uncertain
                    st.reason = reason
                elif st.locked_bed == zone.bed_number:
                    # Refresh locked bed metadata while inside own zone
                    st.locked_ward_id = zone.ward_id or st.locked_ward_id
                    st.locked_ward_name = zone.ward_name or st.locked_ward_name
                    st.locked_patient_id = zone.patient_id or st.locked_patient_id
                    st.locked_patient_name = zone.patient_name or st.locked_patient_name
                    st.locked_nurse_id = zone.assigned_nurse_id or st.locked_nurse_id
                    st.locked_nurse_name = zone.assigned_nurse_name or st.locked_nurse_name
                    st.locked_confidence = max(st.locked_confidence * 0.7 + conf * 0.3, conf)
                    st.locked_at = now
                    st.candidate_new_bed = None
                    st.candidate_frames = 0
                    st.uncertain = uncertain
                    st.reason = reason
                else:
                    # Person entered a DIFFERENT bed zone in a multi-bed room.
                    # Only switch after clear sustained dwell without ambiguity.
                    if not uncertain and conf >= 0.75:
                        if st.candidate_new_bed == zone.bed_number:
                            st.candidate_frames += 1
                        else:
                            st.candidate_new_bed = zone.bed_number
                            st.candidate_frames = 1
                        if st.candidate_frames >= 8:
                            st.locked_bed = zone.bed_number
                            st.locked_ward_id = zone.ward_id
                            st.locked_ward_name = zone.ward_name
                            st.locked_patient_id = zone.patient_id
                            st.locked_patient_name = zone.patient_name
                            st.locked_nurse_id = zone.assigned_nurse_id
                            st.locked_nurse_name = zone.assigned_nurse_name
                            st.locked_confidence = conf
                            st.locked_at = now
                            st.uncertain = False
                            st.reason = f"Moved to {zone.bed_number} zone"
                        else:
                            st.uncertain = True
                            st.reason = f"Crossing near {zone.bed_number}; keeping {st.locked_bed} pending confirmation"
                    else:
                        st.uncertain = True
                        st.reason = f"Ambiguous boundary between {st.locked_bed} and {zone.bed_number}"

                associations.append(
                    PatientBedAssociation(
                        track_id=tid,
                        bed_number=st.locked_bed or "Unknown Bed",
                        ward_id=st.locked_ward_id,
                        ward_name=st.locked_ward_name,
                        patient_id=st.locked_patient_id,
                        patient_name=st.locked_patient_name,
                        assigned_nurse_id=st.locked_nurse_id,
                        assigned_nurse_name=st.locked_nurse_name,
                        bed_association_confidence=round(float(st.locked_confidence), 3),
                        association_uncertain=st.uncertain,
                        association_reason=st.reason,
                        in_bed_zone=True,
                        in_bed_surface=in_surface,
                        away_from_bed=False,
                    )
                )
            else:
                # Patient moved outside configured bed zones — maintain sticky association!
                if st.locked_bed and (now - st.locked_at) <= self.config.zone_sticky_seconds:
                    decayed_conf = max(0.50, st.locked_confidence * 0.90)
                    associations.append(
                        PatientBedAssociation(
                            track_id=tid,
                            bed_number=st.locked_bed,
                            ward_id=st.locked_ward_id,
                            ward_name=st.locked_ward_name,
                            patient_id=st.locked_patient_id,
                            patient_name=st.locked_patient_name,
                            assigned_nurse_id=st.locked_nurse_id,
                            assigned_nurse_name=st.locked_nurse_name,
                            bed_association_confidence=round(float(decayed_conf), 3),
                            association_uncertain=st.uncertain,
                            association_reason=f"Retained {st.locked_bed} association while away from bed",
                            in_bed_zone=False,
                            in_bed_surface=False,
                            away_from_bed=True,
                        )
                    )
                else:
                    associations.append(
                        PatientBedAssociation(
                            track_id=tid,
                            bed_number="Unknown Bed",
                            bed_association_confidence=0.0,
                            association_uncertain=True,
                            association_reason=reason,
                            in_bed_zone=False,
                            in_bed_surface=False,
                            away_from_bed=False,
                        )
                    )

        return associations

    def _match_zone(
        self,
        person_norm_bbox: tuple[float, float, float, float],
        zones: list[BedZoneConfig],
    ) -> tuple[Optional[BedZoneConfig], float, bool, str, bool]:
        if not zones:
            return None, 0.0, True, "No configured bed monitoring zones", False

        px = (person_norm_bbox[0] + person_norm_bbox[2]) * 0.5
        py_mid = (person_norm_bbox[1] + person_norm_bbox[3]) * 0.5
        py_feet = person_norm_bbox[3]

        scored: list[tuple[float, BedZoneConfig, bool]] = []
        for zone in zones:
            l, t, r, b = zone.region
            inter_iou = self._compute_iou(person_norm_bbox, zone.region)
            center_inside = (l <= px <= r) and (t <= py_mid <= b or t <= py_feet <= b)

            # Normalized distance to zone center
            zcx = (l + r) * 0.5
            zcy = (t + b) * 0.5
            dist = float(np.hypot(px - zcx, py_mid - zcy))

            if center_inside or inter_iou > 0.05:
                score = (0.65 if center_inside else 0.35) + min(0.35, inter_iou * 0.8) - min(0.25, dist * 0.25)
                in_surface = False
                if zone.bed_surface_region is not None:
                    sl, st_y, sr, sb = zone.bed_surface_region
                    in_surface = (sl <= px <= sr) and (st_y <= py_mid <= sb)
                scored.append((max(0.0, min(0.99, score)), zone, in_surface))

        if not scored:
            return None, 0.0, True, "Patient outside all bed zones", False

        scored.sort(key=lambda item: item[0], reverse=True)
        best_score, best_zone, in_surface = scored[0]

        if len(scored) > 1:
            second_score, second_zone, _ = scored[1]
            if abs(best_score - second_score) <= self.config.ambiguous_zone_margin_norm:
                return (
                    best_zone,
                    round(min(best_score, 0.52), 3),
                    True,
                    f"Uncertain overlap between {best_zone.bed_number} and {second_zone.bed_number}",
                    in_surface,
                )

        uncertain = best_score < 0.60
        reason = f"Matched {best_zone.bed_number} zone" if not uncertain else f"Low zone overlap for {best_zone.bed_number}"
        return best_zone, round(best_score, 3), uncertain, reason, in_surface

    def _allocate_id(self) -> int:
        while self._next_track_id in self._states:
            self._next_track_id += 1
        tid = self._next_track_id
        self._next_track_id += 1
        return tid

    @staticmethod
    def _compute_iou(
        box_a: tuple[float, float, float, float],
        box_b: tuple[float, float, float, float],
    ) -> float:
        x1 = max(box_a[0], box_b[0])
        y1 = max(box_a[1], box_b[1])
        x2 = min(box_a[2], box_b[2])
        y2 = min(box_a[3], box_b[3])
        inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
        if inter <= 0.0:
            return 0.0
        area_a = max(0.0, box_a[2] - box_a[0]) * max(0.0, box_a[3] - box_a[1])
        area_b = max(0.0, box_b[2] - box_b[0]) * max(0.0, box_b[3] - box_b[1])
        union = area_a + area_b - inter
        return inter / union if union > 1e-6 else 0.0
