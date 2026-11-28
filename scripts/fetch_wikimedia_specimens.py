#!/usr/bin/env python3
"""
Fetch open-licensed geological specimen photos from Wikimedia Commons API
with exact license, author, and source URL recorded in licenses.csv.
"""
import csv
import html
import re
import time
from collections import deque
from pathlib import Path

import requests
from PIL import Image, ImageOps

API_URL = "https://commons.wikimedia.org/w/api.php"
HEADERS = {
    "User-Agent": "GeoInformerAI-DatasetBuilder/1.0 (capstone-academic-research; local-workstation)"
}

ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_LICENSE_PREFIXES = ("cc0", "public domain", "pd", "cc by", "cc-by")
REJECT_LICENSE_TOKENS = ("nc", "nd", "fair use", "copyrighted", "restricted")

NOISE_SUBSTRINGS = (
    "map", "diagram", "chart", "logo", "icon", "watch", "clock", "building",
    "church", "cathedral", "castle", "roof", "tile", "countertop", "kitchen",
    "statue", "monument", "bridge", "quarry", "mine_entrance", "thin_section",
    "microscope", "xrd", "spectrum", "raman", "locator", "outcrop", "cliff",
    "mountain", "canyon", "grave", "tombstone", "curling", "portrait", "museum_hall",
)

# (target_count_from_wikimedia, [categories])
CLASS_TARGETS = {
    "shale": (200, ["Category:Shale", "Category:Oil shale", "Category:Black shale"]),
    "slate": (180, ["Category:Slate"]),
    "gypsum": (200, ["Category:Gypsum", "Category:Selenite (mineral)"]),
    "halite": (220, ["Category:Halite", "Category:Halite crystals", "Category:Rock salt"]),
    "galena": (220, ["Category:Galena", "Category:Galena specimens"]),
    "magnetite": (200, ["Category:Magnetite", "Category:Magnetite specimens"]),
    "fossil_bearing_material": (220, ["Category:Ammonitida fossils", "Category:Trilobita fossils", "Category:Brachiopoda fossils", "Category:Fossil plants", "Category:Fossils"]),
    "meteorite_like_specimen": (220, ["Category:Iron meteorites", "Category:Chondrites", "Category:Stony-iron meteorites", "Category:Meteorites"]),
    # Light diverse top-up + museum reference candidates for classes already in HF
    "granite": (50, ["Category:Granite specimens", "Category:Granite"]),
    "basalt": (50, ["Category:Basalt specimens", "Category:Basalt"]),
    "sandstone": (50, ["Category:Sandstone specimens", "Category:Sandstone"]),
    "limestone": (50, ["Category:Limestone specimens", "Category:Limestone"]),
    "marble": (50, ["Category:Marble specimens", "Category:Marble"]),
    "quartz": (50, ["Category:Quartz crystals", "Category:Quartz"]),
    "calcite": (50, ["Category:Calcite specimens", "Category:Calcite"]),
    "pyrite": (50, ["Category:Pyrite specimens", "Category:Pyrite crystals"]),
}


def strip_html(text: str) -> str:
    cleaned = re.sub(r"<[^>]+>", " ", text or "")
    cleaned = html.unescape(cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def is_clean_title(title: str) -> bool:
    low = title.lower().replace(" ", "_")
    return not any(tok in low for tok in NOISE_SUBSTRINGS)


def is_open_license(lic: str) -> bool:
    low = (lic or "").strip().lower()
    if not low or any(tok in low for tok in REJECT_LICENSE_TOKENS):
        return False
    return any(low.startswith(pref) or pref in low for pref in ALLOWED_LICENSE_PREFIXES)


def api_get(session: requests.Session, params: dict) -> dict:
    for attempt in range(4):
        resp = session.get(API_URL, params=params, headers=HEADERS, timeout=30)
        if resp.status_code in (429, 503):
            time.sleep(2.0 * (attempt + 1))
            continue
        resp.raise_for_status()
        return resp.json()
    return {}


def collect_file_titles(session: requests.Session, root_cats: list[str], max_candidates: int, max_depth: int = 2) -> list[str]:
    visited_cats = set()
    seen_files = []
    seen_set = set()
    q = deque((c, 0) for c in root_cats)

    while q and len(seen_files) < max_candidates:
        cat, depth = q.popleft()
        if cat in visited_cats:
            continue
        visited_cats.add(cat)
        cmcontinue = None
        while len(seen_files) < max_candidates:
            params = {
                "action": "query",
                "format": "json",
                "list": "categorymembers",
                "cmtitle": cat,
                "cmtype": "file|subcat",
                "cmlimit": "100",
            }
            if cmcontinue:
                params["cmcontinue"] = cmcontinue
            data = api_get(session, params)
            for m in data.get("query", {}).get("categorymembers", []):
                ns, title = m.get("ns"), m.get("title", "")
                if ns == 6 and title not in seen_set and is_clean_title(title):
                    seen_set.add(title)
                    seen_files.append(title)
                elif ns == 14 and depth < max_depth and is_clean_title(title) and title not in visited_cats:
                    q.append((title, depth + 1))
            cmcontinue = data.get("continue", {}).get("cmcontinue")
            if not cmcontinue:
                break
            time.sleep(0.1)
    return seen_files


def fetch_image_infos(session: requests.Session, titles: list[str]) -> list[dict]:
    results = []
    for i in range(0, len(titles), 50):
        batch = titles[i:i + 50]
        params = {
            "action": "query",
            "format": "json",
            "titles": "|".join(batch),
            "prop": "imageinfo",
            "iiprop": "url|mime|size|extmetadata",
            "iiurlwidth": "800",
        }
        data = api_get(session, params)
        for page in data.get("query", {}).get("pages", {}).values():
            infos = page.get("imageinfo")
            if not infos:
                continue
            info = infos[0]
            if info.get("mime") not in ALLOWED_MIME:
                continue
            if min(info.get("width", 0), info.get("height", 0)) < 256:
                continue
            meta = info.get("extmetadata", {})
            lic = strip_html(meta.get("LicenseShortName", {}).get("value", ""))
            if not is_open_license(lic):
                continue
            author = strip_html(meta.get("Artist", {}).get("value", "")) or "Unknown"
            dl_url = info.get("thumburl") or info.get("url")
            desc_url = info.get("descriptionurl") or info.get("url")
            if dl_url:
                results.append({
                    "title": page.get("title", ""),
                    "dl_url": dl_url,
                    "desc_url": desc_url,
                    "license": lic,
                    "author": author[:120],
                })
        time.sleep(0.1)
    return results


def main() -> None:
    out_root = Path("dataset/raw/wikimedia_commons")
    out_root.mkdir(parents=True, exist_ok=True)
    session = requests.Session()
    license_rows = []

    for cls_id, (target_n, cats) in CLASS_TARGETS.items():
        cls_dir = out_root / cls_id
        cls_dir.mkdir(parents=True, exist_ok=True)
        existing = list(cls_dir.glob("*.jpg"))
        print(f"\n[{cls_id}] existing={len(existing)}, target={target_n}...")
        if len(existing) >= target_n:
            continue

        titles = collect_file_titles(session, cats, max_candidates=target_n * 3)
        infos = fetch_image_infos(session, titles)
        saved = len(existing)

        for idx, item in enumerate(infos):
            if saved >= target_n:
                break
            safe_stem = re.sub(r"[^A-Za-z0-9._-]", "_", item["title"].replace("File:", ""))[:60]
            out_file = cls_dir / f"wm_{idx:04d}_{safe_stem}.jpg"
            if out_file.exists():
                continue
            try:
                r = session.get(item["dl_url"], headers=HEADERS, timeout=30)
                if r.status_code != 200:
                    continue
                tmp = out_file.with_suffix(".tmp")
                tmp.write_bytes(r.content)
                with Image.open(tmp) as im:
                    im = ImageOps.exif_transpose(im).convert("RGB")
                    if min(im.size) < 160:
                        tmp.unlink(missing_ok=True)
                        continue
                    im.save(out_file, format="JPEG", quality=93)
                tmp.unlink(missing_ok=True)
                saved += 1
                license_rows.append({
                    "relative_path": out_file.as_posix(),
                    "source": "wikimedia_commons",
                    "original_class": item["title"],
                    "mapped_class": cls_id,
                    "license_or_permission": item["license"],
                    "source_url": item["desc_url"],
                    "author": item["author"],
                })
                time.sleep(0.12)
            except Exception:
                continue

        print(f"  -> {cls_id}: saved = {saved}")

    lic_path = out_root / "licenses.csv"
    with lic_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["relative_path", "source", "original_class", "mapped_class", "license_or_permission", "source_url", "author"],
        )
        writer.writeheader()
        writer.writerows(license_rows)

    print(f"\nSaved Wikimedia attribution log: {lic_path}")


if __name__ == "__main__":
    main()