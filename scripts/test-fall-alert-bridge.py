"""Exercise live streaming and shutdown without opening a camera or Firebase."""

from pathlib import Path
import runpy
from types import SimpleNamespace


process = runpy.run_path(str(Path(__file__).with_name('fall-alert-bridge.py')))['process_stream']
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
bridge = SimpleNamespace(heartbeat=heartbeats.append, publish=lambda *args: events.append(args),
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
print('PASS mock live capture, track deduplication, ward cooldown, heartbeat and shutdown')
