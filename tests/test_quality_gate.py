import numpy as np
from PIL import Image, ImageFilter

from runtime.geopi.config import GeoPiConfig
from runtime.geopi.quality import decode_and_evaluate, evaluate_pil_image


def test_quality_gate_rejects_corrupt_bytes() -> None:
    cfg = GeoPiConfig.from_env()
    img, report = decode_and_evaluate(b"not-an-image", cfg)
    assert img is None
    assert not report.passed
    assert report.decision_status == "capture_error"


def test_quality_gate_rejects_tiny_image() -> None:
    cfg = GeoPiConfig.from_env()
    tiny = Image.new("RGB", (64, 64), (120, 120, 120))
    report = evaluate_pil_image(tiny, cfg)
    assert not report.passed
    assert report.decision_status == "rejected_framing"


def test_quality_gate_rejects_dark_and_overexposed_and_blank() -> None:
    cfg = GeoPiConfig.from_env()
    dark = Image.new("RGB", (320, 320), (5, 5, 5))
    r_dark = evaluate_pil_image(dark, cfg)
    assert not r_dark.passed and r_dark.decision_status == "rejected_exposure"

    bright = Image.new("RGB", (320, 320), (252, 252, 252))
    r_bright = evaluate_pil_image(bright, cfg)
    assert not r_bright.passed and r_bright.decision_status == "rejected_exposure"

    blank = Image.new("RGB", (320, 320), (128, 128, 128))
    r_blank = evaluate_pil_image(blank, cfg)
    assert not r_blank.passed and r_blank.decision_status == "rejected_framing"


def test_quality_gate_rejects_heavy_blur_and_accepts_sharp_reference() -> None:
    cfg = GeoPiConfig.from_env()
    ref_path = cfg.references_dir / "magnetite.jpg"
    with Image.open(ref_path) as im:
        sharp_report = evaluate_pil_image(im, cfg)
        assert sharp_report.passed, f"Expected sharp reference to pass, got {sharp_report}"

        blurred = im.copy().filter(ImageFilter.GaussianBlur(radius=14))
        blur_report = evaluate_pil_image(blurred, cfg)
        assert not blur_report.passed
        assert blur_report.decision_status == "rejected_blur"