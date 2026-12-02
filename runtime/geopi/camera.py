from __future__ import annotations

import io
import os
import threading
import time
from dataclasses import dataclass

from PIL import Image

try:
    from picamera2 import Picamera2
except ImportError:
    Picamera2 = None


class ScannerBusyError(RuntimeError):
    """Raised when a capture/inference job is already active."""


class CameraUnavailableError(RuntimeError):
    """Raised when the Pi camera cannot be accessed."""


@dataclass(frozen=True)
class CameraStatus:
    detected: bool
    ready: bool
    model: str
    resolution: tuple[int, int]
    error: str | None


class CameraService:
    """Single-owner Picamera2 service with serialized capture."""

    def __init__(self, width: int = 1296, height: int = 972, rotate_180: bool | None = None) -> None:
        self.width = int(width)
        self.height = int(height)
        # Camera is mounted upside down: rotate 180 degrees (hflip + vflip) in the sensor
        # pipeline so captures and any preview come out upright. Set GEOPI_CAMERA_ROTATE_180=0 to disable.
        if rotate_180 is None:
            rotate_180 = os.environ.get("GEOPI_CAMERA_ROTATE_180", "1").strip().lower() not in {"0", "false", "no", "off"}
        self.rotate_180 = bool(rotate_180)
        self._camera_lock = threading.Lock()
        self._picam2 = None
        self._ready = False
        self._detected = False
        self._model = "OV5647"
        self._error: str | None = None

    def start(self) -> None:
        if Picamera2 is None:
            self._detected = False
            self._ready = False
            self._error = "Picamera2 is not available on this host."
            return
        with self._camera_lock:
            if self._ready and self._picam2 is not None:
                return
            try:
                info = Picamera2.global_camera_info()
                if not info:
                    self._detected = False
                    self._ready = False
                    self._error = "No CSI camera detected by libcamera."
                    return
                self._model = str(info[0].get("Model", "ov5647")).upper()
                cam = Picamera2()
                if self.rotate_180:
                    from libcamera import Transform

                    config = cam.create_still_configuration(
                        main={"size": (self.width, self.height)},
                        transform=Transform(hflip=1, vflip=1),
                    )
                else:
                    config = cam.create_still_configuration(main={"size": (self.width, self.height)})
                cam.configure(config)
                cam.start()
                time.sleep(0.4)
                self._picam2 = cam
                self._detected = True
                self._ready = True
                self._error = None
            except Exception as exc:
                self._ready = False
                self._error = f"Camera initialization error: {exc}"

    def stop(self) -> None:
        with self._camera_lock:
            if self._picam2 is not None:
                try:
                    self._picam2.stop()
                    self._picam2.close()
                except Exception:
                    pass
                finally:
                    self._picam2 = None
                    self._ready = False

    def get_status(self) -> CameraStatus:
        return CameraStatus(
            detected=self._detected,
            ready=self._ready,
            model=self._model,
            resolution=(self.width, self.height),
            error=self._error,
        )

    def capture_jpeg(self) -> tuple[bytes, Image.Image, float]:
        if not self._ready or self._picam2 is None:
            raise CameraUnavailableError(self._error or "Camera is not initialized.")
        t0 = time.perf_counter()
        buf = io.BytesIO()
        with self._camera_lock:
            self._picam2.capture_file(buf, format="jpeg")
        raw_bytes = buf.getvalue()
        with Image.open(io.BytesIO(raw_bytes)) as im:
            im.load()
            rgb_img = im.convert("RGB")
        capture_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return raw_bytes, rgb_img, capture_ms

    def capture_preview_jpeg(self, max_width: int = 640, quality: int = 70) -> bytes:
        """Small JPEG for the live preview stream (same orientation as captures)."""
        if not self._ready or self._picam2 is None:
            raise CameraUnavailableError(self._error or "Camera is not initialized.")
        buf = io.BytesIO()
        with self._camera_lock:
            self._picam2.capture_file(buf, format="jpeg")
        with Image.open(io.BytesIO(buf.getvalue())) as im:
            im.load()
            rgb = im.convert("RGB")
        if rgb.width > max_width:
            h = max(1, round(rgb.height * max_width / rgb.width))
            rgb = rgb.resize((max_width, h), Image.BILINEAR)
        out = io.BytesIO()
        rgb.save(out, format="JPEG", quality=int(quality))
        return out.getvalue()
