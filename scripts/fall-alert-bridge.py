"""Run the existing local pose detector on a recorded clip, or publish a synthetic test."""

import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
import uuid


# Fictional sources. The camera key stays in the producer and is never displayed.
WARDS = {'demo-a': 'Ward A', 'demo-b': 'Ward B', 'demo-icu': 'ICU'}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def utc_now():
    return datetime.now(timezone.utc)


def stamp(value):
    return {'timestampValue': value.isoformat(timespec='milliseconds').replace('+00:00', 'Z')}


class LocalFirestore:
    def __init__(self, source):
        isolated = os.environ.get('NEXCARE_TEST') == 'patient'
        project = 'demo-nexcare3-test' if isolated else 'demo-nexcare3'
        firestore, hub = (18080, 14400) if isolated else (8080, 4400)
        hub_url = f'http://127.0.0.1:{hub}'
        self.opener = build_opener(ProxyHandler({}), NoRedirect())
        locator = Path(tempfile.gettempdir()) / f'hub-{project}.json'
        if not locator.is_file() or hub_url not in json.loads(locator.read_text())['origins']:
            raise ValueError(f'Start the local {project} Firebase emulators first.')
        service = self.request(hub_url + '/emulators').get('firestore', {})
        if service.get('host') != '127.0.0.1' or service.get('port') != firestore:
            raise ValueError('The Firebase hub does not report the expected loopback Firestore emulator.')
        self.url = f'http://127.0.0.1:{firestore}/v1/projects/{project}/databases/(default)/documents'
        self.ward = self.url + '/wardMonitoring/' + quote(WARDS[source], safe='')
        self.last_lease = None

    def request(self, url, method='GET', fields=None, admin=False):
        headers = {'Content-Type': 'application/json'}
        if admin:
            # Firestore emulator's privileged local writer. Never used by a browser or cloud endpoint.
            headers['Authorization'] = 'Bearer owner'
        body = json.dumps({'fields': fields}).encode() if fields is not None else None
        with self.opener.open(Request(url, body, headers, method=method), timeout=4) as response:
            return json.load(response)

    def publish(self, event, source, detected_at):
        fields = {
            'kind': {'stringValue': 'possible-fall'},
            'source': {'stringValue': source},
            'detectedAt': stamp(detected_at),
            'acknowledgedAt': {'nullValue': None},
            'acknowledgedBy': {'nullValue': None},
        }
        try:
            self.request(self.ward + '/alerts?documentId=' + event, 'POST', fields, admin=True)
        except HTTPError as error:
            if error.code == 409:
                print(f'Already recorded: {event}', flush=True)
                return
            raise
        print(f'Published {source} possible fall: {event}', flush=True)

    def heartbeat(self):
        fields = {'mode': {'stringValue': 'recorded'}, 'expiresAt': stamp(utc_now() + timedelta(seconds=15))}
        self.last_lease = self.request(self.ward, 'PATCH', fields, admin=True)['updateTime']

    def stop(self):
        if self.last_lease is None:
            return
        parameters = urlencode({'currentDocument.updateTime': self.last_lease})
        try:
            self.request(self.ward + '?' + parameters, 'PATCH', {
                'mode': {'stringValue': 'disconnected'}, 'expiresAt': stamp(utc_now()),
            }, admin=True)
        except (HTTPError, TimeoutError, URLError):
            # The lease still expires if the process loses its connection or another replay took over.
            pass


def replay(bridge, detector_dir, clip):
    weights = detector_dir / 'yolo11n-pose.pt'
    if not clip.is_file() or clip.suffix.lower() not in {'.mp4', '.avi', '.mov', '.mkv'}:
        raise ValueError('Select a local recorded video file. Cameras and network streams are disabled.')
    if not weights.is_file() or not (detector_dir / 'fall_pose_model.pt').is_file():
        raise ValueError('Point --detector-dir to the existing detector with both model files.')

    sys.path.insert(0, str(detector_dir))
    os.environ['YOLO_AUTOINSTALL'] = 'false'
    os.environ.setdefault('YOLO_CONFIG_DIR', str(Path(tempfile.gettempdir()) / 'nexcare-yolo'))
    from camera import VideoFileSource
    from config import MonitorConfig
    from fall_detector import FallDetector
    from patient_tracker import PatientBedTracker
    from pose_detector import PoseDetector
    from posture_classifier import PostureClassifier
    import torch

    torch.set_num_threads(2)
    config = MonitorConfig()
    pose = PoseDetector(model_path=str(weights), conf_threshold=config.person_conf_threshold,
                        keypoint_conf_threshold=config.keypoint_conf_threshold, device='cpu',
                        min_valid_keypoints=config.min_valid_keypoints, min_core_keypoints=config.min_core_keypoints,
                        min_mean_keypoint_conf=config.min_mean_keypoint_conf, min_box_size_px=config.min_person_box_size_px,
                        imgsz=config.inference_imgsz)
    posture = PostureClassifier(config=config)
    tracker = PatientBedTracker(config=config)
    detector = FallDetector(config=config)
    with clip.open('rb') as stream:
        fingerprint = hashlib.file_digest(stream, 'sha256').hexdigest()[:32]

    last_heartbeat = float('-inf')
    active = {}
    frames = episodes = 0
    try:
        with VideoFileSource(clip) as video:
            while True:
                ok, frame = video.read()
                if not ok:
                    break
                frames += 1
                elapsed = video.current_timestamp()
                detections = pose.detect(frame, use_tracking=True)
                postures = [posture.classify(person, frame_shape=frame.shape) for person in detections]
                statuses = detector.update(detections, postures, timestamp=elapsed,
                                           track_ids=tracker.assign_track_ids(detections, elapsed), frame_shape=frame.shape)
                if time.monotonic() - last_heartbeat >= 3:
                    bridge.heartbeat()
                    last_heartbeat = time.monotonic()
                active = {track: last_seen for track, last_seen in active.items() if elapsed - last_seen < 3}
                for status in statuses:
                    track = status.track_id
                    if status.fall_detected:
                        if track not in active:
                            episodes += 1
                            bridge.publish(f'clip-{fingerprint}-{episodes}', 'recorded', utc_now())
                        active[track] = elapsed
    finally:
        bridge.stop()
    if not frames:
        raise ValueError('No frames could be read from the clip.')
    print(f'Processed {frames} frames and detected {episodes} possible-fall episodes.', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', choices=WARDS, required=True)
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument('--video', type=Path)
    inputs.add_argument('--synthetic', type=uuid.UUID, metavar='EVENT_UUID')
    parser.add_argument('--detector-dir', type=Path, help='Directory of the separately supplied detector and weights')
    args = parser.parse_args()
    if args.video and not args.detector_dir:
        parser.error('--video requires --detector-dir')
    try:
        bridge = LocalFirestore(args.source)
        if args.synthetic:
            bridge.publish('synthetic-' + args.synthetic.hex, 'synthetic', utc_now())
        else:
            replay(bridge, args.detector_dir.resolve(), args.video.resolve())
    except (OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f'Fall alert bridge stopped: {error}\n')


if __name__ == '__main__':
    main()
