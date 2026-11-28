#!/usr/bin/env python3
import csv
import random
from collections import defaultdict
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps

def main() -> None:
    rng = random.Random(42)
    by_cls = defaultdict(list)
    with Path("dataset/manifest.csv").open("r", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            by_cls[row["class_id"]].append(row["relative_path"])

    out_dir = Path("dataset/preview_sheets")
    out_dir.mkdir(parents=True, exist_ok=True)

    cell = 224
    cols, rows_n = 5, 4
    for cls_id, paths in sorted(by_cls.items()):
        sample = rng.sample(paths, min(cols * rows_n, len(paths)))
        canvas = Image.new("RGB", (cols * cell, rows_n * cell), (30, 35, 45))
        draw = ImageDraw.Draw(canvas)
        for idx, p in enumerate(sample):
            r, c = divmod(idx, cols)
            try:
                with Image.open(p) as im:
                    im = ImageOps.fit(ImageOps.exif_transpose(im).convert("RGB"), (cell, cell))
                canvas.paste(im, (c * cell, r * cell))
                draw.rectangle([c * cell, r * cell, c * cell + 223, r * cell + 223], outline=(70, 80, 95))
            except Exception:
                pass
        canvas.save(out_dir / f"{cls_id}.jpg", quality=90)
    print(f"Generated {len(by_cls)} preview sheets in {out_dir}")

if __name__ == "__main__":
    main()