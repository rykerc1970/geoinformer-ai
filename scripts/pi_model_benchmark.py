#!/usr/bin/env python3
import hashlib
import importlib.metadata
import json
import platform
import subprocess
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from ai_edge_litert.interpreter import Interpreter


def get_rss_mib() -> float:
    try:
        for line in Path("/proc/self/status").read_text(encoding="utf-8").splitlines():
            if line.startswith("VmRSS:"):
                kb = int(line.split()[1])
                return kb / 1024.0
    except Exception:
        pass
    return -1.0


def get_cpu_temp_c() -> float:
    try:
        raw = Path("/sys/class/thermal/thermal_zone0/temp").read_text(encoding="utf-8").strip()
        return int(raw) / 1000.0
    except Exception:
        return -1.0


def get_throttled() -> str:
    try:
        out = subprocess.check_output(["vcgencmd", "get_throttled"], text=True, stderr=subprocess.STDOUT)
        return out.strip()
    except Exception as exc:
        return f"unavailable ({exc})"


def preprocess_int8(img_path: Path, pp: dict) -> np.ndarray:
    size = int(pp["input_size"])
    with Image.open(img_path) as im:
        im = ImageOps.exif_transpose(im).convert(pp["color_order"])
        im = ImageOps.fit(im, (size, size), method=Image.Resampling.BILINEAR)
        arr_u8 = np.asarray(im, dtype=np.float32)

    arr_f = arr_u8 * float(pp["float_scale"]) + float(pp["float_offset"])
    q_cfg = pp["quantization"]
    q = np.round(arr_f / float(q_cfg["input_scale"]) + int(q_cfg["input_zero_point"]))
    return np.clip(q, -128, 127).astype(np.int8)[np.newaxis, ...]


def decide(top1: float, top2: float, cal: dict) -> str:
    th = cal["thresholds"]
    margin = top1 - top2
    if top1 < float(th["unknown_max_top1"]):
        return "unknown_specimen"
    if top1 >= float(th["accept_min_top1"]) and margin >= float(th["accept_min_margin"]):
        return "accepted_prediction"
    return "verification_required"


def main() -> None:
    try:
        litert_ver = importlib.metadata.version("ai-edge-litert")
    except Exception:
        litert_ver = "unknown"

    print(
        f"Host: {platform.node()} | Arch: {platform.machine()} | Python: {platform.python_version()} | "
        f"ai-edge-litert: {litert_ver}"
    )
    print(f"Start state: temp={get_cpu_temp_c():.1f}C | {get_throttled()} | RSS={get_rss_mib():.1f} MiB\n")

    rel_dir = Path("model_release")
    manifest = json.loads((rel_dir / "model_manifest.json").read_text(encoding="utf-8"))
    pp = json.loads((rel_dir / "preprocessing.json").read_text(encoding="utf-8"))
    cal = json.loads((rel_dir / "calibration.json").read_text(encoding="utf-8"))
    cmap = json.loads((rel_dir / "class_map.json").read_text(encoding="utf-8"))
    fixture = json.loads(Path("tests/parity_fixture.json").read_text(encoding="utf-8"))
    classes = sorted(cmap["classes"], key=lambda c: c["index"])

    tflite_path = rel_dir / "model_int8.tflite"
    actual_sha = hashlib.sha256(tflite_path.read_bytes()).hexdigest()
    assert actual_sha == manifest["tflite_sha256"], "model_int8.tflite SHA-256 mismatch!"

    print("=== 1. Desktop vs Pi Parity Check (4 threads) ===")
    interp = Interpreter(model_path=str(tflite_path), num_threads=4)
    interp.allocate_tensors()
    in_det = interp.get_input_details()[0]
    out_det = interp.get_output_details()[0]
    out_scale, out_zp = out_det["quantization"]

    all_tensor_exact = True
    sample_inputs = []
    for cls_id, expected in fixture["samples"].items():
        x_q = preprocess_int8(Path(expected["image_path"]), pp)
        sample_inputs.append(x_q)
        tensor_sha = hashlib.sha256(x_q.tobytes()).hexdigest()
        tensor_match = (tensor_sha == expected["input_tensor_sha256"])
        all_tensor_exact = all_tensor_exact and tensor_match

        interp.set_tensor(in_det["index"], x_q)
        interp.invoke()
        raw_out = interp.get_tensor(out_det["index"])[0]
        probs = (raw_out.astype(np.float32) - float(out_zp)) * float(out_scale)

        order = np.argsort(-probs)
        top1_i, top2_i = int(order[0]), int(order[1])
        top1_s, top2_s = float(probs[top1_i]), float(probs[top2_i])
        status = decide(top1_s, top2_s, cal)

        exp_raw = np.array(expected["raw_output_int8"], dtype=np.int8)
        max_int8_diff = int(np.max(np.abs(raw_out.astype(np.int16) - exp_raw.astype(np.int16))))
        score_diff = abs(top1_s - float(expected["top1_score"]))

        print(
            f"  {cls_id:24s} | tensor_sha={'EXACT' if tensor_match else 'DIFF'} | "
            f"pred={classes[top1_i]['id']} ({top1_s:.4f}, {status}) | "
            f"max_int8_diff={max_int8_diff} | score_diff={score_diff:.4f}"
        )

    assert all_tensor_exact, "Preprocessing tensor SHA mismatch between Windows and Pi!"

    print("\n=== 2. 100-Inference Benchmark by Thread Count ===")
    bench_x = sample_inputs[1]  # magnetite.jpg
    for threads in (1, 2, 4):
        b_interp = Interpreter(model_path=str(tflite_path), num_threads=threads)
        b_interp.allocate_tensors()
        b_in = b_interp.get_input_details()[0]["index"]
        b_out = b_interp.get_output_details()[0]["index"]

        for _ in range(10):
            b_interp.set_tensor(b_in, bench_x)
            b_interp.invoke()
            _ = b_interp.get_tensor(b_out)

        times_ms = []
        for _ in range(100):
            t0 = time.perf_counter()
            b_interp.set_tensor(b_in, bench_x)
            b_interp.invoke()
            _ = b_interp.get_tensor(b_out)
            times_ms.append((time.perf_counter() - t0) * 1000.0)

        arr = np.array(times_ms)
        print(
            f"  threads={threads} | p50={np.percentile(arr, 50):6.2f} ms | "
            f"p95={np.percentile(arr, 95):6.2f} ms | max={np.max(arr):6.2f} ms | "
            f"RSS={get_rss_mib():.1f} MiB | temp={get_cpu_temp_c():.1f}C"
        )

    print(f"\nEnd state: temp={get_cpu_temp_c():.1f}C | {get_throttled()}")


if __name__ == "__main__":
    main()