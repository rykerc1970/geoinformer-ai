from datetime import datetime, timezone
from pathlib import Path
from PIL import Image

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.database import Database
from runtime.geopi.knowledge_base import KnowledgeBase
from runtime.geopi.scale import ScaleCalibrationRecord
from runtime.geopi.storage import MediaStorage


def _make_cfg(tmp_path: Path) -> GeoPiConfig:
    base = GeoPiConfig.from_env()
    return GeoPiConfig(
        project_root=base.project_root,
        data_root=tmp_path / "data_root",
        model_dir=base.model_dir,
        specimens_path=base.specimens_path,
        references_dir=base.references_dir,
        frontend_dist_dir=base.frontend_dist_dir,
        legacy_hx711_cal_path=base.legacy_hx711_cal_path,
    )


def _sample_scan(scan_id: str, idemp: str, mass_g: float | None, mass_status: str, created_at: str) -> dict:
    return {
        "id": scan_id,
        "idempotency_key": idemp,
        "created_at": created_at,
        "source": "pi-camera" if mass_status != "not_applicable" else "browser-upload",
        "predicted_specimen_id": "basalt",
        "predicted_name": "Pyrite",
        "top1_score": 0.91,
        "runner_up_specimen_id": "granite",
        "runner_up_name": "Galena",
        "runner_up_score": 0.04,
        "decision_status": "accepted_prediction",
        "rejection_reason": None,
        "all_scores_json": "{}",
        "model_version": "v1.0.0",
        "preprocessing_version": "pp-v1.0.0",
        "calibration_version": "cal-v1.0.0",
        "capture_ms": 120.0,
        "quality_check_ms": 40.0,
        "preprocess_ms": 45.0,
        "inference_ms": 100.0,
        "lookup_ms": 1.0,
        "persistence_ms": 15.0,
        "total_pipeline_ms": 321.0,
        "blur_score": 450.0,
        "exposure_status": "ok",
        "framing_status": "ok",
        "captured_image_path": f"media/scans/2026/11/{scan_id}.jpg",
        "thumbnail_path": f"media/thumbnails/2026/11/{scan_id}.webp",
        "media_status": "ok",
        "sample_mass_g": mass_g,
        "mass_status": mass_status,
        "mass_source": "hx711" if mass_status != "not_applicable" else "not_applicable",
        "mass_measured_at": created_at if mass_g is not None else None,
        "mass_snapshot_age_ms": 12.0 if mass_g is not None else None,
        "mass_raw_mean": 800000.0 if mass_g is not None else None,
        "mass_raw_stddev": 20.0 if mass_g is not None else None,
        "mass_stddev_g": 0.02 if mass_g is not None else None,
        "mass_sample_count": 10 if mass_g is not None else None,
        "mass_tare_offset_counts": 650000.0 if mass_g is not None else None,
        "mass_calibration_id": None,
        "mass_calibration_version": None,
        "mass_unit": "g",
        "user_verification_status": "unverified",
        "corrected_specimen_id": None,
        "verified_at": None,
        "notes": None,
    }


def test_database_wal_idempotency_verification_csv_and_backup_restore(tmp_path: Path) -> None:
    cfg = _make_cfg(tmp_path)
    storage = MediaStorage(cfg)
    kb = KnowledgeBase(cfg.specimens_path, cfg.references_dir, cfg.model_dir / "class_map.json")
    db = Database(cfg)
    db.initialize(kb.list_specimens())

    assert db.get_metrics_summary()["sqlite_wal_mode"].lower() == "wal"

    s1 = _sample_scan("scan-1", "key-1", 142.35, "stable", "2026-11-28T05:00:00+00:00")
    row1, ev1, dup1 = db.create_scan_with_event(s1, "scan:created", {"scan_id": "scan-1"})
    assert not dup1 and ev1 is not None

    s1_retry = _sample_scan("scan-1-dup", "key-1", 999.0, "stable", "2026-11-28T05:00:05+00:00")
    row2, ev2, dup2 = db.create_scan_with_event(s1_retry, "scan:created", {"scan_id": "scan-1-dup"})
    assert dup2 is True and ev2 is None
    assert row2["id"] == "scan-1"
    assert row2["sample_mass_g"] == 142.35

    upd, ev_upd = db.update_verification("scan-1", "corrected", "limestone", "Confirmed limestone")
    assert upd is not None and ev_upd is not None
    assert upd["predicted_specimen_id"] == "basalt"
    assert upd["corrected_specimen_id"] == "limestone"

    s2 = _sample_scan("scan-2", "key-2", None, "not_applicable", "2026-11-28T05:01:00+00:00")
    db.create_scan_with_event(s2, "scan:created", {"scan_id": "scan-2"})
    csv_text = db.export_csv()
    lines = csv_text.strip().splitlines()
    assert len(lines) == 3
    assert lines[1].startswith("scan-2,")
    assert "not_applicable" in lines[1]
    assert ",0," not in lines[1]

    cal1 = ScaleCalibrationRecord("c1", 1, "2026-11-28T00:00:00Z", "2026-11-28T00:00:00Z", True, "v1", 1000.0, "A", 128, 10, 100.0, 1000.0, "2pt", "v1", "[]", 0.1, None)
    cal2 = ScaleCalibrationRecord("c2", 2, "2026-11-28T01:00:00Z", "2026-11-28T01:00:00Z", True, "v2", 1000.0, "A", 128, 10, 120.0, 1005.0, "2pt", "v1", "[]", 0.1, None)
    db.save_calibration(cal1)
    db.save_calibration(cal2)
    cals = db.list_calibrations()
    assert len(cals) == 2
    assert db.get_active_calibration().id == "c2"

    img = Image.new("RGB", (200, 200), (100, 110, 120))
    storage.save_scan_media("scan-1", datetime.now(timezone.utc), img)
    bzip = db.create_backup(storage)
    assert bzip.exists()
    db.close()

    restore_root = tmp_path / "restored"
    Database.restore_backup(bzip, restore_root)
    assert (restore_root / "geopi.db").exists()