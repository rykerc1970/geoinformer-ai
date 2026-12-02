# 7. v8c Training Run: Results and Honest Notes

Source files: `model_release/evaluation_report.json`, `model_release/calibration.json`, `training/geoinformer_rocks_v8c_colab.ipynb`. Run date: 2026-12-02 on a Colab T4.

## Dataset (16 rock classes)

| Split | Images |
| :--- | :--- |
| Train | 3,688 (841 are synthetic pan images) |
| Validation | 450 |
| Test (holdout) | 450 |
| Pi-bench | 45 (24 in-scope, 21 out-of-scope) |

The 24 in-scope Pi-bench images are **strictly held out**: never used for training, validation or calibration. Thinnest classes after the audit: scoria 139, conglomerate 171, slate 95.

## Results

| Metric | Value |
| :--- | :--- |
| Teacher DINOv2-Base (holdout) | 70.67% |
| Teacher ConvNeXt-Small (holdout) | 64.44% |
| Teacher ensemble (holdout) | 71.33% |
| Student champion | MobileNetV2 1.4 multi-scale, INT8 |
| INT8 holdout top-1 (450 imgs) | 60.67% (macro-F1 0.590) |
| INT8 validation top-1 | 62.44% (FP32 66.67%) |
| Selective accuracy (holdout) | 86.15% at 43.3% coverage |
| Model size / latency | 5.48 MB file reported at train time (4.58 MB zip) / 23.5 ms per image on Colab CPU |
| Pi-bench, teacher dual-view | 12/24 (50.0%) |
| Pi-bench, student INT8 single / dual / 4-rot | 7/24 (29.2%) / 8/24 (33.3%) / 9/24 (37.5%) |
| Out-of-scope rejection | Not recorded in the v8c report. The older model's figure is 87.2% (`model_release_archive_v7/`). |

## Honest notes

1. **The >= 80% target is not met as top-1.** 86.15% is selective accuracy on the 43.3% of images the model answers. Top-1 on the holdout is 60.67%, and on real Pi-bench photos it is 9/24 at best.
2. **v8c improved the teachers but not the Pi student.** Teacher ensemble 71.3% (v7: 64.8%). The INT8 student on Pi-bench is 8 to 9 of 24, against 11 of 24 for v7.
3. **Domain gap is the main limit.** Training images come from the internet, museums and synthetic pans. The Pi camera and lab lighting look different.
4. **Label in `calibration.json`:** the `model_version` string still reads `rocks16-mobilenetv2_14_ms3-v7`. It is a stale label. The files are from v8c.
5. **The earlier v7 model is archived** in `model_release_archive_v7/`. Its README numbers (92.18% selective accuracy, 87.2% OOS rejection, 474 test images) belong to that model and are not comparable with v8c (different 450-image holdout, rocks-only class list).
6. **Next step with the most upside:** photograph more specimens with the actual Pi camera and bench setup, keeping the 24 Pi-bench images as test only.

## How v8c runs on the Pi (runtime integration)

- `runtime/geopi/preprocessing.py` (`pp-roi-v4`) finds the rock on the white bench pan, crops it, and builds two views: the full rock crop and a 72% inner texture crop.
- `runtime/geopi/inference.py` runs both views through the INT8 model, applies temperature scaling (`T = 1.0596`) to each, and averages with weights 0.55 (global) and 0.45 (inner). Scores in the API are these averaged, calibrated probabilities.
- `model_release/calibration.json` holds the gate: `accept_min_top1 = 0.68`, `unknown_max_top1 = 0.35`, `accept_min_margin = 0.0`. The margin is 0.0 because the v8c threshold sweep used top-1 probability only.
- The thresholds were swept on single-crop validation probabilities, while the Pi uses the dual-view average, which is usually a little less peaked. Expect somewhat fewer "Accepted" results on the Pi than the 43.3% test coverage.
- Check: running the Pi engine on the raw Pi-bench captures gave the same top-1 class as the notebook for the spot-checked images (for example scoria 72.3%, obsidian 85.7%, gneiss 59.6%), with probabilities within about 1 point.
- `data/specimens.json` and `data/references/` now hold the 16 rock specimens. The old mineral set is in git history and `model_release_archive_v7/specimens_v7.json`.
- The Pi database may still contain scans and specimen rows with old mineral ids. Back it up before deploying (`/api/admin` backup) and start from a clean data directory if the old rows cause foreign-key errors.
