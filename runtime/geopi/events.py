from __future__ import annotations

import asyncio
import json
import threading
from datetime import datetime, timezone
from typing import Any, AsyncIterator

from runtime.geopi.database import Database


def format_sse(event_type: str, data: dict[str, Any], event_id: int | None = None) -> str:
    lines: list[str] = []
    if event_id is not None:
        lines.append(f"id: {event_id}")
    lines.append(f"event: {event_type}")
    lines.append(f"data: {json.dumps(data)}")
    return "\n".join(lines) + "\n\n"


class EventBroker:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._subscribers: set[tuple[asyncio.AbstractEventLoop, asyncio.Queue[str]]] = set()

    def publish_persisted(self, event_id: int, event_type: str, created_at: str, payload: dict[str, Any]) -> None:
        msg = format_sse(
            event_type,
            {"event_id": event_id, "event_type": event_type, "created_at": created_at, "payload": payload},
            event_id=event_id,
        )
        self._broadcast_raw(msg)

    def publish_ephemeral(self, event_type: str, payload: dict[str, Any]) -> None:
        msg = format_sse(
            event_type,
            {
                "event_id": None,
                "event_type": event_type,
                "created_at": datetime.now(timezone.utc).isoformat(),
                "payload": payload,
            },
            event_id=None,
        )
        self._broadcast_raw(msg)

    def _broadcast_raw(self, raw_sse: str) -> None:
        with self._lock:
            subs = list(self._subscribers)
        for loop, q in subs:
            if not loop.is_closed():
                loop.call_soon_threadsafe(self._safe_put, q, raw_sse)

    @staticmethod
    def _safe_put(q: asyncio.Queue[str], item: str) -> None:
        if q.full():
            try:
                q.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            q.put_nowait(item)
        except asyncio.QueueFull:
            pass

    async def stream(self, db: Database, last_event_id: int | None = None) -> AsyncIterator[str]:
        loop = asyncio.get_running_loop()
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=128)
        entry = (loop, q)
        with self._lock:
            self._subscribers.add(entry)
        try:
            if last_event_id is not None:
                missed, resync = db.get_events_since(last_event_id)
                if resync:
                    yield format_sse("resync_required", {"reason": "requested_event_id_out_of_range"})
                else:
                    for ev in missed:
                        yield format_sse(ev["event_type"], ev, event_id=ev["event_id"])

            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=15.0)
                    yield msg
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            with self._lock:
                self._subscribers.discard(entry)