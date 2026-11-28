#!/usr/bin/env python3
import csv
import re
import shutil
from collections import Counter
from pathlib import Path

KEEP_HINT_RE = re.compile(r"\b(specimen|hand[ _-]?sample|crystal|trilobite|ammonite|fossil)\b", re.I)

HARD_BAN_RE = re.compile(
    r"(geograph\.org\.uk|\b("
    r"statue|bust|sculpture|relief|fresco|church|chapel|cathedral|abbey|monastery|"
    r"castle|palace|building|house|facade|wall|roof|paving|cobble|street|road|bridge|"
    r"railway|railroad|train|station|christmas|festival|lamp|boxes|shelf|showcase|"
    r"display[ _-]?case|gravestone|headstone|tomb|monument|plaque|map|chart|diagram|"
    r"infographic|poster|stamp|coin|glass[ _-]?marble|bracelet|necklace|ring|"
    r"dead[ _-]?sea|beach|shore|coast|cliff|canyon|gorge|valley|mountain|peak|ridge|"
    r"forest|woods|trees|landscape|panoram|quarry|open[ _-]?pit|mine[ _-]?cart|"
    r"people|person|portrait|field|farm|meadow|waterfall|river|stream|lake"
    r")\b)",
    re.I,
)


def is_noise(row: dict) -> bool:
    text = f"{row.get('original_class', '')} {row.get('relative_path', '')}"
    if not HARD_BAN_RE.search(text):
        return False
    # Allow explicit specimen photos even if filename mentions origin (e.g., quarry) unless clearly an object/chart/room
    if KEEP_HINT_RE.search(text) and not re.search(
        r"(geograph\.org\.uk|\b(statue|church|roof|wall|lamp|boxes|map|chart|diagram|infographic|showcase|display[ _-]?case|gravestone|christmas|train|station|glass[ _-]?marble)\b)",
        text,
        re.I,
    ):
        return False
    return True


def main() -> None:
    wm_root = Path("dataset/raw/wikimedia_commons")
    lic_path = wm_root / "licenses.csv"
    bak_path = wm_root / "licenses.csv.bak"
    shutil.copy2(lic_path, bak_path)

    excl_root = Path("dataset/raw/_excluded_noise/wikimedia")
    with lic_path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames
        rows = list(reader)

    kept = []
    removed_counts = Counter()
    kept_counts = Counter()

    for row in rows:
        cls = row["mapped_class"].strip().lower()
        src = Path(row["relative_path"])
        if is_noise(row):
            if src.exists():
                dst_dir = excl_root / cls
                dst_dir.mkdir(parents=True, exist_ok=True)
                shutil.move(str(src), str(dst_dir / src.name))
            removed_counts[cls] += 1
        else:
            if src.exists():
                kept.append(row)
                kept_counts[cls] += 1

    with lic_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(kept)

    print("Quarantined non-specimen Wikimedia files (reversible in dataset/raw/_excluded_noise/wikimedia):")
    for cls in sorted(set(removed_counts) | set(kept_counts)):
        print(f"  {cls:24s} kept={kept_counts[cls]:4d} | quarantined={removed_counts[cls]:4d}")


if __name__ == "__main__":
    main()