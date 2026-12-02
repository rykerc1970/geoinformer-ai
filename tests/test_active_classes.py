import numpy as np

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.decision import DecisionGate
from runtime.geopi.inference import InferenceEngine


def _engine():
    cfg = GeoPiConfig.from_env()
    return InferenceEngine(cfg.model_dir, num_threads=1), DecisionGate(cfg.model_dir / "calibration.json")


def test_dropped_class_winner_becomes_unknown():
    eng, gate = _engine()
    assert eng.active_mask is not None
    ids = [c["id"] for c in eng.classes]
    probs = np.full(len(ids), 0.01, dtype=np.float32)
    probs[ids.index("basalt")] = 0.8  # dropped class wins
    out = eng._apply_active_mask(probs)
    assert out[ids.index("basalt")] == 0.0
    top = float(out.max())
    assert gate.evaluate(top, 0.0).decision_status == "unknown_specimen"


def test_kept_class_still_predicts():
    eng, gate = _engine()
    ids = [c["id"] for c in eng.classes]
    probs = np.full(len(ids), 0.01, dtype=np.float32)
    probs[ids.index("obsidian")] = 0.85
    out = eng._apply_active_mask(probs)
    assert int(np.argmax(out)) == ids.index("obsidian")
    assert gate.evaluate(float(out.max()), 0.01).decision_status == "accepted_prediction"
