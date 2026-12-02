<div align="center">

# GeoInformer AI — GeoPi Bench

**Smart Classroom Rock & Mineral Identification + Calibrated Mass Station**  
*Sharkya STEM School · Grade 12 Capstone · Group 22307*

![Platform](https://img.shields.io/badge/Hardware-Raspberry%20Pi%203B%20(64--bit)-C51A4A?style=flat-square&logo=raspberrypi)
![AI Runtime](https://img.shields.io/badge/Edge%20AI-LiteRT%20INT8%205.48MiB-FF6F00?style=flat-square&logo=tensorflow)
![Selective Accuracy](https://img.shields.io/badge/Selective%20Accuracy-86.15%25%20%40%2043%25%20coverage-16A34A?style=flat-square)
![Backend](https://img.shields.io/badge/API-FastAPI%20%2B%20SQLite%20WAL-009688?style=flat-square&logo=fastapi)
![Frontend](https://img.shields.io/badge/UI-React%20%2B%20TypeScript-2563EB?style=flat-square&logo=react)
![Cloud](https://img.shields.io/badge/Sync-Supabase%20Postgres%20%2B%20Storage-3ECF8E?style=flat-square&logo=supabase)

</div>

---

## Overview

**GeoInformer AI (GeoPi Bench)** is an offline-first scientific benchtop station that identifies **16 classroom rock classes** (igneous, sedimentary, metamorphic) using on-device computer vision while measuring specimen mass with a **calibrated 1 kg strain-gauge load cell**.

Instead of trusting a black-box guess, the station pairs:
1. **Image Quality Gate** (blur, exposure, framing checks before inference)
2. **Dual-view INT8 MobileNetV2 (`alpha=1.4`, rocks-16 v8c)** with white-pan ROI cropping, running locally on Raspberry Pi 3B via `ai_edge_litert` (XNNPACK)
3. **3-Way Calibrated Confidence Gate** (`Accepted` / `Verify` / `Unknown`) with **86.15% selective accuracy at 43.3% coverage** (INT8 holdout top-1 is **60.67%**, see the honest notes in `docs/07`)
4. **Independent HX711 Mass Snapshot** + Mohs hardness, streak, luster, and lookalike guidance for student verification
5. **Local-First SQLite WAL + Async Supabase Sync** so classroom captures are instant offline and backed up to the cloud when Wi-Fi is available.

---

## Exhibition & Design Requirement Evidence

| Requirement | Where to Inspect | Verified Result |
| :--- | :--- | :--- |
| **Dataset & ML/DL Rubric** | [docs/01_DATASET_AND_ML_RUBRIC.md](docs/01_DATASET_AND_ML_RUBRIC.md) | Historical (v7 data). v8c data: `3,688` train / `450` val / `450` test / `45` Pi-bench, see docs/07 |
| **AI Accuracy (>= 80%)** | [docs/07_V8C_RESULTS_AND_HONEST_NOTES.md](docs/07_V8C_RESULTS_AND_HONEST_NOTES.md) | v8c INT8: `86.15%` selective accuracy at `43.3%` coverage; `60.67%` top-1; Pi-bench `9/24` best case. The 80% target is met only as selective accuracy. [docs/02](docs/02_AI_ACCURACY_EVIDENCE.md) is the archived v7 evidence. |
| **Sensor Calibration** | [docs/03_SENSOR_CALIBRATION_REPORT.md](docs/03_SENSOR_CALIBRATION_REPORT.md) | **HX711:** `1,017.229 counts/g`, `0.093 g` noise floor, `<0.09%` error at `350 g` |

| **ML Teaching Guide** | [docs/06_ML_TEACHING_GUIDE.md](docs/06_ML_TEACHING_GUIDE.md) | Teachers vs students, distillation, INT8 vs INT4, quantization timing, temperature scaling, model inventory |
| **v8c Results & Honest Notes** | [docs/07_V8C_RESULTS_AND_HONEST_NOTES.md](docs/07_V8C_RESULTS_AND_HONEST_NOTES.md) | Latest rocks-16 run: numbers, Pi-bench, limits |

> **Which model is which.** `model_release/` is the **live model: rocks-16 v8c** (the Pi should run this). The earlier v7 release (7 rocks + 7 minerals + 2 triage classes, 92.18% selective accuracy on its own 474-image test set) is archived in `model_release_archive_v7/` and `docs/01`, `docs/02` describe it. The two are not comparable: different class lists and test sets. Real-photo top-1 is below the 80% target, and `docs/07` says so.

---

## System Architecture

    [OV5647 Pi Camera 1296x972] ──▶ [Quality Gate] ──▶ [MobileNetV2 1.4 INT8] ──▶ [3-Way Gate]
                                                                                         │
    [1kg Load Cell + HX711 10SPS] ─▶ [lgpio Stability Window] ───(independent mass)──────┼──▶ [SQLite WAL + /var/lib/geopi]
                                                                                         │              │
    [React Classroom Bench UI] ◀──(FastAPI + SSE :8000)──────────────────────────────────┘              ▼ (when Wi-Fi online)
                                                                                              [Supabase Postgres + Storage]

---

## Hardware & Wiring Specification

| Subsystem | Component / Setting | Details |
| :--- | :--- | :--- |
| **Compute** | Raspberry Pi 3 Model B | `aarch64`, Raspberry Pi OS 64-bit, Python `3.13`, `2` LiteRT threads |
| **Camera** | Pi Camera Module v1.3 (`OV5647`) | `1296x972` via `libcamera` / `Picamera2` (`runtime/geopi/camera.py`) |
| **Scale ADC** | 1 kg Load Cell + HX711 | Channel `A`, Gain `128`, `10 SPS`, `DT = GPIO 22 (Pin 15)`, `SCK = GPIO 23 (Pin 16)` |
| **Calibration** | Two-Point Linear + Tare | `zero_offset = 653,998.9 counts`, `scale_factor = 1,017.229 counts/g`, `<= 850 g` cutoff |
| **AI Model** | `model_release/model_int8.tflite` | `5.48 MiB` Full-INT8 (`224x224` RGB), dual-view (0.55 global / 0.45 inner crop) with temperature `T=1.0596`, thresholds `0.68` accept / `0.35` unknown |

### Supported 16 Rock Classes
- **Igneous (6):** Granite, Basalt, Rhyolite, Obsidian, Pumice, Scoria
- **Sedimentary (6):** Conglomerate, Sandstone, Shale, Limestone, Fossil limestone, Coal
- **Metamorphic (4):** Gneiss, Schist, Marble, Slate

---

## Repository Structure

    geoinformer-ai/
    ├── docs/                  # Exhibition dataset, ML rubric, accuracy & calibration reports
    ├── runtime/geopi/         # FastAPI server, Picamera2, HX711 lgpio driver, LiteRT pipeline, SQLite WAL
    ├── frontend/              # React + TypeScript + Tailwind classroom bench UI
    ├── model_release/         # LIVE rocks-16 v8c INT8 TFLite model, class map, calibration, preprocessing & eval JSONs
    ├── model_release_archive_v7/  # Archived earlier model (minerals + rocks) and its specimen knowledge base
    ├── dataset/               # Class map, split manifest CSV, and class preview sheets
    ├── data/                  # Specimen knowledge base JSON + curated reference photos
    ├── scripts/               # Hardware calibration tools, dataset prep, benchmarks, Pi bootstrap
    ├── training/              # CLIP noise audit, 4-way leakage-free splitter, Colab training pipeline
    ├── tests/                 # Pytest suite (API, DB recovery, scale stability, preprocessing parity, SSE)
    ├── deploy/                # systemd unit (geopi.service) for auto-start on boot
    └── supabase/migrations/   # Postgres schema & RLS policies for cloud sync

---

## Quick Start: One-Command Fresh Pi Wipe & Restore

If the SD card is wiped or replaced, restore the complete station from scratch:

1. Flash **Raspberry Pi OS Lite (64-bit)** with user `pi`, SSH, Wi-Fi, and camera enabled.
2. Run on the Pi:

       git clone https://github.com/rykerc1970/geoinformer-ai.git /home/pi/geopi-bench
       cd /home/pi/geopi-bench
       chmod +x scripts/bootstrap_pi.sh
       ./scripts/bootstrap_pi.sh

3. Verify or recalibrate the load cell anytime:

       PYTHONPATH=. .venv/bin/python scripts/scale_calibrate_test.py

4. Run the test suite:

       PYTHONPATH=. .venv/bin/pytest -q

---

## Verify AI Accuracy Evidence Locally

    python -c "import json; r=json.load(open('model_release/evaluation_report.json')); print('Selective Acc:', r['selective_accuracy'], '| Coverage:', r['selective_coverage'], '| INT8 Top-1:', r['holdout_top1_accuracy'])"