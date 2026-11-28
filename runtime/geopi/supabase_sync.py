from __future__ import annotations

import argparse
import json
import os
import sqlite3
import time
from pathlib import Path
from typing import Any

import httpx

from runtime.geopi.config import GeoPiConfig


def load_dotenv_file(env_path: Path) -> None:
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


def build_supabase_headers(secret_key: str) -> dict[str, str]:
    headers = {
        "apikey": secret_key,
        "User-Agent": "GeoPiBench-Sync/1.0",
    }
    # Legacy JWT service_role keys require Authorization Bearer; sb_secret_ keys must not be sent as JWTs.
    if secret_key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {secret_key}"
    return headers


def _parse_json_field(raw: Any) -> Any:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (dict, list)):
        return raw
    try:
        return json.loads(raw)
    except Exception:
        return None


def calibration_row_to_payload(row: dict[str, Any], station_id: str) -> dict[str, Any]:
    return {
        "id": row["id"],
        "station_id": station_id,
        "version": int(row["version"]),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "active": bool(row["active"]),
        "operator_note": row.get("operator_note"),
        "load_cell_capacity_g": float(row["load_cell_capacity_g"]),
        "hx711_channel": row["hx711_channel"],
        "hx711_gain": int(row["hx711_gain"]),
        "hx711_rate_sps": int(row["hx711_rate_sps"]),
        "zero_offset_counts": float(row["zero_offset_counts"]),
        "scale_factor_counts_per_g": float(row["scale_factor_counts_per_g"]),
        "calibration_method": row["calibration_method"],
        "driver_version": row["driver_version"],
        "reference_points_json": _parse_json_field(row.get("reference_points_json")) or [],
        "repeatability_g": row.get("repeatability_g"),
        "linearity_error_g": row.get("linearity_error_g"),
    }


def scan_row_to_payload(
    row: dict[str, Any],
    station_id: str,
    image_storage_path: str | None = None,
    image_public_url: str | None = None,
    thumbnail_storage_path: str | None = None,
    thumbnail_public_url: str | None = None,
) -> dict[str, Any]:
    return {
        "id": row["id"],
        "station_id": station_id,
        "idempotency_key": row["idempotency_key"],
        "created_at": row["created_at"],
        "source": row["source"],
        "predicted_specimen_id": row.get("predicted_specimen_id"),
        "predicted_name": row.get("predicted_name"),
        "top1_score": row.get("top1_score"),
        "runner_up_specimen_id": row.get("runner_up_specimen_id"),
        "runner_up_name": row.get("runner_up_name"),
        "runner_up_score": row.get("runner_up_score"),
        "decision_status": row["decision_status"],
        "rejection_reason": row.get("rejection_reason"),
        "all_scores_json": _parse_json_field(row.get("all_scores_json")),
        "model_version": row["model_version"],
        "preprocessing_version": row["preprocessing_version"],
        "calibration_version": row["calibration_version"],
        "capture_ms": float(row.get("capture_ms") or 0.0),
        "quality_check_ms": float(row.get("quality_check_ms") or 0.0),
        "preprocess_ms": float(row.get("preprocess_ms") or 0.0),
        "inference_ms": float(row.get("inference_ms") or 0.0),
        "lookup_ms": float(row.get("lookup_ms") or 0.0),
        "persistence_ms": float(row.get("persistence_ms") or 0.0),
        "total_pipeline_ms": float(row.get("total_pipeline_ms") or 0.0),
        "blur_score": row.get("blur_score"),
        "exposure_status": row.get("exposure_status"),
        "framing_status": row.get("framing_status"),
        "captured_image_path": row.get("captured_image_path"),
        "thumbnail_path": row.get("thumbnail_path"),
        "image_storage_path": image_storage_path,
        "image_public_url": image_public_url,
        "thumbnail_storage_path": thumbnail_storage_path,
        "thumbnail_public_url": thumbnail_public_url,
        "media_status": row.get("media_status") or "ok",
        "sample_mass_g": row.get("sample_mass_g"),
        "mass_status": row["mass_status"],
        "mass_source": row["mass_source"],
        "mass_measured_at": row.get("mass_measured_at"),
        "mass_snapshot_age_ms": row.get("mass_snapshot_age_ms"),
        "mass_raw_mean": row.get("mass_raw_mean"),
        "mass_raw_stddev": row.get("mass_raw_stddev"),
        "mass_stddev_g": row.get("mass_stddev_g"),
        "mass_sample_count": row.get("mass_sample_count"),
        "mass_tare_offset_counts": row.get("mass_tare_offset_counts"),
        "mass_calibration_id": row.get("mass_calibration_id"),
        "mass_calibration_version": row.get("mass_calibration_version"),
        "mass_unit": row.get("mass_unit") or "g",
        "user_verification_status": row.get("user_verification_status") or "unverified",
        "corrected_specimen_id": row.get("corrected_specimen_id"),
        "verified_at": row.get("verified_at"),
        "notes": row.get("notes"),
    }


def _scan_signature(row: dict[str, Any]) -> str:
    return "|".join(
        str(row.get(k) or "")
        for k in (
            "user_verification_status",
            "corrected_specimen_id",
            "verified_at",
            "notes",
            "media_status",
        )
    )


def _load_state(path: Path) -> dict[str, dict[str, str]]:
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            return {
                "calibrations": dict(data.get("calibrations", {})),
                "scans": dict(data.get("scans", {})),
            }
        except Exception:
            pass
    return {"calibrations": {}, "scans": {}}


def _save_state(path: Path, state: dict[str, dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    tmp.replace(path)


def _upload_storage_file(
    client: httpx.Client,
    supabase_url: str,
    secret_key: str,
    bucket: str,
    local_file: Path,
    object_path: str,
) -> tuple[str, str]:
    headers = build_supabase_headers(secret_key)
    headers["x-upsert"] = "true"
    headers["Content-Type"] = "image/webp" if local_file.suffix.lower() == ".webp" else "image/jpeg"
    url = f"{supabase_url}/storage/v1/object/{bucket}/{object_path}"
    resp = client.post(url, headers=headers, content=local_file.read_bytes())
    if resp.is_error: raise RuntimeError(f"HTTP {resp.status_code}: {resp.text}")
    public_url = f"{supabase_url}/storage/v1/object/public/{bucket}/{object_path}"
    return object_path, public_url


def _upsert_rows(
    client: httpx.Client,
    supabase_url: str,
    secret_key: str,
    table: str,
    rows: list[dict[str, Any]],
) -> None:
    if not rows:
        return
    headers = build_supabase_headers(secret_key)
    headers["Content-Type"] = "application/json"
    headers["Prefer"] = "resolution=merge-duplicates,return=minimal"
    url = f"{supabase_url}/rest/v1/{table}?on_conflict=id"
    resp = client.post(url, headers=headers, json=rows)
    if resp.is_error: raise RuntimeError(f"HTTP {resp.status_code}: {resp.text}")


def sync_once(
    cfg: GeoPiConfig,
    supabase_url: str,
    secret_key: str,
    bucket: str = "specimen-scans",
    station_id: str = "pi-bench-01",
    transport: httpx.BaseTransport | None = None,
) -> dict[str, int]:
    supabase_url = supabase_url.rstrip("/")
    if not supabase_url or not secret_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SECRET_KEY must be set.")
    if not cfg.db_path.is_file():
        return {"calibrations_synced": 0, "scans_synced": 0, "images_uploaded": 0}

    state_path = cfg.data_root / "supabase_sync_state.json"
    state = _load_state(state_path)

    conn = sqlite3.connect(f"file:{cfg.db_path}?mode=ro", uri=True, timeout=10.0)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA busy_timeout=5000;")
        cal_rows = [dict(r) for r in conn.execute("SELECT * FROM scale_calibrations ORDER BY version ASC").fetchall()]
        scan_rows = [dict(r) for r in conn.execute("SELECT * FROM scans ORDER BY created_at ASC").fetchall()]
    finally:
        conn.close()

    cals_synced = 0
    scans_synced = 0
    images_uploaded = 0

    with httpx.Client(timeout=20.0, transport=transport) as client:
        pending_cals = [
            r for r in cal_rows
            if state["calibrations"].get(r["id"]) != f"{r['updated_at']}|{r['active']}"
        ]
        if pending_cals:
            payloads = [calibration_row_to_payload(r, station_id) for r in pending_cals]
            _upsert_rows(client, supabase_url, secret_key, "scale_calibrations", payloads)
            for r in pending_cals:
                state["calibrations"][r["id"]] = f"{r['updated_at']}|{r['active']}"
            cals_synced = len(pending_cals)
            _save_state(state_path, state)

        for r in scan_rows:
            sig = _scan_signature(r)
            if state["scans"].get(r["id"]) == sig:
                continue

            img_storage_path = None
            img_public_url = None
            thumb_storage_path = None
            thumb_public_url = None

            img_rel = r.get("captured_image_path")
            if img_rel:
                img_file = (cfg.data_root / img_rel).resolve()
                if img_file.is_file() and cfg.data_root in img_file.parents:
                    obj = f"{station_id}/{img_rel.lstrip('/')}"
                    img_storage_path, img_public_url = _upload_storage_file(
                        client, supabase_url, secret_key, bucket, img_file, obj
                    )
                    images_uploaded += 1

            thumb_rel = r.get("thumbnail_path")
            if thumb_rel:
                thumb_file = (cfg.data_root / thumb_rel).resolve()
                if thumb_file.is_file() and cfg.data_root in thumb_file.parents:
                    obj = f"{station_id}/{thumb_rel.lstrip('/')}"
                    thumb_storage_path, thumb_public_url = _upload_storage_file(
                        client, supabase_url, secret_key, bucket, thumb_file, obj
                    )
                    images_uploaded += 1

            payload = scan_row_to_payload(
                r,
                station_id=station_id,
                image_storage_path=img_storage_path,
                image_public_url=img_public_url,
                thumbnail_storage_path=thumb_storage_path,
                thumbnail_public_url=thumb_public_url,
            )
            _upsert_rows(client, supabase_url, secret_key, "scans", [payload])
            state["scans"][r["id"]] = sig
            scans_synced += 1
            _save_state(state_path, state)

    return {
        "calibrations_synced": cals_synced,
        "scans_synced": scans_synced,
        "images_uploaded": images_uploaded,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Offline-first SQLite WAL to Supabase sync worker.")
    parser.add_argument("--once", action="store_true", help="Run a single sync pass and exit.")
    args = parser.parse_args()

    cfg = GeoPiConfig.from_env()
    load_dotenv_file(cfg.project_root / ".env")

    supabase_url = os.environ.get("SUPABASE_URL", "").strip()
    secret_key = (
        os.environ.get("SUPABASE_SECRET_KEY", "").strip()
        or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    )
    bucket = os.environ.get("SUPABASE_STORAGE_BUCKET", "specimen-scans").strip() or "specimen-scans"
    station_id = os.environ.get("GEOPI_STATION_ID", "pi-bench-01").strip() or "pi-bench-01"
    interval_s = max(5, int(os.environ.get("SUPABASE_SYNC_INTERVAL_S", "15")))

    if not supabase_url or not secret_key:
        print("[supabase-sync] SUPABASE_URL or SUPABASE_SECRET_KEY not configured; idle.", flush=True)
        if args.once:
            return
        while True:
            time.sleep(60)

    while True:
        try:
            stats = sync_once(cfg, supabase_url, secret_key, bucket=bucket, station_id=station_id)
            if any(stats.values()):
                print(f"[supabase-sync] {json.dumps(stats)}", flush=True)
        except Exception as exc:
            print(f"[supabase-sync] waiting for network/retry: {exc}", flush=True)
        if args.once:
            break
        time.sleep(interval_s)


if __name__ == "__main__":
    main()