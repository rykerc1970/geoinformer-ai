from __future__ import annotations

import platform
import subprocess
from pathlib import Path

from runtime.geopi.camera import CameraService
from runtime.geopi.config import GeoPiConfig
from runtime.geopi.database import Database
from runtime.geopi.decision import DecisionGate
from runtime.geopi.inference import InferenceEngine
from runtime.geopi.scale import ScaleService
from runtime.geopi.storage import MediaStorage


def _read_cpu_temp_c() -> float | None:
    try:
        raw = Path("/sys/class/thermal/thermal_zone0/temp").read_text(encoding="utf-8").strip()
        return round(int(raw) / 1000.0, 1)
    except Exception:
        return None


def _read_throttled() -> dict:
    try:
        out = subprocess.check_output(["vcgencmd", "get_throttled"], text=True, stderr=subprocess.STDOUT).strip()
        val_str = out.split("=")[-1]
        val = int(val_str, 16)
        return {
            "raw": out,
            "undervoltage_now": bool(val & 0x1),
            "throttled_now": bool(val & 0x4),
            "undervoltage_occurred": bool(val & 0x10000),
            "throttled_occurred": bool(val & 0x40000),
        }
    except Exception:
        return {"raw": "unavailable", "undervoltage_now": False, "throttled_now": False, "undervoltage_occurred": False, "throttled_occurred": False}


def _read_uptime_s() -> float | None:
    try:
        first = Path("/proc/uptime").read_text(encoding="utf-8").split()[0]
        return round(float(first), 1)
    except Exception:
        return None


def _read_memory() -> dict:
    rss_mb = None
    total_mb = None
    avail_mb = None
    try:
        for line in Path("/proc/self/status").read_text(encoding="utf-8").splitlines():
            if line.startswith("VmRSS:"):
                rss_mb = round(int(line.split()[1]) / 1024.0, 1)
                break
    except Exception:
        pass
    try:
        for line in Path("/proc/meminfo").read_text(encoding="utf-8").splitlines():
            if line.startswith("MemTotal:"):
                total_mb = round(int(line.split()[1]) / 1024.0, 1)
            elif line.startswith("MemAvailable:"):
                avail_mb = round(int(line.split()[1]) / 1024.0, 1)
    except Exception:
        pass
    return {"process_rss_mb": rss_mb, "system_total_mb": total_mb, "system_available_mb": avail_mb}


def collect_health_payload(
    cfg: GeoPiConfig,
    camera: CameraService,
    scale: ScaleService,
    engine: InferenceEngine,
    gate: DecisionGate,
    db: Database,
    storage: MediaStorage,
) -> dict:
    cam_st = camera.get_status()
    scale_st = scale.get_status()
    db_metrics = db.get_metrics_summary()
    disk = storage.disk_status()
    return {
        "status": "ok",
        "app_name": "GeoInformer AI",
        "offline_only": True,
        "host": {
            "hostname": platform.node(),
            "os": f"{platform.system()} {platform.release()}",
            "arch": platform.machine(),
            "python_version": platform.python_version(),
            "uptime_seconds": _read_uptime_s(),
            "cpu_temp_c": _read_cpu_temp_c(),
            "throttling": _read_throttled(),
            "memory": _read_memory(),
        },
        "camera": {
            "detected": cam_st.detected,
            "ready": cam_st.ready,
            "model": cam_st.model,
            "resolution": list(cam_st.resolution),
            "error": cam_st.error,
        },
        "scale": scale_st.to_dict(),
        "model": {
            "model_version": engine.model_version,
            "architecture": engine.manifest.get("architecture"),
            "preprocessing_version": engine.preprocessing_version,
            "calibration_version": gate.calibration_version,
            "runtime_backend": engine.runtime_backend,
            "runtime_version": engine.runtime_version,
            "num_threads": engine.num_threads,
            "num_classes": len(engine.classes),
        },
        "storage": {
            "data_root": str(cfg.data_root),
            **disk,
        },
        "database": db_metrics,
    }