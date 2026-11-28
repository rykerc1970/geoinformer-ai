import asyncio
from pathlib import Path

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.database import Database
from runtime.geopi.events import EventBroker
from runtime.geopi.knowledge_base import KnowledgeBase


def test_sse_event_replay_and_resync_required(tmp_path: Path) -> None:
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
    kb = KnowledgeBase(cfg.specimens_path, cfg.references_dir, cfg.model_dir / "class_map.json")
    db = Database(cfg)
    db.initialize(kb.list_specimens())

    ev1, _ = db.record_event("scan:created", {"scan_id": "s1"}, scan_id="s1")
    ev2, _ = db.record_event("scan:updated", {"scan_id": "s1"}, scan_id="s1")
    ev3, _ = db.record_event("scan:deleted", {"scan_id": "s1"}, scan_id="s1")

    broker = EventBroker()

    async def _collect_after(last_id: int, count: int) -> list[str]:
        out: list[str] = []
        gen = broker.stream(db, last_event_id=last_id)
        try:
            for _ in range(count):
                out.append(await asyncio.wait_for(gen.__anext__(), timeout=2.0))
        finally:
            await gen.aclose()
        return out

    replayed = asyncio.run(_collect_after(ev1, 2))
    assert f"id: {ev2}" in replayed[0]
    assert "event: scan:updated" in replayed[0]
    assert f"id: {ev3}" in replayed[1]
    assert "event: scan:deleted" in replayed[1]

    # Simulate purged early events -> resync_required
    with db._write_lock:
        with db._conn:
            db._conn.execute("DELETE FROM event_log WHERE event_id <= ?", (ev2,))
    resync = asyncio.run(_collect_after(ev1, 1))
    assert "event: resync_required" in resync[0]
    db.close()