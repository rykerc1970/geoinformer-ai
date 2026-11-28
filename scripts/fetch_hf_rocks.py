#!/usr/bin/env python3
"""
Download udayl/rocks (MIT) ZIP archives via huggingface_hub and extract
clean RGB JPEGs into dataset/raw/hf_udayl_rocks/<class_id>/ with licenses.csv.
"""
import csv
import hashlib
import io
import json
import re
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

from huggingface_hub import snapshot_download
from PIL import Image, ImageOps
from tqdm import tqdm

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
GENERIC_DIRS = {"train", "test", "val", "valid", "validation", "images", "image", "dataset", "data", "rocks"}

ALIASES = {
    "granites": "granite",
    "basalts": "basalt",
    "sandstones": "sandstone",
    "limestones": "limestone",
    "shales": "shale",
    "marbles": "marble",
    "slates": "slate",
    "fossils": "fossil_bearing_material",
    "fossil": "fossil_bearing_material",
    "meteorite": "meteorite_like_specimen",
    "meteorites": "meteorite_like_specimen",
    "rock_salt": "halite",
}


def normalize_label(raw: str) -> str:
    s = raw.strip().lower()
    s = re.sub(r"[^a-z0-9]+", "_", s).strip("_")
    return ALIASES.get(s, s)


def extract_class_name(parts: tuple[str, ...]) -> str | None:
    dirs = [p for p in parts[:-1] if p and not p.startswith("__MACOSX")]
    if not dirs:
        return None
    for d in reversed(dirs):
        if normalize_label(d) not in GENERIC_DIRS:
            return d
    return None


def main() -> None:
    cmap = json.loads(Path("dataset/class_map.json").read_text(encoding="utf-8"))
    valid_16 = {c["id"] for c in cmap["classes"]}

    print("Fetching udayl/rocks repository snapshot...")
    repo_dir = Path(snapshot_download(repo_id="udayl/rocks", repo_type="dataset"))
    zips = sorted(repo_dir.rglob("*.zip"))
    if not zips:
        raise FileNotFoundError(f"No .zip files found inside {repo_dir}")

    out_root = Path("dataset/raw/hf_udayl_rocks")
    out_root.mkdir(parents=True, exist_ok=True)

    seen_hashes: set[str] = set()
    counts: Counter[str] = Counter()
    folder_map_counts: dict[tuple[str, str, str], int] = defaultdict(int)
    license_rows = []
    skipped_small_or_bad = 0
    skipped_dupes = 0
    idx_counter = 0

    for zp in zips:
        with zipfile.ZipFile(zp, "r") as zf:
            members = [m for m in zf.infolist() if not m.is_dir() and Path(m.filename).suffix.lower() in IMAGE_EXTS]
            for info in tqdm(members, desc=f"Extract [{zp.name[:28]}]"):
                p = Path(info.filename)
                if any(part.startswith("__MACOSX") or part.startswith(".") for part in p.parts):
                    continue
                raw_cls = extract_class_name(p.parts)
                if not raw_cls:
                    continue

                norm = normalize_label(raw_cls)
                target = norm if norm in valid_16 else "out_of_scope"

                try:
                    raw_bytes = zf.read(info.filename)
                    digest = hashlib.sha256(raw_bytes).hexdigest()
                    if digest in seen_hashes:
                        skipped_dupes += 1
                        continue
                    with Image.open(io.BytesIO(raw_bytes)) as im:
                        im = ImageOps.exif_transpose(im).convert("RGB")
                        if min(im.size) < 128:
                            skipped_small_or_bad += 1
                            continue
                        target_dir = out_root / target
                        target_dir.mkdir(parents=True, exist_ok=True)
                        out_file = target_dir / f"hf_{digest[:12]}_{idx_counter:05d}.jpg"
                        if not out_file.exists():
                            im.save(out_file, format="JPEG", quality=95)
                    seen_hashes.add(digest)
                    idx_counter += 1
                except Exception:
                    skipped_small_or_bad += 1
                    continue

                counts[target] += 1
                folder_map_counts[(zp.name, raw_cls, target)] += 1
                license_rows.append({
                    "relative_path": out_file.as_posix(),
                    "source": "hf_udayl_rocks",
                    "original_class": raw_cls,
                    "mapped_class": target,
                    "license_or_permission": "MIT",
                    "source_url": "https://huggingface.co/datasets/udayl/rocks",
                    "author": "udayl (Hugging Face)",
                })

    lic_path = out_root / "licenses.csv"
    with lic_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["relative_path", "source", "original_class", "mapped_class", "license_or_permission", "source_url", "author"],
        )
        writer.writeheader()
        writer.writerows(license_rows)

    print("\n=== Archive Folder Mapping ===")
    for (zname, raw_cls, target), cnt in sorted(folder_map_counts.items()):
        print(f"  {zname:42s} | {raw_cls:22s} -> {target:16s} ({cnt})")

    print("\n=== Hugging Face udayl/rocks Summary ===")
    for k, v in sorted(counts.items()):
        print(f"  {k:25s}: {v}")
    print(f"  Exact dupes skipped      : {skipped_dupes}")
    print(f"  Too small / corrupt      : {skipped_small_or_bad}")
    print(f"Saved attribution log: {lic_path}")


if __name__ == "__main__":
    main()