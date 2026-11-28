import json

from PIL import Image

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.decision import DecisionGate
from runtime.geopi.inference import InferenceEngine
from runtime.geopi.knowledge_base import KnowledgeBase


def test_desktop_pi_preprocessing_and_prediction_parity() -> None:
    cfg = GeoPiConfig.from_env()
    fixture = json.loads((cfg.project_root / "tests" / "parity_fixture.json").read_text(encoding="utf-8"))

    engine = InferenceEngine(cfg.model_dir, num_threads=cfg.num_threads)
    gate = DecisionGate(cfg.model_dir / "calibration.json")
    kb = KnowledgeBase(cfg.specimens_path, cfg.references_dir, cfg.model_dir / "class_map.json")

    assert len(kb.list_specimens()) == 16
    assert engine.model_version == fixture["model_version"]
    assert engine.preprocessing_version == fixture["preprocessing_version"]

    for cls_id, expected in fixture["samples"].items():
        img_path = cfg.project_root / expected["image_path"]
        with Image.open(img_path) as im:
            res = engine.predict_pil(im)
        decision = gate.evaluate(res.top1_score, res.runner_up_score)

        assert res.input_tensor_sha256 == expected["input_tensor_sha256"]
        assert res.top1_class_id == expected["top1_id"]
        assert abs(res.top1_score - float(expected["top1_score"])) <= 0.015
        assert decision.decision_status == expected["decision_status"]