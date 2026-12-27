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
    ('Monitoring', 'Confirmed alert published to Ward A (preview-test-1)', 0),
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

print('PASS mock live capture, track deduplication, ward cooldown, heartbeat, preview orientation/overlay/close, and shutdown')
