#!/usr/bin/env python3
import io
import json
import re
from pathlib import Path

import requests
from PIL import Image, ImageDraw, ImageOps

ALLOWED_LICENSES = ("cc0", "public domain", "pd", "cc by", "cc-by")
REJECT_TOKENS = ("nc", "nd", "noncommercial", "noderivs", "fair use", "copyrighted")
HEADERS = {"User-Agent": "GeoInformerAI/1.0 (Capstone Geology Workstation; reference curation)"}

TARGET_QUERIES = {
    "granite": ["Granite rock specimen", "Granite hand sample geology", "Pink granite specimen"],
    "sandstone": ["Sandstone rock specimen", "Sandstone hand sample geology"],
    "limestone": ["Limestone rock specimen", "Limestone hand sample geology"],
    "shale": ["Shale rock specimen", "Black shale hand sample", "Oil shale specimen"],
    "marble": ["Marble rock specimen", "White marble hand sample geology"],
    "slate": ["Slate rock specimen", "Metamorphic slate hand sample"],
    "quartz": ["Quartz crystal cluster specimen", "Clear quartz mineral specimen"],
}

BAN_TITLE = re.compile(
    r"(geograph|outcrop|cliff|canyon|quarry|wall|roof|building|house|castle|church|"
    r"boulder|sculpture|statue|gravestone|dike|dyke|map|diagram|svg|logo|skull)",
    re.I,
)

ALL_16 = [
    "granite", "basalt", "sandstone", "limestone", "shale", "marble", "slate",
    "quartz", "calcite", "gypsum", "halite", "pyrite", "galena", "magnetite",
    "fossil_bearing_material", "meteorite_like_specimen",
]


def strip_html(text: str) -> str:
    return re.sub(r"<[^>]+>", "", text or "").strip()


def license_ok(lic: str) -> bool:
    s = (lic or "").strip().lower()
    return bool(s) and not any(t in s for t in REJECT_TOKENS) and any(k in s for k in ALLOWED_LICENSES)


def search_specimen(queries: list[str], out_path: Path) -> dict:
    url = "https://commons.wikimedia.org/w/api.php"
    for q in queries:
        params = {
            "action": "query",
            "format": "json",
            "generator": "search",
            "gsrsearch": q,
            "gsrnamespace": 6,
            "gsrlimit": 25,
            "prop": "imageinfo",
            "iiprop": "url|size|mime|extmetadata",
            "iiurlwidth": 800,
        }
        r = requests.get(url, params=params, headers=HEADERS, timeout=20)
        r.raise_for_status()
        pages = (r.json().get("query") or {}).get("pages") or {}
        for page in sorted(pages.values(), key=lambda p: p.get("index", 9999)):
            title = page.get("title", "")
            if BAN_TITLE.search(title):
                continue
            infos = page.get("imageinfo") or []
            if not infos:
                continue
            info = infos[0]
            if info.get("mime") not in ("image/jpeg", "image/png", "image/webp"):
                continue
            w, h = info.get("width", 0), info.get("height", 0)
            if min(w, h) < 400 or max(w / max(h, 1), h / max(w, 1)) > 1.9:
                continue
            meta = info.get("extmetadata") or {}
            lic = strip_html((meta.get("LicenseShortName") or {}).get("value", ""))
            if not license_ok(lic):
                continue
            artist = strip_html((meta.get("Artist") or {}).get("value", "")) or "Wikimedia Commons contributor"
            dl_url = info.get("thumburl") or info.get("url")
            page_url = info.get("descriptionurl") or f"https://commons.wikimedia.org/wiki/{title.replace(' ', '_')}"
            img_r = requests.get(dl_url, headers=HEADERS, timeout=25)
            img_r.raise_for_status()
            with Image.open(io.BytesIO(img_r.content)) as im:
                im = ImageOps.exif_transpose(im).convert("RGB")
                im.thumbnail((800, 800))
                im.save(out_path, format="JPEG", quality=92)
            return {"source": page_url, "license": lic, "attribution": artist[:160]}
    raise RuntimeError(f"No clean hand specimen found for {queries}")


def main() -> None:
    kb_path = Path("data/specimens.json")
    kb_raw = json.loads(kb_path.read_text(encoding="utf-8"))
    items = kb_raw["specimens"] if isinstance(kb_raw, dict) and "specimens" in kb_raw else (
        kb_raw if isinstance(kb_raw, list) else list(kb_raw.values())
    )
    by_id = {x["id"]: x for x in items if isinstance(x, dict) and "id" in x}

    for cid, queries in TARGET_QUERIES.items():
        out_jpg = Path("data/references") / f"{cid}.jpg"
        meta = search_specimen(queries, out_jpg)
        by_id[cid]["reference_image_path"] = f"data/references/{cid}.jpg"
        by_id[cid]["reference_image_source"] = meta["source"]
        by_id[cid]["reference_image_license"] = meta["license"]
        by_id[cid]["reference_image_attribution"] = meta["attribution"]
        print(f"UPDATED {cid:12s} -> {meta['license']} | {meta['source']}")

    kb_path.write_text(json.dumps(kb_raw, indent=2, ensure_ascii=False), encoding="utf-8")

    # Rebuild 4x4 reference sheet
    cell_w, cell_h = 320, 260
    sheet = Image.new("RGB", (4 * cell_w, 4 * cell_h), (15, 23, 42))
    draw = ImageDraw.Draw(sheet)
    for idx, cls in enumerate(ALL_16):
        r, c = divmod(idx, 4)
        x0, y0 = c * cell_w, r * cell_h
        with Image.open(Path("data/references") / f"{cls}.jpg") as im:
            thumb = ImageOps.fit(im, (cell_w - 16, cell_h - 42))
        sheet.paste(thumb, (x0 + 8, y0 + 8))
        lic = by_id[cls].get("reference_image_license", "")
        draw.text((x0 + 10, y0 + cell_h - 26), f"{cls} ({lic})", fill=(226, 232, 240))
    sheet.save("data/references/_reference_sheet.jpg", format="JPEG", quality=90)
    print("Rebuilt data/references/_reference_sheet.jpg")


if __name__ == "__main__":
    main()