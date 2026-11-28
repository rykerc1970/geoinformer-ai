#!/usr/bin/env python3
import csv
import re
import shutil
from pathlib import Path

MOVE_TO_CLASS = {
    "shale (mudstone)": "shale",
    "olivine basalt": "basalt",
}

EXCLUDE_AMBIGUOUS = {
    "fossiliferous limestone",
    "oolitic limestone",
    "dolomitic limestone",
    "coquine",
    "iron ore",
}


def main() -> None:
    root = Path("dataset/raw/hf_udayl_rocks")
    lic_path = root / "licenses.csv"
    excluded_root = Path("dataset/raw/_excluded_ambiguous")

    with lic_path.open("r", newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    moved_in = 0
    moved_out = 0
    kept_rows = []

    for row in rows:
        orig = row["original_class"].strip().lower()
        src = Path(row["relative_path"])
        if orig in MOVE_TO_CLASS and src.exists():
            new_cls = MOVE_TO_CLASS[orig]
            dst_dir = root / new_cls
            dst_dir.mkdir(parents=True, exist_ok=True)
            dst = dst_dir / src.name
            shutil.move(str(src), str(dst))
            row["relative_path"] = dst.as_posix()
            row["mapped_class"] = new_cls
            moved_in += 1
            kept_rows.append(row)
        elif orig in EXCLUDE_AMBIGUOUS and src.exists():
            slug = re.sub(r"[^a-z0-9]+", "_", orig).strip("_")
            dst_dir = excluded_root / slug
            dst_dir.mkdir(parents=True, exist_ok=True)
            shutil.move(str(src), str(dst_dir / src.name))
            moved_out += 1
        else:
            kept_rows.append(row)

    with lic_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(kept_rows)

    print(f"Moved into target classes (shale/basalt): {moved_in}")
    print(f"Moved ambiguous overlaps to _excluded_ambiguous: {moved_out}")


if __name__ == "__main__":
    main()