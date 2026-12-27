"""Webcam, USB camera, RTSP CCTV stream, and video file capture module."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import sys
import time
from typing import Optional

import cv2
import numpy as np


class CameraError(RuntimeError):
    """Raised when the webcam, RTSP stream, or video source cannot be opened or read reliably."""


@dataclass(frozen=True)
class LightingStatus:
    """Brightness diagnostics for handling low-lighting conditions."""

    mean_luma: float
    is_low_light: bool


def assess_frame_lighting(frame: np.ndarray, low_light_threshold: float = 55.0) -> LightingStatus:
    """Estimate mean grayscale brightness of a BGR frame."""
    if frame is None or frame.size == 0:
        return LightingStatus(mean_luma=0.0, is_low_light=True)
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    mean_luma = float(np.mean(gray))
    return LightingStatus(mean_luma=mean_luma, is_low_light=mean_luma < low_light_threshold)


def enhance_low_light(frame: np.ndarray) -> np.ndarray:
    """Apply mild CLAHE contrast enhancement on LAB luminance for low-light OCR/visibility."""
    if frame is None or frame.size == 0:
        return frame
    lab = cv2.cvtColor(frame, cv2.COLOR_BGR2LAB)
    l_chan, a_chan, b_chan = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    enhanced_l = clahe.apply(l_chan)
    merged = cv2.merge((enhanced_l, a_chan, b_chan))
    return cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)


class WebcamCamera:
    """Manages an OpenCV VideoCapture stream for a laptop's built-in or USB webcam."""

    def __init__(
        self,
        camera_index: int = 0,
        width: int = 1280,
        height: int = 720,
        fps: int = 30,
        max_consecutive_failures: int = 15,
    ) -> None:
        if camera_index < 0:
            raise ValueError(f"camera_index must be >= 0, got {camera_index}")
        if max_consecutive_failures < 1:
            raise ValueError("max_consecutive_failures must be >= 1")

        self.camera_index = camera_index
        self.width = width
        self.height = height
        self.fps = fps
        self.max_consecutive_failures = max_consecutive_failures

        self._cap: Optional[cv2.VideoCapture] = None
        self._consecutive_failures = 0

    def open(self) -> None:
        """Open the webcam and verify that it delivers valid frames."""
        if self._cap is not None and self._cap.isOpened():
            return

        cap = self._create_capture()
        if not cap.isOpened():
            cap.release()
            raise CameraError(
                f"Unable to open webcam at index {self.camera_index}. "
                "Verify that a camera is connected, camera privacy permissions are enabled, "
                "and no other application (e.g., Zoom, Teams, browser) is locking the device."
            )

        self._configure_capture(cap)

        ok = False
        frame: Optional[np.ndarray] = None
        for _ in range(5):
            ok, frame = cap.read()
            if ok and frame is not None and frame.size > 0:
                break

        if not ok or frame is None or frame.size == 0:
            cap.release()
            raise CameraError(
                f"Webcam at index {self.camera_index} opened, but did not return any frames. "
                "Try closing other camera apps or selecting a different --camera index."
            )

        self._cap = cap
        self._consecutive_failures = 0

    def _create_capture(self) -> cv2.VideoCapture:
        """Create VideoCapture using platform-appropriate backend with fallback."""
        if sys.platform.startswith("win"):
            cap = cv2.VideoCapture(self.camera_index, cv2.CAP_DSHOW)
            if cap.isOpened():
                return cap
            cap.release()
        return cv2.VideoCapture(self.camera_index)

    def _configure_capture(self, cap: cv2.VideoCapture) -> None:
        """Apply requested resolution, FPS, and minimal buffer size (best-effort)."""
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, float(self.width))
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, float(self.height))
        cap.set(cv2.CAP_PROP_FPS, float(self.fps))
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)

    def read(self) -> tuple[bool, np.ndarray]:
        """Read a single BGR frame from the webcam."""
        if self._cap is None or not self._cap.isOpened():
            raise CameraError("Webcam is not opened. Call open() before read().")

        ok, frame = self._cap.read()
        if not ok or frame is None or frame.size == 0:
            self._consecutive_failures += 1
            if self._consecutive_failures >= self.max_consecutive_failures:
                raise CameraError(
                    f"Webcam at index {self.camera_index} failed to deliver frames "
                    f"for {self._consecutive_failures} consecutive attempts."
                )
            return False, np.empty((0, 0, 3), dtype=np.uint8)

        self._consecutive_failures = 0
        return True, frame

    def get_actual_resolution(self) -> tuple[int, int]:
        if self._cap is None or not self._cap.isOpened():
            return (0, 0)
        actual_w = int(self._cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        actual_h = int(self._cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        return (actual_w, actual_h)

    def is_opened(self) -> bool:
        return self._cap is not None and self._cap.isOpened()

    def release(self) -> None:
        if self._cap is not None:
            self._cap.release()
            self._cap = None
        self._consecutive_failures = 0

    def __enter__(self) -> WebcamCamera:
        self.open()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.release()


class RTSPCameraSource:
    """Manages a CCTV RTSP/HTTP video stream with automatic reconnect handling."""

    def __init__(
        self,
        rtsp_url: str,
        reconnect_delay_seconds: float = 2.0,
        max_reconnect_attempts: int = 5,
        max_consecutive_failures: int = 15,
    ) -> None:
        if not rtsp_url or not isinstance(rtsp_url, str):
            raise ValueError("rtsp_url must be a non-empty stream URL.")
        self.rtsp_url = rtsp_url.strip()
        self.reconnect_delay_seconds = max(0.5, float(reconnect_delay_seconds))
        self.max_reconnect_attempts = max(1, int(max_reconnect_attempts))
        self.max_consecutive_failures = max(1, int(max_consecutive_failures))
        self._cap: Optional[cv2.VideoCapture] = None
        self._consecutive_failures = 0
        self.reconnect_count = 0

    def open(self) -> None:
        if self._cap is not None and self._cap.isOpened():
            return
        cap = cv2.VideoCapture(self.rtsp_url, cv2.CAP_FFMPEG)
        if not cap.isOpened():
            cap.release()
            cap = cv2.VideoCapture(self.rtsp_url)
        if not cap.isOpened():
            cap.release()
            raise CameraError(
                f"Unable to connect to RTSP/CCTV stream '{self._safe_url()}'. "
                "Verify network connectivity, stream path, and camera power."
            )
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        ok, frame = cap.read()
        if not ok or frame is None or frame.size == 0:
            cap.release()
            raise CameraError(f"Connected to '{self._safe_url()}' but received no video frames.")
        self._cap = cap
        self._consecutive_failures = 0

    def _safe_url(self) -> str:
        """Mask credentials if embedded in RTSP URL before logging or returning errors."""
        if "@" in self.rtsp_url and "://" in self.rtsp_url:
            scheme, rest = self.rtsp_url.split("://", 1)
            _, host_part = rest.rsplit("@", 1)
            return f"{scheme}://***@{host_part}"
        return self.rtsp_url

    def read(self) -> tuple[bool, np.ndarray]:
        if self._cap is None or not self._cap.isOpened():
            raise CameraError("RTSP stream is not opened.")

        ok, frame = self._cap.read()
        if ok and frame is not None and frame.size > 0:
            self._consecutive_failures = 0
            return True, frame

        self._consecutive_failures += 1
        if self._consecutive_failures < self.max_consecutive_failures:
            return False, np.empty((0, 0, 3), dtype=np.uint8)

        # Attempt automatic reconnect on lost stream
        for _ in range(self.max_reconnect_attempts):
            self.release()
            self.reconnect_count += 1
            time.sleep(self.reconnect_delay_seconds)
            try:
                self.open()
                ok_re, frame_re = self._cap.read()  # type: ignore[union-attr]
                if ok_re and frame_re is not None and frame_re.size > 0:
                    return True, frame_re
            except CameraError:
                continue

        raise CameraError(
            f"Lost connection to RTSP stream '{self._safe_url()}' after "
            f"{self.max_reconnect_attempts} reconnect attempts."
        )

    def get_actual_resolution(self) -> tuple[int, int]:
        if self._cap is None or not self._cap.isOpened():
            return (0, 0)
        return (
            int(self._cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
            int(self._cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
        )

    def is_opened(self) -> bool:
        return self._cap is not None and self._cap.isOpened()

    def release(self) -> None:
        if self._cap is not None:
            self._cap.release()
            self._cap = None
        self._consecutive_failures = 0

    def __enter__(self) -> RTSPCameraSource:
        self.open()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.release()


class VideoFileSource:
    """Reads frames sequentially from a recorded video file (e.g., dataset or uploaded clips)."""

    def __init__(self, video_path: str | Path, loop: bool = False) -> None:
        self.video_path = Path(video_path)
        self.loop = loop
        self._cap: Optional[cv2.VideoCapture] = None
        self._fps: float = 30.0
        self._frame_index: int = 0
        self._eof: bool = False

    @property
    def is_end_of_stream(self) -> bool:
        return self._eof

    @property
    def frame_index(self) -> int:
        return self._frame_index

    def open(self) -> None:
        if self._cap is not None and self._cap.isOpened():
            return
        if not self.video_path.exists():
            raise CameraError(f"Video file not found: {self.video_path}")

        cap = cv2.VideoCapture(str(self.video_path))
        if not cap.isOpened():
            cap.release()
            raise CameraError(f"Unable to open video file: {self.video_path}")

        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        self._fps = fps if fps > 0.0 else 30.0
        self._cap = cap
        self._frame_index = 0
        self._eof = False

    def read(self) -> tuple[bool, np.ndarray]:
        if self._cap is None or not self._cap.isOpened():
            raise CameraError("VideoFileSource is not opened. Call open() before read().")

        ok, frame = self._cap.read()
        if not ok or frame is None or frame.size == 0:
            if self.loop:
                self._cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                self._frame_index = 0
                ok, frame = self._cap.read()
                if ok and frame is not None and frame.size > 0:
                    self._frame_index += 1
                    self._eof = False
                    return True, frame

            self._eof = True
            return False, np.empty((0, 0, 3), dtype=np.uint8)

        self._frame_index += 1
        self._eof = False
        return True, frame

    def current_timestamp(self) -> float:
        """Return deterministic timestamp in seconds based on video FPS and frame index."""
        return max(0, self._frame_index - 1) / self._fps

    def get_fps(self) -> float:
        return self._fps

    def get_actual_resolution(self) -> tuple[int, int]:
        if self._cap is None or not self._cap.isOpened():
            return (0, 0)
        return (
            int(self._cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
            int(self._cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
        )

    def is_opened(self) -> bool:
        return self._cap is not None and self._cap.isOpened()

    def release(self) -> None:
        if self._cap is not None:
            self._cap.release()
            self._cap = None
        self._frame_index = 0
        self._eof = False

    def __enter__(self) -> VideoFileSource:
        self.open()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.release()


def create_video_source(
    source_type: str,
    source_value: str | int = 0,
    width: int = 1280,
    height: int = 720,
    fps: int = 30,
    loop: bool = True,
    max_failures: int = 15,
    rtsp_reconnect_delay: float = 2.0,
    rtsp_max_reconnects: int = 5,
) -> WebcamCamera | RTSPCameraSource | VideoFileSource:
    """Factory creating an OpenCV source for webcam, USB camera, RTSP stream, or video file."""
    kind = (source_type or "webcam").strip().lower()
    if kind in ("webcam", "usb"):
        try:
            idx = int(source_value)
        except (TypeError, ValueError) as exc:
            raise CameraError(f"Invalid camera index '{source_value}' for {kind} source.") from exc
        return WebcamCamera(
            camera_index=idx,
            width=width,
            height=height,
            fps=fps,
            max_consecutive_failures=max_failures,
        )
    if kind == "rtsp":
        return RTSPCameraSource(
            rtsp_url=str(source_value),
            reconnect_delay_seconds=rtsp_reconnect_delay,
            max_reconnect_attempts=rtsp_max_reconnects,
            max_consecutive_failures=max_failures,
        )
    if kind in ("video", "demo_video", "upload"):
        return VideoFileSource(video_path=str(source_value), loop=loop)
    raise CameraError(f"Unsupported camera source type '{source_type}'.")
