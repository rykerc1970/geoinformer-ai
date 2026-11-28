#!/usr/bin/env python3
import json
import sys
from pathlib import Path

import numpy as np
import tensorflow as tf
from PIL import Image, ImageOps


def pick_file() -> Path:
    if len(sys.argv) >= 2:
        return Path(sys.argv[1].strip().strip('"'))
    try:
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        chosen = filedialog.askopenfilename(
            title="Select a rock/mineral image to test",
            filetypes=[("Images", "*.jpg *.jpeg *.png *.webp *.bmp")],
        )
        root.destroy()
        if chosen:
            return Path(chosen)
    except Exception:
        pass
    return Path(input("Enter image path: ").strip().strip('"'))


def main() -> None:
    img_path = pick_file()
    if not img_path.exists():
        raise FileNotFoundError(f"Image not found: {img_path}")

    class_map = json.loads(Path("dataset/class_map.json").read_text(encoding="utf-8"))
    classes = sorted(class_map["classes"], key=lambda c: c["index"])

    with Image.open(img_path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        im = ImageOps.fit(im, (224, 224), method=Image.Resampling.BILINEAR)
        arr = (np.asarray(im, dtype=np.float32) / 127.5) - 1.0

    model = tf.keras.models.load_model("training/artifacts/best_float_model.keras")
    probs = model.predict(arr[None, ...], verbose=0)[0]
    order = np.argsort(probs)[::-1]

    print(f"\nImage : {img_path}")
    print("Top-5 predictions (current 63.7% val float baseline):")
    for rank, idx in enumerate(order[:5], 1):
        c = classes[int(idx)]
        print(f"  {rank}. {c['name']:24s} ({c['id']:23s}) : {probs[idx]*100:6.2f}%")

    margin = float(probs[order[0]] - probs[order[1]])
    print(f"\nTop-1 score : {probs[order[0]]*100:.2f}% | Margin over #2: {margin*100:.2f}%")


if __name__ == "__main__":
    main()