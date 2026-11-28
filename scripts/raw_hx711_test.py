#!/usr/bin/env python3
import argparse
import statistics
import time
import lgpio

DT_BCM = 22   # Physical Pin 15
SCK_BCM = 23  # Physical Pin 16
MAX_SCK_HIGH_NS = 50_000


def reset_hx711(h: int) -> None:
    lgpio.gpio_write(h, SCK_BCM, 1)
    time.sleep(0.0002)  # >60 us resets HX711 cleanly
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
            return None, "timing_glitch_resynced"
        value = (value << 1) | lgpio.gpio_read(h, DT_BCM)

    t0 = time.perf_counter_ns()
    lgpio.gpio_write(h, SCK_BCM, 1)
    lgpio.gpio_write(h, SCK_BCM, 0)
    if (time.perf_counter_ns() - t0) > MAX_SCK_HIGH_NS:
        reset_hx711(h)
        return None, "timing_glitch_resynced"

    if value & 0x800000:
        value -= 0x1000000
    return value, "ok"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--baseline-n", type=int, default=30)
    parser.add_argument("--watch-sec", type=int, default=15)
    args = parser.parse_args()

    h = lgpio.gpiochip_open(0)
    try:
        lgpio.gpio_claim_input(h, DT_BCM)
        lgpio.gpio_claim_output(h, SCK_BCM, 0)
        reset_hx711(h)
        print("Warming up HX711 (20 samples)...")
        for _ in range(20):
            read_raw_sample(h, timeout_s=1.0)

        print(f"Collecting {args.baseline_n} unloaded baseline samples (don't touch beam)...")
        samples = []
        while len(samples) < args.baseline_n:
            val, status = read_raw_sample(h, timeout_s=1.0)
            if status == "ok" and val is not None:
                samples.append(val)

        mean_val = statistics.mean(samples)
        std_val = statistics.stdev(samples)
        ptp = max(samples) - min(samples)
        print(f"Baseline mean : {mean_val:.1f} counts")
        print(f"StdDev        : {std_val:.1f} counts | Peak-to-peak: {ptp} counts")

        print(f"\nLive stream ({args.watch_sec}s) — overhang '1kg ↓' over desk edge & press GENTLY:")
        t_end = time.monotonic() + args.watch_sec
        while time.monotonic() < t_end:
            val, status = read_raw_sample(h, timeout_s=1.0)
            if status == "ok" and val is not None:
                print(f"  raw={val:10d} | delta={val - mean_val:+10.1f}")
            else:
                print(f"  [{status}]")
                for _ in range(2):
                    read_raw_sample(h, timeout_s=1.0)
    finally:
        lgpio.gpiochip_close(h)


if __name__ == "__main__":
    main()
