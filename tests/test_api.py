import io
import time
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from runtime.geopi.camera import CameraStatus
from runtime.geopi.config import GeoPiConfig
from runtime.geopi.main import create_app
from runtime.geopi.scale import ScaleCalibrationRecord, ScaleService, SimulatedScaleBackend


class MockCameraService:
    def __init__(self, sample_image_path: Path) -> None:
        self.raw_bytes = sample_image_path.read_bytes()

    def start(self) -> None:
        return

    def stop(self) -> None:
        return

    def get_status(self) -> CameraStatus:
        return CameraStatus(detected=True, ready=True, model="OV5647-MOCK", resolution=(1296, 972), error=None)

    def capture_jpeg(self) -> tuple[bytes, Image.Image, float]:
        with Image.open(io.BytesIO(self.raw_bytes)) as im:
            im.load()
            return self.raw_bytes, im.convert("RGB"), 12.5


def _make_test_app(tmp_path: Path):
    base = GeoPiConfig.from_env()
    cfg = GeoPiConfig(
        project_root=base.project_root,
        data_root=tmp_path / "var_lib",
        model_dir=base.model_dir,
        specimens_path=base.specimens_path,
        references_dir=base.references_dir,
        frontend_dist_dir=tmp_path / "no_dist",
        legacy_hx711_cal_path=tmp_path / "no_legacy_cal.json",
    )
    cal = ScaleCalibrationRecord("cal-1", 1, "2026-11-28T00:00:00Z", "2026-11-28T00:00:00Z", True, "test", 1000.0, "A", 128, 10, 650000.0, 1000.0, "2pt", "sim", "[]", 0.1, None)
    scale = ScaleService(cfg, backend=SimulatedScaleBackend(775000), initial_calibration=cal)
    now = time.monotonic()
    for _ in range(10):
        scale.process_sample(775000, "ok", sample_mono=now)  # 125.0 g stable
    cam = MockCameraService(cfg.references_dir / "obsidian.jpg")
    app = create_app(cfg=cfg, camera=cam, scale=scale, start_hardware=False)
    app.state.db.save_calibration(cal)
    return app, scale


def test_full_api_workflow_and_idempotency(tmp_path: Path) -> None:
    app, scale = _make_test_app(tmp_path)
    with TestClient(app) as client:
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["model"]["num_classes"] == 16

        sps = client.get("/api/specimens")
        assert sps.status_code == 200 and sps.json()["count"] == 16

        # 1. Camera capture attaches stable mass 125.0 g
        c1 = client.post("/api/scans/capture", headers={"Idempotency-Key": "cap-001"})
        assert c1.status_code == 201
        d1 = c1.json()
        assert d1["source"] == "pi-camera"
        assert d1["predicted_class_id"] == "obsidian"
        assert d1["mass"]["value_g"] == 125.0
        assert d1["mass"]["status"] == "stable"
        assert d1["mass"]["calibration_version"] == 1

        # 2. Change live scale mass, repeat same Idempotency-Key -> exact original mass returned
        now = time.monotonic()
        for _ in range(10):
            scale.process_sample(950000, "ok", sample_mono=now)  # 300.0 g
        c1_retry = client.post("/api/scans/capture", headers={"Idempotency-Key": "cap-001"})
        assert c1_retry.status_code == 200
        assert c1_retry.json()["scan_id"] == d1["scan_id"]
        assert c1_retry.json()["mass"]["value_g"] == 125.0

        # 3. Browser upload -> mass must be not_applicable
        ref_bytes = (GeoPiConfig.from_env().references_dir / "coal.jpg").read_bytes()
        u1 = client.post(
            "/api/scans/test-image",
            files={"file": ("fossil.jpg", ref_bytes, "image/jpeg")},
            headers={"Idempotency-Key": "up-001"},
        )
        assert u1.status_code == 201
        du = u1.json()
        assert du["source"] == "browser-upload"
        assert du["mass"]["value_g"] is None
        assert du["mass"]["status"] == "not_applicable"
        assert du["mass"]["source"] == "not_applicable"

        # 4. Invalid upload rejected cleanly with 400
        bad_up = client.post(
            "/api/scans/test-image",
            files={"file": ("bad.jpg", b"corrupt-bytes", "image/jpeg")},
        )
        assert bad_up.status_code == 400

        # 5. Concurrent scan lock returns 409 scanner_busy
        app.state.pipeline._scan_lock.acquire()
        try:
            busy = client.post("/api/scans/capture", headers={"Idempotency-Key": "cap-busy"})
            assert busy.status_code == 409
            assert busy.json()["code"] == "scanner_busy"
        finally:
            app.state.pipeline._scan_lock.release()

        # 6. Verification & CSV export
        v = client.patch(
            f"/api/scans/{d1['scan_id']}/verification",
            json={"user_verification_status": "confirmed", "notes": "Verified obsidian"},
        )
        assert v.status_code == 200
        assert v.json()["user_verification"]["status"] == "confirmed"
        assert v.json()["predicted_class_id"] == "obsidian"

        csv_res = client.get("/api/export.csv")
        assert csv_res.status_code == 200
        assert "125.00" in csv_res.text

        # 7. Scale tare rejected while 300 g loaded; succeeds when empty
        tare_fail = client.post("/api/scale/tare", json={"confirm": True})
        assert tare_fail.status_code == 409

        now = time.monotonic()
        for _ in range(10):
            scale.process_sample(650200, "ok", sample_mono=now)
        tare_ok = client.post("/api/scale/tare", json={"confirm": True})
        assert tare_ok.status_code == 200
        assert tare_ok.json()["tare_valid"] is True

        # 8. Calibration preserves history
        for _ in range(10):
            scale.process_sample(1000200, "ok", sample_mono=now)  # +350k counts
        cal_res = client.post("/api/scale/calibration", json={"known_mass_g": 350.0, "confirm": True})
        assert cal_res.status_code == 200
        assert cal_res.json()["active"]["version"] == 2
        assert len(client.get("/api/scale/calibration").json()["history"]) == 2

        # 9. Backup, scan deletion, and clear history confirmation
        bkp = client.post("/api/admin/backup")
        assert bkp.status_code == 200

        del_one = client.delete(f"/api/scans/{d1['scan_id']}")
        assert del_one.status_code == 200
        assert client.get(f"/api/scans/{d1['scan_id']}/image").status_code == 404

        bad_clr = client.request("DELETE", "/api/scans", json={"confirm": "WRONG"})
        assert bad_clr.status_code == 400
        ok_clr = client.request("DELETE", "/api/scans", json={"confirm": "CLEAR_HISTORY"})
        assert ok_clr.status_code == 200
        assert client.get("/api/scans").json()["total"] == 0

def test_camera_rotate_180_flag(monkeypatch):
    from runtime.geopi.camera import CameraService

    monkeypatch.delenv("GEOPI_CAMERA_ROTATE_180", raising=False)
    assert CameraService().rotate_180 is True
    monkeypatch.setenv("GEOPI_CAMERA_ROTATE_180", "0")
    assert CameraService().rotate_180 is False
    assert CameraService(rotate_180=True).rotate_180 is True


def test_wifi_terse_parse_and_routes():
    from runtime.geopi.wifi import _split_terse

    assert _split_terse(r"*:My\:Net:80:2412 MHz:WPA2") == ["*", "My:Net", "80", "2412 MHz", "WPA2"]


def test_wifi_and_stream_routes_exist(tmp_path: Path) -> None:
    app, _ = _make_test_app(tmp_path)
    with TestClient(app) as client:
        r = client.get("/api/admin/wifi")
        assert r.status_code == 200
        body = r.json()
        assert {"available", "networks", "saved_networks", "error"} <= set(body)
        assert client.post("/api/admin/wifi/connect", json={"ssid": ""}).status_code == 400
        assert client.delete("/api/admin/wifi/saved", params={"name": "x"}).status_code in (400, 200)


def test_system_power_scale_config_routes(tmp_path: Path) -> None:
    app, _ = _make_test_app(tmp_path)
    with TestClient(app) as client:
        s = client.get("/api/admin/system")
        assert s.status_code == 200
        body = s.json()
        for key in ("hostname", "cpu_percent", "mem_total_mb", "disk_percent", "net_interfaces", "processes"):
            assert key in body
        # power must never fire without the exact confirmation token
        assert client.post("/api/admin/power", json={"action": "reboot", "confirm": "yes"}).status_code == 400
        assert client.post("/api/admin/power", json={"action": "format", "confirm": "CONFIRM_POWER_ACTION"}).status_code == 400
        assert client.post("/api/scale/config", json={"dt_bcm": 5, "sck_bcm": 5}).status_code == 400
        assert client.post("/api/scale/config", json={"dt_bcm": 5, "sck_bcm": 6, "gain": 64}).status_code == 409
        assert client.post("/api/scale/config", json={"dt_bcm": 22, "sck_bcm": 23}).status_code == 409  # simulated backend
