"""Regenerate tests/parity_fixture.json from data/references with the current model_release/."""
from __future__ import annotations

import json
from pathlib import Path

from PIL import Image

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.decision import DecisionGate
from runtime.geopi.inference import InferenceEngine, _sha256_file
from runtime.geopi.knowledge_base import KnowledgeBase


def main() -> None:
    cfg = GeoPiConfig.from_env()
    engine = InferenceEngine(cfg.model_dir, num_threads=cfg.num_threads)
    gate = DecisionGate(cfg.model_dir / "calibration.json")
    kb = KnowledgeBase(cfg.specimens_path, cfg.references_dir, cfg.model_dir / "class_map.json")
    samples = {}
    for sp in kb.list_specimens():
        rel = f"data/references/{sp['id']}.jpg"
        with Image.open(cfg.project_root / rel) as im:
            res = engine.predict_pil(im)
        dec = gate.evaluate(res.top1_score, res.runner_up_score)
        samples[sp["id"]] = {
            "image_path": rel,
            "input_tensor_sha256": res.input_tensor_sha256,
            "raw_output_int8": res.raw_output_int8,
            "top1_id": res.top1_class_id,
            "top1_score": res.top1_score,
            "top2_id": res.runner_up_class_id,
            "top2_score": res.runner_up_score,
            "decision_status": dec.decision_status,
        }
    out = {
        "model_version": engine.model_version,
        "preprocessing_version": engine.preprocessing_version,
        "tflite_sha256": _sha256_file(cfg.model_dir / "model_int8.tflite"),
        "samples": samples,
    }
    Path(cfg.project_root / "tests" / "parity_fixture.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {len(samples)} samples")


if __name__ == "__main__":
    main()
