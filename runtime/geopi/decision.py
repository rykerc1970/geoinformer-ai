from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class DecisionResult:
    decision_status: str
    margin: float
    calibration_version: str
    reason: str


class DecisionGate:
    def __init__(self, calibration_path: Path) -> None:
        data = json.loads(calibration_path.read_text(encoding="utf-8"))
        self.calibration_version: str = data["calibration_version"]
        th = data["thresholds"]
        self.unknown_max_top1 = float(th["unknown_max_top1"])
        self.accept_min_top1 = float(th["accept_min_top1"])
        self.accept_min_margin = float(th["accept_min_margin"])

    def evaluate(self, top1_score: float, runner_up_score: float) -> DecisionResult:
        margin = round(float(top1_score) - float(runner_up_score), 6)
        if top1_score < self.unknown_max_top1:
            return DecisionResult(
                decision_status="unknown_specimen",
                margin=margin,
                calibration_version=self.calibration_version,
                reason=f"Top score {top1_score:.3f} is below unknown threshold {self.unknown_max_top1:.3f}.",
            )
        if top1_score >= self.accept_min_top1 and margin >= self.accept_min_margin:
            return DecisionResult(
                decision_status="accepted_prediction",
                margin=margin,
                calibration_version=self.calibration_version,
                reason="Meets calibrated top-1 score and runner-up margin thresholds.",
            )
        return DecisionResult(
            decision_status="verification_required",
            margin=margin,
            calibration_version=self.calibration_version,
            reason=(
                f"Ambiguous or moderate score (top1={top1_score:.3f}, margin={margin:.3f}); "
                "manual geological verification required."
            ),
        )