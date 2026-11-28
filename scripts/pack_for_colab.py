#!/usr/bin/env python3
import csv
import zipfile
from pathlib import Path
from PIL import Image, ImageOps


def main() -> None:
    src_manifest = Path("dataset/manifest.csv")
    out_zip = Path("geopi_colab_bundle.zip")
    tmp_dir = Path("training/_colab_pack")
    img_root = tmp_dir / "images"
    img_root.mkdir(parents=True, exist_ok=True)

    rows = list(csv.DictReader(src_manifest.open("r", encoding="utf-8", newline="")))
    kept_rows = []
    # Include all in-scope splits + up to 2,500 stratified out_of_scope for calibration/OOD eval
    oos_count = 0

    for idx, r in enumerate(rows):
        split = r["split"].strip()
        if split == "out_of_scope":
            if oos_count >= 2500:
                continue
            oos_count += 1
        src_p = Path(r["relative_path"])
        if not src_p.exists():
            continue
        dst_rel = f"images/{split}/{idx:05d}.jpg"
        dst_p = tmp_dir / dst_rel
        dst_p.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(src_p) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            im = ImageOps.fit(im, (256, 256), method=Image.Resampling.BILINEAR)
            im.save(dst_p, format="JPEG", quality=92)
        new_r = dict(r)
        new_r["relative_path"] = dst_rel
        kept_rows.append(new_r)

    manifest_out = tmp_dir / "manifest.csv"
    with manifest_out.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(kept_rows[0].keys()))
        w.writeheader()
        w.writerows(kept_rows)

    with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.write(manifest_out, "dataset/manifest.csv")
        zf.write(Path("dataset/class_map.json"), "dataset/class_map.json")
        zf.write(Path("training/configs/training.yaml"), "training/configs/training.yaml")
        for p in sorted(img_root.rglob("*.jpg")):
            zf.write(p, f"dataset/{p.relative_to(tmp_dir).as_posix()}")

    mb = out_zip.stat().st_size / (1024 * 1024)
    print(f"Created {out_zip} ({mb:.1f} MB) with {len(kept_rows)} images (including {oos_count} out_of_scope).")


if __name__ == "__main__":
    main()