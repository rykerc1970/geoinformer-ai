from datetime import datetime, timezone
from pathlib import Path
from PIL import Image

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.database import Database
from runtime.geopi.knowledge_base import KnowledgeBase
from runtime.geopi.storage import MediaStorage


def test_startup_reconciliation_quarantines_orphans_and_flags_missing_media(tmp_path: Path) -> None:
    base = GeoPiConfig.from_env()
    cfg = GeoPiConfig(
        project_root=base.project_root,
        data_root=tmp_path / "data_root",
        model_dir=base.model_dir,
        specimens_path=base.specimens_path,
        references_dir=base.references_dir,
        frontend_dist_dir=base.frontend_dist_dir,
        legacy_hx711_cal_path=base.legacy_hx711_cal_path,
    )
    storage = MediaStorage(cfg)
    kb = KnowledgeBase(cfg.specimens_path, cfg.references_dir, cfg.model_dir / "class_map.json")
    db = Database(cfg)
    db.initialize(kb.list_specimens())

    # 1. Create an orphan media file (crash between media write and DB commit)
    img = Image.new("RGB", (200, 200), (120, 90, 80))
    orphan_scan_rel, orphan_thumb_rel, _ = storage.save_scan_media("orphan-uuid", datetime.now(timezone.utc), img)

    # 2. Create a DB row whose media is missing from disk
    db.create_scan_with_event(
        {
            "id": "missing-media-scan",
            "idempotency_key": "k-missing",
            "created_at": "2026-11-28T05:00:00+00:00",
            "source": "pi-camera",
            "predicted_specimen_id": None,
            "predicted_name": None,
            "top1_score": None,
            "runner_up_specimen_id": None,
            "runner_up_name": None,
            "runner_up_score": None,
            "decision_status": "rejected_blur",
            "rejection_reason": "blur",
            "all_scores_json": None,
            "model_version": "v1.0.0",
            "preprocessing_version": "pp-v1.0.0",
            "calibration_version": "cal-v1.0.0",
            "captured_image_path": "media/scans/2026/11/does-not-exist.jpg",
            "thumbnail_path": "media/thumbnails/2026/11/does-not-exist.webp",
            "media_status": "ok",
            "sample_mass_g": None,
            "mass_status": "not_connected",
            "mass_source": "hx711",
        },
        "scan:created",
        {"scan_id": "missing-media-scan"},
    )

    report = db.reconcile_media(storage)
    assert "missing-media-scan" in report["missing_media_scans"]
    assert orphan_scan_rel in report["quarantined_orphans"]
    assert orphan_thumb_rel in report["quarantined_orphans"]
    assert not (cfg.data_root / orphan_scan_rel).exists()
    assert (cfg.quarantine_dir / orphan_scan_rel).exists()
    assert db.get_scan("missing-media-scan")["media_status"] == "missing"
    db.close()