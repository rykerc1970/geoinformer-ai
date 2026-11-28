import time
import pytest

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.scale import ScaleCalibrationRecord, ScaleService, SimulatedScaleBackend


def _make_cal() -> ScaleCalibrationRecord:
    return ScaleCalibrationRecord(
        id="cal-1",
        version=1,
        created_at="2026-11-28T00:00:00+00:00",
        updated_at="2026-11-28T00:00:00+00:00",
        active=True,
        operator_note="test",
        load_cell_capacity_g=1000.0,
        hx711_channel="A",
        hx711_gain=128,
        hx711_rate_sps=10,
        zero_offset_counts=650000.0,
        scale_factor_counts_per_g=1000.0,
        calibration_method="two_point",
        driver_version="sim",
        reference_points_json="[]",
        repeatability_g=0.1,
        linearity_error_g=None,
    )


def test_tare_rejected_when_loaded_or_unstable_and_calibration_bumps_version() -> None:
    cfg = GeoPiConfig.from_env()
    svc = ScaleService(cfg, backend=SimulatedScaleBackend(), initial_calibration=_make_cal())
    now = time.monotonic()

    # Confirmation required
    for _ in range(10):
        svc.process_sample(650000, "ok", sample_mono=now)
    with pytest.raises(ValueError, match="confirmation"):
        svc.tare(confirm=False)

    # Reject tare while a 100g rock is on the platform
    for _ in range(10):
        svc.process_sample(750000, "ok", sample_mono=now)
    with pytest.raises(ValueError, match="loaded"):
        svc.tare(confirm=True)

    # Reject tare while readings are unstable
    for delta in (-3000, 3000) * 5:
        svc.process_sample(650000 + delta, "ok", sample_mono=now)
    with pytest.raises(ValueError, match="unstable"):
        svc.tare(confirm=True)

    # Clean empty pan tare succeeds, then calibrate with 350 g -> version 2
    for _ in range(10):
        svc.process_sample(651000, "ok", sample_mono=now)
    tared = svc.tare(confirm=True)
    assert tared.tare_valid is True

    for _ in range(10):
        svc.process_sample(1001000, "ok", sample_mono=now)  # +350,000 counts
    new_cal = svc.calibrate_with_known_mass(known_mass_g=350.0, confirm=True, operator_note="350g check")
    assert new_cal.version == 2
    assert new_cal.scale_factor_counts_per_g == pytest.approx(1000.0, abs=1e-3)