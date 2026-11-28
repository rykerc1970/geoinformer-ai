<div align="center">

# GeoInformer AI — GeoPi Bench

**Smart Classroom Rock & Mineral Identification + Calibrated Mass Station**  
*Sharkya STEM School · Grade 12 Capstone · Group 22307*

![Platform](https://img.shields.io/badge/Hardware-Raspberry%20Pi%203B%20(64--bit)-C51A4A?style=flat-square&logo=raspberrypi)
![AI Runtime](https://img.shields.io/badge/Edge%20AI-LiteRT%20INT8%204.80MB-FF6F00?style=flat-square&logo=tensorflow)
![Selective Accuracy](https://img.shields.io/badge/Selective%20Accuracy-92.18%25-16A34A?style=flat-square)
![Backend](https://img.shields.io/badge/API-FastAPI%20%2B%20SQLite%20WAL-009688?style=flat-square&logo=fastapi)
![Frontend](https://img.shields.io/badge/UI-React%20%2B%20TypeScript-2563EB?style=flat-square&logo=react)
![Cloud](https://img.shields.io/badge/Sync-Supabase%20Postgres%20%2B%20Storage-3ECF8E?style=flat-square&logo=supabase)

</div>

---

## Overview

**GeoInformer AI (GeoPi Bench)** is an offline-first scientific benchtop station that identifies **16 classroom rocks, minerals, and geological triage classes** using on-device computer vision while measuring specimen mass with a **calibrated 1 kg strain-gauge load cell**.

Instead of trusting a black-box guess, the station pairs:
1. **Image Quality Gate** (blur, exposure, framing checks before inference)
2. **Quantized INT8 MobileNetV2 (`alpha=1.4`)** running locally on Raspberry Pi 3B via `ai_edge_litert` (XNNPACK)
3. **3-Way Calibrated Confidence Gate** (`Accepted` / `Verify` / `Unknown`) with **92.18% selective accuracy** and **87.20% out-of-scope rejection**
4. **Independent HX711 Mass Snapshot** + Mohs hardness, streak, luster, and lookalike guidance for student verification
5. **Local-First SQLite WAL + Async Supabase Sync** so classroom captures are instant offline and backed up to the cloud when Wi-Fi is available.

---

## Exhibition & Design Requirement Evidence

| Requirement | Where to Inspect | Verified Result |
| :--- | :--- | :--- |
| **Dataset & ML/DL Rubric** | [docs/01_DATASET_AND_ML_RUBRIC.md](docs/01_DATASET_AND_ML_RUBRIC.md) | `4,697` in-scope + `2,500` OOS lookalike images, CLIP noise audit, 5-criteria rubric |
| **AI Accuracy (>= 80%)** | [docs/02_AI_ACCURACY_EVIDENCE.md](docs/02_AI_ACCURACY_EVIDENCE.md) | **`92.18%` selective accuracy** (`MobileNetV2 alpha=1.4` INT8 vs rejected `MobileNetV3Large`) |
| **Sensor Calibration** | [docs/03_SENSOR_CALIBRATION_REPORT.md](docs/03_SENSOR_CALIBRATION_REPORT.md) | **HX711:** `1,017.229 counts/g`, `0.093 g` noise floor, `<0.09%` error at `350 g` |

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
| **AI Model** | `model_release/model_int8.tflite` | `4.80 MB` Full-INT8 (`224x224` RGB), only `-1.48%` float-to-INT8 delta |

### Supported 16 Specimen Classes
- **Rocks (7):** Granite, Basalt, Sandstone, Limestone, Shale, Marble, Slate
- **Minerals & Ores (7):** Quartz, Calcite, Gypsum, Halite, Pyrite, Galena, Magnetite
- **Triage Classes (2):** Fossil-bearing material, Meteorite-like specimen

---

## Repository Structure

    geoinformer-ai/
    ├── docs/                  # Exhibition dataset, ML rubric, accuracy & calibration reports
    ├── runtime/geopi/         # FastAPI server, Picamera2, HX711 lgpio driver, LiteRT pipeline, SQLite WAL
    ├── frontend/              # React + TypeScript + Tailwind classroom bench UI
    ├── model_release/         # Production 4.80 MB INT8 TFLite model, class map, calibration & eval JSONs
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

    python -c "import json; r=json.load(open('model_release/evaluation_report.json')); print('Selective Acc:', r['calibrated_test']['selective_accuracy'], '| Raw INT8 Top-1:', r['int8_test']['top1_accuracy'])"