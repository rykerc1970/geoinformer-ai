import time

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.scale import ScaleCalibrationRecord, ScaleService, SimulatedScaleBackend, not_applicable_snapshot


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


def test_scan_mass_snapshot_states() -> None:
    cfg = GeoPiConfig.from_env()
    svc = ScaleService(cfg, backend=SimulatedScaleBackend(), initial_calibration=_make_cal())
    now = time.monotonic()

    # 1. Valid stable snapshot
    for _ in range(10):
        svc.process_sample(775500, "ok", sample_mono=now)  # 125.5 g
    snap = svc.snapshot_for_scan(trigger_mono=now + 0.05)
    assert snap.status == "stable"
    assert snap.source == "hx711"
    assert snap.value_g == 125.5
    assert snap.calibration_id == "cal-1"
    assert snap.calibration_version == 1

    # 2. Stale reading must NOT attach old mass
    stale_snap = svc.snapshot_for_scan(trigger_mono=now + cfg.scale_stale_after_s + 1.0)
    assert stale_snap.value_g is None
    assert stale_snap.status == "not_connected"

    # 3. Uncalibrated scale must return needs_calibration
    uncal = ScaleService(cfg, backend=SimulatedScaleBackend(), initial_calibration=None)
    for _ in range(10):
        uncal.process_sample(700000, "ok", sample_mono=now)
    uncal_snap = uncal.snapshot_for_scan(trigger_mono=now)
    assert uncal_snap.value_g is None
    assert uncal_snap.status == "needs_calibration"

    # 4. Browser upload must remain not_applicable
    upload_snap = not_applicable_snapshot()
    assert upload_snap.value_g is None
    assert upload_snap.status == "not_applicable"
    assert upload_snap.source == "not_applicable"