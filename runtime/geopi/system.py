from __future__ import annotations

import os
import shutil
import socket
import subprocess
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from runtime.geopi.health import _read_cpu_temp_c, _read_throttled, _read_uptime_s


def _read_cpu_times() -> list[tuple[int, int]]:
    out = []
    try:
        for line in Path("/proc/stat").read_text().splitlines():
            if line.startswith("cpu"):
                f = line.split()
                vals = [int(x) for x in f[1:]]
                idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
                out.append((sum(vals), idle))
    except Exception:
        pass
    return out  # index 0 = total, rest = per core


def _cpu_usage() -> tuple[float | None, list[float]]:
    a = _read_cpu_times()
    time.sleep(0.2)
    b = _read_cpu_times()
    if not a or len(a) != len(b):
        return None, []
    pct = []
    for (t0, i0), (t1, i1) in zip(a, b):
        dt = t1 - t0
        pct.append(round(100.0 * (1 - (i1 - i0) / dt), 1) if dt > 0 else 0.0)
    return pct[0], pct[1:]


def _meminfo() -> dict[str, int]:
    info: dict[str, int] = {}
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            k, v = line.split(":", 1)
            info[k] = int(v.split()[0])  # kB
    except Exception:
        pass
    return info


def _mb(kb: int | None) -> float | None:
    return round(kb / 1024.0, 1) if kb is not None else None


def _net_interfaces() -> list[dict]:
    rows = []
    try:
        for line in Path("/proc/net/dev").read_text().splitlines()[2:]:
            name, data = line.split(":", 1)
            name = name.strip()
            if name == "lo":
                continue
            f = data.split()
            rows.append({"name": name, "ip": None, "rx_kb": round(int(f[0]) / 1024, 1), "tx_kb": round(int(f[8]) / 1024, 1)})
    except Exception:
        return rows
    ip_exe = shutil.which("ip")
    if ip_exe:
        try:
            out = subprocess.run([ip_exe, "-4", "-o", "addr", "show"], capture_output=True, text=True, timeout=3).stdout
            ips = {}
            for line in out.splitlines():
                f = line.split()
                ips[f[1]] = f[3].split("/")[0]
            for r in rows:
                r["ip"] = ips.get(r["name"])
        except Exception:
            pass
    return rows


def _top_processes(limit: int = 8) -> list[dict]:
    try:
        out = subprocess.run(
            ["ps", "-eo", "pid,comm,%cpu,%mem,rss", "--sort=-%cpu"], capture_output=True, text=True, timeout=3
        ).stdout.splitlines()[1 : limit + 1]
    except Exception:
        return []
    rows = []
    for line in out:
        f = line.split(None, 4)
        if len(f) < 5:
            continue
        try:
            rows.append({"pid": int(f[0]), "name": f[1], "cpu_percent": float(f[2]), "mem_percent": float(f[3]),
                         "mem_mb": round(int(f[4]) / 1024.0, 1)})
        except ValueError:
            continue
    return rows


def collect_system_monitor(data_root: Path) -> dict:
    cpu, per_core = _cpu_usage()
    mem = _meminfo()
    total = mem.get("MemTotal")
    avail = mem.get("MemAvailable")
    used = (total - avail) if total is not None and avail is not None else None
    swap_t = mem.get("SwapTotal")
    swap_u = (swap_t - mem.get("SwapFree", 0)) if swap_t is not None else None
    try:
        du = shutil.disk_usage(str(data_root if data_root.exists() else "/"))
        disk = (du.total, du.used, du.free)
    except Exception:
        disk = None
    try:
        load = tuple(round(x, 2) for x in os.getloadavg())
    except OSError:
        load = None
    freq = None
    try:
        freq = round(int(Path("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq").read_text()) / 1000.0)
    except Exception:
        pass
    thr = _read_throttled() or {}
    return {
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "hostname": socket.gethostname(),
        "uptime_seconds": _read_uptime_s(),
        "cpu_percent": cpu,
        "cpu_per_core": per_core,
        "cpu_temp_c": _read_cpu_temp_c(),
        "cpu_freq_mhz": freq,
        "load_avg": list(load) if load else None,
        "throttled_raw": thr.get("raw"),
        "undervoltage_now": bool(thr.get("undervoltage_now", False)),
        "throttled_now": bool(thr.get("throttled_now", False)),
        "mem_total_mb": _mb(total),
        "mem_used_mb": _mb(used),
        "mem_available_mb": _mb(avail),
        "mem_percent": round(100.0 * used / total, 1) if used is not None and total else None,
        "swap_total_mb": _mb(swap_t),
        "swap_used_mb": _mb(swap_u),
        "disk_total_gb": round(disk[0] / 1e9, 2) if disk else None,
        "disk_used_gb": round(disk[1] / 1e9, 2) if disk else None,
        "disk_free_gb": round(disk[2] / 1e9, 2) if disk else None,
        "disk_percent": round(100.0 * disk[1] / disk[0], 1) if disk else None,
        "net_interfaces": _net_interfaces(),
        "processes": _top_processes(),
    }


POWER_CONFIRM = "CONFIRM_POWER_ACTION"
_POWER_CMDS = {"reboot": "reboot", "poweroff": "poweroff"}


def schedule_power_action(action: str, delay_s: float = 3.0) -> str:
    """Run reboot/poweroff after a short delay so the HTTP response gets out first."""
    verb = _POWER_CMDS[action]
    sudo = shutil.which("sudo")
    systemctl = shutil.which("systemctl")
    if systemctl is None:
        raise RuntimeError("systemctl is not available on this host.")
    cmd = ([sudo, "-n"] if sudo else []) + [systemctl, verb]

    def _run() -> None:
        time.sleep(delay_s)
        subprocess.run(cmd, check=False, timeout=30)

    threading.Thread(target=_run, name=f"geopi-power-{verb}", daemon=True).start()
    return f"Pi will {verb} in about {int(delay_s)} seconds."
