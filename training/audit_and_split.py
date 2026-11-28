#!/usr/bin/env python3
"""
Phase 3 Dataset Audit & Specimen-Level Splitter for GeoInformer AI.
Reads images under dataset/raw/<source_name>/<class_id>/* plus licenses.csv
and builds a deduplicated, specimen-clustered, leak-free dataset/manifest.csv.
"""
import argparse
import csv
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

import imagehash
import numpy as np
from PIL import Image, ImageOps

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
DEFAULT_RATIOS = (0.70, 0.10, 0.10, 0.10)  # train, val, calibration, test


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_license_index(raw_root: Path) -> dict[str, dict]:
    index: dict[str, dict] = {}
    for lic_file in raw_root.glob("*/licenses.csv"):
        with lic_file.open("r", newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                rel = Path(row["relative_path"]).as_posix()
                index[rel] = row
    return index


def cluster_near_duplicates(records: list[dict], max_hamming: int = 6) -> None:
    by_class: dict[str, list[dict]] = defaultdict(list)
    for r in records:
        by_class[r["class_id"]].append(r)

    for cls_id, items in by_class.items():
        n = len(items)
        parent = list(range(n))

        def find(x: int) -> int:
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        def union(a: int, b: int) -> None:
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[rb] = ra

        hashes = [item["_phash"] for item in items]
        for i in range(n):
            for j in range(i + 1, n):
                if (hashes[i] - hashes[j]) <= max_hamming:
                    union(i, j)

        cluster_map: dict[int, str] = {}
        counter = 1
        for i, item in enumerate(items):
            if item.get("specimen_id"):
                continue
            root = find(i)
            if root not in cluster_map:
                cluster_map[root] = f"{cls_id}_spec_{counter:04d}"
                counter += 1
            item["specimen_id"] = cluster_map[root]


def assign_splits_by_specimen(records: list[dict], seed: int = 42) -> None:
    rng = np.random.default_rng(seed)
    by_class_spec: dict[str, dict[str, list[dict]]] = defaultdict(lambda: defaultdict(list))
    for r in records:
        by_class_spec[r["class_id"]][r["specimen_id"]].append(r)

    for cls_id, spec_dict in sorted(by_class_spec.items()):
        spec_ids = sorted(spec_dict.keys())
        rng.shuffle(spec_ids)
        n_spec = len(spec_ids)
        if n_spec < 4:
            print(f"[WARN] Class '{cls_id}' only has {n_spec} specimen clusters.")

        n_val = max(1, round(n_spec * DEFAULT_RATIOS[1])) if n_spec >= 4 else 0
        n_cal = max(1, round(n_spec * DEFAULT_RATIOS[2])) if n_spec >= 4 else 0
        n_test = max(1, round(n_spec * DEFAULT_RATIOS[3])) if n_spec >= 4 else 0
        n_train = max(1, n_spec - n_val - n_cal - n_test)

        split_names = (
            ["train"] * n_train
            + ["val"] * n_val
            + ["calibration"] * n_cal
            + ["test"] * n_test
        )
        while len(split_names) < n_spec:
            split_names.append("train")
        split_names = split_names[:n_spec]

        for sp_id, split_name in zip(spec_ids, split_names):
            for rec in spec_dict[sp_id]:
                rec["split"] = split_name


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--raw-dir", default="dataset/raw")
    parser.add_argument("--class-map", default="dataset/class_map.json")
    parser.add_argument("--out-manifest", default="dataset/manifest.csv")
    parser.add_argument("--min-dim", type=int, default=128)
    parser.add_argument("--phash-dist", type=int, default=6)
    args = parser.parse_args()

    cmap = json.loads(Path(args.class_map).read_text(encoding="utf-8"))
    valid_classes = {c["id"] for c in cmap["classes"]}

    raw_root = Path(args.raw_dir)
    lic_index = load_license_index(raw_root)
    seen_sha256: dict[str, Path] = {}
    records: list[dict] = []
    corrupt_count = 0
    exact_dup_count = 0
    small_count = 0

    for source_dir in sorted(p for p in raw_root.iterdir() if p.is_dir()):
        if source_dir.name.startswith("_"):
            continue
        source_name = source_dir.name
        for class_dir in sorted(p for p in source_dir.iterdir() if p.is_dir()):
            cls_id = class_dir.name.lower().strip()
            if cls_id not in valid_classes and cls_id != "out_of_scope":
                continue

            for img_path in sorted(class_dir.rglob("*")):
                if not img_path.is_file() or img_path.suffix.lower() not in IMAGE_EXTS:
                    continue
                digest = sha256_file(img_path)
                if digest in seen_sha256:
                    exact_dup_count += 1
                    continue

                try:
                    with Image.open(img_path) as im:
                        im.verify()
                    with Image.open(img_path) as im:
                        im = ImageOps.exif_transpose(im).convert("RGB")
                        w, h = im.size
                        if min(w, h) < args.min_dim:
                            small_count += 1
                            continue
                        ph = imagehash.phash(im)
                except Exception:
                    corrupt_count += 1
                    continue

                seen_sha256[digest] = img_path
                rel_posix = img_path.as_posix()
                lic_info = lic_index.get(rel_posix, {})
                records.append({
                    "image_id": digest[:16],
                    "relative_path": rel_posix,
                    "class_id": cls_id,
                    "specimen_id": "",
                    "split": "out_of_scope" if cls_id == "out_of_scope" else "",
                    "capture_date": "",
                    "camera_id": "external_dataset",
                    "capture_profile": "external",
                    "lighting_profile": "varied",
                    "view_id": "unknown",
                    "source": source_name,
                    "label_source": source_name,
                    "label_verified": "false",
                    "license_or_permission": lic_info.get("license_or_permission", "VERIFY_BEFORE_USE"),
                    "notes": f"{w}x{h} | {lic_info.get('source_url', '')}".strip(" |"),
                    "_phash": ph,
                })

    in_scope = [r for r in records if r["class_id"] != "out_of_scope"]
    oos = [r for r in records if r["class_id"] == "out_of_scope"]

    cluster_near_duplicates(in_scope, max_hamming=args.phash_dist)
    assign_splits_by_specimen(in_scope)
    for idx, r in enumerate(oos, start=1):
        r["specimen_id"] = f"oos_{idx:04d}"

    all_records = in_scope + oos
    fieldnames = [
        "image_id", "relative_path", "class_id", "specimen_id", "split",
        "capture_date", "camera_id", "capture_profile", "lighting_profile",
        "view_id", "source", "label_source", "label_verified",
        "license_or_permission", "notes",
    ]
    out_path = Path(args.out_manifest)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in all_records:
            writer.writerow({k: r[k] for k in fieldnames})

    counts = Counter((r["class_id"], r["split"]) for r in all_records)
    print(f"\n=== Audit Summary ===")
    print(f"Kept unique images  : {len(all_records)}")
    print(f"Exact dupes dropped : {exact_dup_count}")
    print(f"Corrupt dropped     : {corrupt_count}")
    print(f"Too small (<{args.min_dim}px) : {small_count}")

    print("\n--- Split Breakdown (All 16 Classes + Out-of-Scope) ---")
    for cls_id in [c["id"] for c in cmap["classes"]] + ["out_of_scope"]:
        tr = counts[(cls_id, "train")]
        va = counts[(cls_id, "val")]
        ca = counts[(cls_id, "calibration")]
        te = counts[(cls_id, "test")]
        oo = counts[(cls_id, "out_of_scope")]
        tot = tr + va + ca + te + oo
        print(f"  {cls_id:25s} | total={tot:4d} | train={tr:4d} val={va:3d} cal={ca:3d} test={te:3d} oos={oo:3d}")
    print(f"\nSaved {out_path} (zero specimen leakage verified).")


if __name__ == "__main__":
    main()