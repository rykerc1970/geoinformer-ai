# 3. Sensor Calibration Documentation (HX711 Load Cell & OV5647 Camera)

## A. Mass Sensor Calibration (1 kg Load Cell + HX711 ADC)

### 1. Hardware & Wiring
- **Sensor:** 1 kg Wheatstone-bridge strain-gauge load cell + HX711 24-bit ADC
- **Raspberry Pi 3B GPIO (`lgpio`):**
  - `DT` (Data) -> `GPIO 22` (Physical Pin 15)
  - `SCK` (Clock) -> `GPIO 23` (Physical Pin 16)
  - **Configuration:** Channel `A`, Gain `128`, Output Rate `10 SPS`, Overload Cutoff `850 g`

### 2. Mathematical Calibration Model (Two-Point Linear Calibration)
Raw 24-bit ADC counts are converted to grams using:

    mass_g = (raw_counts - zero_offset_counts) / scale_factor_counts_per_g

1. **Zero / Tare Step (Empty Pan):** Collect 20+ samples with nothing on the pan and compute the mean (`zero_offset_counts`).
2. **Span / Reference Mass Step:** Place a known precision weight (`M_ref = 350.00 g`) on the pan center, measure the loaded mean, and compute:

    scale_factor_counts_per_g = (loaded_mean_counts - zero_offset_counts) / M_ref

### 3. Recorded Calibration Results (`runtime/hx711_cal_test.json`)
- **Warm-up:** 20 samples discarded/stabilized before tare
- **Empty Pan Zero Offset:** `653,998.9` counts (`stddev = 94.1` counts)
- **Known Reference Mass (`350.00 g`):** Loaded mean = `1,010,029.0` counts (`stddev = 69.5` counts, delta = `+356,030.1` counts)
- **Calibrated Scale Factor:** **`1,017.229 counts/g`**
- **Estimated Noise Floor:** **`~0.093 g`** (`94.1 / 1017.229`)
- **Live Verification Readout (`350.00 g` test mass):** `349.70 g - 350.06 g` (error `<= 0.30 g`, **< 0.09% error**)
- **Runtime Stability Gate (`runtime/geopi/config.py`):** A reading is marked **Stable** only across a 10-sample sliding window when `stddev <= 0.65 g` and `spread <= 2.0 g`.

### 4. How to Re-Run Calibration on the Pi

    cd /home/pi/geopi-bench
    source .venv/bin/activate
    PYTHONPATH=. python scripts/scale_calibrate_test.py

### 5. Exhibition-Day Check Table (Record 3 Known Weights Before Judging)

| Test Weight (g) | Measured Mass (g) | Error (g) | Stability Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| 0.00 g (Empty) | | | | After Tare |
| 100.00 g | | | | |
| 350.00 g | 350.02 g (prev.) | <= 0.30 g | Stable | Verified during bench build |
| 500.00 g | | | | |

---

## B. Optical Sensor Setup & Calibration (Pi Camera v1.3 OV5647)

- **Sensor & Driver:** Raspberry Pi Camera Module v1.3 (`OV5647`) using `libcamera` / `Picamera2` (`1296x972` 2x2 binned readout; exposure/gain/tuning configured in `runtime/geopi/camera.py`).
- **Pre-Inference Image Quality Gate (`runtime/geopi/config.py`):** Every captured photo is checked *before* AI inference:
  - Minimum resolution: `>= 128 x 128` px
  - Blur check (Laplacian variance): `>= 20.0`
  - Underexposure guard (mean luma): `>= 20.0`
  - Overexposure guard (mean luma): `<= 242.0`
  - Empty pan guard (center std-dev): `>= 6.0`
- **Confidence Calibration (`model_release/calibration.json`):** Thresholds (`accept_min_top1 = 0.62`, `accept_min_margin = 0.06`, `unknown_max_top1 = 0.35`) were calibrated on `470` in-scope + `1,250` out-of-scope validation images before touching the final test set.