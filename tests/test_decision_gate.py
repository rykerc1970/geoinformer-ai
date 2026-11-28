from runtime.geopi.config import GeoPiConfig
from runtime.geopi.decision import DecisionGate


def test_decision_gate_thresholds() -> None:
    cfg = GeoPiConfig.from_env()
    gate = DecisionGate(cfg.model_dir / "calibration.json")

    acc = gate.evaluate(top1_score=0.75, runner_up_score=0.10)
    assert acc.decision_status == "accepted_prediction"

    ver_margin = gate.evaluate(top1_score=0.65, runner_up_score=0.62)
    assert ver_margin.decision_status == "verification_required"

    ver_mid = gate.evaluate(top1_score=0.50, runner_up_score=0.20)
    assert ver_mid.decision_status == "verification_required"

    unk = gate.evaluate(top1_score=0.25, runner_up_score=0.20)
    assert unk.decision_status == "unknown_specimen"