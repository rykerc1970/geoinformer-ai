import sys
from pathlib import Path
from PIL import Image
from runtime.geopi.config import GeoPiConfig
from runtime.geopi.decision import DecisionGate
from runtime.geopi.inference import InferenceEngine
c = GeoPiConfig.from_env()
e = InferenceEngine(c.model_dir, num_threads=2)
g = DecisionGate(c.model_dir / "calibration.json")
for n in sys.argv[1:]:
    r = e.predict_pil(Image.open("data/references/%s.jpg" % n))
    print(n, "->", r.top1_class_id, round(r.top1_score, 3), g.evaluate(r.top1_score, r.runner_up_score).decision_status)
