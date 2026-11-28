import time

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


def test_scale_stability_and_overload_and_disconnect() -> None:
    cfg = GeoPiConfig.from_env()
    svc = ScaleService(cfg, backend=SimulatedScaleBackend(), initial_calibration=_make_cal())

    now = time.monotonic()
    # Stable 200.0 g readings
    for _ in range(10):
        svc.process_sample(850000, "ok", sample_mono=now)
    st = svc.get_status()
    assert st.connected is True
    assert st.stability_status == "stable"
    assert st.reading_g == 200.0
    assert st.overload_status == "ok"

    # Noisy unstable readings (> 2g spread)
    for delta in (-4000, 4000, -3500, 3500, -4000, 4000, -3500, 3500, -4000, 4000):
        svc.process_sample(850000 + delta, "ok", sample_mono=now)
    st_unstable = svc.get_status()
    assert st_unstable.stability_status == "unstable"

    # Overload >= 850 g -> reading_g must be None
    for _ in range(10):
        svc.process_sample(1550000, "ok", sample_mono=now)  # 900g
    st_over = svc.get_status()
    assert st_over.overload_status == "overload"
    assert st_over.reading_g is None

    # Disconnected after consecutive timeouts -> reading_g must be None
    for _ in range(6):
        svc.process_sample(None, "timeout_dt_high", sample_mono=now)
    st_disc = svc.get_status()
    assert st_disc.connected is False
    assert st_disc.reading_g is None