#!/usr/bin/env python3
import json
import statistics
import time
from pathlib import Path
import lgpio

DT_BCM = 22   # Physical Pin 15
SCK_BCM = 23  # Physical Pin 16
MAX_SCK_HIGH_NS = 50_000


def reset_hx711(h: int) -> None:
    lgpio.gpio_write(h, SCK_BCM, 1)
    time.sleep(0.0002)
    lgpio.gpio_write(h, SCK_BCM, 0)
    time.sleep(0.15)


def read_raw_sample(h: int, timeout_s: float = 1.0) -> tuple[int | None, str]:
    deadline = time.monotonic() + timeout_s
    while lgpio.gpio_read(h, DT_BCM) == 1:
        if time.monotonic() > deadline:
            return None, "timeout_dt_high"
        time.sleep(0.001)

    value = 0
    for _ in range(24):
        t0 = time.perf_counter_ns()
        lgpio.gpio_write(h, SCK_BCM, 1)
        lgpio.gpio_write(h, SCK_BCM, 0)
        if (time.perf_counter_ns() - t0) > MAX_SCK_HIGH_NS:
            reset_hx711(h)
            return None, "timing_glitch"
        value = (value << 1) | lgpio.gpio_read(h, DT_BCM)

    t0 = time.perf_counter_ns()
    lgpio.gpio_write(h, SCK_BCM, 1)
    lgpio.gpio_write(h, SCK_BCM, 0)
    if (time.perf_counter_ns() - t0) > MAX_SCK_HIGH_NS:
        reset_hx711(h)
        return None, "timing_glitch"

    if value & 0x800000:
        value -= 0x1000000
    return value, "ok"


def read_clean_window(h: int, count: int = 30) -> tuple[float, float]:
    vals = []
    while len(vals) < count:
        v, status = read_raw_sample(h)
        if status == "ok" and v is not None:
            vals.append(v)
        elif status == "timing_glitch":
            for _ in range(2):
                read_raw_sample(h)
    return statistics.mean(vals), (statistics.stdev(vals) if len(vals) > 1 else 0.0)


def main() -> None:
    h = lgpio.gpiochip_open(0)
    try:
        lgpio.gpio_claim_input(h, DT_BCM)
        lgpio.gpio_claim_output(h, SCK_BCM, 0)
        reset_hx711(h)
        print("Warming up HX711 (20 samples)...")
        for _ in range(20):
            read_raw_sample(h)

        input("\n1) Keep the scale pan EMPTY, then press Enter to TARE...")
        zero_offset, zero_std = read_clean_window(h, count=30)
        print(f"   Tare zero_offset = {zero_offset:.1f} counts (stddev={zero_std:.1f})")

        raw_g = input("\n2) Place a KNOWN reference mass (e.g. 100, 200, 500) on the pan center,\n"
                      "   enter its exact mass in grams, and press Enter: ").strip()
        known_g = float(raw_g)
        if known_g <= 0:
            raise ValueError("Known mass must be > 0 g")

        loaded_mean, loaded_std = read_clean_window(h, count=30)
        delta = loaded_mean - zero_offset
        print(f"   Loaded mean = {loaded_mean:.1f} counts (stddev={loaded_std:.1f}), delta = {delta:+.1f}")

        if abs(delta) < 1000:
            print("\nERROR: Raw counts barely moved (<1000 counts)!")
            print("-> Check that the load cell isn't resting flat against the wood (needs spacer clearance)")
            print("   and check your E+/E-/A+/A- wiring pairs on J1.")
            return

        counts_per_gram = delta / known_g
        cal = {
            "dt_bcm": DT_BCM,
            "sck_bcm": SCK_BCM,
            "zero_offset_counts": zero_offset,
            "known_mass_g": known_g,
            "loaded_mean_counts": loaded_mean,
            "counts_per_gram": counts_per_gram,
            "zero_stddev_g": zero_std / abs(counts_per_gram),
            "calibrated_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        }
        out = Path("runtime/hx711_cal_test.json")
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(cal, indent=2), encoding="utf-8")

        print(f"\nCalibration saved to {out}")
        print(f"   Scale factor = {counts_per_gram:.3f} counts/g | Noise floor ~ {cal['zero_stddev_g']:.3f} g")
        print("\n3) Live readout (remove weight to verify ~0.0g, put back on to verify accuracy; Ctrl+C to stop):")

        buf = []
        while True:
            v, status = read_raw_sample(h)
            if status != "ok" or v is None:
                if status == "timing_glitch":
                    for _ in range(2):
                        read_raw_sample(h)
                continue
            grams = (v - zero_offset) / counts_per_gram
            buf.append(grams)
            if len(buf) > 10:
                buf.pop(0)
            avg_g = statistics.mean(buf)
            sd_g = statistics.stdev(buf) if len(buf) > 1 else 0.0
            print(f"   mass = {avg_g:7.2f} g | inst = {grams:7.2f} g | 10-sample sd = {sd_g:.3f} g | raw = {v}")
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        lgpio.gpiochip_close(h)


if __name__ == "__main__":
    main()
