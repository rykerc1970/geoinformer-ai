from __future__ import annotations

import json
import math
import statistics
import threading
import time
import uuid
from collections import deque
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from runtime.geopi.config import GeoPiConfig

try:
    import lgpio
except ImportError:
    lgpio = None

MAX_SCK_HIGH_NS = 50_000
ADC_SATURATION_LIMIT = 8_300_000


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def counts_to_grams(raw_counts: float, tare_offset_counts: float, scale_factor_counts_per_g: float) -> float:
    if scale_factor_counts_per_g == 0:
        raise ValueError("Calibration scale factor cannot be zero.")
    return (float(raw_counts) - float(tare_offset_counts)) / float(scale_factor_counts_per_g)


class ScaleBackend(Protocol):
    def open(self) -> None: ...
    def reset(self) -> None: ...
    def read_sample(self, timeout_s: float = 1.0) -> tuple[int | None, str]: ...
    def close(self) -> None: ...


class LgpioHX711Backend:
    def __init__(self, dt_bcm: int = 22, sck_bcm: int = 23) -> None:
        self.dt_bcm = int(dt_bcm)
        self.sck_bcm = int(sck_bcm)
        self._handle: int | None = None

    def open(self) -> None:
        if lgpio is None:
            raise RuntimeError("lgpio library is not available on this host.")
        if self._handle is not None:
            return
        h = lgpio.gpiochip_open(0)
        try:
            lgpio.gpio_claim_input(h, self.dt_bcm)
            lgpio.gpio_claim_output(h, self.sck_bcm, 0)
            self._handle = h
            self.reset()
        except Exception:
            lgpio.gpiochip_close(h)
            raise

    def reset(self) -> None:
        if self._handle is None or lgpio is None:
            return
        lgpio.gpio_write(self._handle, self.sck_bcm, 1)
        time.sleep(0.0002)
        lgpio.gpio_write(self._handle, self.sck_bcm, 0)
        time.sleep(0.15)

    def read_sample(self, timeout_s: float = 1.0) -> tuple[int | None, str]:
        if self._handle is None or lgpio is None:
            return None, "not_open"

        deadline = time.monotonic() + timeout_s
        while lgpio.gpio_read(self._handle, self.dt_bcm) == 1:
            if time.monotonic() > deadline:
                return None, "timeout_dt_high"
            time.sleep(0.001)

        value = 0
        for _ in range(24):
            t0 = time.perf_counter_ns()
            lgpio.gpio_write(self._handle, self.sck_bcm, 1)
            lgpio.gpio_write(self._handle, self.sck_bcm, 0)
            if (time.perf_counter_ns() - t0) > MAX_SCK_HIGH_NS:
                self.reset()
                return None, "timing_glitch"
            value = (value << 1) | lgpio.gpio_read(self._handle, self.dt_bcm)

        # 25th pulse = Channel A, Gain 128
        t0 = time.perf_counter_ns()
        lgpio.gpio_write(self._handle, self.sck_bcm, 1)
        lgpio.gpio_write(self._handle, self.sck_bcm, 0)
        if (time.perf_counter_ns() - t0) > MAX_SCK_HIGH_NS:
            self.reset()
            return None, "timing_glitch"

        if value & 0x800000:
            value -= 0x1000000
        return value, "ok"

    def close(self) -> None:
        if self._handle is not None and lgpio is not None:
            try:
                lgpio.gpiochip_close(self._handle)
            finally:
                self._handle = None


class SimulatedScaleBackend:
    """Deterministic HX711 backend for unit tests without GPIO hardware."""

    def __init__(self, default_counts: int = 653549) -> None:
        self._lock = threading.Lock()
        self.default_counts = int(default_counts)
        self.queue: deque[tuple[int | None, str]] = deque()
        self.opened = False

    def set_constant_counts(self, counts: int) -> None:
        with self._lock:
            self.default_counts = int(counts)

    def push_samples(self, items: list[tuple[int | None, str]]) -> None:
        with self._lock:
            self.queue.extend(items)

    def open(self) -> None:
        self.opened = True

    def reset(self) -> None:
        return

    def read_sample(self, timeout_s: float = 1.0) -> tuple[int | None, str]:
        with self._lock:
            if self.queue:
                return self.queue.popleft()
            return self.default_counts, "ok"

    def close(self) -> None:
        self.opened = False


@dataclass(frozen=True)
class ScaleCalibrationRecord:
    id: str
    version: int
    created_at: str
    updated_at: str
    active: bool
    operator_note: str
    load_cell_capacity_g: float
    hx711_channel: str
    hx711_gain: int
    hx711_rate_sps: int
    zero_offset_counts: float
    scale_factor_counts_per_g: float
    calibration_method: str
    driver_version: str
    reference_points_json: str
    repeatability_g: float | None
    linearity_error_g: float | None

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class ScaleStatus:
    connected: bool
    reading_g: float | None
    raw_counts: int | None
    stability_status: str
    sample_count: int
    spread_g: float | None
    stddev_g: float | None
    last_sample_at: str | None
    tare_valid: bool
    tare_offset_counts: float | None
    calibration_valid: bool
    calibration_version: int | None
    calibration_id: str | None
    overload_status: str
    configured_rate_sps: int
    dt_bcm: int
    sck_bcm: int
    last_error: str | None

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class MassSnapshot:
    value_g: float | None
    status: str
    source: str
    measured_at: str | None
    snapshot_age_ms: float | None
    raw_mean: float | None
    raw_stddev: float | None
    sample_count: int | None
    stability_metric: float | None
    tare_offset_counts: float | None
    calibration_id: str | None
    calibration_version: int | None

    def to_dict(self) -> dict:
        return asdict(self)


def load_legacy_calibration(path: Path, cfg: GeoPiConfig) -> ScaleCalibrationRecord | None:
    if not path.exists():
        return None
    data = json.loads(path.read_text(encoding="utf-8"))
    ts = str(data.get("calibrated_at") or _utc_now_iso())
    known_g = float(data["known_mass_g"])
    zero_counts = float(data["zero_offset_counts"])
    loaded_counts = float(data["loaded_mean_counts"])
    cpg = float(data["counts_per_gram"])
    ref_points = [
        {
            "known_mass_g": known_g,
            "raw_counts": loaded_counts,
            "measured_g": round((loaded_counts - zero_counts) / cpg, 3),
            "error_g": 0.0,
        }
    ]
    return ScaleCalibrationRecord(
        id=str(uuid.uuid5(uuid.NAMESPACE_URL, f"geopi-legacy-cal-{ts}")),
        version=1,
        created_at=ts,
        updated_at=ts,
        active=True,
        operator_note="Imported from Phase 1 verified HX711 calibration.",
        load_cell_capacity_g=cfg.load_cell_capacity_g,
        hx711_channel="A",
        hx711_gain=128,
        hx711_rate_sps=cfg.hx711_rate_sps,
        zero_offset_counts=zero_counts,
        scale_factor_counts_per_g=cpg,
        calibration_method="two_point_tare_plus_known_mass",
        driver_version="lgpio-hx711-v1",
        reference_points_json=json.dumps(ref_points),
        repeatability_g=float(data.get("zero_stddev_g", 0.0)),
        linearity_error_g=None,
    )


class ScaleService:
    def __init__(
        self,
        cfg: GeoPiConfig,
        backend: ScaleBackend | None = None,
        initial_calibration: ScaleCalibrationRecord | None = None,
        require_tare_after_start: bool = False,
    ) -> None:
        self.cfg = cfg
        self.backend: ScaleBackend = backend or LgpioHX711Backend(cfg.hx711_dt_bcm, cfg.hx711_sck_bcm)
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

        self._window: deque[int] = deque(maxlen=cfg.scale_window_size)
        self._connected = False
        self._consecutive_errors = 0
        self._last_sample_at_iso: str | None = None
        self._last_sample_mono: float | None = None
        self._last_raw_counts: int | None = None
        self._last_error: str | None = None

        self._calibration: ScaleCalibrationRecord | None = initial_calibration
        if initial_calibration is not None and not require_tare_after_start:
            self._tare_offset_counts: float | None = initial_calibration.zero_offset_counts
            self._tare_valid = True
        else:
            self._tare_offset_counts = None
            self._tare_valid = False

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        try:
            self.backend.open()
            with self._lock:
                self._connected = True
                self._last_error = None
        except Exception as exc:
            with self._lock:
                self._connected = False
                self._last_error = f"HX711 init failed: {exc}"
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run_loop, name="geopi-hx711-reader", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None
        self.backend.close()

    def reconfigure_pins(self, dt_bcm: int, sck_bcm: int) -> None:
        """Re-open the real HX711 backend on new BCM pins (in memory only, not persisted)."""
        if not isinstance(self.backend, LgpioHX711Backend):
            raise ValueError("Pin changes are only supported on the real HX711 backend.")
        self.stop()
        self.backend = LgpioHX711Backend(int(dt_bcm), int(sck_bcm))
        self.start()

    def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            if not self._connected:
                try:
                    self.backend.open()
                    with self._lock:
                        self._connected = True
                        self._consecutive_errors = 0
                        self._last_error = None
                except Exception as exc:
                    with self._lock:
                        self._last_error = f"HX711 reconnect failed: {exc}"
                    self._stop_event.wait(1.0)
                    continue

            val, status = self.backend.read_sample(timeout_s=0.6)
            self.process_sample(val, status)
            if status == "timing_glitch":
                for _ in range(2):
                    if self._stop_event.is_set():
                        break
                    self.backend.read_sample(timeout_s=0.4)
            elif status != "ok":
                self._stop_event.wait(0.05)

    def process_sample(self, value: int | None, status: str, sample_mono: float | None = None, sample_iso: str | None = None) -> None:
        now_m = time.monotonic() if sample_mono is None else sample_mono
        now_i = _utc_now_iso() if sample_iso is None else sample_iso
        with self._lock:
            if status == "ok" and value is not None:
                self._connected = True
                self._consecutive_errors = 0
                self._last_error = None
                self._last_raw_counts = int(value)
                self._last_sample_mono = now_m
                self._last_sample_at_iso = now_i
                self._window.append(int(value))
            elif status == "timing_glitch":
                self._last_error = "Transient GPIO timing glitch; resynced HX711."
            else:
                self._consecutive_errors += 1
                self._last_error = f"HX711 read error: {status}"
                if self._consecutive_errors >= 5:
                    self._connected = False
                    self._window.clear()

    def _compute_unlocked(self, now_mono: float) -> tuple[ScaleStatus, float | None, float | None]:
        cal = self._calibration
        cal_valid = cal is not None and cal.scale_factor_counts_per_g != 0
        cal_ver = cal.version if cal is not None else None
        cal_id = cal.id if cal is not None else None

        stale = (
            self._last_sample_mono is None
            or (now_mono - self._last_sample_mono) > self.cfg.scale_stale_after_s
        )
        connected = self._connected and not stale
        n = len(self._window)

        if not connected or n == 0:
            st = ScaleStatus(
                connected=False,
                reading_g=None,
                raw_counts=self._last_raw_counts,
                stability_status="disconnected",
                sample_count=n,
                spread_g=None,
                stddev_g=None,
                last_sample_at=self._last_sample_at_iso,
                tare_valid=self._tare_valid,
                tare_offset_counts=self._tare_offset_counts,
                calibration_valid=cal_valid,
                calibration_version=cal_ver,
                calibration_id=cal_id,
                overload_status="unknown",
                configured_rate_sps=self.cfg.hx711_rate_sps,
                dt_bcm=self.cfg.hx711_dt_bcm,
                sck_bcm=self.cfg.hx711_sck_bcm,
                last_error=self._last_error or ("No fresh HX711 samples." if stale else None),
            )
            return st, None, None

        samples = list(self._window)
        raw_mean = statistics.mean(samples)
        raw_stddev = statistics.stdev(samples) if n > 1 else 0.0
        raw_spread = float(max(samples) - min(samples))
        adc_saturated = any(abs(s) >= ADC_SATURATION_LIMIT for s in samples)

        if not cal_valid or cal is None:
            st = ScaleStatus(
                connected=True,
                reading_g=None,
                raw_counts=self._last_raw_counts,
                stability_status="uncalibrated",
                sample_count=n,
                spread_g=None,
                stddev_g=None,
                last_sample_at=self._last_sample_at_iso,
                tare_valid=self._tare_valid,
                tare_offset_counts=self._tare_offset_counts,
                calibration_valid=False,
                calibration_version=None,
                calibration_id=None,
                overload_status="overload" if adc_saturated else "ok",
                configured_rate_sps=self.cfg.hx711_rate_sps,
                dt_bcm=self.cfg.hx711_dt_bcm,
                sck_bcm=self.cfg.hx711_sck_bcm,
                last_error=self._last_error,
            )
            return st, raw_mean, raw_stddev

        offset = self._tare_offset_counts if self._tare_valid and self._tare_offset_counts is not None else cal.zero_offset_counts
        cpg = cal.scale_factor_counts_per_g
        grams = counts_to_grams(raw_mean, offset, cpg)
        stddev_g = raw_stddev / abs(cpg)
        spread_g = raw_spread / abs(cpg)

        overloaded = adc_saturated or grams >= self.cfg.overload_limit_g or grams <= -self.cfg.load_cell_capacity_g
        overload_status = "overload" if overloaded else "ok"

        if overloaded:
            stability_status = "overload"
            reading_out = None
        elif not self._tare_valid:
            stability_status = "needs_tare"
            reading_out = None
        elif n < min(5, self.cfg.scale_window_size):
            stability_status = "warming_up"
            reading_out = round(grams, 2)
        elif stddev_g <= self.cfg.scale_stability_max_stddev_g and spread_g <= self.cfg.scale_stability_max_spread_g:
            stability_status = "stable"
            reading_out = round(grams, 2)
        else:
            stability_status = "unstable"
            reading_out = round(grams, 2)

        st = ScaleStatus(
            connected=True,
            reading_g=reading_out,
            raw_counts=self._last_raw_counts,
            stability_status=stability_status,
            sample_count=n,
            spread_g=round(spread_g, 3),
            stddev_g=round(stddev_g, 3),
            last_sample_at=self._last_sample_at_iso,
            tare_valid=self._tare_valid,
            tare_offset_counts=round(self._tare_offset_counts, 2) if self._tare_offset_counts is not None else None,
            calibration_valid=True,
            calibration_version=cal.version,
            calibration_id=cal.id,
            overload_status=overload_status,
            configured_rate_sps=self.cfg.hx711_rate_sps,
            dt_bcm=self.cfg.hx711_dt_bcm,
            sck_bcm=self.cfg.hx711_sck_bcm,
            last_error=self._last_error,
        )
        return st, raw_mean, raw_stddev

    def get_status(self) -> ScaleStatus:
        with self._lock:
            st, _, _ = self._compute_unlocked(time.monotonic())
            return st

    def tare(self, confirm: bool, allow_pan_shift: bool = False) -> ScaleStatus:
        if not confirm:
            raise ValueError("Operator confirmation is required to tare the scale.")
        with self._lock:
            st, raw_mean, _ = self._compute_unlocked(time.monotonic())
            if not st.connected or raw_mean is None:
                raise RuntimeError("Scale is disconnected — cannot tare.")
            if st.overload_status == "overload":
                raise ValueError("Scale is overloaded — remove load before taring.")
            if st.sample_count < min(5, self.cfg.scale_window_size) or (
                st.stddev_g is not None and st.stddev_g > self.cfg.scale_stability_max_stddev_g
            ) or (
                st.spread_g is not None and st.spread_g > self.cfg.scale_stability_max_spread_g
            ):
                raise ValueError("Scale readings are unstable — wait for the pan to settle before taring.")

            # Prevent silent zeroing if a specimen is resting on an already-tared pan
            if not allow_pan_shift and self._calibration is not None and self._tare_valid and self._tare_offset_counts is not None:
                current_net_g = counts_to_grams(raw_mean, self._tare_offset_counts, self._calibration.scale_factor_counts_per_g)
                if abs(current_net_g) > 15.0:
                    raise ValueError(
                        f"Platform appears loaded ({current_net_g:.1f} g) — remove the specimen before taring."
                    )

            self._tare_offset_counts = float(raw_mean)
            self._tare_valid = True
            new_st, _, _ = self._compute_unlocked(time.monotonic())
            return new_st

    def calibrate_with_known_mass(
        self,
        known_mass_g: float,
        confirm: bool,
        operator_note: str = "",
        zero_offset_counts_override: float | None = None,
    ) -> ScaleCalibrationRecord:
        if not confirm:
            raise ValueError("Operator confirmation is required to save a new calibration.")
        if not (0.5 <= known_mass_g <= self.cfg.overload_limit_g):
            raise ValueError(f"Known reference mass must be between 0.5 g and {self.cfg.overload_limit_g} g.")

        with self._lock:
            st, raw_mean, raw_stddev = self._compute_unlocked(time.monotonic())
            if not st.connected or raw_mean is None:
                raise RuntimeError("Scale is disconnected — cannot calibrate.")
            if st.sample_count < min(5, self.cfg.scale_window_size):
                raise ValueError("Not enough HX711 samples yet — wait 1 second and retry.")
            if self._calibration is not None and st.stddev_g is not None and st.stddev_g > self.cfg.scale_stability_max_stddev_g:
                raise ValueError("Readings are unstable — stabilize the reference mass before calibrating.")

            zero_offset = (
                float(zero_offset_counts_override)
                if zero_offset_counts_override is not None
                else (float(self._tare_offset_counts) if self._tare_offset_counts is not None else None)
            )
            if zero_offset is None:
                raise ValueError("Tare the empty pan first before placing the calibration reference mass.")

            delta = raw_mean - zero_offset
            if abs(delta) < 500.0:
                raise ValueError("Raw ADC delta is too small (<500 counts); verify reference mass and wiring.")

            cpg = delta / float(known_mass_g)
            next_ver = (self._calibration.version + 1) if self._calibration is not None else 1
            now_iso = _utc_now_iso()
            repeat_g = round((raw_stddev or 0.0) / abs(cpg), 4)
            ref_points = [
                {
                    "known_mass_g": float(known_mass_g),
                    "raw_counts": round(raw_mean, 2),
                    "measured_g": round((raw_mean - zero_offset) / cpg, 3),
                    "error_g": 0.0,
                }
            ]
            rec = ScaleCalibrationRecord(
                id=str(uuid.uuid4()),
                version=next_ver,
                created_at=now_iso,
                updated_at=now_iso,
                active=True,
                operator_note=operator_note.strip() or f"Guided calibration with {known_mass_g:.1f} g reference mass.",
                load_cell_capacity_g=self.cfg.load_cell_capacity_g,
                hx711_channel="A",
                hx711_gain=128,
                hx711_rate_sps=self.cfg.hx711_rate_sps,
                zero_offset_counts=round(zero_offset, 2),
                scale_factor_counts_per_g=cpg,
                calibration_method="two_point_tare_plus_known_mass",
                driver_version="lgpio-hx711-v1",
                reference_points_json=json.dumps(ref_points),
                repeatability_g=repeat_g,
                linearity_error_g=None,
            )
            self._calibration = rec
            self._tare_offset_counts = rec.zero_offset_counts
            self._tare_valid = True
            return rec

    def set_active_calibration(self, rec: ScaleCalibrationRecord) -> None:
        with self._lock:
            self._calibration = rec
            if self._tare_offset_counts is None:
                self._tare_offset_counts = rec.zero_offset_counts
                self._tare_valid = True

    def snapshot_for_scan(self, trigger_mono: float | None = None) -> MassSnapshot:
        now_m = time.monotonic() if trigger_mono is None else trigger_mono
        with self._lock:
            st, raw_mean, raw_stddev = self._compute_unlocked(now_m)
            age_ms = (
                round(max(0.0, (now_m - self._last_sample_mono) * 1000.0), 2)
                if self._last_sample_mono is not None
                else None
            )

            if not st.connected:
                return MassSnapshot(
                    value_g=None,
                    status="not_connected",
                    source="hx711",
                    measured_at=st.last_sample_at,
                    snapshot_age_ms=age_ms,
                    raw_mean=None,
                    raw_stddev=None,
                    sample_count=st.sample_count,
                    stability_metric=None,
                    tare_offset_counts=st.tare_offset_counts,
                    calibration_id=st.calibration_id,
                    calibration_version=st.calibration_version,
                )

            if st.overload_status == "overload":
                return MassSnapshot(
                    value_g=None,
                    status="overload",
                    source="hx711",
                    measured_at=st.last_sample_at,
                    snapshot_age_ms=age_ms,
                    raw_mean=round(raw_mean, 2) if raw_mean is not None else None,
                    raw_stddev=round(raw_stddev, 2) if raw_stddev is not None else None,
                    sample_count=st.sample_count,
                    stability_metric=st.stddev_g,
                    tare_offset_counts=st.tare_offset_counts,
                    calibration_id=st.calibration_id,
                    calibration_version=st.calibration_version,
                )

            if not st.calibration_valid:
                return MassSnapshot(
                    value_g=None,
                    status="needs_calibration",
                    source="hx711",
                    measured_at=st.last_sample_at,
                    snapshot_age_ms=age_ms,
                    raw_mean=round(raw_mean, 2) if raw_mean is not None else None,
                    raw_stddev=round(raw_stddev, 2) if raw_stddev is not None else None,
                    sample_count=st.sample_count,
                    stability_metric=None,
                    tare_offset_counts=st.tare_offset_counts,
                    calibration_id=None,
                    calibration_version=None,
                )

            if not st.tare_valid:
                return MassSnapshot(
                    value_g=None,
                    status="needs_tare",
                    source="hx711",
                    measured_at=st.last_sample_at,
                    snapshot_age_ms=age_ms,
                    raw_mean=round(raw_mean, 2) if raw_mean is not None else None,
                    raw_stddev=round(raw_stddev, 2) if raw_stddev is not None else None,
                    sample_count=st.sample_count,
                    stability_metric=st.stddev_g,
                    tare_offset_counts=None,
                    calibration_id=st.calibration_id,
                    calibration_version=st.calibration_version,
                )

            if st.stability_status != "stable" or st.reading_g is None:
                return MassSnapshot(
                    value_g=None,
                    status="unstable",
                    source="hx711",
                    measured_at=st.last_sample_at,
                    snapshot_age_ms=age_ms,
                    raw_mean=round(raw_mean, 2) if raw_mean is not None else None,
                    raw_stddev=round(raw_stddev, 2) if raw_stddev is not None else None,
                    sample_count=st.sample_count,
                    stability_metric=st.stddev_g,
                    tare_offset_counts=st.tare_offset_counts,
                    calibration_id=st.calibration_id,
                    calibration_version=st.calibration_version,
                )

            return MassSnapshot(
                value_g=st.reading_g,
                status="stable",
                source="hx711",
                measured_at=st.last_sample_at,
                snapshot_age_ms=age_ms,
                raw_mean=round(raw_mean, 2) if raw_mean is not None else None,
                raw_stddev=round(raw_stddev, 2) if raw_stddev is not None else None,
                sample_count=st.sample_count,
                stability_metric=st.stddev_g,
                tare_offset_counts=st.tare_offset_counts,
                calibration_id=st.calibration_id,
                calibration_version=st.calibration_version,
            )


def not_applicable_snapshot() -> MassSnapshot:
    return MassSnapshot(
        value_g=None,
        status="not_applicable",
        source="not_applicable",
        measured_at=None,
        snapshot_age_ms=None,
        raw_mean=None,
        raw_stddev=None,
        sample_count=None,
        stability_metric=None,
        tare_offset_counts=None,
        calibration_id=None,
        calibration_version=None,
    )