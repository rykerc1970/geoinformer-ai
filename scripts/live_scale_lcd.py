#!/usr/bin/env python3
import json
import select
import statistics
import sys
import time
from collections import deque
from pathlib import Path
import lgpio

# HX711 pins (Pins 15, 16)
DT_BCM = 22
SCK_BCM = 23
MAX_SCK_HIGH_NS = 50_000

# 16x2 LCD 4-bit pins (Pins 29, 31, 32, 33, 35, 37)
LCD_RS = 5
LCD_E = 6
LCD_D4 = 12
LCD_D5 = 13
LCD_D6 = 19
LCD_D7 = 26
LCD_DATA_PINS = (LCD_D4, LCD_D5, LCD_D6, LCD_D7)

CAL_PATH = Path("runtime/hx711_cal_test.json")
OVERLOAD_G = 900.0
STABLE_SD_G = 0.25


def lcd_pulse_enable(h: int) -> None:
    lgpio.gpio_write(h, LCD_E, 0)
    time.sleep(0.00005)
    lgpio.gpio_write(h, LCD_E, 1)
    time.sleep(0.00005)
    lgpio.gpio_write(h, LCD_E, 0)
    time.sleep(0.0001)


def lcd_write_nibble(h: int, nibble: int) -> None:
    for idx, pin in enumerate(LCD_DATA_PINS):
        lgpio.gpio_write(h, pin, (nibble >> idx) & 1)
    lcd_pulse_enable(h)


def lcd_send(h: int, value: int, is_data: bool) -> None:
    lgpio.gpio_write(h, LCD_RS, 1 if is_data else 0)
    lcd_write_nibble(h, (value >> 4) & 0x0F)
    lcd_write_nibble(h, value & 0x0F)
    if not is_data and value in (0x01, 0x02):
        time.sleep(0.002)


def lcd_init(h: int) -> None:
    for pin in (LCD_RS, LCD_E, *LCD_DATA_PINS):
        lgpio.gpio_claim_output(h, pin, 0)
    time.sleep(0.05)
    lgpio.gpio_write(h, LCD_RS, 0)
    for nib, delay in ((0x03, 0.005), (0x03, 0.001), (0x03, 0.001), (0x02, 0.001)):
        lcd_write_nibble(h, nib)
        time.sleep(delay)
    lcd_send(h, 0x28, False)  # 4-bit, 2 lines, 5x8 font
    lcd_send(h, 0x0C, False)  # Display ON, cursor OFF
    lcd_send(h, 0x06, False)  # Entry mode increment
    lcd_send(h, 0x01, False)  # Clear


def lcd_show(h: int, line1: str, line2: str) -> None:
    lcd_send(h, 0x80, False)
    for ch in line1.ljust(16)[:16]:
        lcd_send(h, ord(ch), True)
    lcd_send(h, 0xC0, False)
    for ch in line2.ljust(16)[:16]:
        lcd_send(h, ord(ch), True)


def reset_hx711(h: int) -> None:
    lgpio.gpio_write(h, SCK_BCM, 1)
    time.sleep(0.0002)
    lgpio.gpio_write(h, SCK_BCM, 0)
    time.sleep(0.15)


def read_raw_sample(h: int, timeout_s: float = 1.0) -> tuple[int | None, str]:
    deadline = time.monotonic() + timeout_s
    while lgpio.gpio_read(h, DT_BCM) == 1:
        if time.monotonic() > deadline:
            return None, "timeout"
        time.sleep(0.001)

    value = 0
    for _ in range(24):
        t0 = time.perf_counter_ns()
        lgpio.gpio_write(h, SCK_BCM, 1)
        lgpio.gpio_write(h, SCK_BCM, 0)
        if (time.perf_counter_ns() - t0) > MAX_SCK_HIGH_NS:
            reset_hx711(h)
            return None, "glitch"
        value = (value << 1) | lgpio.gpio_read(h, DT_BCM)

    t0 = time.perf_counter_ns()
    lgpio.gpio_write(h, SCK_BCM, 1)
    lgpio.gpio_write(h, SCK_BCM, 0)
    if (time.perf_counter_ns() - t0) > MAX_SCK_HIGH_NS:
        reset_hx711(h)
        return None, "glitch"

    if value & 0x800000:
        value -= 0x1000000
    return value, "ok"


def do_tare(h: int) -> float:
    vals = []
    while len(vals) < 20:
        v, status = read_raw_sample(h)
        if status == "ok" and v is not None:
            vals.append(v)
        elif status == "glitch":
            for _ in range(2):
                read_raw_sample(h)
    return statistics.mean(vals)


def main() -> None:
    if not CAL_PATH.exists():
        print("Calibration file not found. Run python3 scripts/scale_calibrate_test.py first.")
        return

    cal = json.loads(CAL_PATH.read_text(encoding="utf-8"))
    zero_offset = float(cal["zero_offset_counts"])
    cpg = float(cal["counts_per_gram"])

    h = lgpio.gpiochip_open(0)
    try:
        lcd_init(h)
        lcd_show(h, "GeoInformer AI", "Warming scale...")

        lgpio.gpio_claim_input(h, DT_BCM)
        lgpio.gpio_claim_output(h, SCK_BCM, 0)
        reset_hx711(h)
        for _ in range(15):
            read_raw_sample(h)

        ans = input("Make sure pan is EMPTY and press Enter to Tare (or 'skip'): ").strip().lower()
        if ans != "skip":
            lcd_show(h, "Taring scale...", "Keep pan empty")
            zero_offset = do_tare(h)
            cal["zero_offset_counts"] = zero_offset
            CAL_PATH.write_text(json.dumps(cal, indent=2), encoding="utf-8")

        print("Live Scale + LCD running (type 't' + Enter to Tare, Ctrl+C to stop):")
        buf: deque[float] = deque(maxlen=10)
        last_display = ("", "")
        last_lcd_t = 0.0

        while True:
            if select.select([sys.stdin], [], [], 0)[0]:
                if sys.stdin.readline().strip().lower() == "t":
                    lcd_show(h, "Taring scale...", "Keep pan empty")
                    zero_offset = do_tare(h)
                    cal["zero_offset_counts"] = zero_offset
                    CAL_PATH.write_text(json.dumps(cal, indent=2), encoding="utf-8")
                    buf.clear()

            v, status = read_raw_sample(h)
            if status != "ok" or v is None:
                if status == "glitch":
                    for _ in range(2):
                        read_raw_sample(h)
                continue

            buf.append((v - zero_offset) / cpg)
            if len(buf) < 8:
                state = "WAIT"
                avg_g = statistics.mean(buf)
                sd_g = 0.0
            else:
                avg_g = statistics.mean(buf)
                sd_g = statistics.stdev(buf)
                if abs(avg_g) > OVERLOAD_G:
                    state = "OVERLOAD"
                elif sd_g <= STABLE_SD_G:
                    state = "STABLE"
                else:
                    state = "UNSTABLE"

            sys.stdout.write(f"\r  [{state:8s}]  {avg_g:7.1f} g   (sd={sd_g:5.2f} g)   ")
            sys.stdout.flush()

            now = time.monotonic()
            if now - last_lcd_t >= 0.25:
                l1 = f"Scale: {state:9s}"
                l2 = "OVERLOAD (>900g)" if state == "OVERLOAD" else f"{avg_g:7.1f} g"
                if (l1, l2) != last_display:
                    lcd_show(h, l1, l2)
                    last_display = (l1, l2)
                last_lcd_t = now
    except KeyboardInterrupt:
        lcd_show(h, "Scale stopped", "")
        print("\nStopped.")
    finally:
        lgpio.gpiochip_close(h)


if __name__ == "__main__":
    main()
