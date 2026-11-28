# GeoInformer AI / GeoPi Bench

Smart Rock Identification and Measurement Station for the Classroom (Sharkya STEM School - Grade 12 - Group 22307).

## Exhibition & Design Requirement Docs
- [1. Dataset & ML/DL Evaluation Rubric](docs/01_DATASET_AND_ML_RUBRIC.md)
- [2. AI Accuracy Evidence (92.18% Selective Accuracy)](docs/02_AI_ACCURACY_EVIDENCE.md)
- [3. Sensor Calibration Report (HX711 Load Cell & OV5647 Camera)](docs/03_SENSOR_CALIBRATION_REPORT.md)

## Hardware Setup (Raspberry Pi 3 Model B - 64-bit OS)
- Camera: Raspberry Pi Camera Module v1.3 (OV5647, 1296x972) via picamera2 / libcamera. Camera settings live in runtime/geopi/camera.py.
- Load Cell + HX711: 1 kg load cell, Gain 128, Channel A, 10 SPS via lgpio:
  - DT -> GPIO 22 (Physical Pin 15)
  - SCK -> GPIO 23 (Physical Pin 16)
  - Calibration scripts: scripts/raw_hx711_test.py, scripts/scale_calibrate_test.py, scripts/live_scale_lcd.py, and runtime/hx711_cal_test.json.
- On-Device Model: model_release/model_int8.tflite (MobileNetV2 alpha=1.4 INT8, 224x224, 16 classes, ai_edge_litert, num_threads=2).

## One-Command Fresh Pi Wipe & Restore
1. Flash Raspberry Pi OS Lite (64-bit) with user pi, Wi-Fi, SSH, and camera enabled.
2. Run on the Pi:

    git clone https://github.com/rykerc1970/geoinformer-ai.git /home/pi/geopi-bench
    cd /home/pi/geopi-bench
    chmod +x scripts/bootstrap_pi.sh
    ./scripts/bootstrap_pi.sh

3. Restore runtime/hx711_cal_test.json or recalibrate with:

    PYTHONPATH=. .venv/bin/python scripts/scale_calibrate_test.py