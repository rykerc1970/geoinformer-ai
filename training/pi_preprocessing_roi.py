"""
GeoInformer AI — White-Pan Rock ROI Preprocessing Parity Module (v4.0.0 / pp-roi-v4)
-------------------------------------------------------------------------------------
Upgrades over pp-roi-v3:
  1. Excludes both left hex bolts (x >= 39.2%) and right wooden rail (x <= 74.2%).
  2. Pure-NumPy 3x3 morphological dust filter ignores tiny pan specks so the bounding
     box locks strictly onto the rock specimen.
  3. Pale-rock threshold (pan_luma - 16.0, chroma > 14) + tight 1.04x framing captures
     bright white marble / quartzite / pumice edges with minimal pan border.
  4. Bounded gray-world pan white balance removes OV5647 cool-blue LED tint.
  5. Dual-view helper (`extract_dual_rock_views` / `preprocess_dual_for_mobilenetv2`)
     pairs the full 1.04x rock crop with a 0.72x inner rock-texture crop so MobileNetV2
     sees pure mineral grains without white-pan bias.

Used identically in:
  1. Google Colab training & validation (`geoinformer_rocks_colab.ipynb`)
  2. Raspberry Pi runtime (`runtime/geopi/preprocessing.py`)
"""

from __future__ import annotations

import numpy as np
from PIL import Image

PREPROCESSING_VERSION = "pp-roi-v4"
INPUT_SIZE = (224, 224)


def extract_white_pan_rock_roi(image: Image.Image) -> tuple[Image.Image, bool]:
    """
    Detect if an image was captured on the GeoPi Bench white pan (bright pan +
    wooden side rails + left silver hex bolts), crop tightly around the rock
    right of the two bolts, and neutralize the cool pan color cast.

    Returns (cropped_rgb_image, pan_detected).
    External/uploaded close-ups without the bench pan get a clean centered square crop.
    """
    rgb = image.convert("RGB")
    w, h = rgb.size
    if w < 64 or h < 64:
        return rgb, False

    arr = np.asarray(rgb, dtype=np.uint8)

    pan_x0, pan_x1 = int(w * 0.22), int(w * 0.77)
    pan_y0, pan_y1 = int(h * 0.21), int(h * 0.87)
    pan_patch = arr[pan_y0:pan_y1, pan_x0:pan_x1]

    bright_neutral = (
        (pan_patch[:, :, 0] > 180)
        & (pan_patch[:, :, 1] > 180)
        & (pan_patch[:, :, 2] > 180)
        & ((np.max(pan_patch, axis=2).astype(np.int16) - np.min(pan_patch, axis=2).astype(np.int16)) < 38)
    )
    white_frac = float(np.mean(bright_neutral))

    left_strip_mean = float(np.mean(arr[:, : int(w * 0.14)]))
    right_strip_mean = float(np.mean(arr[:, int(w * 0.85) :]))
    is_bench_pan = white_frac > 0.42 and left_strip_mean < 165 and right_strip_mean < 165

    if not is_bench_pan:
        side = min(w, h)
        x0 = (w - side) // 2
        y0 = (h - side) // 2
        return rgb.crop((x0, y0, x0 + side, y0 + side)), False

    # Rock search zone strictly right of both hex bolts (>= 39.2% x) and left of wood rail (<= 74.2% x)
    sx0, sx1 = int(w * 0.392), int(w * 0.742)
    sy0, sy1 = int(h * 0.235), int(h * 0.82)
    roi = arr[sy0:sy1, sx0:sx1]

    brightness = np.mean(roi, axis=2)
    chroma = np.max(roi, axis=2).astype(np.int16) - np.min(roi, axis=2).astype(np.int16)

    # Sample top-right and bottom-right empty pan corners inside ROI
    corner_h = max(12, roi.shape[0] // 8)
    corner_w = max(12, roi.shape[1] // 8)
    corner_tr = roi[:corner_h, -corner_w:]
    corner_br = roi[-corner_h:, -corner_w:]
    corner_pixels = np.concatenate([corner_tr.reshape(-1, 3), corner_br.reshape(-1, 3)], axis=0)
    pan_rgb = np.percentile(corner_pixels, 75, axis=0)
    pan_luma = float(np.mean(pan_rgb))
    thresh_luma = max(135.0, pan_luma - 16.0)

    raw_mask = ((brightness < thresh_luma) | (chroma > 14)).astype(np.uint8)
    # 3x3 morphological neighbor count removes isolated 1-3 px pan dust specks
    pad = np.pad(raw_mask, 1, mode="constant")
    neigh = (
        pad[:-2, :-2] + pad[:-2, 1:-1] + pad[:-2, 2:]
        + pad[1:-1, :-2] + pad[1:-1, 1:-1] + pad[1:-1, 2:]
        + pad[2:, :-2] + pad[2:, 1:-1] + pad[2:, 2:]
    )
    fg_mask = neigh >= 5

    row_counts = np.sum(fg_mask, axis=1)
    col_counts = np.sum(fg_mask, axis=0)
    min_row_px = max(10, int(roi.shape[1] * 0.04))
    min_col_px = max(10, int(roi.shape[0] * 0.04))

    ys = np.where(row_counts >= min_row_px)[0]
    xs = np.where(col_counts >= min_col_px)[0]

    min_left = int(w * 0.392)
    max_right = int(w * 0.742)

    if len(ys) < 12 or len(xs) < 12:
        side = int(min(w, h) * 0.32)
        cx, cy = int(w * 0.55), int(h * 0.52)
        x0 = max(min_left, min(max_right - side, cx - side // 2))
        y0 = max(sy0, min(sy1 - side, cy - side // 2))
        cropped = rgb.crop((x0, y0, x0 + side, y0 + side))
    else:
        rx0, rx1 = int(xs[0]) + sx0, int(xs[-1]) + sx0
        ry0, ry1 = int(ys[0]) + sy0, int(ys[-1]) + sy0

        bw = max(48, rx1 - rx0)
        bh = max(48, ry1 - ry0)
        side = int(max(bw, bh) * 1.04)
        side = max(side, int(min(w, h) * 0.20))
        side = min(side, max_right - min_left, int(h * 0.62))

        cx = (rx0 + rx1) // 2
        cy = (ry0 + ry1) // 2

        x0 = max(min_left, min(max_right - side, cx - side // 2))
        y0 = max(pan_y0, min(pan_y1 - side, cy - side // 2))
        cropped = rgb.crop((x0, y0, x0 + side, y0 + side))

    # Bounded gray-world pan white balance so cool-blue OV5647 LED tint doesn't skew rock color
    crop_f = np.asarray(cropped, dtype=np.float32)
    gains = np.clip(242.0 / np.clip(pan_rgb, 175.0, 252.0), 0.92, 1.18)
    crop_wb = np.clip(crop_f * gains[None, None, :], 0, 255).astype(np.uint8)
    return Image.fromarray(crop_wb), True


def extract_dual_rock_views(
    image: Image.Image, target_size: tuple[int, int] = INPUT_SIZE
) -> tuple[Image.Image, Image.Image, bool]:
    """
    Return (global_view, inner_texture_view, pan_detected) resized to target_size.
    The inner 72% crop zooms directly into mineral grains so white-pan borders
    never dominate classification on small or elongated specimens.
    """
    cropped, pan_ok = extract_white_pan_rock_roi(image)
    cw, ch = cropped.size
    m_x = int(cw * 0.14)
    m_y = int(ch * 0.14)
    inner = cropped.crop((m_x, m_y, max(m_x + 16, cw - m_x), max(m_y + 16, ch - m_y)))
    return (
        cropped.resize(target_size, Image.Resampling.BILINEAR),
        inner.resize(target_size, Image.Resampling.BILINEAR),
        pan_ok,
    )


def preprocess_for_mobilenetv2(image: Image.Image, target_size: tuple[int, int] = INPUT_SIZE) -> np.ndarray:
    """
    Crop rock ROI (if white-pan bench frame) and return float32 [1, 224, 224, 3]
    in [-1.0, 1.0] matching Keras MobileNetV2 `preprocess_input` / LiteRT input.
    """
    cropped, _ = extract_white_pan_rock_roi(image)
    resized = cropped.resize(target_size, Image.Resampling.BILINEAR)
    arr = np.asarray(resized, dtype=np.float32)
    arr = (arr / 127.5) - 1.0
    return np.expand_dims(arr, axis=0)


def preprocess_dual_for_mobilenetv2(image: Image.Image, target_size: tuple[int, int] = INPUT_SIZE) -> np.ndarray:
    """
    Return float32 [2, 224, 224, 3] containing [global_crop, inner_texture_crop]
    in [-1.0, 1.0] for dual-view test-time probability averaging (0.55 / 0.45).
    """
    g_img, i_img, _ = extract_dual_rock_views(image, target_size=target_size)
    g_arr = (np.asarray(g_img, dtype=np.float32) / 127.5) - 1.0
    i_arr = (np.asarray(i_img, dtype=np.float32) / 127.5) - 1.0
    return np.stack([g_arr, i_arr], axis=0)
