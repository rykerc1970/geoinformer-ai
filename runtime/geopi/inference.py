from __future__ import annotations

import hashlib
import importlib.metadata
import json
import os
import threading
import time
import warnings
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from runtime.geopi.preprocessing import extract_dual_rock_views

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
warnings.filterwarnings("ignore", category=DeprecationWarning)

try:
    from ai_edge_litert.interpreter import Interpreter
    RUNTIME_BACKEND = "ai_edge_litert"
    try:
        RUNTIME_VERSION = importlib.metadata.version("ai-edge-litert")
    except Exception:
        RUNTIME_VERSION = "unknown"
except ImportError:
    import tensorflow as tf
    Interpreter = tf.lite.Interpreter
    RUNTIME_BACKEND = "tf.lite"
    RUNTIME_VERSION = tf.__version__


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


@dataclass(frozen=True)
class InferenceResult:
    top1_class_id: str
    top1_name: str
    top1_score: float
    runner_up_class_id: str
    runner_up_name: str
    runner_up_score: float
    all_scores: dict[str, float]
    raw_output_int8: list[int]
    input_tensor_sha256: str
    model_version: str
    preprocessing_version: str
    preprocess_ms: float
    inference_ms: float


class InferenceEngine:
    def __init__(self, model_dir: Path, num_threads: int = 2) -> None:
        self.model_dir = model_dir.resolve()
        self.manifest = json.loads((self.model_dir / "model_manifest.json").read_text(encoding="utf-8"))
        self.preprocessing = json.loads((self.model_dir / "preprocessing.json").read_text(encoding="utf-8"))
        class_map_path = self.model_dir / "class_map.json"
        tflite_path = self.model_dir / "model_int8.tflite"

        if _sha256_file(tflite_path) != self.manifest["tflite_sha256"]:
            raise ValueError("Model integrity check failed: model_int8.tflite SHA-256 mismatch.")
        if _sha256_file(class_map_path) != self.manifest["class_map_sha256"]:
            raise ValueError("Model integrity check failed: class_map.json SHA-256 mismatch.")
        if self.preprocessing["preprocessing_version"] != self.manifest["preprocessing_version"]:
            raise ValueError("Preprocessing version mismatch between model_manifest.json and preprocessing.json.")

        cmap = json.loads(class_map_path.read_text(encoding="utf-8"))
        self.classes = sorted(cmap["classes"], key=lambda c: int(c["index"]))
        if [int(c["index"]) for c in self.classes] != list(range(len(self.classes))):
            raise ValueError("Class indices in class_map.json must be contiguous 0..N-1.")

        self.num_threads = int(num_threads)
        self._lock = threading.Lock()
        self._interpreter = Interpreter(model_path=str(tflite_path), num_threads=self.num_threads)
        self._interpreter.allocate_tensors()

        in_det = self._interpreter.get_input_details()[0]
        out_det = self._interpreter.get_output_details()[0]
        self._in_index = int(in_det["index"])
        self._out_index = int(out_det["index"])

        q_cfg = self.preprocessing["quantization"]
        in_scale, in_zp = in_det["quantization"]
        out_scale, out_zp = out_det["quantization"]

        if abs(float(in_scale) - float(q_cfg["input_scale"])) > 1e-6 or int(in_zp) != int(q_cfg["input_zero_point"]):
            raise ValueError("TFLite input quantization does not match preprocessing.json.")
        if abs(float(out_scale) - float(q_cfg["output_scale"])) > 1e-6 or int(out_zp) != int(q_cfg["output_zero_point"]):
            raise ValueError("TFLite output quantization does not match preprocessing.json.")

        self.input_size = int(self.preprocessing["input_size"])
        self.color_order = str(self.preprocessing["color_order"])
        self.float_scale = float(self.preprocessing["float_scale"])
        self.float_offset = float(self.preprocessing["float_offset"])
        self.in_scale = float(q_cfg["input_scale"])
        self.in_zp = int(q_cfg["input_zero_point"])
        self.out_scale = float(q_cfg["output_scale"])
        self.out_zp = int(q_cfg["output_zero_point"])
        self.model_version = str(self.manifest["model_version"])
        self.preprocessing_version = str(self.preprocessing["preprocessing_version"])
        self.pipeline = str(self.preprocessing.get("pipeline", "center_crop"))
        dv = self.preprocessing.get("dual_view") or {}
        self.dual_view = self.pipeline == "roi_dual_view" and bool(dv.get("enabled", True))
        self.dual_weights = tuple(float(w) for w in dv.get("weights", (0.55, 0.45)))
        cal_path = self.model_dir / "calibration.json"
        self.temperature = 1.0
        if cal_path.exists():
            _cal = json.loads(cal_path.read_text(encoding="utf-8"))
            self.temperature = float(_cal.get("temperature", 1.0))
            _active = _cal.get("active_classes")
            self.active_mask = (
                np.array([1.0 if c["id"] in set(_active) else 0.0 for c in self.classes], dtype=np.float32)
                if _active else None
            )
        self.runtime_backend = RUNTIME_BACKEND
        self.runtime_version = RUNTIME_VERSION

    def preprocess_pil(self, img: Image.Image) -> tuple[np.ndarray, float]:
        t0 = time.perf_counter()
        norm = ImageOps.exif_transpose(img).convert(self.color_order)
        fitted = ImageOps.fit(norm, (self.input_size, self.input_size), method=Image.Resampling.BILINEAR)
        arr_u8 = np.asarray(fitted, dtype=np.float32)
        arr_f = arr_u8 * self.float_scale + self.float_offset
        q = np.round(arr_f / self.in_scale + self.in_zp)
        tensor = np.clip(q, -128, 127).astype(np.int8)[np.newaxis, ...]
        elapsed = (time.perf_counter() - t0) * 1000.0
        return tensor, elapsed

    def _quantize(self, img: Image.Image) -> np.ndarray:
        arr = np.asarray(img.convert(self.color_order), dtype=np.float32)
        arr_f = arr * self.float_scale + self.float_offset
        q = np.round(arr_f / self.in_scale + self.in_zp)
        return np.clip(q, -128, 127).astype(np.int8)[np.newaxis, ...]

    def _probs_for_view(self, x_q: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        with self._lock:
            self._interpreter.set_tensor(self._in_index, x_q)
            self._interpreter.invoke()
            raw_out = self._interpreter.get_tensor(self._out_index)[0].copy()
        probs = np.clip((raw_out.astype(np.float32) - float(self.out_zp)) * self.out_scale, 1e-7, 1.0)
        # Temperature scaling on log-probabilities (equivalent to logits / T), then renormalise.
        log_p = np.log(probs) / self.temperature
        log_p -= np.max(log_p)
        cal = np.exp(log_p)
        cal /= np.sum(cal)
        return cal, raw_out

    def _apply_active_mask(self, probs: np.ndarray) -> np.ndarray:
        """Scope the model to calibration.json "active_classes".

        Dropped classes get probability 0 (no renormalisation, so the lost mass
        shows up as low confidence). If the raw winner was a dropped class, the
        best active score is capped below the unknown floor, so the gate returns
        unknown_specimen instead of a wrong in-scope label.
        """
        mask = getattr(self, "active_mask", None)
        if mask is None:
            return probs
        raw_top = int(np.argmax(probs))
        out = probs * mask
        if mask[raw_top] == 0.0:
            m = float(out.max())
            if m > 0.30:
                out = out * (0.30 / m)
        return out

    def _predict_dual(self, img: Image.Image) -> InferenceResult:
        t0 = time.perf_counter()
        base = ImageOps.exif_transpose(img).convert("RGB")
        g_img, i_img, _pan = extract_dual_rock_views(base, target_size=(self.input_size, self.input_size))
        xg, xi = self._quantize(g_img), self._quantize(i_img)
        preprocess_ms = (time.perf_counter() - t0) * 1000.0
        tensor_sha = hashlib.sha256(xg.tobytes() + xi.tobytes()).hexdigest()

        t0 = time.perf_counter()
        pg, raw_g = self._probs_for_view(xg)
        pi, _ = self._probs_for_view(xi)
        inference_ms = (time.perf_counter() - t0) * 1000.0

        probs = self.dual_weights[0] * pg + self.dual_weights[1] * pi
        probs = self._apply_active_mask(probs)
        order = np.argsort(-probs)
        i1, i2 = int(order[0]), int(order[1])
        return InferenceResult(
            top1_class_id=self.classes[i1]["id"],
            top1_name=self.classes[i1]["name"],
            top1_score=round(float(probs[i1]), 6),
            runner_up_class_id=self.classes[i2]["id"],
            runner_up_name=self.classes[i2]["name"],
            runner_up_score=round(float(probs[i2]), 6),
            all_scores={self.classes[i]["id"]: round(float(probs[i]), 6) for i in range(len(self.classes))},
            raw_output_int8=[int(v) for v in raw_g.tolist()],
            input_tensor_sha256=tensor_sha,
            model_version=self.model_version,
            preprocessing_version=self.preprocessing_version,
            preprocess_ms=round(preprocess_ms, 2),
            inference_ms=round(inference_ms, 2),
        )

    def predict_pil(self, img: Image.Image) -> InferenceResult:
        if self.dual_view:
            return self._predict_dual(img)
        x_q, preprocess_ms = self.preprocess_pil(img)
        tensor_sha = hashlib.sha256(x_q.tobytes()).hexdigest()

        t0 = time.perf_counter()
        with self._lock:
            self._interpreter.set_tensor(self._in_index, x_q)
            self._interpreter.invoke()
            raw_out = self._interpreter.get_tensor(self._out_index)[0].copy()
        inference_ms = (time.perf_counter() - t0) * 1000.0

        probs = (raw_out.astype(np.float32) - float(self.out_zp)) * self.out_scale
        order = np.argsort(-probs)
        i1, i2 = int(order[0]), int(order[1])

        return InferenceResult(
            top1_class_id=self.classes[i1]["id"],
            top1_name=self.classes[i1]["name"],
            top1_score=round(float(probs[i1]), 6),
            runner_up_class_id=self.classes[i2]["id"],
            runner_up_name=self.classes[i2]["name"],
            runner_up_score=round(float(probs[i2]), 6),
            all_scores={self.classes[i]["id"]: round(float(probs[i]), 6) for i in range(len(self.classes))},
            raw_output_int8=[int(v) for v in raw_out.tolist()],
            input_tensor_sha256=tensor_sha,
            model_version=self.model_version,
            preprocessing_version=self.preprocessing_version,
            preprocess_ms=round(preprocess_ms, 2),
            inference_ms=round(inference_ms, 2),
        )