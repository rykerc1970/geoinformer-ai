from __future__ import annotations

import csv
import io
import json
import sqlite3
import threading
import time
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.scale import ScaleCalibrationRecord
from runtime.geopi.storage import MediaStorage

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS specimens (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    chemical_formula TEXT,
    composition_notes TEXT,
    mohs_hardness_min REAL,
    mohs_hardness_max REAL,
    specific_gravity_min REAL,
    specific_gravity_max REAL,
    luster TEXT,
    streak TEXT,
    cleavage TEXT,
    fracture TEXT,
    crystal_system TEXT,
    color_range TEXT,
    diagnostic_features_json TEXT NOT NULL,
    lookalikes_json TEXT NOT NULL,
    verification_notes TEXT,
    safety_note TEXT,
    reference_image_path TEXT,
    reference_image_source TEXT,
    reference_image_license TEXT,
    reference_image_attribution TEXT,
    content_version TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scale_calibrations (
    id TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    operator_note TEXT,
    load_cell_capacity_g REAL NOT NULL,
    hx711_channel TEXT NOT NULL,
    hx711_gain INTEGER NOT NULL,
    hx711_rate_sps INTEGER NOT NULL,
    zero_offset_counts REAL NOT NULL,
    scale_factor_counts_per_g REAL NOT NULL,
    calibration_method TEXT NOT NULL,
    driver_version TEXT NOT NULL,
    reference_points_json TEXT NOT NULL,
    repeatability_g REAL,
    linearity_error_g REAL
);

CREATE TABLE IF NOT EXISTS scans (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('pi-camera', 'browser-upload')),
    predicted_specimen_id TEXT REFERENCES specimens(id),
    predicted_name TEXT,
    top1_score REAL,
    runner_up_specimen_id TEXT REFERENCES specimens(id),
    runner_up_name TEXT,
    runner_up_score REAL,
    decision_status TEXT NOT NULL,
    rejection_reason TEXT,
    all_scores_json TEXT,
    model_version TEXT NOT NULL,
    preprocessing_version TEXT NOT NULL,
    calibration_version TEXT NOT NULL,
    capture_ms REAL NOT NULL DEFAULT 0.0,
    quality_check_ms REAL NOT NULL DEFAULT 0.0,
    preprocess_ms REAL NOT NULL DEFAULT 0.0,
    inference_ms REAL NOT NULL DEFAULT 0.0,
    lookup_ms REAL NOT NULL DEFAULT 0.0,
    persistence_ms REAL NOT NULL DEFAULT 0.0,
    total_pipeline_ms REAL NOT NULL DEFAULT 0.0,
    blur_score REAL,
    exposure_status TEXT,
    framing_status TEXT,
    captured_image_path TEXT,
    thumbnail_path TEXT,
    media_status TEXT NOT NULL DEFAULT 'ok',
    sample_mass_g REAL,
    mass_status TEXT NOT NULL,
    mass_source TEXT NOT NULL,
    mass_measured_at TEXT,
    mass_snapshot_age_ms REAL,
    mass_raw_mean REAL,
    mass_raw_stddev REAL,
    mass_stddev_g REAL,
    mass_sample_count INTEGER,
    mass_tare_offset_counts REAL,
    mass_calibration_id TEXT REFERENCES scale_calibrations(id),
    mass_calibration_version INTEGER,
    mass_unit TEXT NOT NULL DEFAULT 'g',
    user_verification_status TEXT NOT NULL DEFAULT 'unverified',
    corrected_specimen_id TEXT REFERENCES specimens(id),
    verified_at TEXT,
    notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_scans_created_at ON scans(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scans_decision_status ON scans(decision_status);

CREATE TABLE IF NOT EXISTS event_log (
    event_id INTEGER PRIMARY KEY AUTOINCREMENT,
    scan_id TEXT,
    event_type TEXT NOT NULL,
    created_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);
"""


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class Database:
    def __init__(self, cfg: GeoPiConfig) -> None:
        self.cfg = cfg
        self.db_path = cfg.db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._write_lock = threading.Lock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False, timeout=10.0)
        self._conn.row_factory = sqlite3.Row
        self._configure_connection(self._conn)

    @staticmethod
    def _configure_connection(conn: sqlite3.Connection) -> None:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        conn.execute("PRAGMA busy_timeout=5000;")

    def close(self) -> None:
        with self._write_lock:
            self._conn.close()

    def initialize(self, specimens: list[dict], legacy_cal: ScaleCalibrationRecord | None = None) -> None:
        now = _utc_now_iso()
        with self._write_lock:
            with self._conn:
                self._conn.executescript(SCHEMA_SQL)
                existing_ver = self._conn.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
                if existing_ver is None:
                    self._conn.execute(
                        "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
                        (1, now),
                    )
                for sp in specimens:
                    self._conn.execute(
                        """
                        INSERT INTO specimens (
                            id, name, category, description, chemical_formula, composition_notes,
                            mohs_hardness_min, mohs_hardness_max, specific_gravity_min, specific_gravity_max,
                            luster, streak, cleavage, fracture, crystal_system, color_range,
                            diagnostic_features_json, lookalikes_json, verification_notes, safety_note,
                            reference_image_path, reference_image_source, reference_image_license,
                            reference_image_attribution, content_version, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                            name=excluded.name,
                            category=excluded.category,
                            description=excluded.description,
                            chemical_formula=excluded.chemical_formula,
                            composition_notes=excluded.composition_notes,
                            mohs_hardness_min=excluded.mohs_hardness_min,
                            mohs_hardness_max=excluded.mohs_hardness_max,
                            specific_gravity_min=excluded.specific_gravity_min,
                            specific_gravity_max=excluded.specific_gravity_max,
                            luster=excluded.luster,
                            streak=excluded.streak,
                            cleavage=excluded.cleavage,
                            fracture=excluded.fracture,
                            crystal_system=excluded.crystal_system,
                            color_range=excluded.color_range,
                            diagnostic_features_json=excluded.diagnostic_features_json,
                            lookalikes_json=excluded.lookalikes_json,
                            verification_notes=excluded.verification_notes,
                            safety_note=excluded.safety_note,
                            reference_image_path=excluded.reference_image_path,
                            reference_image_source=excluded.reference_image_source,
                            reference_image_license=excluded.reference_image_license,
                            reference_image_attribution=excluded.reference_image_attribution,
                            content_version=excluded.content_version,
                            updated_at=excluded.updated_at
                        """,
                        (
                            sp["id"],
                            sp["name"],
                            sp["category"],
                            sp["description"],
                            sp.get("chemical_formula"),
                            sp.get("composition_notes"),
                            sp.get("mohs_hardness_min"),
                            sp.get("mohs_hardness_max"),
                            sp.get("specific_gravity_min"),
                            sp.get("specific_gravity_max"),
                            sp.get("luster"),
                            sp.get("streak"),
                            sp.get("cleavage"),
                            sp.get("fracture"),
                            sp.get("crystal_system"),
                            sp.get("color_range"),
                            json.dumps(sp.get("diagnostic_features", [])),
                            json.dumps(sp.get("lookalikes", [])),
                            sp.get("verification_notes"),
                            sp.get("safety_note"),
                            sp.get("reference_image_path"),
                            sp.get("reference_image_source"),
                            sp.get("reference_image_license"),
                            sp.get("reference_image_attribution"),
                            sp.get("content_version"),
                            now,
                        ),
                    )
                if legacy_cal is not None:
                    cal_count = self._conn.execute("SELECT COUNT(*) FROM scale_calibrations").fetchone()[0]
                    if cal_count == 0:
                        self._insert_calibration_unlocked(legacy_cal)

    def _insert_calibration_unlocked(self, rec: ScaleCalibrationRecord) -> None:
        if rec.active:
            self._conn.execute("UPDATE scale_calibrations SET active = 0 WHERE active = 1")
        self._conn.execute(
            """
            INSERT INTO scale_calibrations (
                id, version, created_at, updated_at, active, operator_note,
                load_cell_capacity_g, hx711_channel, hx711_gain, hx711_rate_sps,
                zero_offset_counts, scale_factor_counts_per_g, calibration_method,
                driver_version, reference_points_json, repeatability_g, linearity_error_g
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rec.id,
                rec.version,
                rec.created_at,
                rec.updated_at,
                1 if rec.active else 0,
                rec.operator_note,
                rec.load_cell_capacity_g,
                rec.hx711_channel,
                rec.hx711_gain,
                rec.hx711_rate_sps,
                rec.zero_offset_counts,
                rec.scale_factor_counts_per_g,
                rec.calibration_method,
                rec.driver_version,
                rec.reference_points_json,
                rec.repeatability_g,
                rec.linearity_error_g,
            ),
        )

    def save_calibration(self, rec: ScaleCalibrationRecord) -> int:
        with self._write_lock:
            with self._conn:
                self._insert_calibration_unlocked(rec)
                cur = self._conn.execute(
                    "INSERT INTO event_log (scan_id, event_type, created_at, payload_json) VALUES (?, ?, ?, ?)",
                    (None, "scale:calibration_updated", rec.created_at, json.dumps(rec.to_dict())),
                )
                return int(cur.lastrowid)

    def get_active_calibration(self) -> ScaleCalibrationRecord | None:
        with self._write_lock:
            row = self._conn.execute(
                "SELECT * FROM scale_calibrations WHERE active = 1 ORDER BY version DESC LIMIT 1"
            ).fetchone()
        if row is None:
            return None
        return self._row_to_cal(row)

    def list_calibrations(self) -> list[ScaleCalibrationRecord]:
        with self._write_lock:
            rows = self._conn.execute("SELECT * FROM scale_calibrations ORDER BY version DESC").fetchall()
        return [self._row_to_cal(r) for r in rows]

    @staticmethod
    def _row_to_cal(r: sqlite3.Row) -> ScaleCalibrationRecord:
        return ScaleCalibrationRecord(
            id=r["id"],
            version=int(r["version"]),
            created_at=r["created_at"],
            updated_at=r["updated_at"],
            active=bool(r["active"]),
            operator_note=r["operator_note"] or "",
            load_cell_capacity_g=float(r["load_cell_capacity_g"]),
            hx711_channel=r["hx711_channel"],
            hx711_gain=int(r["hx711_gain"]),
            hx711_rate_sps=int(r["hx711_rate_sps"]),
            zero_offset_counts=float(r["zero_offset_counts"]),
            scale_factor_counts_per_g=float(r["scale_factor_counts_per_g"]),
            calibration_method=r["calibration_method"],
            driver_version=r["driver_version"],
            reference_points_json=r["reference_points_json"],
            repeatability_g=float(r["repeatability_g"]) if r["repeatability_g"] is not None else None,
            linearity_error_g=float(r["linearity_error_g"]) if r["linearity_error_g"] is not None else None,
        )

    def get_scan_by_idempotency(self, idempotency_key: str) -> dict | None:
        with self._write_lock:
            row = self._conn.execute(
                "SELECT * FROM scans WHERE idempotency_key = ?",
                (idempotency_key,),
            ).fetchone()
        return dict(row) if row is not None else None

    def get_scan(self, scan_id: str) -> dict | None:
        with self._write_lock:
            row = self._conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
        return dict(row) if row is not None else None

    def create_scan_with_event(
        self,
        scan_row: dict[str, Any],
        event_type: str,
        event_payload: dict[str, Any],
    ) -> tuple[dict, int | None, bool]:
        """Atomically insert scan + event_log, or return existing idempotent record."""
        cols = list(scan_row.keys())
        placeholders = ", ".join("?" for _ in cols)
        col_sql = ", ".join(cols)
        vals = [scan_row[c] for c in cols]

        with self._write_lock:
            existing = self._conn.execute(
                "SELECT * FROM scans WHERE idempotency_key = ?",
                (scan_row["idempotency_key"],),
            ).fetchone()
            if existing is not None:
                return dict(existing), None, True

            with self._conn:
                self._conn.execute(f"INSERT INTO scans ({col_sql}) VALUES ({placeholders})", vals)
                cur = self._conn.execute(
                    "INSERT INTO event_log (scan_id, event_type, created_at, payload_json) VALUES (?, ?, ?, ?)",
                    (scan_row["id"], event_type, scan_row["created_at"], json.dumps(event_payload)),
                )
                event_id = int(cur.lastrowid)
                saved = self._conn.execute("SELECT * FROM scans WHERE id = ?", (scan_row["id"],)).fetchone()
            return dict(saved), event_id, False

    def update_verification(
        self,
        scan_id: str,
        user_verification_status: str,
        corrected_specimen_id: str | None,
        notes: str | None,
    ) -> tuple[dict | None, int | None]:
        now = _utc_now_iso()
        with self._write_lock:
            existing = self._conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
            if existing is None:
                return None, None
            with self._conn:
                self._conn.execute(
                    """
                    UPDATE scans
                    SET user_verification_status = ?,
                        corrected_specimen_id = ?,
                        verified_at = ?,
                        notes = ?
                    WHERE id = ?
                    """,
                    (user_verification_status, corrected_specimen_id, now, notes, scan_id),
                )
                updated = dict(self._conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone())
                payload = {
                    "scan_id": scan_id,
                    "user_verification_status": user_verification_status,
                    "corrected_specimen_id": corrected_specimen_id,
                    "verified_at": now,
                    "notes": notes,
                }
                cur = self._conn.execute(
                    "INSERT INTO event_log (scan_id, event_type, created_at, payload_json) VALUES (?, ?, ?, ?)",
                    (scan_id, "scan:updated", now, json.dumps(payload)),
                )
                event_id = int(cur.lastrowid)
            return updated, event_id

    def delete_scan(self, scan_id: str) -> tuple[dict | None, int | None]:
        now = _utc_now_iso()
        with self._write_lock:
            row = self._conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
            if row is None:
                return None, None
            deleted = dict(row)
            with self._conn:
                self._conn.execute("DELETE FROM scans WHERE id = ?", (scan_id,))
                cur = self._conn.execute(
                    "INSERT INTO event_log (scan_id, event_type, created_at, payload_json) VALUES (?, ?, ?, ?)",
                    (scan_id, "scan:deleted", now, json.dumps({"scan_id": scan_id})),
                )
                event_id = int(cur.lastrowid)
            return deleted, event_id

    def clear_scans(self) -> tuple[list[dict], int]:
        now = _utc_now_iso()
        with self._write_lock:
            rows = [dict(r) for r in self._conn.execute("SELECT id, captured_image_path, thumbnail_path FROM scans").fetchall()]
            with self._conn:
                self._conn.execute("DELETE FROM scans")
                cur = self._conn.execute(
                    "INSERT INTO event_log (scan_id, event_type, created_at, payload_json) VALUES (?, ?, ?, ?)",
                    (None, "scan:deleted", now, json.dumps({"cleared_all": True, "count": len(rows)})),
                )
                event_id = int(cur.lastrowid)
            return rows, event_id

    def list_scans(
        self,
        search: str | None = None,
        category: str | None = None,
        status: str | None = None,
        source: str | None = None,
        verification_status: str | None = None,
        sort_by: str = "created_at",
        sort_dir: str = "desc",
        limit: int = 25,
        offset: int = 0,
    ) -> tuple[list[dict], int]:
        where: list[str] = []
        params: list[Any] = []

        if search and search.strip():
            q = f"%{search.strip()}%"
            where.append("(s.predicted_name LIKE ? OR s.predicted_specimen_id LIKE ? OR s.notes LIKE ?)")
            params.extend([q, q, q])
        if category and category.strip():
            where.append("sp.category = ?")
            params.append(category.strip())
        if status and status.strip():
            where.append("s.decision_status = ?")
            params.append(status.strip())
        if source and source.strip():
            where.append("s.source = ?")
            params.append(source.strip())
        if verification_status and verification_status.strip():
            where.append("s.user_verification_status = ?")
            params.append(verification_status.strip())

        where_sql = f"WHERE {' AND '.join(where)}" if where else ""
        sort_cols = {
            "created_at": "s.created_at",
            "top1_score": "COALESCE(s.top1_score, -1)",
            "total_pipeline_ms": "s.total_pipeline_ms",
            "sample_mass_g": "COALESCE(s.sample_mass_g, -1)",
        }
        col = sort_cols.get(sort_by, "s.created_at")
        direction = "ASC" if sort_dir.lower() == "asc" else "DESC"

        with self._write_lock:
            total = int(
                self._conn.execute(
                    f"SELECT COUNT(*) FROM scans s LEFT JOIN specimens sp ON s.predicted_specimen_id = sp.id {where_sql}",
                    params,
                ).fetchone()[0]
            )
            rows = self._conn.execute(
                f"""
                SELECT s.*, sp.category AS predicted_category
                FROM scans s
                LEFT JOIN specimens sp ON s.predicted_specimen_id = sp.id
                {where_sql}
                ORDER BY {col} {direction}, s.created_at DESC
                LIMIT ? OFFSET ?
                """,
                [*params, int(limit), int(offset)],
            ).fetchall()
        return [dict(r) for r in rows], total

    def record_event(self, event_type: str, payload: dict[str, Any], scan_id: str | None = None) -> tuple[int, str]:
        now = _utc_now_iso()
        with self._write_lock:
            with self._conn:
                cur = self._conn.execute(
                    "INSERT INTO event_log (scan_id, event_type, created_at, payload_json) VALUES (?, ?, ?, ?)",
                    (scan_id, event_type, now, json.dumps(payload)),
                )
                return int(cur.lastrowid), now

    def get_events_since(self, last_event_id: int) -> tuple[list[dict], bool]:
        with self._write_lock:
            min_row = self._conn.execute("SELECT MIN(event_id) AS min_id, MAX(event_id) AS max_id FROM event_log").fetchone()
            min_id = min_row["min_id"]
            if min_id is not None and last_event_id > 0 and last_event_id < (int(min_id) - 1):
                return [], True
            rows = self._conn.execute(
                "SELECT event_id, scan_id, event_type, created_at, payload_json FROM event_log WHERE event_id > ? ORDER BY event_id ASC",
                (int(last_event_id),),
            ).fetchall()
        events = [
            {
                "event_id": int(r["event_id"]),
                "scan_id": r["scan_id"],
                "event_type": r["event_type"],
                "created_at": r["created_at"],
                "payload": json.loads(r["payload_json"]),
            }
            for r in rows
        ]
        return events, False

    def reconcile_media(self, storage: MediaStorage) -> dict:
        referenced: set[str] = set()
        missing_rows: list[str] = []

        with self._write_lock:
            rows = self._conn.execute("SELECT id, captured_image_path, thumbnail_path, media_status FROM scans").fetchall()
            for r in rows:
                img_rel = r["captured_image_path"]
                th_rel = r["thumbnail_path"]
                row_missing = False
                for rel in (img_rel, th_rel):
                    if rel:
                        referenced.add(rel)
                        p = storage.resolve_safe_path(rel)
                        if p is None or not p.is_file():
                            row_missing = True
                if row_missing and r["media_status"] != "missing":
                    missing_rows.append(r["id"])
                elif not row_missing and r["media_status"] == "missing":
                    with self._conn:
                        self._conn.execute("UPDATE scans SET media_status = 'ok' WHERE id = ?", (r["id"],))

            if missing_rows:
                with self._conn:
                    for sid in missing_rows:
                        self._conn.execute("UPDATE scans SET media_status = 'missing' WHERE id = ?", (sid,))

        quarantined = storage.quarantine_orphans(referenced)
        return {
            "checked_scans": len(rows),
            "missing_media_scans": missing_rows,
            "quarantined_orphans": quarantined,
        }

    def export_csv(self) -> str:
        with self._write_lock:
            rows = self._conn.execute("SELECT * FROM scans ORDER BY created_at DESC").fetchall()

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "id",
            "created_at",
            "source",
            "decision_status",
            "predicted_specimen_id",
            "predicted_name",
            "top1_score",
            "runner_up_specimen_id",
            "runner_up_score",
            "sample_mass_g",
            "mass_status",
            "mass_source",
            "mass_measured_at",
            "mass_snapshot_age_ms",
            "mass_calibration_id",
            "user_verification_status",
            "corrected_specimen_id",
            "total_pipeline_ms",
            "model_version",
            "calibration_version",
            "notes",
        ])
        for r in rows:
            writer.writerow([
                r["id"],
                r["created_at"],
                r["source"],
                r["decision_status"],
                r["predicted_specimen_id"] or "",
                r["predicted_name"] or "",
                "" if r["top1_score"] is None else f"{r['top1_score']:.4f}",
                r["runner_up_specimen_id"] or "",
                "" if r["runner_up_score"] is None else f"{r['runner_up_score']:.4f}",
                "" if r["sample_mass_g"] is None else f"{r['sample_mass_g']:.2f}",
                r["mass_status"],
                r["mass_source"],
                r["mass_measured_at"] or "",
                "" if r["mass_snapshot_age_ms"] is None else f"{r['mass_snapshot_age_ms']:.2f}",
                r["mass_calibration_id"] or "",
                r["user_verification_status"],
                r["corrected_specimen_id"] or "",
                f"{r['total_pipeline_ms']:.2f}",
                r["model_version"],
                r["calibration_version"],
                r["notes"] or "",
            ])
        return buf.getvalue()

    def get_metrics_summary(self) -> dict:
        with self._write_lock:
            total = int(self._conn.execute("SELECT COUNT(*) FROM scans").fetchone()[0])
            failures = int(
                self._conn.execute(
                    "SELECT COUNT(*) FROM scans WHERE decision_status IN ('rejected_blur','rejected_exposure','rejected_framing','capture_error')"
                ).fetchone()[0]
            )
            recent = [
                float(r["total_pipeline_ms"])
                for r in self._conn.execute("SELECT total_pipeline_ms FROM scans ORDER BY created_at DESC LIMIT 50").fetchall()
            ]
            wal_mode = str(self._conn.execute("PRAGMA journal_mode;").fetchone()[0])
            integrity = str(self._conn.execute("PRAGMA quick_check;").fetchone()[0])

        if recent:
            arr = np.array(recent, dtype=np.float64)
            p50 = round(float(np.percentile(arr, 50)), 2)
            p95 = round(float(np.percentile(arr, 95)), 2)
            mx = round(float(np.max(arr)), 2)
        else:
            p50 = p95 = mx = 0.0

        return {
            "total_scans": total,
            "recent_failure_count": failures,
            "recent_latency_ms": {"p50": p50, "p95": p95, "max": mx, "sample_size": len(recent)},
            "sqlite_wal_mode": wal_mode,
            "sqlite_integrity": integrity,
        }

    def create_backup(self, storage: MediaStorage) -> Path:
        ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        backup_zip = storage.cfg.backups_dir / f"geopi-backup-{ts}.zip"
        tmp_db = storage.cfg.backups_dir / f".tmp-geopi-{ts}.db"
        tmp_zip = storage.cfg.backups_dir / f".tmp-geopi-{ts}.zip"

        try:
            with self._write_lock:
                dst = sqlite3.connect(str(tmp_db))
                try:
                    self._conn.backup(dst)
                finally:
                    dst.close()

            with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
                zf.write(tmp_db, arcname="geopi.db")
                media_root = storage.cfg.data_root / "media"
                if media_root.exists():
                    for f in media_root.rglob("*"):
                        if f.is_file() and not f.name.endswith(".tmp"):
                            zf.write(f, arcname=f.relative_to(storage.cfg.data_root).as_posix())
            tmp_zip.replace(backup_zip)
        finally:
            for p in (tmp_db, tmp_zip):
                if p.exists():
                    try:
                        p.unlink()
                    except OSError:
                        pass
        return backup_zip

    @staticmethod
    def restore_backup(backup_zip: Path, target_data_root: Path) -> None:
        target_data_root.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(backup_zip, "r") as zf:
            for member in zf.infolist():
                if member.is_dir():
                    continue
                dest = (target_data_root / member.filename).resolve()
                dest.relative_to(target_data_root.resolve())
                dest.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(member) as src, open(dest, "wb") as dst:
                    dst.write(src.read())