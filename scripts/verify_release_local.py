#!/usr/bin/env python3
import hashlib
import json
import os
import warnings
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

os.environ["TF_CPP_MIN_LOG_LEVEL"] = "2"
warnings.filterwarnings("ignore", category=DeprecationWarning)

try:
    from ai_edge_litert.interpreter import Interpreter
    RUNTIME_NAME = "ai_edge_litert"
except ImportError:
    import tensorflow as tf
    Interpreter = tf.lite.Interpreter
    RUNTIME_NAME = f"tf.lite ({tf.__version__})"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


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
    rel_dir = Path("model_release")
    manifest = json.loads((rel_dir / "model_manifest.json").read_text(encoding="utf-8"))
    pp = json.loads((rel_dir / "preprocessing.json").read_text(encoding="utf-8"))
    cal = json.loads((rel_dir / "calibration.json").read_text(encoding="utf-8"))
    cmap = json.loads((rel_dir / "class_map.json").read_text(encoding="utf-8"))
    classes = sorted(cmap["classes"], key=lambda c: c["index"])

    tflite_path = rel_dir / "model_int8.tflite"
    assert sha256_file(tflite_path) == manifest["tflite_sha256"], "model_int8.tflite SHA-256 mismatch!"
    assert sha256_file(rel_dir / "class_map.json") == manifest["class_map_sha256"], "class_map.json SHA-256 mismatch!"
    print(f"Manifest & SHA-256 verified | model={manifest['model_version']} | runtime={RUNTIME_NAME}")

    interp = Interpreter(model_path=str(tflite_path), num_threads=4)
    interp.allocate_tensors()
    in_det = interp.get_input_details()[0]
    out_det = interp.get_output_details()[0]

    in_scale, in_zp = in_det["quantization"]
    out_scale, out_zp = out_det["quantization"]
    assert abs(in_scale - pp["quantization"]["input_scale"]) < 1e-6
    assert int(in_zp) == int(pp["quantization"]["input_zero_point"])
    assert abs(out_scale - pp["quantization"]["output_scale"]) < 1e-6
    assert int(out_zp) == int(pp["quantization"]["output_zero_point"])

    samples = ["pyrite", "magnetite", "granite", "fossil_bearing_material"]
    fixture = {
        "model_version": manifest["model_version"],
        "preprocessing_version": pp["preprocessing_version"],
        "tflite_sha256": manifest["tflite_sha256"],
        "samples": {},
    }

    for cls_id in samples:
        img_path = Path("data/references") / f"{cls_id}.jpg"
        x_q = preprocess_int8(img_path, pp)
        tensor_sha = hashlib.sha256(x_q.tobytes()).hexdigest()

        interp.set_tensor(in_det["index"], x_q)
        interp.invoke()
        raw_out = interp.get_tensor(out_det["index"])[0]
        probs = (raw_out.astype(np.float32) - float(out_zp)) * float(out_scale)

        order = np.argsort(-probs)
        top1_i, top2_i = int(order[0]), int(order[1])
        top1_s, top2_s = float(probs[top1_i]), float(probs[top2_i])
        status = decide(top1_s, top2_s, cal)

        print(
            f"  {cls_id:24s} -> pred={classes[top1_i]['id']:24s} "
            f"score={top1_s:.4f} (2nd={classes[top2_i]['id']}:{top2_s:.4f}) [{status}]"
        )
        fixture["samples"][cls_id] = {
            "image_path": str(img_path).replace("\\", "/"),
            "input_tensor_sha256": tensor_sha,
            "raw_output_int8": [int(v) for v in raw_out.tolist()],
            "top1_id": classes[top1_i]["id"],
            "top1_score": round(top1_s, 6),
            "top2_id": classes[top2_i]["id"],
            "top2_score": round(top2_s, 6),
            "decision_status": status,
        }

    out_fixture = Path("tests/parity_fixture.json")
    out_fixture.parent.mkdir(parents=True, exist_ok=True)
    out_fixture.write_text(json.dumps(fixture, indent=2), encoding="utf-8")
    print(f"Saved parity fixture -> {out_fixture}")


if __name__ == "__main__":
    main()