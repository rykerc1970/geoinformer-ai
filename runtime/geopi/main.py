from __future__ import annotations

import asyncio
import json
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
from fastapi import FastAPI, File, Header, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from runtime.geopi.camera import CameraService, CameraUnavailableError, ScannerBusyError
from runtime.geopi.config import GeoPiConfig
from runtime.geopi.database import Database
from runtime.geopi.decision import DecisionGate
from runtime.geopi.events import EventBroker
from runtime.geopi.health import collect_health_payload
from runtime.geopi.inference import InferenceEngine
from runtime.geopi.knowledge_base import KnowledgeBase
from runtime.geopi.pipeline import InvalidUploadError, ScanPipeline, format_scan_response
from runtime.geopi.scale import ScaleService, load_legacy_calibration
from runtime.geopi import system as system_ctl
from runtime.geopi import wifi as wifi_ctl
from runtime.geopi.schemas import (
    ClearHistoryRequest,
    PowerActionRequest,
    ScaleCalibrationRequest,
    ScaleConfigRequest,
    ScaleTareRequest,
    VerificationPatchRequest,
    WifiConnectRequest,
    WifiUpdateRequest,
)
from runtime.geopi.storage import MediaStorage


def create_app(
    cfg: GeoPiConfig | None = None,
    camera: CameraService | None = None,
    scale: ScaleService | None = None,
    start_hardware: bool = True,
) -> FastAPI:
    cfg = cfg or GeoPiConfig.from_env()
    storage = MediaStorage(cfg)
    kb = KnowledgeBase(cfg.specimens_path, cfg.references_dir, cfg.model_dir / "class_map.json")
    engine = InferenceEngine(cfg.model_dir, num_threads=cfg.num_threads)
    gate = DecisionGate(cfg.model_dir / "calibration.json")
    db = Database(cfg)

    legacy_cal = load_legacy_calibration(cfg.legacy_hx711_cal_path, cfg)
    db.initialize(kb.list_specimens(), legacy_cal=legacy_cal)
    active_cal = db.get_active_calibration()

    cam_svc = camera or CameraService()
    scale_svc = scale or ScaleService(cfg, initial_calibration=active_cal)
    if active_cal is not None:
        scale_svc.set_active_calibration(active_cal)

    broker = EventBroker()
    pipeline = ScanPipeline(cfg, cam_svc, scale_svc, engine, gate, kb, storage, db, broker)

    async def _scale_telemetry_loop(stop_ev: asyncio.Event) -> None:
        prev_sig: tuple | None = None
        prev_overload = "ok"
        last_sent = 0.0
        while not stop_ev.is_set():
            try:
                st = scale_svc.get_status()
                now = time.monotonic()
                rounded_g = round(st.reading_g, 1) if st.reading_g is not None else None
                sig = (st.connected, st.stability_status, st.overload_status, st.tare_valid, st.calibration_version, rounded_g)

                if st.overload_status == "overload" and prev_overload != "overload":
                    ev_id, ev_ts = db.record_event("scale:overload", st.to_dict())
                    broker.publish_persisted(ev_id, "scale:overload", ev_ts, st.to_dict())
                prev_overload = st.overload_status

                if sig != prev_sig or (now - last_sent) >= 2.0:
                    broker.publish_ephemeral("scale:status", st.to_dict())
                    prev_sig = sig
                    last_sent = now
            except Exception:
                pass

            try:
                await asyncio.wait_for(stop_ev.wait(), timeout=0.35)
            except asyncio.TimeoutError:
                continue

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        db.reconcile_media(storage)
        if start_hardware:
            cam_svc.start()
            scale_svc.start()
        stop_ev = asyncio.Event()
        telemetry_task = asyncio.create_task(_scale_telemetry_loop(stop_ev))
        try:
            yield
        finally:
            stop_ev.set()
            await telemetry_task
            if start_hardware:
                cam_svc.stop()
                scale_svc.stop()
            db.close()

    app = FastAPI(title="GeoInformer AI", version=engine.model_version, lifespan=lifespan)
    app.state.cfg = cfg
    app.state.db = db
    app.state.storage = storage
    app.state.kb = kb
    app.state.engine = engine
    app.state.gate = gate
    app.state.camera = cam_svc
    app.state.scale = scale_svc
    app.state.broker = broker
    app.state.pipeline = pipeline

    @app.get("/api/health")
    def get_health() -> dict:
        return collect_health_payload(cfg, cam_svc, scale_svc, engine, gate, db, storage)

    @app.get("/api/camera/stream")
    def stream_camera() -> StreamingResponse:
        status = cam_svc.get_status()
        if not status.ready:
            raise HTTPException(status_code=503, detail=status.error or "Camera not ready.")

        def frame_generator():
            fails = 0
            try:
                while True:
                    if pipeline.is_busy():
                        time.sleep(0.15)
                        continue
                    try:
                        frame = cam_svc.capture_preview_jpeg(max_width=640, quality=70)
                        fails = 0
                    except CameraUnavailableError:
                        break
                    except Exception:
                        # one bad frame (e.g. capture raced a scan) must not kill the stream
                        fails += 1
                        if fails >= 5:
                            break
                        time.sleep(0.3)
                        continue
                    yield (
                        b"--frame\r\n"
                        b"Content-Type: image/jpeg\r\n"
                        + f"Content-Length: {len(frame)}\r\n\r\n".encode("ascii")
                        + frame
                        + b"\r\n"
                    )
                    time.sleep(0.18)
            except GeneratorExit:
                return

        return StreamingResponse(
            frame_generator(),
            media_type="multipart/x-mixed-replace; boundary=frame",
            headers={
                "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
                "X-Accel-Buffering": "no",
            },
        )

    @app.get("/api/admin/wifi")
    def get_wifi(scan: bool = Query(default=False)) -> dict:
        return wifi_ctl.get_status(scan=scan)

    @app.post("/api/admin/wifi/connect")
    def connect_wifi(body: WifiConnectRequest) -> dict:
        try:
            return wifi_ctl.connect(body.ssid, body.password, body.profile_name, body.hidden, body.autoconnect)
        except wifi_ctl.WifiError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @app.patch("/api/admin/wifi/saved")
    def update_saved_wifi(body: WifiUpdateRequest) -> dict:
        try:
            return wifi_ctl.update_saved(body.profile_name, body.ssid, body.password, body.autoconnect, body.priority)
        except wifi_ctl.WifiError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @app.delete("/api/admin/wifi/saved")
    def delete_saved_wifi(name: str = Query(min_length=1)) -> dict:
        try:
            return wifi_ctl.delete_saved(name)
        except wifi_ctl.WifiError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @app.get("/api/specimens")
    def list_specimens() -> dict:
        return {"specimens": kb.list_specimens(), "count": len(kb.list_specimens())}

    @app.get("/api/specimens/{specimen_id}")
    def get_specimen(specimen_id: str) -> dict:
        sp, _ = kb.get_specimen(specimen_id)
        if sp is None:
            raise HTTPException(status_code=404, detail="Specimen not found.")
        return sp

    @app.get("/api/specimens/{specimen_id}/reference-image")
    def get_specimen_reference_image(specimen_id: str) -> FileResponse:
        ref = kb.get_reference_image_path(specimen_id)
        if ref is None:
            raise HTTPException(status_code=404, detail="Reference image not found.")
        return FileResponse(ref, media_type="image/jpeg")

    @app.get("/api/scans")
    def list_scans(
        search: str | None = None,
        category: str | None = None,
        status: str | None = None,
        source: str | None = None,
        verification_state: str | None = None,
        sort_by: str = Query(default="created_at"),
        sort_dir: str = Query(default="desc"),
        limit: int = Query(default=25, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
    ) -> dict:
        rows, total = db.list_scans(
            search=search,
            category=category,
            status=status,
            source=source,
            verification_status=verification_state,
            sort_by=sort_by,
            sort_dir=sort_dir,
            limit=limit,
            offset=offset,
        )
        return {
            "items": [format_scan_response(r, kb) for r in rows],
            "total": total,
            "limit": limit,
            "offset": offset,
        }

    @app.get("/api/scans/{scan_id}")
    def get_scan(scan_id: str) -> dict:
        row = db.get_scan(scan_id)
        if row is None:
            raise HTTPException(status_code=404, detail="Scan not found.")
        return format_scan_response(row, kb)

    @app.get("/api/scans/{scan_id}/image")
    def get_scan_image(scan_id: str) -> FileResponse:
        row = db.get_scan(scan_id)
        if row is None or row.get("media_status") != "ok":
            raise HTTPException(status_code=404, detail="Scan image unavailable.")
        path = storage.resolve_safe_path(row.get("captured_image_path"))
        if path is None or not path.is_file():
            raise HTTPException(status_code=404, detail="Scan image file missing.")
        return FileResponse(path, media_type="image/jpeg")

    @app.get("/api/scans/{scan_id}/thumbnail")
    def get_scan_thumbnail(scan_id: str) -> FileResponse:
        row = db.get_scan(scan_id)
        if row is None or row.get("media_status") != "ok":
            raise HTTPException(status_code=404, detail="Scan thumbnail unavailable.")
        path = storage.resolve_safe_path(row.get("thumbnail_path"))
        if path is None or not path.is_file():
            raise HTTPException(status_code=404, detail="Scan thumbnail missing.")
        return FileResponse(path, media_type="image/webp")

    @app.post("/api/scans/capture")
    def capture_scan(idempotency_key: str | None = Header(default=None, alias="Idempotency-Key")) -> JSONResponse:
        key = (idempotency_key or str(uuid.uuid4())).strip()
        try:
            res, is_dup = pipeline.execute_pi_capture(key)
            return JSONResponse(status_code=200 if is_dup else 201, content=res)
        except ScannerBusyError as exc:
            return JSONResponse(status_code=409, content={"code": "scanner_busy", "detail": str(exc)})
        except CameraUnavailableError as exc:
            return JSONResponse(status_code=503, content={"code": "camera_unavailable", "detail": str(exc)})

    @app.post("/api/scans/test-image")
    async def upload_test_image(
        file: UploadFile = File(...),
        idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ) -> JSONResponse:
        allowed_types = {"image/jpeg", "image/jpg", "image/png", "image/webp"}
        if file.content_type and file.content_type.lower() not in allowed_types:
            raise HTTPException(status_code=415, detail="Unsupported media type. Upload JPEG, PNG, or WebP.")

        raw = await file.read(cfg.max_upload_bytes + 1)
        if len(raw) > cfg.max_upload_bytes:
            raise HTTPException(status_code=413, detail=f"Image exceeds max upload size ({cfg.max_upload_bytes // (1024*1024)} MB).")

        key = (idempotency_key or str(uuid.uuid4())).strip()
        try:
            res, is_dup = pipeline.execute_upload_scan(raw, key)
            return JSONResponse(status_code=200 if is_dup else 201, content=res)
        except ScannerBusyError as exc:
            return JSONResponse(status_code=409, content={"code": "scanner_busy", "detail": str(exc)})
        except InvalidUploadError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @app.patch("/api/scans/{scan_id}/verification")
    def verify_scan(scan_id: str, body: VerificationPatchRequest) -> dict:
        if body.corrected_specimen_id is not None:
            sp, _ = kb.get_specimen(body.corrected_specimen_id)
            if sp is None:
                raise HTTPException(status_code=400, detail="Unknown corrected_specimen_id.")
        updated, ev_id = db.update_verification(
            scan_id=scan_id,
            user_verification_status=body.user_verification_status,
            corrected_specimen_id=body.corrected_specimen_id,
            notes=body.notes,
        )
        if updated is None:
            raise HTTPException(status_code=404, detail="Scan not found.")
        if ev_id is not None:
            broker.publish_persisted(
                ev_id,
                "scan:updated",
                updated["verified_at"] or updated["created_at"],
                {
                    "scan_id": scan_id,
                    "user_verification_status": updated["user_verification_status"],
                    "corrected_specimen_id": updated["corrected_specimen_id"],
                },
            )
        return format_scan_response(updated, kb)

    @app.delete("/api/scans/{scan_id}")
    def delete_scan(scan_id: str) -> dict:
        deleted, ev_id = db.delete_scan(scan_id)
        if deleted is None:
            raise HTTPException(status_code=404, detail="Scan not found.")
        storage.delete_rel_paths([deleted.get("captured_image_path"), deleted.get("thumbnail_path")])
        if ev_id is not None:
            broker.publish_persisted(ev_id, "scan:deleted", deleted["created_at"], {"scan_id": scan_id})
        return {"deleted": True, "scan_id": scan_id}

    @app.delete("/api/scans")
    def clear_scans(body: ClearHistoryRequest) -> dict:
        if body.confirm != "CLEAR_HISTORY":
            raise HTTPException(status_code=400, detail="Explicit confirmation token 'CLEAR_HISTORY' required.")
        rows, ev_id = db.clear_scans()
        for r in rows:
            storage.delete_rel_paths([r.get("captured_image_path"), r.get("thumbnail_path")])
        broker.publish_persisted(ev_id, "scan:deleted", "", {"cleared_all": True, "count": len(rows)})
        return {"cleared": True, "deleted_count": len(rows)}

    @app.get("/api/export.csv")
    def export_csv() -> Response:
        csv_text = db.export_csv()
        return Response(
            content=csv_text,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="geoinformer-scans.csv"'},
        )

    @app.get("/api/events")
    async def sse_events(request: Request, last_event_id: int | None = Query(default=None)) -> StreamingResponse:
        hdr_id = request.headers.get("last-event-id")
        resolved_id = int(hdr_id) if (hdr_id and hdr_id.isdigit()) else last_event_id
        return StreamingResponse(
            broker.stream(db, last_event_id=resolved_id),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/api/admin/system")
    def get_system_monitor() -> dict:
        return system_ctl.collect_system_monitor(cfg.data_root)

    @app.post("/api/admin/power")
    def power_action(body: PowerActionRequest) -> dict:
        # Explicit POST with a literal confirmation token only. Nothing else triggers this.
        if body.action not in ("reboot", "poweroff"):
            raise HTTPException(status_code=400, detail="action must be 'reboot' or 'poweroff'.")
        if body.confirm != system_ctl.POWER_CONFIRM:
            raise HTTPException(status_code=400, detail="Missing power confirmation token.")
        if pipeline.is_busy():
            raise HTTPException(status_code=409, detail="A scan is running; wait for it to finish.")
        try:
            message = system_ctl.schedule_power_action(body.action)
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc))
        return {"ok": True, "action": body.action, "message": message}

    @app.post("/api/scale/config")
    def configure_scale(body: ScaleConfigRequest) -> dict:
        valid_pins = range(2, 28)
        if body.dt_bcm not in valid_pins or body.sck_bcm not in valid_pins or body.dt_bcm == body.sck_bcm:
            raise HTTPException(status_code=400, detail="dt_bcm and sck_bcm must be different BCM pins 2-27.")
        if body.channel != "A" or body.gain != 128 or body.rate_sps != 10 or body.polarity_inverted:
            raise HTTPException(
                status_code=409,
                detail="This build supports channel A, gain 128, 10 SPS, normal polarity only. Only the pins can change.",
            )
        try:
            scale_svc.reconfigure_pins(body.dt_bcm, body.sck_bcm)
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc))
        return scale_svc.get_status().to_dict()

    @app.get("/api/scale/status")
    def get_scale_status() -> dict:
        return scale_svc.get_status().to_dict()

    @app.post("/api/scale/tare")
    def tare_scale(body: ScaleTareRequest) -> dict:
        try:
            st = scale_svc.tare(confirm=body.confirm, allow_pan_shift=body.allow_pan_shift)
            broker.publish_ephemeral("scale:status", st.to_dict())
            return st.to_dict()
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc))

    @app.get("/api/scale/calibration")
    def get_scale_calibration() -> dict:
        active = db.get_active_calibration()
        history = [c.to_dict() for c in db.list_calibrations()]
        return {"active": active.to_dict() if active else None, "history": history}

    @app.post("/api/scale/calibration")
    def calibrate_scale(body: ScaleCalibrationRequest) -> dict:
        try:
            rec = scale_svc.calibrate_with_known_mass(
                known_mass_g=body.known_mass_g,
                confirm=body.confirm,
                operator_note=body.operator_note,
                zero_offset_counts_override=body.zero_offset_counts_override,
            )
            ev_id = db.save_calibration(rec)
            broker.publish_persisted(ev_id, "scale:calibration_updated", rec.created_at, rec.to_dict())
            broker.publish_ephemeral("scale:status", scale_svc.get_status().to_dict())
            return {"active": rec.to_dict(), "event_id": ev_id}
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc))

    @app.post("/api/admin/backup")
    def create_backup() -> dict:
        bzip = db.create_backup(storage)
        return {"backup_file": bzip.name, "size_bytes": bzip.stat().st_size, "path": str(bzip)}

    @app.post("/api/admin/benchmark")
    def run_benchmark(runs: int = Query(default=20, ge=5, le=100)) -> dict:
        if pipeline.is_busy():
            raise HTTPException(status_code=409, detail="Scanner is currently busy.")
        ref_path = kb.get_reference_image_path("obsidian")
        if ref_path is None:
            raise HTTPException(status_code=500, detail="Reference image missing for benchmark.")
        from PIL import Image
        with Image.open(ref_path) as im:
            im.load()
            sample = im.convert("RGB")

        times: list[float] = []
        for _ in range(runs):
            res = engine.predict_pil(sample)
            times.append(res.inference_ms)
        arr = np.array(times, dtype=np.float64)
        return {
            "runs": runs,
            "num_threads": engine.num_threads,
            "model_version": engine.model_version,
            "p50_ms": round(float(np.percentile(arr, 50)), 2),
            "p95_ms": round(float(np.percentile(arr, 95)), 2),
            "max_ms": round(float(np.max(arr)), 2),
        }

    @app.get("/api/admin/diagnostics")
    def export_diagnostics() -> Response:
        payload = collect_health_payload(cfg, cam_svc, scale_svc, engine, gate, db, storage)
        payload["recent_reconciliation"] = db.reconcile_media(storage)
        payload["active_calibration"] = (db.get_active_calibration().to_dict() if db.get_active_calibration() else None)
        return Response(
            content=json.dumps(payload, indent=2),
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="geoinformer-diagnostics.json"'},
        )

    dist_dir = cfg.frontend_dist_dir
    if dist_dir.exists() and (dist_dir / "index.html").exists():
        assets_dir = dist_dir / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

        @app.get("/{full_path:path}")
        def serve_spa(full_path: str) -> FileResponse:
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="API endpoint not found.")
            candidate = (dist_dir / full_path).resolve()
            if full_path and candidate.is_file():
                try:
                    candidate.relative_to(dist_dir.resolve())
                    return FileResponse(candidate)
                except ValueError:
                    pass
            return FileResponse(dist_dir / "index.html")
    else:
        @app.get("/")
        def api_root() -> dict:
            return {"app": "GeoInformer AI", "status": "api_ready", "frontend_built": False}

    return app


app = create_app()