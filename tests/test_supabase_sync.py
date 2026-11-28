from __future__ import annotations

import json
from pathlib import Path

import httpx
from PIL import Image

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.database import Database
from runtime.geopi.scale import ScaleCalibrationRecord
from runtime.geopi.supabase_sync import build_supabase_headers, sync_once


def test_build_supabase_headers_distinguishes_secret_vs_jwt():
    h_secret = build_supabase_headers("sb_secret_abc123")
    assert h_secret["apikey"] == "sb_secret_abc123"
    assert "Authorization" not in h_secret

    h_jwt = build_supabase_headers("eyJhbGciOiJIUzI1NiJ9.payload.sig")
    assert h_jwt["apikey"].startswith("eyJ")
    assert h_jwt["Authorization"].startswith("Bearer eyJ")


def test_sync_once_uploads_images_and_skips_unchanged(tmp_path: Path):
    data_root = tmp_path / "var_lib_geopi"
    cfg = GeoPiConfig(
        project_root=Path.cwd(),
        data_root=data_root,
        model_dir=Path.cwd() / "model_release",
        specimens_path=Path.cwd() / "data" / "specimens.json",
        references_dir=Path.cwd() / "data" / "references",
        frontend_dist_dir=Path.cwd() / "frontend" / "dist",
        legacy_hx711_cal_path=Path.cwd() / "runtime" / "hx711_cal_test.json",
    )
    db = Database(cfg)
    cal = ScaleCalibrationRecord(
        id="cal-v1",
        version=1,
        created_at="2026-11-28T10:00:00+00:00",
        updated_at="2026-11-28T10:00:00+00:00",
        active=True,
        operator_note="test",
        load_cell_capacity_g=1000.0,
        hx711_channel="A",
        hx711_gain=128,
        hx711_rate_sps=10,
        zero_offset_counts=653998.9,
        scale_factor_counts_per_g=1017.229,
        calibration_method="two_point_linear",
        driver_version="lgpio-hx711-v1",
        reference_points_json=json.dumps([{"mass_g": 350.0, "counts": 1010029.0}]),
        repeatability_g=None,
        linearity_error_g=None,
    )
    db.initialize([], legacy_cal=cal)

    img_rel = "media/scans/2026/11/scan-1.jpg"
    thumb_rel = "media/thumbnails/2026/11/scan-1.webp"
    for rel, fmt in ((img_rel, "JPEG"), (thumb_rel, "WEBP")):
        p = data_root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (16, 16), (120, 100, 80)).save(p, format=fmt)

    db.create_scan_with_event(
        {
            "id": "scan-1",
            "idempotency_key": "idem-1",
            "created_at": "2026-11-28T10:05:00+00:00",
            "source": "pi-camera",
            "predicted_specimen_id": None,
            "predicted_name": "Pyrite",
            "top1_score": 0.92,
            "runner_up_specimen_id": None,
            "runner_up_name": "Galena",
            "runner_up_score": 0.04,
            "decision_status": "accepted_prediction",
            "rejection_reason": None,
            "all_scores_json": json.dumps([{"id": "pyrite", "score": 0.92}]),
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
            "captured_image_path": img_rel,
            "thumbnail_path": thumb_rel,
            "media_status": "ok",
            "sample_mass_g": 142.35,
            "mass_status": "stable",
            "mass_source": "hx711",
            "mass_calibration_id": "cal-v1",
            "mass_calibration_version": 1,
        },
        "scan:created",
        {"scan_id": "scan-1"},
    )
    db.close()

    requests_seen: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests_seen.append((request.method, request.url.path))
        assert request.headers.get("apikey") == "sb_secret_test"
        assert "Authorization" not in request.headers
        return httpx.Response(201, json={"ok": True})

    transport = httpx.MockTransport(handler)
    first = sync_once(cfg, "https://example.supabase.co", "sb_secret_test", transport=transport)
    assert first == {"calibrations_synced": 1, "scans_synced": 1, "images_uploaded": 2}
    assert any(p.endswith("/storage/v1/object/specimen-scans/pi-bench-01/media/scans/2026/11/scan-1.jpg") for _, p in requests_seen)

    second = sync_once(cfg, "https://example.supabase.co", "sb_secret_test", transport=transport)
    assert second == {"calibrations_synced": 0, "scans_synced": 0, "images_uploaded": 0}