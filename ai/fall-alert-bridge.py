"""Run the local pose detector on a recording or an explicitly selected webcam."""

import argparse
import base64
import ctypes
import ctypes.wintypes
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
DEFAULT_DETECTOR_DIR = Path(__file__).resolve().parent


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
        firestore, hub = (18080, 14400) if isolated else (8080, 14410)
        hub_url = f'http://127.0.0.1:{hub}'
        self.ward_label = WARDS[source]
        self.opener = build_opener(ProxyHandler({}), NoRedirect())
        locator = Path(tempfile.gettempdir()) / f'hub-{project}.json'
        if not locator.is_file() or hub_url not in json.loads(locator.read_text())['origins']:
            raise ValueError(f'Start the local {project} Firebase emulators first.')
        service = self.request(hub_url + '/emulators').get('firestore', {})
        if service.get('host') != '127.0.0.1' or service.get('port') != firestore:
            raise ValueError('The Firebase hub does not report the expected loopback Firestore emulator.')
        self.url = f'http://127.0.0.1:{firestore}/v1/projects/{project}/databases/(default)/documents'
        self.ward = self.url + '/wardMonitoring/' + quote(self.ward_label, safe='')
        self.ward_document = f'projects/{project}/databases/(default)/documents/wardMonitoring/{self.ward_label}'
        self.last_lease = None

    def request(self, url, method='GET', payload=None, admin=False):
        headers = {'Content-Type': 'application/json'}
        if admin:
            # Firestore emulator's privileged local writer. Never used by a browser or cloud endpoint.
            headers['Authorization'] = 'Bearer owner'
        body = json.dumps(payload).encode() if payload is not None else None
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
        for attempt in range(3):
            try:
                self.request(self.ward + '/alerts?documentId=' + event, 'POST', {'fields': fields}, admin=True)
                break
            except HTTPError as error:
                if error.code == 409:
                    print(f'Already recorded: {event}', flush=True)
                    return 'already-recorded'
                if error.code < 500 or attempt == 2:
                    raise
            except (URLError, TimeoutError):
                if attempt == 2:
                    raise
            time.sleep(0.3 * (attempt + 1))
        print(f'Published {source} possible fall: {event}', flush=True)
        return 'published'

    def heartbeat(self, mode):
        now = utc_now()
        if self.last_lease:
            condition = {'updateTime': self.last_lease}
        else:
            try:
                existing = self.request(self.ward, admin=True)
            except HTTPError as error:
                if error.code != 404:
                    raise
                condition = {'exists': False}
            else:
                expires = existing.get('fields', {}).get('expiresAt', {}).get('timestampValue')
                if expires and datetime.fromisoformat(expires.replace('Z', '+00:00')) > now:
                    raise RuntimeError('Another detector already holds the ward lease.')
                condition = {'updateTime': existing['updateTime']}
        fields = {'mode': {'stringValue': mode}, 'expiresAt': stamp(now + timedelta(seconds=15))}
        self.last_lease = self.write_lease(fields, condition)

    def write_lease(self, fields, condition):
        write = {'update': {'name': self.ward_document, 'fields': fields}, 'currentDocument': condition}
        return self.request(self.url + ':commit', 'POST', {'writes': [write]}, admin=True)['writeResults'][0]['updateTime']

    def stop(self):
        if self.last_lease is None:
            return
        try:
            self.write_lease({
                'mode': {'stringValue': 'disconnected'}, 'expiresAt': stamp(utc_now() - timedelta(seconds=10)),
            }, {'updateTime': self.last_lease})
        except (HTTPError, TimeoutError, URLError):
            # The lease still expires if the process loses its connection or another replay took over.
            pass


DEFAULT_DETECTOR_CREDENTIALS_PATH = DEFAULT_DETECTOR_DIR.parent / '.env.cloud-detector-credentials.local'


def load_cloud_web_key():
    key = os.environ.get('NEXCARE_DETECTOR_WEB_KEY') or os.environ.get('NEXCARE_CLOUD_API_KEY', '')
    if key:
        return key.strip()
    env_file = DEFAULT_DETECTOR_DIR.parent / '.env.cloud.local'
    if not env_file.is_file():
        return ''
    values = {}
    for raw in env_file.read_text(encoding='utf-8').splitlines():
        line = raw.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        name, val = line.split('=', 1)
        values[name.strip()] = val.strip().strip('"').strip("'")
    if values.get('NEXCARE_CLOUD_PROJECT_ID') != CloudFirestore.PROJECT:
        return ''
    return values.get('NEXCARE_CLOUD_API_KEY', '')


class _DataBlob(ctypes.Structure):
    _fields_ = [
        ('cbData', ctypes.wintypes.DWORD),
        ('pbData', ctypes.POINTER(ctypes.c_byte)),
    ]


def unprotect_dpapi_windows(encoded_text):
    if not sys.platform.startswith('win'):
        raise ValueError('Cloud detector DPAPI credentials require Windows.')
    try:
        raw = base64.b64decode(encoded_text.strip(), validate=True)
    except (ValueError, TypeError):
        raise ValueError('Encrypted cloud detector credential file is invalid.') from None
    if not raw:
        raise ValueError('Encrypted cloud detector credential file is empty.')

    buf = (ctypes.c_byte * len(raw)).from_buffer_copy(raw)
    in_blob = _DataBlob(len(raw), buf)
    out_blob = _DataBlob()
    # CRYPTPROTECT_UI_FORBIDDEN = 0x1: non-interactive decryption under current Windows user.
    ok = ctypes.windll.crypt32.CryptUnprotectData(
        ctypes.byref(in_blob), None, None, None, None, 0x1, ctypes.byref(out_blob)
    )
    if not ok:
        raise ValueError('Could not decrypt the cloud detector credential under the current Windows account.')
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData).decode('utf-8')
    except UnicodeDecodeError:
        raise ValueError('Decrypted cloud detector credential is corrupted.') from None
    finally:
        if out_blob.pbData:
            ctypes.memset(out_blob.pbData, 0, out_blob.cbData)
            ctypes.windll.kernel32.LocalFree(out_blob.pbData)


def load_cloud_credentials(ward_label, credentials_path=DEFAULT_DETECTOR_CREDENTIALS_PATH):
    path = Path(credentials_path)
    if not path.is_file():
        raise ValueError(f'Encrypted cloud detector credential file not found: {path}')
    try:
        encoded = path.read_text(encoding='utf-8')
    except OSError:
        raise ValueError(f'Could not read encrypted cloud detector credential file: {path}') from None

    plaintext = unprotect_dpapi_windows(encoded)
    try:
        payload = json.loads(plaintext)
    except json.JSONDecodeError:
        raise ValueError('Encrypted cloud detector credential file is invalid.') from None
    finally:
        del plaintext

    if not isinstance(payload, dict) or payload.get('projectId') != CloudFirestore.PROJECT:
        raise ValueError('Encrypted cloud detector credential does not match project nexcare-33d19.')
    accounts = payload.get('accounts')
    if not isinstance(accounts, list):
        raise ValueError('Encrypted cloud detector credential file has an invalid account list.')

    entry = next((item for item in accounts if isinstance(item, dict) and item.get('ward') == ward_label), None)
    if entry is None:
        raise ValueError(f'No encrypted cloud detector credential found for {ward_label}.')

    email = entry.get('email')
    password = entry.get('password')
    if not isinstance(email, str) or '@' not in email or not isinstance(password, str) or not password:
        raise ValueError(f'Cloud detector credential for {ward_label} is incomplete or invalid.')

    email = email.strip()
    env_email = os.environ.get('NEXCARE_DETECTOR_EMAIL', '').strip()
    if env_email and env_email.lower() != email.lower():
        raise ValueError(f'NEXCARE_DETECTOR_EMAIL does not match the encrypted credential for {ward_label}.')
    return email, password


class CloudFirestore(LocalFirestore):
    """Firebase Auth client whose writes are checked by the cloud Firestore rules."""

    PROJECT = 'nexcare-33d19'

    def __init__(self, source):
        if (os.environ.get('FIRESTORE_EMULATOR_HOST') or os.environ.get('FIREBASE_AUTH_EMULATOR_HOST')
                or os.environ.get('NEXCARE_TEST')):
            raise ValueError('Unset Firebase emulator variables before using cloud mode.')
        self.ward_label = WARDS[source]
        self.opener = build_opener(ProxyHandler({}), NoRedirect())
        self.url = f'https://firestore.googleapis.com/v1/projects/{self.PROJECT}/databases/(default)/documents'
        self.ward = self.url + '/wardMonitoring/' + quote(self.ward_label, safe='')
        self.ward_document = f'projects/{self.PROJECT}/databases/(default)/documents/wardMonitoring/{self.ward_label}'
        self.last_lease = None
        self.lease_expires_at = None
        self.lease_id = uuid.uuid4().hex
        self.api_key = load_cloud_web_key()
        if not self.api_key:
            raise ValueError('Missing cloud Web API key. Configure .env.cloud.local for nexcare-33d19.')
        email, password = load_cloud_credentials(self.ward_label)
        try:
            account = self.auth_request('identitytoolkit.googleapis.com/v1/accounts:signInWithPassword', {
                'email': email, 'password': password, 'returnSecureToken': True,
            })
        finally:
            del password
        self.token = account['idToken']
        self.refresh = account['refreshToken']
        self.refresh_at = time.monotonic() + int(account['expiresIn']) - 120

    def next_lease_expiry(self):
        now = utc_now()
        expires_at = now + timedelta(seconds=15)
        if self.lease_expires_at is not None and expires_at <= self.lease_expires_at:
            expires_at = min(self.lease_expires_at + timedelta(milliseconds=50), now + timedelta(seconds=19))
        return expires_at

    def auth_request(self, endpoint, payload, *, form=False):
        url = 'https://' + endpoint + '?key=' + quote(self.api_key, safe='')
        body = (urlencode(payload) if form else json.dumps(payload)).encode()
        content_type = 'application/x-www-form-urlencoded' if form else 'application/json'
        try:
            with self.opener.open(Request(url, body, {'Content-Type': content_type}, method='POST'), timeout=8) as response:
                return json.load(response)
        except (HTTPError, URLError, TimeoutError):
            raise RuntimeError('Cloud detector authentication request failed.') from None

    def request(self, url, method='GET', payload=None, admin=False):
        if url not in (self.ward, self.url + ':commit') and not url.startswith(self.ward + '/alerts?documentId='):
            raise ValueError('Unexpected cloud detector endpoint.')
        if time.monotonic() >= self.refresh_at:
            account = self.auth_request('securetoken.googleapis.com/v1/token', {
                'grant_type': 'refresh_token', 'refresh_token': self.refresh,
            }, form=True)
            self.token, self.refresh = account['id_token'], account['refresh_token']
            self.refresh_at = time.monotonic() + int(account['expires_in']) - 120
        publishing = url.startswith(self.ward + '/alerts?documentId=')
        renewed_expiry = None
        if publishing:
            if not self.last_lease:
                raise RuntimeError('Acquire the ward lease before publishing an alert.')
            event = url.split('documentId=', 1)[1]
            renewed_expiry = self.next_lease_expiry()
            heartbeat = {'mode': payload['fields']['source'], 'expiresAt': stamp(renewed_expiry),
                         'leaseId': {'stringValue': self.lease_id}}
            payload = {'writes': [
                {'update': {'name': self.ward_document, 'fields': heartbeat}, 'currentDocument': {'updateTime': self.last_lease}},
                {'update': {'name': self.ward_document + '/alerts/' + event, 'fields': payload['fields']},
                 'currentDocument': {'exists': False}},
            ]}
            url = self.url + ':commit'
        headers = {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + self.token}
        body = json.dumps(payload).encode() if payload is not None else None
        with self.opener.open(Request(url, body, headers, method=method), timeout=5) as response:
            result = json.load(response)
            if publishing:
                self.last_lease = result['writeResults'][0]['updateTime']
                self.lease_expires_at = renewed_expiry
            return result

    def heartbeat(self, mode):
        now = utc_now()
        if self.last_lease:
            condition = {'updateTime': self.last_lease}
        else:
            try:
                existing = self.request(self.ward, admin=True)
            except HTTPError as error:
                if error.code != 404:
                    raise
                condition = {'exists': False}
            else:
                expires = existing.get('fields', {}).get('expiresAt', {}).get('timestampValue')
                if expires and datetime.fromisoformat(expires.replace('Z', '+00:00')) > now:
                    raise RuntimeError('Another detector already holds the ward lease.')
                condition = {'updateTime': existing['updateTime']}
        expires_at = self.next_lease_expiry()
        fields = {'mode': {'stringValue': mode}, 'expiresAt': stamp(expires_at)}
        self.last_lease = self.write_lease(fields, condition)
        self.lease_expires_at = expires_at

    def write_lease(self, fields, condition):
        return super().write_lease({**fields, 'leaseId': {'stringValue': self.lease_id}}, condition)


def render_preview_frame(cv2_mod, frame, statuses, *, ward_label, status_text, alert_text, draw_pose=None, metrics_text=None):
    """Draw non-identifying ward monitoring overlays onto a copy of the live frame."""
    canvas = frame.copy()
    for person in statuses:
        det = getattr(person, 'detection', None)
        if det is None:
            continue
        fall = bool(getattr(person, 'fall_detected', False))
        state_val = getattr(getattr(person, 'fall_state', None), 'value', '')
        if fall or state_val == 'Possible Fall':
            color = (40, 60, 235)
        elif state_val == 'Fall Candidate':
            color = (0, 175, 245)
        else:
            color = (60, 195, 95)
        if draw_pose is not None:
            draw_pose(canvas, det, skeleton_color=color)
        x1, y1, x2, y2 = (int(round(v)) for v in det.bbox)
        cv2_mod.rectangle(canvas, (x1, y1), (x2, y2), color, 2)
        posture_label = getattr(getattr(person, 'effective_posture', None), 'value', '')
        if posture_label:
            metrics = getattr(getattr(person, 'posture_result', None), 'metrics', None)
            visible = getattr(metrics, 'visible_keypoint_count', None)
            label = posture_label + (f' | {visible}/17 keypoints' if visible is not None else '')
            y = min(max(114 if metrics_text else 95, y1 + 18), max(14, frame.shape[0] - 8))
            cv2_mod.putText(canvas, label, (max(5, x1), y), cv2_mod.FONT_HERSHEY_SIMPLEX, 0.53, color, 2, cv2_mod.LINE_AA)

    height, width = canvas.shape[:2]
    banner_h = 104 if metrics_text else 84
    overlay = canvas.copy()
    cv2_mod.rectangle(overlay, (0, 0), (width, min(banner_h, height)), (20, 26, 36), -1)
    cv2_mod.addWeighted(overlay, 0.72, canvas, 0.28, 0, canvas)

    is_alert = status_text == 'Possible fall detected'
    is_degraded = status_text.startswith('Degraded')
    status_color = (90, 110, 255) if is_alert else ((0, 185, 255) if is_degraded else (120, 230, 150))
    cv2_mod.putText(canvas, f'{ward_label}  |  {status_text}', (14, 26),
                    cv2_mod.FONT_HERSHEY_SIMPLEX, 0.65, status_color, 2, cv2_mod.LINE_AA)
    if metrics_text:
        cv2_mod.putText(canvas, metrics_text, (14, 50),
                        cv2_mod.FONT_HERSHEY_SIMPLEX, 0.48, (185, 220, 245), 1, cv2_mod.LINE_AA)
        cv2_mod.putText(canvas, alert_text, (14, 72),
                        cv2_mod.FONT_HERSHEY_SIMPLEX, 0.5, (235, 240, 248), 1, cv2_mod.LINE_AA)
        cv2_mod.putText(canvas, 'Fictional local demo - Human verification required  |  Q/Esc stop  |  M flip',
                        (14, 94), cv2_mod.FONT_HERSHEY_SIMPLEX, 0.44, (185, 195, 210), 1, cv2_mod.LINE_AA)
    else:
        cv2_mod.putText(canvas, alert_text, (14, 52),
                        cv2_mod.FONT_HERSHEY_SIMPLEX, 0.5, (235, 240, 248), 1, cv2_mod.LINE_AA)
        cv2_mod.putText(canvas, 'Fictional local demo - Human verification required  |  Q/Esc stop  |  M flip',
                        (14, 74), cv2_mod.FONT_HERSHEY_SIMPLEX, 0.44, (185, 195, 210), 1, cv2_mod.LINE_AA)
    return canvas


class OpenCVPreview:
    """Local OpenCV preview window on the active live webcam stream."""

    def __init__(self, ward_label, draw_pose=None, on_toggle_flip=None):
        import cv2
        self.cv2 = cv2
        self.ward_label = ward_label
        self.draw_pose = draw_pose
        self.on_toggle_flip = on_toggle_flip
        self.window_name = f'NexCare Live Fall Monitor - {ward_label} (Fictional Local Demo)'
        self._opened = False

    def poll(self):
        if not self._opened:
            return True
        key = self.cv2.waitKey(1) & 0xFF
        if key in (ord('q'), ord('Q'), 27):
            return False
        if key in (ord('m'), ord('M')) and self.on_toggle_flip is not None:
            self.on_toggle_flip()
        if self.cv2.getWindowProperty(self.window_name, self.cv2.WND_PROP_VISIBLE) < 1:
            return False
        return True

    def show(self, frame, statuses, *, status_text, alert_text, metrics_text=None):
        canvas = render_preview_frame(
            self.cv2, frame, statuses,
            ward_label=self.ward_label,
            status_text=status_text,
            alert_text=alert_text,
            draw_pose=self.draw_pose,
            metrics_text=metrics_text,
        )
        if not self._opened:
            self.cv2.namedWindow(self.window_name, self.cv2.WINDOW_NORMAL)
            self._opened = True
        self.cv2.imshow(self.window_name, canvas)
        return self.poll()

    def close(self):
        if self._opened:
            try:
                self.cv2.destroyWindow(self.window_name)
            except self.cv2.error:
                pass
            self._opened = False


def run_detector(bridge, detector_dir, *, clip=None, camera_index=None, show_preview=False, flip_horizontal=None):
    weights = detector_dir / 'yolo11n-pose.pt'
    if clip is not None and (not clip.is_file() or clip.suffix.lower() not in {'.mp4', '.avi', '.mov', '.mkv'}):
        raise ValueError('Select a local recorded video file.')
    if not weights.is_file() or not (detector_dir / 'fall_pose_model.pt').is_file():
        raise ValueError('Point --detector-dir to the existing detector with both model files.')

    t_start = time.perf_counter()
    sys.path.insert(0, str(detector_dir))
    # Bound native thread pools before importing OpenCV/PyTorch so CPU fallback
    # never saturates all laptop cores.
    os.environ.setdefault('OMP_NUM_THREADS', '2')
    os.environ.setdefault('MKL_NUM_THREADS', '2')
    os.environ.setdefault('OPENBLAS_NUM_THREADS', '2')
    os.environ.setdefault('NUMEXPR_NUM_THREADS', '2')
    if camera_index is not None and os.name == 'nt':
        try:
            ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)
        except Exception:
            pass
    os.environ['YOLO_AUTOINSTALL'] = 'false'
    os.environ.setdefault('YOLO_CONFIG_DIR', str(Path(tempfile.gettempdir()) / 'nexcare-yolo'))
    import cv2
    from camera import VideoFileSource, WebcamCamera
    from config import MonitorConfig
    from fall_detector import FallDetector
    from patient_tracker import PatientBedTracker
    from pose_detector import PoseDetector
    from posture_classifier import PostureClassifier
    from live_fast_path import AdaptiveLivePose, AsyncLiveMonitor
    import torch

    torch.set_num_threads(2)
    cv2.setNumThreads(1)
    try:
        torch.set_num_interop_threads(1)
    except RuntimeError:
        pass
    config = MonitorConfig()
    pose = PoseDetector(model_path=str(weights), conf_threshold=config.person_conf_threshold,
                        keypoint_conf_threshold=config.keypoint_conf_threshold, device=config.device,
                        min_valid_keypoints=config.min_valid_keypoints, min_core_keypoints=config.min_core_keypoints,
                        min_mean_keypoint_conf=config.min_mean_keypoint_conf, min_box_size_px=config.min_person_box_size_px,
                        imgsz=config.inference_imgsz, use_bytetrack=(camera_index is None))
    posture = PostureClassifier(config=config)
    tracker = PatientBedTracker(config=config)
    detector = FallDetector(config=config)
    if not detector._ml_model.available:
        raise RuntimeError('The existing fall classifier could not be loaded.')
    pose.warmup()
    startup_ms = (time.perf_counter() - t_start) * 1000.0
    print(f'Detector ready on {pose.device_label} (imgsz={config.inference_imgsz}, startup {startup_ms:.0f} ms).', flush=True)

    recovery = AdaptiveLivePose(pose, posture, config) if camera_index is not None else None

    def statuses(frame, elapsed):
        if recovery is not None:
            detections, postures = recovery.detect(frame, elapsed)
        else:
            detections = pose.detect(frame, use_tracking=True)
            postures = [posture.classify(person, frame_shape=frame.shape) for person in detections]
        return detector.update(detections, postures, timestamp=elapsed,
                               track_ids=tracker.assign_track_ids(detections, elapsed), frame_shape=frame.shape)

    if clip is not None:
        with clip.open('rb') as stream:
            fingerprint = hashlib.file_digest(stream, 'sha256').hexdigest()[:32]
        process_stream(bridge, VideoFileSource(clip), statuses, 'recorded', 'clip-' + fingerprint)
    elif camera_index is not None:
        # Built-in Windows DirectShow webcams commonly deliver horizontally mirrored frames;
        # un-mirror before inference so text is readable and pose overlays stay aligned.
        flip_state = {'enabled': True if flip_horizontal is None else bool(flip_horizontal)}
        monitor_holder = {'monitor': None}

        def toggle_flip():
            flip_state['enabled'] = not flip_state['enabled']
            if monitor_holder['monitor'] is not None:
                monitor_holder['monitor'].bump_transform_epoch()

        def reset_inference_state():
            nonlocal detector
            detector = FallDetector(config=config)
            tracker.reset()
            pose.reset_tracker()
            if recovery is not None:
                recovery.reset()

        preview = OpenCVPreview(
            getattr(bridge, 'ward_label', 'Ward'),
            draw_pose=pose.draw_pose,
            on_toggle_flip=toggle_flip,
        ) if show_preview else None
        monitor = AsyncLiveMonitor(
            bridge,
            WebcamCamera(camera_index=camera_index, width=960, height=540, fps=30),
            statuses,
            'live-' + uuid.uuid4().hex,
            preview=preview,
            transform_frame=(lambda frame: cv2.flip(frame, 1) if flip_state['enabled'] else frame),
            on_reset=reset_inference_state,
            device_label=pose.device_label,
        )
        monitor_holder['monitor'] = monitor
        monitor.run()
    else:
        raise ValueError('Choose a local recording or an explicit camera index.')


def process_stream(bridge, source, infer, mode, event_prefix, preview=None, transform_frame=None):
    last_heartbeat = float('-inf')
    previous_processed = None
    displayed_fps = 0.0
    last_alert = float('-inf')
    active = {}
    frames = episodes = alerts = 0
    ward_label = getattr(bridge, 'ward_label', 'Ward')
    alert_text = 'Alert status: None published'
    try:
        with source:
            while True:
                ok, frame = source.read()
                if not ok:
                    if mode == 'recorded':
                        break
                    time.sleep(0.05)
                    continue
                frames += 1
                if transform_frame is not None:
                    frame = transform_frame(frame)
                elapsed = source.current_timestamp() if mode == 'recorded' else (getattr(source, 'capture_timestamp', None) or time.monotonic())
                statuses = infer(frame, elapsed)
                if mode == 'live' and hasattr(source, 'capture_timestamp'):
                    done = time.monotonic()
                    if previous_processed is not None:
                        instantaneous = 1.0 / max(0.001, done - previous_processed)
                        displayed_fps = instantaneous if not displayed_fps else 0.7 * displayed_fps + 0.3 * instantaneous
                    previous_processed = done
                if time.monotonic() - last_heartbeat >= 3:
                    bridge.heartbeat(mode)
                    last_heartbeat = time.monotonic()
                active = {track: last_seen for track, last_seen in active.items() if elapsed - last_seen < 3}
                any_fall = any(getattr(status, 'fall_detected', False) for status in statuses)
                for status in statuses:
                    track = status.track_id
                    if status.fall_detected:
                        if track not in active:
                            episodes += 1
                            if mode == 'recorded' or elapsed - last_alert >= 12:
                                event_id = f'{event_prefix}-{episodes}'
                                try:
                                    result = bridge.publish(event_id, mode, utc_now())
                                except Exception:
                                    alert_text = f'Alert publish failed ({ward_label})'
                                    raise
                                last_alert = elapsed
                                if result == 'already-recorded':
                                    alert_text = f'Alert already recorded in {ward_label} ({event_id})'
                                else:
                                    alerts += 1
                                    if result == 'published':
                                        alert_text = f'Confirmed alert published to {ward_label} ({event_id})'
                                    else:
                                        alert_text = f'Alert submitted to {ward_label} ({event_id})'
                            else:
                                alert_text = f'Cooldown active after confirmed {ward_label} alert'
                        active[track] = elapsed
                if preview is not None:
                    if any_fall:
                        status_text = 'Possible fall detected'
                    elif not statuses:
                        status_text = 'No reliable pose - keep full body visible'
                    elif all(getattr(getattr(st, 'effective_posture', None), 'value', '') == 'Unknown' for st in statuses):
                        status_text = 'Uncertain posture - improve camera view'
                    else:
                        status_text = 'Monitoring'
                    if mode == 'live' and hasattr(source, 'capture_timestamp') and displayed_fps and not any_fall:
                        status_text += f' | {displayed_fps:.1f} AI fps'
                    if not preview.show(frame, statuses, status_text=status_text, alert_text=alert_text):
                        print('Preview closed. Stopping detector.', flush=True)
                        break
    finally:
        if preview is not None:
            preview.close()
        bridge.stop()
    if not frames:
        raise ValueError('No frames could be read from the source.')
    print(f'Processed {frames} frames, detected {episodes} possible-fall episodes and submitted {alerts} alerts.', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', choices=WARDS, required=True)
    parser.add_argument('--cloud', action='store_true', help='Opt in to the scoped Firebase cloud writer')
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument('--video', type=Path)
    inputs.add_argument('--camera-index', type=int, help='Explicitly open this local camera for the staged demo')
    inputs.add_argument('--synthetic', type=uuid.UUID, metavar='EVENT_UUID')
    parser.add_argument('--detector-dir', type=Path, default=DEFAULT_DETECTOR_DIR,
                        help='Path to the local AI Patient Recognition detector folder')
    parser.add_argument('--preview', action='store_true',
                        help='Show an explicit opt-in local OpenCV preview window (live webcam mode only)')
    parser.add_argument('--flip-horizontal', action=argparse.BooleanOptionalAction, default=None,
                        help='Flip live webcam frames horizontally to correct mirrored camera feeds (default: enabled for live webcam)')
    args = parser.parse_args()
    if args.camera_index is not None and args.camera_index < 0:
        parser.error('--camera-index must be zero or greater')
    if args.preview and args.camera_index is None:
        parser.error('--preview is supported only with --camera-index')
    if args.cloud and args.synthetic:
        parser.error('Cloud mode accepts recorded or explicitly selected webcam detections only')
    try:
        bridge = (CloudFirestore if args.cloud else LocalFirestore)(args.source)
        if args.synthetic:
            bridge.publish('synthetic-' + args.synthetic.hex, 'synthetic', utc_now())
        else:
            run_detector(bridge, args.detector_dir.resolve(), clip=args.video.resolve() if args.video else None,
                         camera_index=args.camera_index, show_preview=args.preview,
                         flip_horizontal=args.flip_horizontal)
    except KeyboardInterrupt:
        print('Detector stopped.', flush=True)
    except (OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f'Fall alert bridge stopped: {error}\n')


if __name__ == '__main__':
    main()
