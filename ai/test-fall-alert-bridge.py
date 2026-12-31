"""Exercise live streaming, preview overlays, and shutdown without opening a camera or Firebase."""

from pathlib import Path
import runpy
import subprocess
import sys
from types import SimpleNamespace

import cv2
import numpy as np


bridge_path = Path(__file__).with_name('fall-alert-bridge.py')
mod = runpy.run_path(str(bridge_path))
process = mod['process_stream']
render_preview_frame = mod['render_preview_frame']
clock = SimpleNamespace(now=0)
process.__globals__['time'] = SimpleNamespace(monotonic=lambda: clock.now, sleep=lambda _: None)


class Source:
    closed = False

    def __enter__(self):
        self.frames = iter([(0, (1,)), (1, (1,)), (4, (2,)), (7, ()), (13, (3,))])
        return self

    def read(self):
        try:
            clock.now, tracks = next(self.frames)
        except StopIteration:
            raise KeyboardInterrupt from None
        return True, tracks

    def __exit__(self, *args):
        self.closed = True


heartbeats = []
events = []
bridge = SimpleNamespace(ward_label='Ward A', heartbeat=heartbeats.append,
                         publish=lambda *args: events.append(args) or 'published',
                         stop=lambda: heartbeats.append('stopped'))
source = Source()
try:
    process(bridge, source, lambda tracks, _: [SimpleNamespace(track_id=t, fall_detected=True) for t in tracks],
            'live', 'fixture')
except KeyboardInterrupt:
    pass
assert source.closed
assert heartbeats == ['live', 'live', 'live', 'live', 'stopped']
assert [(event, mode) for event, mode, _ in events] == [('fixture-1', 'live'), ('fixture-3', 'live')]

# Exercise preview overlay rendering, actual alert confirmation display, and clean stop when preview closes.
raw_frame = np.zeros((240, 420, 3), dtype=np.uint8)
mock_det = SimpleNamespace(bbox=(40.0, 30.0, 120.0, 180.0))
mock_status = SimpleNamespace(
    track_id=1,
    detection=mock_det,
    fall_state=SimpleNamespace(value='Possible Fall'),
    fall_detected=True,
)
pose_calls = []
annotated = render_preview_frame(
    cv2, raw_frame, [mock_status],
    ward_label='Ward A',
    status_text='Possible fall detected',
    alert_text='Confirmed alert published to Ward A (live-test-1)',
    draw_pose=lambda canvas, det, skeleton_color: pose_calls.append((canvas.shape, det.bbox, skeleton_color)),
)
assert annotated.shape == raw_frame.shape
assert np.array_equal(raw_frame, np.zeros_like(raw_frame))
assert not np.array_equal(annotated, raw_frame)
assert len(pose_calls) == 1


class PreviewSource:
    closed = False

    def __enter__(self):
        self.frames = iter([(0, raw_frame.copy()), (1, raw_frame.copy()), (2, raw_frame.copy())])
        return self

    def read(self):
        try:
            clock.now, frame = next(self.frames)
        except StopIteration:
            return False, None
        return True, frame

    def __exit__(self, *args):
        self.closed = True


class MockPreview:
    def __init__(self):
        self.calls = []
        self.closed = False

    def show(self, frame, statuses, *, status_text, alert_text):
        self.calls.append((status_text, alert_text, len(statuses)))
        return len(self.calls) < 2  # Simulate pressing Q / Esc / closing window on 2nd frame

    def close(self):
        self.closed = True


preview_beats = []
preview_events = []
preview_bridge = SimpleNamespace(
    ward_label='Ward A',
    heartbeat=preview_beats.append,
    publish=lambda *args: preview_events.append(args) or 'published',
    stop=lambda: preview_beats.append('stopped'),
)
preview_src = PreviewSource()
mock_preview = MockPreview()
process(
    preview_bridge,
    preview_src,
    lambda frame, _: [mock_status] if len(mock_preview.calls) == 0 else [],
    'live',
    'preview-test',
    preview=mock_preview,
)
assert preview_src.closed
assert mock_preview.closed
assert preview_beats == ['live', 'stopped']
assert mock_preview.calls == [
    ('Possible fall detected', 'Confirmed alert published to Ward A (preview-test-1)', 1),
    ('No reliable pose - keep full body visible', 'Confirmed alert published to Ward A (preview-test-1)', 0),
]

# Verify --preview is rejected without --camera-index (recorded mode stays unchanged).
bad = subprocess.run(
    [sys.executable, '-B', str(bridge_path), '--source', 'demo-a', '--video', 'dummy.mp4', '--preview'],
    capture_output=True, text=True,
)
assert bad.returncode != 0
assert '--preview is supported only with --camera-index' in bad.stderr

# Exercise horizontal un-mirroring before inference so readable text and pose bounding box stay aligned.
normal_ref = np.zeros((200, 320, 3), dtype=np.uint8)
cv2.putText(normal_ref, 'NEX', (20, 140), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (255, 255, 255), 2)
mirrored_input = cv2.flip(normal_ref, 1)  # Bright pixels now on the right side (x > 160), backwards


class MirroredSource:
    closed = False

    def __enter__(self):
        self.sent = False
        return self

    def read(self):
        if self.sent:
            return False, None
        self.sent = True
        clock.now = 1
        return True, mirrored_input.copy()

    def __exit__(self, *args):
        self.closed = True


aligned_frames = []


class OrientationPreview:
    closed = False

    def show(self, frame, statuses, *, status_text, alert_text):
        rendered = render_preview_frame(cv2, frame, statuses, ward_label='Ward A',
                                        status_text=status_text, alert_text=alert_text)
        aligned_frames.append((frame.copy(), rendered, statuses[0].detection.bbox))
        return False

    def close(self):
        self.closed = True


def locate_bright_bbox(frame, _elapsed):
    ys, xs = np.where(frame[:, :, 0] > 200)
    bbox = (float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max()))
    return [SimpleNamespace(track_id=1, detection=SimpleNamespace(bbox=bbox),
                            fall_state=SimpleNamespace(value='Monitoring'), fall_detected=False)]


ori_beats = []
ori_src = MirroredSource()
ori_preview = OrientationPreview()
process(
    SimpleNamespace(ward_label='Ward A', heartbeat=ori_beats.append, publish=lambda *_: 'published',
                    stop=lambda: ori_beats.append('stopped')),
    ori_src,
    locate_bright_bbox,
    'live',
    'orientation-test',
    preview=ori_preview,
    transform_frame=lambda f: cv2.flip(f, 1),
)
assert ori_src.closed and ori_preview.closed
assert len(aligned_frames) == 1
shown_raw, shown_rendered, shown_bbox = aligned_frames[0]
assert np.array_equal(shown_raw, normal_ref)
assert shown_bbox[2] < 160  # Un-mirrored text and aligned box are both back on the left side
assert shown_rendered[int(shown_bbox[1]):int(shown_bbox[3]) + 1, int(shown_bbox[0]):int(shown_bbox[2]) + 1, 1].max() > 150

# Exercise CloudFirestore safety guards, same-millisecond lease renewal, 409 deduplication, and clean stop.
from datetime import datetime, timedelta, timezone
from io import BytesIO
import json
import os
from urllib.error import HTTPError

CloudFirestore = mod['CloudFirestore']
fixed_now = datetime(2026, 12, 27, 18, 30, 0, tzinfo=timezone.utc)
mod['utc_now'].__globals__['utc_now'] = lambda: fixed_now

os.environ['FIRESTORE_EMULATOR_HOST'] = '127.0.0.1:8080'
try:
    CloudFirestore('demo-a')
    raise AssertionError('Expected CloudFirestore to reject FIRESTORE_EMULATOR_HOST')
except ValueError as err:
    assert 'emulator' in str(err).lower()
finally:
    os.environ.pop('FIRESTORE_EMULATOR_HOST', None)

cloud = CloudFirestore.__new__(CloudFirestore)
cloud.ward_label = 'Ward A'
cloud.url = 'https://firestore.googleapis.com/v1/projects/nexcare-33d19/databases/(default)/documents'
cloud.ward = cloud.url + '/wardMonitoring/Ward%20A'
cloud.ward_document = 'projects/nexcare-33d19/databases/(default)/documents/wardMonitoring/Ward A'
cloud.last_lease = None
cloud.lease_expires_at = None
cloud.lease_id = 'a' * 32
cloud.api_key = 'public-web-key'
cloud.token = 'id-token'
cloud.refresh = 'refresh-token'
cloud.refresh_at = float('inf')

cloud_calls = []
duplicate_next = {'flag': False}


class FakeResp:
    def __init__(self, data):
        self.data = data

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self):
        return json.dumps(self.data).encode()


class FakeOpener:
    def open(self, req, timeout=5):
        cloud_calls.append((req.get_method(), req.full_url, json.loads(req.data.decode()) if req.data else None))
        if req.get_method() == 'GET':
            raise HTTPError(req.full_url, 404, 'Not Found', {}, BytesIO(b'{}'))
        if duplicate_next['flag']:
            raise HTTPError(req.full_url, 409, 'Conflict', {}, BytesIO(b'{"error":{"code":409,"status":"ALREADY_EXISTS"}}'))
        return FakeResp({'writeResults': [{'updateTime': f'2026-12-27T18:30:0{len(cloud_calls)}.000Z'}]})


cloud.opener = FakeOpener()
cloud.heartbeat('recorded')
assert len(cloud_calls) == 2  # GET ward (404) + commit lease create
lease_create_fields = cloud_calls[1][2]['writes'][0]['update']['fields']
assert lease_create_fields['mode'] == {'stringValue': 'recorded'}
assert lease_create_fields['leaseId'] == {'stringValue': 'a' * 32}

# Publish in the exact same fixed_now millisecond: renewed expiresAt must be strictly greater than lease_create_fields.
res1 = cloud.publish('clip-' + 'b' * 32 + '-1', 'recorded', fixed_now)
assert res1 == 'published'
commit_writes = cloud_calls[2][2]['writes']
assert len(commit_writes) == 2
assert commit_writes[0]['currentDocument'] == {'updateTime': '2026-12-27T18:30:02.000Z'}
assert commit_writes[1]['currentDocument'] == {'exists': False}
assert set(commit_writes[1]['update']['fields'].keys()) == {
    'kind', 'source', 'detectedAt', 'acknowledgedAt', 'acknowledgedBy',
}
assert commit_writes[0]['update']['fields']['expiresAt']['timestampValue'] > lease_create_fields['expiresAt']['timestampValue']

# Duplicate event ID returns already-recorded on 409 without mutating last_lease.
duplicate_next['flag'] = True
prev_lease = cloud.last_lease
res_dup = cloud.publish('clip-' + 'b' * 32 + '-1', 'recorded', fixed_now)
assert res_dup == 'already-recorded'
assert cloud.last_lease == prev_lease
duplicate_next['flag'] = False

cloud.stop()
stop_fields = cloud_calls[-1][2]['writes'][0]['update']['fields']
assert stop_fields['mode'] == {'stringValue': 'disconnected'}
assert stop_fields['expiresAt']['timestampValue'] < '2026-12-27T18:30:00.000Z'

# Exercise Windows DPAPI credential loading, validation, and safe failures (without printing secrets).
import tempfile

load_cloud_credentials = mod['load_cloud_credentials']
with tempfile.TemporaryDirectory() as tmpdir:
    missing_path = Path(tmpdir) / 'missing.local'
    try:
        load_cloud_credentials('Ward A', missing_path)
        raise AssertionError('Expected missing credential file error')
    except ValueError as err:
        assert 'not found' in str(err).lower()

    corrupt_path = Path(tmpdir) / 'corrupt.local'
    corrupt_path.write_text('not-valid-base64!!!', encoding='utf-8')
    try:
        load_cloud_credentials('Ward A', corrupt_path)
        raise AssertionError('Expected invalid base64 credential error')
    except ValueError as err:
        assert 'invalid' in str(err).lower()

    # Round-trip a synthetic non-secret fixture through DPAPI if running on Windows.
    if sys.platform.startswith('win'):
        import base64
        import ctypes
        import ctypes.wintypes

        class Blob(ctypes.Structure):
            _fields_ = [('cbData', ctypes.wintypes.DWORD), ('pbData', ctypes.POINTER(ctypes.c_byte))]

        fixture = json.dumps({
            'projectId': 'nexcare-33d19',
            'accounts': [{'ward': 'Ward A', 'email': 'detector-ward-a@example.com', 'password': 'fixture-only-value'}],
        }).encode('utf-8')
        buf = (ctypes.c_byte * len(fixture)).from_buffer_copy(fixture)
        in_b = Blob(len(fixture), buf)
        out_b = Blob()
        assert ctypes.windll.crypt32.CryptProtectData(ctypes.byref(in_b), None, None, None, None, 0x1, ctypes.byref(out_b))
        try:
            enc_b64 = base64.b64encode(ctypes.string_at(out_b.pbData, out_b.cbData)).decode('ascii')
        finally:
            ctypes.windll.kernel32.LocalFree(out_b.pbData)

        valid_path = Path(tmpdir) / 'valid.local'
        valid_path.write_text(enc_b64, encoding='utf-8')
        loaded_email, loaded_pw = load_cloud_credentials('Ward A', valid_path)
        assert loaded_email == 'detector-ward-a@example.com'
        assert loaded_pw == 'fixture-only-value'

        try:
            load_cloud_credentials('Ward B', valid_path)
            raise AssertionError('Expected missing ward credential error')
        except ValueError as err:
            assert 'Ward B' in str(err)

        os.environ['NEXCARE_DETECTOR_EMAIL'] = 'wrong@example.com'
        try:
            load_cloud_credentials('Ward A', valid_path)
            raise AssertionError('Expected email mismatch error')
        except ValueError as err:
            assert 'does not match' in str(err)
        finally:
            os.environ.pop('NEXCARE_DETECTOR_EMAIL', None)

# Exercise AsyncLiveMonitor: latest-frame-only capture, non-blocking preview during slow inference & Firebase,
# degraded monitoring status, and GPU-to-CPU fallback helper.
import time as real_time
sys.path.insert(0, str(bridge_path.parent))
from live_fast_path import AsyncLiveMonitor
from pose_detector import resolve_inference_device

dev, half = resolve_inference_device('cpu')
assert (dev, half) == ('cpu', False)
auto_dev, auto_half = resolve_inference_device('auto')
assert auto_dev in ('cpu', 'cuda:0') and isinstance(auto_half, bool)

degraded_frame = mod['render_preview_frame'](
    cv2, raw_frame, [],
    ward_label='Ward A',
    status_text='Degraded monitoring - slow inference',
    alert_text='Alert status: None published',
    metrics_text='4.0 AI fps | 250 ms infer | CPU',
)
assert degraded_frame.shape == raw_frame.shape
assert not np.array_equal(degraded_frame, raw_frame)


class FastMockCamera:
    def __init__(self):
        self.closed = False
        self.count = 0

    def __enter__(self):
        return self

    def read(self):
        self.count += 1
        real_time.sleep(0.01)  # ~100 Hz synthetic capture
        return True, raw_frame.copy()

    def __exit__(self, *args):
        self.closed = True


class SlowFirebaseBridge:
    ward_label = 'Ward A'

    def __init__(self):
        self.heartbeats = 0
        self.publishes = []
        self.stopped = False

    def heartbeat(self, mode):
        real_time.sleep(0.25)  # simulate 250 ms Firebase latency
        self.heartbeats += 1

    def publish(self, event_id, mode, detected_at):
        real_time.sleep(0.25)
        self.publishes.append((event_id, mode))
        return 'published'

    def stop(self):
        self.stopped = True


class ResponsivePreview:
    def __init__(self):
        self.calls = []
        self.closed = False
        self.t0 = real_time.monotonic()

    def poll(self):
        return True

    def show(self, frame, statuses, *, status_text, alert_text, metrics_text=None):
        self.calls.append((real_time.monotonic() - self.t0, status_text, alert_text, metrics_text))
        # Stop after 10 smooth preview frames (~0.35s) even while Firebase & slow inference run.
        return len(self.calls) < 10

    def close(self):
        self.closed = True


slow_infer_calls = {'n': 0}


def slow_infer(frame, elapsed):
    slow_infer_calls['n'] += 1
    real_time.sleep(0.12)  # slower than capture (120 ms) -> triggers backlog drop & slow-inference degraded check
    return [mock_status] if slow_infer_calls['n'] == 1 else []


async_cam = FastMockCamera()
slow_bridge = SlowFirebaseBridge()
resp_preview = ResponsivePreview()
async_mon = AsyncLiveMonitor(
    slow_bridge,
    async_cam,
    slow_infer,
    'async-test',
    preview=resp_preview,
    device_label='CPU',
    preview_fps=30.0,
    slow_infer_ms=80.0,
)
async_mon.run()
assert async_cam.closed and resp_preview.closed and slow_bridge.stopped
assert len(resp_preview.calls) == 10
# Preview must have rendered multiple smooth frames without stalling for 250ms Firebase calls.
assert resp_preview.calls[-1][0] < 1.0
assert async_mon.captured_frames > async_mon.inferred_frames
assert async_mon.dropped_frames > 0
assert any('Degraded monitoring - slow inference' in row[1] for row in resp_preview.calls)
assert len(slow_bridge.publishes) == 1

print('PASS mock live capture, track deduplication, ward cooldown, heartbeat, preview orientation/overlay/close, cloud writer, DPAPI credentials, async pipeline, and shutdown')
