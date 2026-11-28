from __future__ import annotations

import json
import threading
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from PIL import Image

from runtime.geopi.camera import CameraService, ScannerBusyError
from runtime.geopi.config import GeoPiConfig
from runtime.geopi.database import Database
from runtime.geopi.decision import DecisionGate
from runtime.geopi.events import EventBroker
from runtime.geopi.inference import InferenceEngine
from runtime.geopi.knowledge_base import KnowledgeBase
from runtime.geopi.quality import QualityReport, decode_and_evaluate, evaluate_pil_image
from runtime.geopi.scale import MassSnapshot, ScaleService, not_applicable_snapshot
from runtime.geopi.storage import MediaStorage


class InvalidUploadError(ValueError):
    """Raised when uploaded bytes cannot be decoded as an image."""


def format_scan_response(row: dict[str, Any], kb: KnowledgeBase) -> dict[str, Any]:
    pred_id = row.get("predicted_specimen_id")
    specimen_dossier = None
    ref_url = None
    if pred_id and row.get("decision_status") in ("accepted_prediction", "verification_required"):
        sp, _ = kb.get_specimen(pred_id)
        if sp is not None:
            specimen_dossier = sp
            ref_url = sp.get("reference_image_url")

    scan_id = row["id"]
    media_ok = row.get("media_status", "ok") == "ok"
    return {
        "scan_id": scan_id,
        "idempotency_key": row["idempotency_key"],
        "created_at": row["created_at"],
        "source": row["source"],
        "decision_status": row["decision_status"],
        "rejection_reason": row.get("rejection_reason"),
        "predicted_class_id": pred_id,
        "predicted_name": row.get("predicted_name"),
        "top1_score": row.get("top1_score"),
        "runner_up_class_id": row.get("runner_up_specimen_id"),
        "runner_up_name": row.get("runner_up_name"),
        "runner_up_score": row.get("runner_up_score"),
        "all_scores": json.loads(row["all_scores_json"]) if row.get("all_scores_json") else None,
        "specimen": specimen_dossier,
        "captured_image_url": f"/api/scans/{scan_id}/image" if (media_ok and row.get("captured_image_path")) else None,
        "thumbnail_url": f"/api/scans/{scan_id}/thumbnail" if (media_ok and row.get("thumbnail_path")) else None,
        "reference_image_url": ref_url,
        "media_status": row.get("media_status", "ok"),
        "quality": {
            "blur_score": row.get("blur_score"),
            "exposure_status": row.get("exposure_status"),
            "framing_status": row.get("framing_status"),
        },
        "timings": {
            "capture_ms": row.get("capture_ms", 0.0),
            "quality_check_ms": row.get("quality_check_ms", 0.0),
            "preprocess_ms": row.get("preprocess_ms", 0.0),
            "inference_ms": row.get("inference_ms", 0.0),
            "lookup_ms": row.get("lookup_ms", 0.0),
            "persistence_ms": row.get("persistence_ms", 0.0),
            "total_pipeline_ms": row.get("total_pipeline_ms", 0.0),
        },
        "model_version": row["model_version"],
        "preprocessing_version": row["preprocessing_version"],
        "calibration_version": row["calibration_version"],
        "user_verification": {
            "status": row.get("user_verification_status", "unverified"),
            "corrected_specimen_id": row.get("corrected_specimen_id"),
            "verified_at": row.get("verified_at"),
            "notes": row.get("notes"),
        },
        "mass": {
            "value_g": row.get("sample_mass_g"),
            "status": row.get("mass_status"),
            "source": row.get("mass_source"),
            "measured_at": row.get("mass_measured_at"),
            "snapshot_age_ms": row.get("mass_snapshot_age_ms"),
            "raw_mean": row.get("mass_raw_mean"),
            "raw_stddev": row.get("mass_raw_stddev"),
            "sample_count": row.get("mass_sample_count"),
            "stability_metric": row.get("mass_stddev_g"),
            "tare_offset_counts": row.get("mass_tare_offset_counts"),
            "calibration_id": row.get("mass_calibration_id"),
            "calibration_version": row.get("mass_calibration_version"),
            "unit": row.get("mass_unit", "g"),
        },
    }


class ScanPipeline:
    def __init__(
        self,
        cfg: GeoPiConfig,
        camera: CameraService,
        scale: ScaleService,
        engine: InferenceEngine,
        gate: DecisionGate,
        kb: KnowledgeBase,
        storage: MediaStorage,
        db: Database,
        broker: EventBroker,
    ) -> None:
        self.cfg = cfg
        self.camera = camera
        self.scale = scale
        self.engine = engine
        self.gate = gate
        self.kb = kb
        self.storage = storage
        self.db = db
        self.broker = broker
        self._scan_lock = threading.Lock()

    def is_busy(self) -> bool:
        return self._scan_lock.locked()

    def execute_pi_capture(self, idempotency_key: str) -> tuple[dict[str, Any], bool]:
        existing = self.db.get_scan_by_idempotency(idempotency_key)
        if existing is not None:
            return format_scan_response(existing, self.kb), True

        if not self._scan_lock.acquire(blocking=False):
            raise ScannerBusyError("A scan or inference job is already running.")

        try:
            existing = self.db.get_scan_by_idempotency(idempotency_key)
            if existing is not None:
                return format_scan_response(existing, self.kb), True

            t_total = time.perf_counter()
            trigger_mono = time.monotonic()
            created_at = datetime.now(timezone.utc)
            mass_snap = self.scale.snapshot_for_scan(trigger_mono=trigger_mono)

            raw_jpeg, rgb_img, capture_ms = self.camera.capture_jpeg()
            q_report = evaluate_pil_image(rgb_img, self.cfg)
            return self._finish_and_persist(
                source="pi-camera",
                idempotency_key=idempotency_key,
                created_at=created_at,
                t_total=t_total,
                capture_ms=capture_ms,
                rgb_img=rgb_img,
                jpeg_bytes=raw_jpeg,
                q_report=q_report,
                mass_snap=mass_snap,
            )
        finally:
            self._scan_lock.release()

    def execute_upload_scan(self, raw_bytes: bytes, idempotency_key: str) -> tuple[dict[str, Any], bool]:
        existing = self.db.get_scan_by_idempotency(idempotency_key)
        if existing is not None:
            return format_scan_response(existing, self.kb), True

        if not self._scan_lock.acquire(blocking=False):
            raise ScannerBusyError("A scan or inference job is already running.")

        try:
            existing = self.db.get_scan_by_idempotency(idempotency_key)
            if existing is not None:
                return format_scan_response(existing, self.kb), True

            t_total = time.perf_counter()
            created_at = datetime.now(timezone.utc)
            rgb_img, q_report = decode_and_evaluate(raw_bytes, self.cfg)
            if rgb_img is None:
                raise InvalidUploadError(q_report.message or "Uploaded file is not a valid image.")

            return self._finish_and_persist(
                source="browser-upload",
                idempotency_key=idempotency_key,
                created_at=created_at,
                t_total=t_total,
                capture_ms=0.0,
                rgb_img=rgb_img,
                jpeg_bytes=None,
                q_report=q_report,
                mass_snap=not_applicable_snapshot(),
            )
        finally:
            self._scan_lock.release()

    def _finish_and_persist(
        self,
        source: str,
        idempotency_key: str,
        created_at: datetime,
        t_total: float,
        capture_ms: float,
        rgb_img: Image.Image,
        jpeg_bytes: bytes | None,
        q_report: QualityReport,
        mass_snap: MassSnapshot,
    ) -> tuple[dict[str, Any], bool]:
        scan_id = str(uuid.uuid4())

        pred_id = None
        pred_name = None
        top1_score = None
        runner_id = None
        runner_name = None
        runner_score = None
        all_scores_json = None
        preprocess_ms = 0.0
        inference_ms = 0.0
        lookup_ms = 0.0

        if q_report.passed:
            inf = self.engine.predict_pil(rgb_img)
            dec = self.gate.evaluate(inf.top1_score, inf.runner_up_score)
            decision_status = dec.decision_status
            rejection_reason = None
            preprocess_ms = inf.preprocess_ms
            inference_ms = inf.inference_ms
            all_scores_json = json.dumps(inf.all_scores)

            if decision_status in ("accepted_prediction", "verification_required"):
                pred_id = inf.top1_class_id
                pred_name = inf.top1_name
                top1_score = inf.top1_score
                runner_id = inf.runner_up_class_id
                runner_name = inf.runner_up_name
                runner_score = inf.runner_up_score
                _, lookup_ms = self.kb.get_specimen(pred_id)
            else:
                top1_score = inf.top1_score
                runner_id = inf.runner_up_class_id
                runner_name = inf.runner_up_name
                runner_score = inf.runner_up_score
        else:
            decision_status = q_report.decision_status or "capture_error"
            rejection_reason = q_report.message

        scan_rel, thumb_rel, media_ms = self.storage.save_scan_media(
            scan_id=scan_id,
            created_at=created_at,
            rgb_image=rgb_img,
            jpeg_bytes=jpeg_bytes,
        )

        t_db = time.perf_counter()
        total_ms = round((t_db - t_total) * 1000.0 + media_ms * 0.0, 2)

        row_data = {
            "id": scan_id,
            "idempotency_key": idempotency_key,
            "created_at": created_at.isoformat(),
            "source": source,
            "predicted_specimen_id": pred_id,
            "predicted_name": pred_name,
            "top1_score": top1_score,
            "runner_up_specimen_id": runner_id,
            "runner_up_name": runner_name,
            "runner_up_score": runner_score,
            "decision_status": decision_status,
            "rejection_reason": rejection_reason,
            "all_scores_json": all_scores_json,
            "model_version": self.engine.model_version,
            "preprocessing_version": self.engine.preprocessing_version,
            "calibration_version": self.gate.calibration_version,
            "capture_ms": capture_ms,
            "quality_check_ms": q_report.quality_check_ms,
            "preprocess_ms": preprocess_ms,
            "inference_ms": inference_ms,
            "lookup_ms": lookup_ms,
            "persistence_ms": media_ms,
            "total_pipeline_ms": total_ms,
            "blur_score": q_report.blur_score,
            "exposure_status": q_report.exposure_status,
            "framing_status": q_report.framing_status,
            "captured_image_path": scan_rel,
            "thumbnail_path": thumb_rel,
            "media_status": "ok",
            "sample_mass_g": mass_snap.value_g,
            "mass_status": mass_snap.status,
            "mass_source": mass_snap.source,
            "mass_measured_at": mass_snap.measured_at,
            "mass_snapshot_age_ms": mass_snap.snapshot_age_ms,
            "mass_raw_mean": mass_snap.raw_mean,
            "mass_raw_stddev": mass_snap.raw_stddev,
            "mass_stddev_g": mass_snap.stability_metric,
            "mass_sample_count": mass_snap.sample_count,
            "mass_tare_offset_counts": mass_snap.tare_offset_counts,
            "mass_calibration_id": mass_snap.calibration_id,
            "mass_calibration_version": mass_snap.calibration_version,
            "mass_unit": "g",
            "user_verification_status": "unverified",
            "corrected_specimen_id": None,
            "verified_at": None,
            "notes": None,
        }

        event_payload = {
            "scan_id": scan_id,
            "source": source,
            "decision_status": decision_status,
            "predicted_class_id": pred_id,
            "predicted_name": pred_name,
            "top1_score": top1_score,
            "sample_mass_g": mass_snap.value_g,
            "mass_status": mass_snap.status,
        }

        try:
            saved_row, event_id, is_dup = self.db.create_scan_with_event(
                scan_row=row_data,
                event_type="scan:created",
                event_payload=event_payload,
            )
        except Exception:
            self.storage.delete_rel_paths([scan_rel, thumb_rel])
            raise

        if is_dup:
            self.storage.delete_rel_paths([scan_rel, thumb_rel])
            return format_scan_response(saved_row, self.kb), True

        if event_id is not None:
            self.broker.publish_persisted(event_id, "scan:created", saved_row["created_at"], event_payload)

        return format_scan_response(saved_row, self.kb), False