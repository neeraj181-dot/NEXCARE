"""Bounded, one-pass live webcam processing. No images are persisted or transmitted."""
from __future__ import annotations

from datetime import datetime, timezone
import queue
import threading
import time
from urllib.error import HTTPError, URLError

from camera import assess_frame_lighting, enhance_low_light
from posture_classifier import Posture


class LatestWebcamSource:
    """Own the capture on one thread; inference consumes only the newest available frame.

    One slot rather than an accumulating frame queue. A stalled camera fails closed,
    and the detector never uses an old image as though it were a new observation.
    """

    def __init__(self, camera, *, read_timeout=5.0):
        self.camera = camera
        self.read_timeout = read_timeout
        self._condition = threading.Condition()
        self._stop = threading.Event()
        self._thread = None
        self._frame = None
        self._seq = self._seen = 0
        self._error = None
        self.capture_timestamp = None
        self.dropped_frames = 0

    def _capture(self):
        try:
            with self.camera:
                while not self._stop.is_set():
                    ok, frame = self.camera.read()
                    if not ok:
                        self._stop.wait(0.025)
                        continue
                    captured = time.monotonic()
                    with self._condition:
                        self._seq += 1
                        self._frame = (frame, captured)
                        self._condition.notify_all()
        except Exception as error:
            with self._condition:
                self._error = error
                self._condition.notify_all()
        finally:
            with self._condition:
                self._condition.notify_all()

    def __enter__(self):
        self._thread = threading.Thread(target=self._capture, name="nexcare-webcam-capture", daemon=True)
        self._thread.start()
        return self

    def read(self):
        deadline = time.monotonic() + self.read_timeout
        with self._condition:
            while self._seq == self._seen and self._error is None and not self._stop.is_set():
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise RuntimeError("Webcam stopped delivering fresh frames. Close other camera apps and retry.")
                self._condition.wait(remaining)
            if self._error is not None:
                raise RuntimeError("Webcam capture failed: " + str(self._error)) from self._error
            if self._stop.is_set():
                return False, None
            self.dropped_frames += max(0, self._seq - self._seen - 1)
            self._seen = self._seq
            frame, self.capture_timestamp = self._frame
            # A frame left in the slot during a stalled capture is not current.
            if time.monotonic() - self.capture_timestamp > self.read_timeout:
                raise RuntimeError("Webcam frames are stale; monitoring stopped.")
            return True, frame

    def __exit__(self, *_):
        self._stop.set()
        with self._condition:
            self._condition.notify_all()
        if self._thread is not None:
            self._thread.join(timeout=2.0)
        self._frame = None


class AdaptiveLivePose:
    """Reuses the same tracked model, with one inference at most per frame.

    Enhance dim frames before inference. On persistent uncertainty, optionally use
    one higher-resolution frame only if measured processing time leaves headroom.
    Keep the standard confidence/keypoint thresholds and local fall classifier.
    """

    def __init__(self, pose, classifier, config, *, recovery_interval=1.5, fast_pass_seconds=0.12, allow_high_detail=False):
        self.pose = pose
        self.classifier = classifier
        self.config = config
        self.recovery_interval = recovery_interval
        self.fast_pass_seconds = fast_pass_seconds
        self.allow_high_detail = allow_high_detail
        self.reset()

    def reset(self):
        self.last_recovery = float("-inf")
        self.uncertain = False
        self.last_duration = None
        self.last_imgsz = self.config.inference_imgsz
        self.last_lighting = None
        self.last_lighting_check = float("-inf")
        self.using_contrast = False

    def detect(self, frame, elapsed):
        started = time.monotonic()
        # sample the full camera brightness only a few times a second
        if self.last_lighting is None or elapsed - self.last_lighting_check >= 0.5:
            self.last_lighting = assess_frame_lighting(frame, self.config.low_light_luma_threshold)
            self.last_lighting_check = elapsed
        self.using_contrast = self.last_lighting.is_low_light
        candidate = enhance_low_light(frame) if self.using_contrast else frame
        size = self.config.inference_imgsz
        if (self.allow_high_detail and self.uncertain and not self.using_contrast
                and self.last_duration is not None and self.last_duration < self.fast_pass_seconds
                and elapsed - self.last_recovery >= self.recovery_interval):
            size = max(size, 832)
            self.last_recovery = elapsed
        self.last_imgsz = size
        self.pose.imgsz = size
        try:
            detections = self.pose.detect(candidate, use_tracking=True)
        finally:
            self.pose.imgsz = self.config.inference_imgsz
        if getattr(self.pose, 'use_bytetrack', False) and not getattr(self.pose, 'bytetrack_active', True):
            # The existing fallback uses the independent spatial tracker; don't
            # attempt a known-failing ByteTrack setup on each subsequent frame.
            self.pose.use_bytetrack = False
        postures = [self.classifier.classify(person, frame_shape=frame.shape) for person in detections]
        self.last_duration = time.monotonic() - started
        self.uncertain = not any(p.posture != Posture.UNKNOWN for p in postures)
        return detections, postures


class AsyncLiveMonitor:
    """Separates capture, inference, preview UI, and Firebase network I/O.

    - Capture writes only the latest frame (1-slot overwrite, zero backlog).
    - Inference reads only the newest un-inferred frame and updates the latest status.
    - Firebase runs on a dedicated worker with a bounded alert queue + coalesced heartbeat.
    - Main thread drives OpenCV preview + Q/Esc handling smoothly without waiting on AI or network.
    """

    def __init__(
        self,
        bridge,
        source,
        infer,
        event_prefix,
        *,
        preview=None,
        transform_frame=None,
        on_reset=None,
        device_label="CPU",
        preview_fps=30.0,
        slow_infer_ms=200.0,
        stale_result_ms=650.0,
        slow_network_ms=2500.0,
        alert_queue_size=16,
        heartbeat_interval=3.0,
        alert_cooldown=12.0,
    ):
        self.bridge = bridge
        self.source = source
        self.infer = infer
        self.event_prefix = event_prefix
        self.preview = preview
        self.transform_frame = transform_frame
        self.on_reset = on_reset
        self.device_label = device_label
        self.preview_interval = 1.0 / max(1.0, float(preview_fps))
        self.slow_infer_ms = float(slow_infer_ms)
        self.stale_result_ms = float(stale_result_ms)
        self.slow_network_ms = float(slow_network_ms)
        self.heartbeat_interval = float(heartbeat_interval)
        self.alert_cooldown = float(alert_cooldown)

        self._stop = threading.Event()
        self._frame_cond = threading.Condition()
        self._latest_frame = None
        self._frame_seq = 0
        self._capture_ts = 0.0
        self._flip_epoch = 0
        self._applied_epoch = 0

        self._result_lock = threading.Lock()
        self._latest_statuses = []
        self._result_seq = 0
        self._result_at = 0.0
        self._result_epoch = 0
        self._ai_fps = 0.0
        self._infer_ms = 0.0
        self._frame_latency_ms = 0.0
        self._infer_latencies = []

        self._alert_queue = queue.Queue(maxsize=max(1, int(alert_queue_size)))
        self._heartbeat_event = threading.Event()
        self._net_lock = threading.Lock()
        self._alert_text = "Alert status: None published"
        self._firebase_degraded = False
        self._firebase_ms = 0.0

        self._error_lock = threading.Lock()
        self._fatal_error = None

        self.captured_frames = 0
        self.inferred_frames = 0
        self.dropped_frames = 0
        self.episodes = 0
        self.alerts = 0
        self.preview_frames = 0

    def bump_transform_epoch(self):
        with self._frame_cond:
            self._flip_epoch += 1

    def _record_fatal(self, error):
        with self._error_lock:
            if self._fatal_error is None:
                self._fatal_error = error
        self._stop.set()
        with self._frame_cond:
            self._frame_cond.notify_all()
        self._heartbeat_event.set()

    def _capture_loop(self):
        try:
            with self.source:
                while not self._stop.is_set():
                    ok, frame = self.source.read()
                    if not ok or frame is None:
                        self._stop.wait(0.02)
                        continue
                    with self._frame_cond:
                        epoch = self._flip_epoch
                    if self.transform_frame is not None:
                        frame = self.transform_frame(frame)
                    captured = getattr(self.source, "capture_timestamp", None) or time.monotonic()
                    with self._frame_cond:
                        self._frame_seq += 1
                        self.captured_frames += 1
                        self._latest_frame = frame
                        self._capture_ts = captured
                        self._applied_epoch = epoch
                        self._frame_cond.notify_all()
        except Exception as error:
            if not self._stop.is_set():
                self._record_fatal(error)
        finally:
            with self._frame_cond:
                self._frame_cond.notify_all()

    def _inference_loop(self):
        last_seen_seq = 0
        last_epoch = 0
        previous_done = None
        last_heartbeat = float("-inf")
        last_alert = float("-inf")
        active = {}
        try:
            while not self._stop.is_set():
                with self._frame_cond:
                    while not self._stop.is_set() and self._frame_seq == last_seen_seq:
                        self._frame_cond.wait(timeout=0.1)
                    if self._stop.is_set():
                        break
                    seq = self._frame_seq
                    frame = self._latest_frame
                    capture_ts = self._capture_ts
                    epoch = self._applied_epoch
                if frame is None:
                    continue

                if seq > last_seen_seq + 1 and last_seen_seq > 0:
                    self.dropped_frames += (seq - last_seen_seq - 1)
                last_seen_seq = seq

                if epoch != last_epoch:
                    if self.on_reset is not None:
                        self.on_reset()
                    active.clear()
                    last_epoch = epoch

                t0 = time.monotonic()
                statuses = self.infer(frame, capture_ts)
                done = time.monotonic()
                infer_ms = (done - t0) * 1000.0
                frame_latency_ms = max(infer_ms, (done - capture_ts) * 1000.0)
                self._infer_latencies.append(infer_ms)
                self.inferred_frames += 1

                if previous_done is not None:
                    inst_fps = 1.0 / max(0.001, done - previous_done)
                    ai_fps = inst_fps if self._ai_fps <= 0.0 else (0.7 * self._ai_fps + 0.3 * inst_fps)
                else:
                    ai_fps = 1000.0 / max(1.0, infer_ms)
                previous_done = done

                if done - last_heartbeat >= self.heartbeat_interval:
                    self._heartbeat_event.set()
                    last_heartbeat = done

                active = {track: last_seen for track, last_seen in active.items() if capture_ts - last_seen < 3.0}
                for status in statuses:
                    track = status.track_id
                    if status.fall_detected:
                        if track not in active:
                            self.episodes += 1
                            if capture_ts - last_alert >= self.alert_cooldown:
                                event_id = f"{self.event_prefix}-{self.episodes}"
                                last_alert = capture_ts
                                self._enqueue_alert(event_id, datetime.now(timezone.utc))
                            else:
                                ward_label = getattr(self.bridge, "ward_label", "Ward")
                                with self._net_lock:
                                    self._alert_text = f"Cooldown active after confirmed {ward_label} alert"
                        active[track] = capture_ts

                with self._result_lock:
                    self._latest_statuses = statuses
                    self._result_seq = seq
                    self._result_at = done
                    self._result_epoch = epoch
                    self._infer_ms = infer_ms if self._infer_ms <= 0.0 else (0.7 * self._infer_ms + 0.3 * infer_ms)
                    self._frame_latency_ms = frame_latency_ms if self._frame_latency_ms <= 0.0 else (0.7 * self._frame_latency_ms + 0.3 * frame_latency_ms)
                    self._ai_fps = ai_fps
        except Exception as error:
            if not self._stop.is_set():
                self._record_fatal(error)

    def _enqueue_alert(self, event_id, detected_at):
        item = (event_id, detected_at)
        try:
            self._alert_queue.put_nowait(item)
        except queue.Full:
            try:
                self._alert_queue.get_nowait()
                self._alert_queue.put_nowait(item)
            except (queue.Empty, queue.Full):
                pass
            with self._net_lock:
                self._firebase_degraded = True

    def _firebase_loop(self):
        ward_label = getattr(self.bridge, "ward_label", "Ward")
        self._heartbeat_event.set()
        while not self._stop.is_set():
            did_work = False
            try:
                event_id, detected_at = self._alert_queue.get(timeout=0.15)
                did_work = True
                t0 = time.monotonic()
                try:
                    result = self.bridge.publish(event_id, "live", detected_at)
                except HTTPError as error:
                    if error.code in (400, 401, 403, 404):
                        with self._net_lock:
                            self._alert_text = f"Alert publish failed ({ward_label})"
                        self._record_fatal(error)
                        break
                    with self._net_lock:
                        self._firebase_degraded = True
                        self._alert_text = f"Alert delayed - network issue ({ward_label})"
                except (URLError, TimeoutError):
                    with self._net_lock:
                        self._firebase_degraded = True
                        self._alert_text = f"Alert delayed - network issue ({ward_label})"
                except Exception as error:
                    with self._net_lock:
                        self._alert_text = f"Alert publish failed ({ward_label})"
                    self._record_fatal(error)
                    break
                else:
                    elapsed_ms = (time.monotonic() - t0) * 1000.0
                    with self._net_lock:
                        self._firebase_ms = elapsed_ms
                        self._firebase_degraded = elapsed_ms > self.slow_network_ms
                        if result == "already-recorded":
                            self._alert_text = f"Alert already recorded in {ward_label} ({event_id})"
                        else:
                            self.alerts += 1
                            if result == "published":
                                self._alert_text = f"Confirmed alert published to {ward_label} ({event_id})"
                            else:
                                self._alert_text = f"Alert submitted to {ward_label} ({event_id})"
            except queue.Empty:
                pass

            if self._heartbeat_event.is_set() and not self._stop.is_set():
                self._heartbeat_event.clear()
                did_work = True
                t0 = time.monotonic()
                try:
                    self.bridge.heartbeat("live")
                except HTTPError as error:
                    if error.code in (400, 401, 403, 404):
                        self._record_fatal(error)
                        break
                    with self._net_lock:
                        self._firebase_degraded = True
                except (URLError, TimeoutError):
                    with self._net_lock:
                        self._firebase_degraded = True
                except RuntimeError as error:
                    # Fatal lease contention ("Another detector already holds the ward lease.")
                    self._record_fatal(error)
                    break
                except Exception as error:
                    self._record_fatal(error)
                    break
                else:
                    elapsed_ms = (time.monotonic() - t0) * 1000.0
                    with self._net_lock:
                        self._firebase_ms = elapsed_ms
                        self._firebase_degraded = elapsed_ms > self.slow_network_ms

            if not did_work and self._stop.is_set():
                break

    def _build_status(self, statuses, now):
        with self._result_lock:
            ai_fps = self._ai_fps
            infer_ms = self._infer_ms
            frame_latency_ms = self._frame_latency_ms
            result_at = self._result_at
        with self._net_lock:
            alert_text = self._alert_text
            firebase_degraded = self._firebase_degraded
            firebase_ms = self._firebase_ms

        result_age_ms = (now - result_at) * 1000.0 if result_at > 0.0 else 0.0
        degraded_reason = None
        if self.inferred_frames > 0:
            if infer_ms > self.slow_infer_ms or result_age_ms > self.stale_result_ms:
                degraded_reason = "slow inference"
            elif firebase_degraded or self._alert_queue.qsize() >= 4:
                degraded_reason = "network lag"
        elif firebase_degraded:
            degraded_reason = "network lag"

        any_fall = any(getattr(st, "fall_detected", False) for st in statuses)
        if any_fall:
            status_text = "Possible fall detected"
        elif degraded_reason:
            status_text = f"Degraded monitoring - {degraded_reason}"
        elif self.inferred_frames == 0:
            status_text = "Starting pose model..."
        elif not statuses:
            status_text = "No reliable pose - keep full body visible"
        elif all(getattr(getattr(st, "effective_posture", None), "value", "") == "Unknown" for st in statuses):
            status_text = "Uncertain posture - improve camera view"
        else:
            status_text = "Monitoring"

        metrics_parts = [
            f"{ai_fps:.1f} AI fps" if ai_fps > 0 else "AI warming up",
            f"{infer_ms:.0f} ms infer" if infer_ms > 0 else "-- ms",
        ]
        if frame_latency_ms > 0:
            metrics_parts.append(f"{frame_latency_ms:.0f} ms e2e")
        metrics_parts.append(self.device_label)
        if firebase_ms > 0:
            metrics_parts.append(f"FB {firebase_ms:.0f} ms")
        return status_text, alert_text, " | ".join(metrics_parts)

    def run(self):
        capture_thread = threading.Thread(target=self._capture_loop, name="nexcare-capture", daemon=True)
        infer_thread = threading.Thread(target=self._inference_loop, name="nexcare-inference", daemon=True)
        firebase_thread = threading.Thread(target=self._firebase_loop, name="nexcare-firebase", daemon=True)

        capture_thread.start()
        infer_thread.start()
        firebase_thread.start()

        try:
            while not self._stop.is_set():
                loop_start = time.monotonic()
                with self._error_lock:
                    if self._fatal_error is not None:
                        raise self._fatal_error

                if self.preview is not None:
                    with self._frame_cond:
                        frame = self._latest_frame
                        frame_epoch = self._applied_epoch
                    if frame is not None:
                        with self._result_lock:
                            statuses = self._latest_statuses if self._result_epoch == frame_epoch else []
                        status_text, alert_text, metrics_text = self._build_status(statuses, loop_start)
                        self.preview_frames += 1
                        if not self.preview.show(
                            frame,
                            statuses,
                            status_text=status_text,
                            alert_text=alert_text,
                            metrics_text=metrics_text,
                        ):
                            print("Preview closed. Stopping detector.", flush=True)
                            break
                    else:
                        if not self.preview.poll():
                            print("Preview closed. Stopping detector.", flush=True)
                            break
                    elapsed = time.monotonic() - loop_start
                    remaining = self.preview_interval - elapsed
                    if remaining > 0.002:
                        self._stop.wait(remaining)
                else:
                    self._stop.wait(0.1)
        finally:
            self._stop.set()
            with self._frame_cond:
                self._frame_cond.notify_all()
            self._heartbeat_event.set()
            capture_thread.join(timeout=2.0)
            infer_thread.join(timeout=2.0)
            firebase_thread.join(timeout=3.0)
            if self.preview is not None:
                self.preview.close()
            self.bridge.stop()

        with self._error_lock:
            if self._fatal_error is not None:
                raise self._fatal_error
        if not self.captured_frames:
            raise ValueError("No frames could be read from the source.")

        mean_ms = (sum(self._infer_latencies) / len(self._infer_latencies)) if self._infer_latencies else 0.0
        print(
            f"Captured {self.captured_frames} frames, inferred {self.inferred_frames} "
            f"(skipped {self.dropped_frames} stale, mean {mean_ms:.1f} ms on {self.device_label}), "
            f"detected {self.episodes} possible-fall episodes and submitted {self.alerts} alerts.",
            flush=True,
        )
