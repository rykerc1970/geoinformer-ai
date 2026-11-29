# GeoInformer AI — Repository Structure Guide

## Root Files
- `.env.example` — Template of runtime and Supabase environment variables (no secrets).
- `.gitattributes` — Git line-ending rules across Windows and Raspberry Pi Linux.
- `.gitignore` — Excludes virtualenvs, `node_modules/`, `frontend/dist/`, `.env`, local databases, media, and scratch files.
- `README.md` — Project overview and quickstart.

## Directories
- `data/`
  - `specimens.json` — Master geological knowledge base for all 16 supported classes (Mohs hardness, specific gravity, streak, luster, cleavage, lookalikes, safety/PPE notes).
  - `references/` — Curated specimen reference images + `_reference_sheet.jpg`.
- `dataset/`
  - `class_map.json` — Canonical mapping between class index (`0..15`) and specimen ID/name.
  - `manifest.csv` — Dataset split manifest (`train`, `val`, `calibration`, `test`, `out_of_scope`).
  - `preview_sheets/` — Visual contact sheets per class plus `out_of_scope.jpg`.
- `deploy/`
  - `geopi.service` — `systemd` unit running the FastAPI + Uvicorn bench server on port `8000`.
  - `geopi-sync.service` — `systemd` unit running the SQLite-to-Supabase background sync worker.
- `docs/`
  - `01_DATASET_AND_ML_RUBRIC.md` — Dataset split rules and ML design rubric.
  - `02_AI_ACCURACY_EVIDENCE.md` — Evaluation metrics and open-set calibration evidence.
  - `03_SENSOR_CALIBRATION_REPORT.md` — HX711 two-point calibration report.
  - `04_REPO_STRUCTURE_GUIDE.md` — This folder/file reference.
  - `05_UPDATE_AND_DEPLOY_GUIDE.md` — Workflows for updating GitHub and deploying to Raspberry Pi.
- `frontend/`
  - `index.html`, `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts` — Vite + React + TypeScript build config.
  - `public/favicon.svg`, `public/assets/specimens/` — Static icon and bundled reference images served at `/assets/specimens/...`.
  - `src/` — Web workstation UI (`App.tsx`, `api.ts`, `types.ts`, `index.css`, `components/`, `data/specimensData.ts`, `utils/workstationLogic.ts`, `utils/workstationLogic.test.ts`, `utils/exportBundles.ts`).
- `model_release/`
  - `model_int8.tflite` — Full-integer INT8 MobileNetV2 model for LiteRT on Raspberry Pi 3B.
  - `class_map.json`, `preprocessing.json`, `calibration.json`, `evaluation_report.json`, `model_manifest.json` — Model contracts, open-set thresholds, and SHA-256 manifests.
- `phase1_camera_test/` — Phase 1 OV5647 hardware capture test images (`test_cli.jpg`, `test_picam2.jpg`).
- `runtime/`
  - `geopi/` — Production Raspberry Pi backend (`main.py`, `config.py`, `camera.py`, `quality.py`, `inference.py`, `decision.py`, `pipeline.py`, `scale.py`, `database.py`, `storage.py`, `knowledge_base.py`, `schemas.py`, `events.py`, `health.py`, `supabase_sync.py`).
  - `hx711_cal_test.json` — Verified Phase 1 HX711 calibration snapshot.
  - `phase2_benchmark_result.json`, `phase2_pi_packages.lock.txt` — Pi 3B inference benchmarks and pinned Python packages.
- `scripts/` — Setup and utility scripts (`bootstrap_pi.sh`, dataset fetch/clean/pack scripts, model verification/benchmark scripts, and standalone HX711 test/calibration tools).
- `supabase/`
  - `migrations/001_initial_schema.sql` — Postgres tables, policies, and storage bucket setup for cloud sync.
- `tests/` — `pytest` suite (`test_api.py`, `test_database.py`, `test_decision_gate.py`, `test_media_recovery.py`, `test_preprocessing_parity.py`, `test_quality_gate.py`, `test_scale_*.py`, `test_scan_mass_snapshot.py`, `test_sse_reconnect.py`, `test_supabase_sync.py`).
- `training/` — Training pipeline (`audit_and_split.py`, `train_model.py`), `configs/training.yaml`, and `artifacts/`.

## Never Commit to Git
- `.venv/`, `.venv-train/`, `frontend/node_modules/`, `frontend/dist/`
- `.env` on Windows or `/home/pi/geopi-bench/.env` on the Pi (contains `SUPABASE_SECRET_KEY`)
- `/var/lib/geopi/` on the Pi (live SQLite WAL database, captured photos, local backups)
- Scratch archives/exports (`*.zip`, `*.bak`, `windows_tree.txt`) or AI Studio session folders (`.aistudio/`, `public/assets/aistudio/`, `bun.lock`, `metadata.json`)