#!/usr/bin/env python3
import csv
import io
import json
import re
import shutil
from pathlib import Path

import requests
from PIL import Image, ImageDraw, ImageOps

ALLOWED_LICENSES = ("cc0", "public domain", "pd", "cc by", "cc-by")
REJECT_TOKENS = ("nc", "nd", "noncommercial", "noderivs", "fair use", "copyrighted")

REQUIRED_CLASSES = [
    "granite", "basalt", "sandstone", "limestone", "shale", "marble", "slate",
    "quartz", "calcite", "gypsum", "halite", "pyrite", "galena", "magnetite",
    "fossil_bearing_material", "meteorite_like_specimen",
]

HEADERS = {
    "User-Agent": "GeoInformerAI/1.0 (Capstone Geology Workstation; reference curation)"
}


def license_ok(lic: str) -> bool:
    s = (lic or "").strip().lower()
    if not s:
        return False
    if any(tok in s for tok in REJECT_TOKENS):
        return False
    return any(ok in s for ok in ALLOWED_LICENSES)


def strip_html(text: str) -> str:
    return re.sub(r"<[^>]+>", "", text or "").strip()


def fetch_wikimedia_single(query: str, out_path: Path) -> dict | None:
    url = "https://commons.wikimedia.org/w/api.php"
    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrsearch": query,
        "gsrnamespace": 6,
        "gsrlimit": 20,
        "prop": "imageinfo",
        "iiprop": "url|size|mime|extmetadata",
        "iiurlwidth": 800,
    }
    resp = requests.get(url, params=params, headers=HEADERS, timeout=20)
    resp.raise_for_status()
    pages = (resp.json().get("query") or {}).get("pages") or {}
    for page in sorted(pages.values(), key=lambda p: p.get("index", 9999)):
        title = page.get("title", "")
        if any(bad in title.lower() for bad in ("map", "diagram", "logo", "icon", "svg", "chart", "stamp")):
            continue
        infos = page.get("imageinfo") or []
        if not infos:
            continue
        info = infos[0]
        mime = info.get("mime", "")
        if mime not in ("image/jpeg", "image/png", "image/webp"):
            continue
        w, h = info.get("width", 0), info.get("height", 0)
        if min(w, h) < 400 or max(w / max(h, 1), h / max(w, 1)) > 2.2:
            continue
        meta = info.get("extmetadata") or {}
        lic = strip_html((meta.get("LicenseShortName") or {}).get("value", ""))
        if not license_ok(lic):
            continue
        artist = strip_html((meta.get("Artist") or {}).get("value", "")) or "Wikimedia Commons contributor"
        dl_url = info.get("thumburl") or info.get("url")
        page_url = info.get("descriptionurl") or f"https://commons.wikimedia.org/wiki/{title.replace(' ', '_')}"
        img_resp = requests.get(dl_url, headers=HEADERS, timeout=25)
        img_resp.raise_for_status()
        with Image.open(io.BytesIO(img_resp.content)) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.save(out_path, format="JPEG", quality=92)
        return {
            "source": page_url,
            "license": lic,
            "attribution": artist[:160],
        }
    return None


def main() -> None:
    root = Path(".")
    ref_dir = root / "data" / "references"
    ref_dir.mkdir(parents=True, exist_ok=True)
    kb_path = root / "data" / "specimens.json"
    lic_csv = root / "dataset" / "raw" / "wikimedia_commons" / "licenses.csv"

    if not kb_path.exists():
        raise FileNotFoundError(f"Missing {kb_path}")
    shutil.copy2(kb_path, kb_path.with_suffix(".json.bak"))

    candidates: dict[str, list[dict]] = {c: [] for c in REQUIRED_CLASSES}
    if lic_csv.exists():
        with lic_csv.open("r", encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                cls = (row.get("class_id") or row.get("mapped_class") or row.get("label") or "").strip().lower()
                rel = (row.get("relative_path") or row.get("local_path") or row.get("path") or "").strip()
                lic = (row.get("license") or row.get("license_short") or row.get("license_or_permission") or "").strip()
                src = (row.get("source_url") or row.get("description_url") or row.get("url") or "Wikimedia Commons").strip()
                attr = (row.get("attribution") or row.get("artist") or row.get("author") or "Wikimedia Commons contributor").strip()
                if cls not in candidates or not rel or not license_ok(lic):
                    continue
                p = Path(rel)
                if not p.exists():
                    p = root / "dataset" / "raw" / "wikimedia_commons" / rel
                if p.exists():
                    candidates[cls].append({"path": p, "license": lic, "source": src, "attribution": attr})

    chosen_meta: dict[str, dict] = {}
    for cls in REQUIRED_CLASSES:
        out_jpg = ref_dir / f"{cls}.jpg"
        picked = None
        # Prefer sharp, reasonably square, medium-to-large specimen photos
        scored = []
        for item in candidates[cls]:
            try:
                with Image.open(item["path"]) as im:
                    w, h = im.size
                ratio = max(w / max(h, 1), h / max(w, 1))
                if min(w, h) >= 320 and ratio <= 1.8:
                    scored.append((item["path"].stat().st_size, item))
            except Exception:
                continue
        scored.sort(key=lambda x: x[0], reverse=True)
        if scored:
            best = scored[len(scored) // 4][1]  # upper-quartile size avoids odd outliers
            with Image.open(best["path"]) as im:
                im = ImageOps.exif_transpose(im).convert("RGB")
                im.thumbnail((800, 800))
                im.save(out_jpg, format="JPEG", quality=92)
            picked = {
                "path": f"data/references/{cls}.jpg",
                "source": best["source"],
                "license": best["license"],
                "attribution": best["attribution"],
            }
        elif cls == "pyrite":
            for q in ("Pyrite crystal mineral specimen", "Fool's gold pyrite"):
                meta = fetch_wikimedia_single(q, out_jpg)
                if meta:
                    picked = {"path": f"data/references/{cls}.jpg", **meta}
                    break
        if not picked:
            raise RuntimeError(f"Could not find a verified open-licensed reference image for '{cls}'")
        chosen_meta[cls] = picked
        print(f"OK {cls:24s} -> {picked['path']} ({picked['license']})")

    # Update data/specimens.json cleanly regardless of outer container structure
    kb_raw = json.loads(kb_path.read_text(encoding="utf-8"))
    if isinstance(kb_raw, dict) and "specimens" in kb_raw and isinstance(kb_raw["specimens"], list):
        items = kb_raw["specimens"]
    elif isinstance(kb_raw, list):
        items = kb_raw
    elif isinstance(kb_raw, dict):
        items = [{"id": k, **v} if isinstance(v, dict) else v for k, v in kb_raw.items()]
    else:
        raise ValueError("Unsupported specimens.json structure")

    updated = 0
    for entry in items:
        if isinstance(entry, dict) and entry.get("id") in chosen_meta:
            m = chosen_meta[entry["id"]]
            entry["reference_image_path"] = m["path"]
            entry["reference_image_source"] = m["source"]
            entry["reference_image_license"] = m["license"]
            entry["reference_image_attribution"] = m["attribution"]
            updated += 1

    if isinstance(kb_raw, dict) and "specimens" not in kb_raw:
        for cid, m in chosen_meta.items():
            if cid in kb_raw and isinstance(kb_raw[cid], dict):
                kb_raw[cid]["reference_image_path"] = m["path"]
                kb_raw[cid]["reference_image_source"] = m["source"]
                kb_raw[cid]["reference_image_license"] = m["license"]
                kb_raw[cid]["reference_image_attribution"] = m["attribution"]

    kb_path.write_text(json.dumps(kb_raw, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Updated {updated}/16 records in {kb_path} (backup at {kb_path.with_suffix('.json.bak')})")

    # Build 4x4 visual contact sheet for quick inspection
    cell_w, cell_h = 320, 260
    sheet = Image.new("RGB", (4 * cell_w, 4 * cell_h), (15, 23, 42))
    draw = ImageDraw.Draw(sheet)
    for idx, cls in enumerate(REQUIRED_CLASSES):
        r, c = divmod(idx, 4)
        x0, y0 = c * cell_w, r * cell_h
        with Image.open(ref_dir / f"{cls}.jpg") as im:
            thumb = ImageOps.fit(im, (cell_w - 16, cell_h - 42))
        sheet.paste(thumb, (x0 + 8, y0 + 8))
        draw.text((x0 + 10, y0 + cell_h - 26), f"{cls} ({chosen_meta[cls]['license']})", fill=(226, 232, 240))
    sheet_path = ref_dir / "_reference_sheet.jpg"
    sheet.save(sheet_path, format="JPEG", quality=90)
    print(f"Saved visual check sheet: {sheet_path}")


if __name__ == "__main__":
    main()