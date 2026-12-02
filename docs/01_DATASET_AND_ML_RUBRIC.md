> **Archived (v7 model).** This document describes the earlier 7-rock + 7-mineral + 2-triage model, now in `model_release_archive_v7/`. The live model is rocks-16 v8c: see `06_ML_TEACHING_GUIDE.md` and `07_V8C_RESULTS_AND_HONEST_NOTES.md`.

# 1. Dataset Overview & Machine/Deep Learning Evaluation Rubric

## Dataset Summary (Simple Overview)
GeoInformer AI classifies **16 classroom rock, mineral, and triage categories** offline on a Raspberry Pi 3B.

- **Sources:**
  - **Hugging Face `udayl/rocks` (MIT License):** Core rock and mineral classes.
  - **Wikimedia Commons API (CC / Public Domain):** Added missing/rare classes (`Shale`, `Galena`, `Fossil-bearing material`, `Meteorite-like specimen`).
- **Leakage-Free Splits (`4,697` In-Scope Images):**
  - **Training:** `3,279` images (used to learn weights)
  - **Validation:** `474` images (used to pick best model & hyperparameters)
  - **Threshold Calibration:** `470` images (used to tune confidence cutoffs)
  - **Untouched Test:** `474` images (locked until final evaluation)
- **Out-of-Scope (OOS) Rejection Set (`2,500` Images):**
  - Non-target geological lookalikes (`Coal`, `Quartzite`, `Silver`, `Skarn`, `Syenite`, `Zinc`) split `1,250` OOS-Calibration + `1,250` OOS-Test.
  - Not trained as a 17th class; used to verify the model says **"Unknown / Verify"** instead of guessing wrong.
- **Noise Filtering (`CLIP Audit`):**
  - `openai/clip-vit-base-patch32` audited the training set, flagging `780 / 3,279` (`23.8%`) noisy outdoor/cliff photos and downweighting them (`0.25x` weight) so the model focuses on hand specimens.
- **Repo Files:** `dataset/class_map.json`, `dataset/manifest.csv`, `dataset/preview_sheets/`, `data/references/`, and `training/audit_and_split.py`.

---

## Machine / Deep Learning Algorithm Evaluation Rubric

| Criterion | Poor (1 pt) | Developing (2 pts) | Good (3 pts) | Excellent — GeoInformer AI (4 pts) |
| :--- | :--- | :--- | :--- | :--- |
| **1. Data Quality & Leakage Control** | Random split; duplicates or unverified web images | Train/val split only; noisy backgrounds kept at full weight | Train/val/test split; basic manual cleanup | **4-way leakage-free split** (`train/val/cal/test`) + **CLIP noise audit** (`0.25x` downweight) + **2,500 OOS lookalikes** |
| **2. Algorithm Selection & Justification** | Single model picked without comparison | 2 models compared only on training accuracy | Accuracy + speed compared on PC | **Tested `MobileNetV3Large` vs `MobileNetV2 (alpha=1.4)` on actual Pi 3B INT8 runtime** (`ai_edge_litert` XNNPACK) |
| **3. Quantization & Edge Compatibility** | Model too slow or fails on target hardware | Runs on Pi but loses >10% accuracy in INT8 | Quantized INT8 runs on Pi with minor drop | **Full INT8 `4.80 MB` model runs cleanly on XNNPACK** with only **-1.48%** quantization drop (`66.24% -> 64.77%`) |
| **4. Accuracy & Confidence Gate (>= 80% Target)** | < 60% accuracy; forces wild guesses on everything | 60-79% accuracy; no uncertainty handling | >= 80% accuracy on narrow lab photos only | **92.18% Selective Accuracy** on untouched test set (`top1 >= 0.62`, `margin >= 0.06`) + **87.20% OOS protection** |
| **5. Scientific Honesty & Physical Verification** | AI output treated as 100% truth; sensor data mixed blindly | Shows top-1 guess only | Shows top-3 guesses | **Top-3 probabilities + 3-way gate (`Accepted / Verify / Unknown`)**; HX711 mass kept independent for human verification |