from __future__ import annotations

import json
import time
from pathlib import Path


class KnowledgeBase:
    def __init__(self, specimens_path: Path, references_dir: Path, class_map_path: Path) -> None:
        self.specimens_path = specimens_path.resolve()
        self.references_dir = references_dir.resolve()
        cmap = json.loads(class_map_path.read_text(encoding="utf-8"))
        self.class_order = [c["id"] for c in sorted(cmap["classes"], key=lambda c: int(c["index"]))]

        raw = json.loads(self.specimens_path.read_text(encoding="utf-8"))
        if isinstance(raw, dict) and "specimens" in raw:
            items = raw["specimens"]
        elif isinstance(raw, list):
            items = raw
        elif isinstance(raw, dict):
            items = list(raw.values())
        else:
            raise ValueError("Unsupported specimens.json structure.")

        self._by_id: dict[str, dict] = {}
        for item in items:
            sid = str(item["id"])
            entry = dict(item)
            ref_file = self.references_dir / f"{sid}.jpg"
            entry["has_reference_image"] = ref_file.exists()
            entry["reference_image_url"] = f"/api/specimens/{sid}/reference-image" if ref_file.exists() else None
            self._by_id[sid] = entry

        missing = [cid for cid in self.class_order if cid not in self._by_id]
        if missing:
            raise ValueError(f"specimens.json missing class IDs: {missing}")

    def list_specimens(self) -> list[dict]:
        return [self._by_id[cid] for cid in self.class_order]

    def get_specimen(self, specimen_id: str) -> tuple[dict | None, float]:
        t0 = time.perf_counter()
        item = self._by_id.get(specimen_id)
        elapsed = (time.perf_counter() - t0) * 1000.0
        return item, round(elapsed, 3)

    def get_reference_image_path(self, specimen_id: str) -> Path | None:
        if specimen_id not in self._by_id:
            return None
        candidate = (self.references_dir / f"{specimen_id}.jpg").resolve()
        if candidate.parent != self.references_dir or not candidate.exists():
            return None
        return candidate