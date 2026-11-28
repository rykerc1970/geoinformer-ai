from __future__ import annotations

import io
import time
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageOps

from runtime.geopi.config import GeoPiConfig


@dataclass(frozen=True)
class QualityReport:
    passed: bool
    decision_status: str | None
    message: str | None
    width: int
    height: int
    blur_score: float
    exposure_status: str
    framing_status: str
    center_mean_luma: float
    center_std_luma: float
    quality_check_ms: float


def _laplacian_variance(gray_small: np.ndarray) -> float:
    arr = gray_small.astype(np.float32)
    lap = (
        arr[:-2, 1:-1]
        + arr[2:, 1:-1]
        + arr[1:-1, :-2]
        + arr[1:-1, 2:]
        - 4.0 * arr[1:-1, 1:-1]
    )
    return float(np.var(lap))


def evaluate_pil_image(img: Image.Image, cfg: GeoPiConfig) -> QualityReport:
    t0 = time.perf_counter()
    normalized = ImageOps.exif_transpose(img)
    w, h = normalized.size

    if w < cfg.min_image_width or h < cfg.min_image_height:
        elapsed = (time.perf_counter() - t0) * 1000.0
        return QualityReport(
            passed=False,
            decision_status="rejected_framing",
            message="Specimen is too small — reposition the specimen or use higher resolution.",
            width=w,
            height=h,
            blur_score=0.0,
            exposure_status="unchecked",
            framing_status="too_small",
            center_mean_luma=0.0,
            center_std_luma=0.0,
            quality_check_ms=round(elapsed, 2),
        )

    scale = 320.0 / max(w, h)
    if scale < 1.0:
        sw = max(32, int(round(w * scale)))
        sh = max(32, int(round(h * scale)))
        work = normalized.resize((sw, sh), Image.Resampling.BILINEAR).convert("L")
    else:
        work = normalized.convert("L")

    gray = np.asarray(work, dtype=np.uint8)
    gh, gw = gray.shape
    y0, y1 = gh // 4, (3 * gh) // 4
    x0, x1 = gw // 4, (3 * gw) // 4
    center = gray[y0:y1, x0:x1]

    center_mean = float(np.mean(center))
    center_std = float(np.std(center))
    center_under = float(np.mean(center <= 10))
    center_over = float(np.mean(center >= 248))
    blur_score = _laplacian_variance(gray)

    exposure_status = "ok"
    framing_status = "ok"
    decision_status: str | None = None
    message: str | None = None

    if center_mean < cfg.underexpose_mean_max or center_under > 0.85:
        exposure_status = "underexposed"
        decision_status = "rejected_exposure"
        message = "Image is underexposed — increase bench lighting or exposure."
    elif center_mean > cfg.overexpose_mean_min or (center_over > 0.75 and center_std < 18.0):
        exposure_status = "overexposed"
        decision_status = "rejected_exposure"
        message = "Image is overexposed — diffuse the light or reduce exposure."
    elif center_std < cfg.empty_center_std_min:
        framing_status = "empty_or_uniform"
        decision_status = "rejected_framing"
        message = "Specimen is missing or framing is empty — center the specimen under the camera."
    elif blur_score < cfg.blur_laplacian_min:
        decision_status = "rejected_blur"
        message = "Image appears blurred — stabilize the specimen and camera."

    elapsed = (time.perf_counter() - t0) * 1000.0
    return QualityReport(
        passed=(decision_status is None),
        decision_status=decision_status,
        message=message,
        width=w,
        height=h,
        blur_score=round(blur_score, 2),
        exposure_status=exposure_status,
        framing_status=framing_status,
        center_mean_luma=round(center_mean, 2),
        center_std_luma=round(center_std, 2),
        quality_check_ms=round(elapsed, 2),
    )


def decode_and_evaluate(raw_bytes: bytes, cfg: GeoPiConfig) -> tuple[Image.Image | None, QualityReport]:
    t0 = time.perf_counter()
    if not raw_bytes:
        return None, QualityReport(
            passed=False,
            decision_status="capture_error",
            message="Empty image payload — retry capture or upload a valid image.",
            width=0,
            height=0,
            blur_score=0.0,
            exposure_status="error",
            framing_status="error",
            center_mean_luma=0.0,
            center_std_luma=0.0,
            quality_check_ms=round((time.perf_counter() - t0) * 1000.0, 2),
        )
    try:
        with Image.open(io.BytesIO(raw_bytes)) as im:
            im.load()
            normalized = ImageOps.exif_transpose(im).convert("RGB")
    except Exception:
        return None, QualityReport(
            passed=False,
            decision_status="capture_error",
            message="Captured or uploaded image could not be decoded — check file format.",
            width=0,
            height=0,
            blur_score=0.0,
            exposure_status="error",
            framing_status="error",
            center_mean_luma=0.0,
            center_std_luma=0.0,
            quality_check_ms=round((time.perf_counter() - t0) * 1000.0, 2),
        )

    return normalized, evaluate_pil_image(normalized, cfg)