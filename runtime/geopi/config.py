from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class GeoPiConfig:
    project_root: Path
    data_root: Path
    model_dir: Path
    specimens_path: Path
    references_dir: Path
    frontend_dist_dir: Path
    legacy_hx711_cal_path: Path
    num_threads: int = 2
    bind_host: str = "0.0.0.0"
    bind_port: int = 8000
    max_upload_bytes: int = 15 * 1024 * 1024
    # HX711 / 1 kg load-cell settings (proven on Pi 3B Pins 15/16)
    hx711_dt_bcm: int = 22
    hx711_sck_bcm: int = 23
    hx711_rate_sps: int = 10
    load_cell_capacity_g: float = 1000.0
    overload_limit_g: float = 850.0
    scale_window_size: int = 10
    scale_stability_max_stddev_g: float = 0.65
    scale_stability_max_spread_g: float = 2.0
    scale_stale_after_s: float = 3.0
    tare_max_abs_expected_g: float = 150.0
    # Image quality gate defaults (verified against OV5647 & reference images)
    min_image_width: int = 128
    min_image_height: int = 128
    blur_laplacian_min: float = 20.0
    underexpose_mean_max: float = 20.0
    overexpose_mean_min: float = 242.0
    empty_center_std_min: float = 6.0

    @property
    def db_path(self) -> Path:
        return self.data_root / "geopi.db"

    @property
    def scans_media_dir(self) -> Path:
        return self.data_root / "media" / "scans"

    @property
    def thumbnails_media_dir(self) -> Path:
        return self.data_root / "media" / "thumbnails"

    @property
    def backups_dir(self) -> Path:
        return self.data_root / "backups"

    @property
    def quarantine_dir(self) -> Path:
        return self.data_root / "quarantine"

    @property
    def logs_dir(self) -> Path:
        return self.data_root / "logs"

    @classmethod
    def from_env(cls, project_root: Path | None = None) -> "GeoPiConfig":
        root = (project_root or Path(os.environ.get("GEOPI_PROJECT_ROOT", Path(__file__).resolve().parents[2]))).resolve()
        default_data = "/var/lib/geopi" if os.name != "nt" else str(root / "var_lib_geopi")
        data_root = Path(os.environ.get("GEOPI_DATA_ROOT", default_data)).resolve()
        model_dir = Path(os.environ.get("GEOPI_MODEL_DIR", str(root / "model_release"))).resolve()
        return cls(
            project_root=root,
            data_root=data_root,
            model_dir=model_dir,
            specimens_path=root / "data" / "specimens.json",
            references_dir=root / "data" / "references",
            frontend_dist_dir=root / "frontend" / "dist",
            legacy_hx711_cal_path=root / "runtime" / "hx711_cal_test.json",
            num_threads=int(os.environ.get("GEOPI_NUM_THREADS", "2")),
            bind_host=os.environ.get("GEOPI_BIND_HOST", "0.0.0.0"),
            bind_port=int(os.environ.get("GEOPI_PORT", "8000")),
        )