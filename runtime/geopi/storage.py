from __future__ import annotations

import io
import os
import shutil
import time
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

from runtime.geopi.config import GeoPiConfig


class MediaStorage:
    def __init__(self, cfg: GeoPiConfig) -> None:
        self.cfg = cfg
        self.ensure_dirs()

    def ensure_dirs(self) -> None:
        for d in (
            self.cfg.data_root,
            self.cfg.scans_media_dir,
            self.cfg.thumbnails_media_dir,
            self.cfg.backups_dir,
            self.cfg.quarantine_dir,
            self.cfg.logs_dir,
        ):
            d.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def atomic_write_bytes(target: Path, data: bytes) -> None:
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_name(f".{target.name}.{os.getpid()}.tmp")
        try:
            with open(tmp, "wb") as f:
                f.write(data)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, target)
        finally:
            if tmp.exists():
                try:
                    tmp.unlink()
                except OSError:
                    pass

    def save_scan_media(
        self,
        scan_id: str,
        created_at: datetime,
        rgb_image: Image.Image,
        jpeg_bytes: bytes | None = None,
    ) -> tuple[str, str, float]:
        t0 = time.perf_counter()
        subdir = f"{created_at.astimezone(timezone.utc):%Y/%m}"

        scan_rel = f"media/scans/{subdir}/{scan_id}.jpg"
        thumb_rel = f"media/thumbnails/{subdir}/{scan_id}.webp"
        scan_abs = self.cfg.data_root / scan_rel
        thumb_abs = self.cfg.data_root / thumb_rel

        if jpeg_bytes is None:
            buf = io.BytesIO()
            rgb_image.convert("RGB").save(buf, format="JPEG", quality=92)
            jpeg_bytes = buf.getvalue()
        self.atomic_write_bytes(scan_abs, jpeg_bytes)

        thumb = rgb_image.convert("RGB").copy()
        thumb.thumbnail((320, 320), Image.Resampling.BILINEAR)
        tbuf = io.BytesIO()
        thumb.save(tbuf, format="WEBP", quality=82)
        self.atomic_write_bytes(thumb_abs, tbuf.getvalue())

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return scan_rel, thumb_rel, elapsed_ms

    def resolve_safe_path(self, rel_path: str | None) -> Path | None:
        if not rel_path:
            return None
        candidate = (self.cfg.data_root / rel_path).resolve()
        root = self.cfg.data_root.resolve()
        try:
            candidate.relative_to(root)
        except ValueError:
            return None
        return candidate

    def delete_rel_paths(self, rel_paths: list[str | None]) -> None:
        for rel in rel_paths:
            p = self.resolve_safe_path(rel)
            if p is not None and p.is_file():
                try:
                    p.unlink()
                except OSError:
                    pass

    def quarantine_orphans(self, referenced_rel_paths: set[str]) -> list[str]:
        quarantined: list[str] = []
        root = self.cfg.data_root.resolve()
        for base_dir in (self.cfg.scans_media_dir, self.cfg.thumbnails_media_dir):
            if not base_dir.exists():
                continue
            for f in base_dir.rglob("*"):
                if not f.is_file():
                    continue
                rel = f.resolve().relative_to(root).as_posix()
                if f.name.endswith(".tmp") or rel not in referenced_rel_paths:
                    dest = self.cfg.quarantine_dir / rel
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.move(str(f), str(dest))
                    quarantined.append(rel)
        return quarantined

    def disk_status(self) -> dict:
        usage = shutil.disk_usage(self.cfg.data_root)
        free_gb = round(usage.free / (1024 ** 3), 2)
        total_gb = round(usage.total / (1024 ** 3), 2)
        used_pct = round((usage.used / usage.total) * 100.0, 1) if usage.total else 0.0
        return {
            "total_gb": total_gb,
            "free_gb": free_gb,
            "used_percent": used_pct,
            "low_space_warning": usage.free < int(1.5 * (1024 ** 3)) or used_pct >= 85.0,
        }