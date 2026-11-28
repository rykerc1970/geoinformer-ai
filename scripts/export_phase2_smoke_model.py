import pathlib
import numpy as np
import tensorflow as tf

OUT_PATH = pathlib.Path("model_release/smoke_mobilenetv3_small_int8.tflite")
OUT_PATH.parent.mkdir(parents=True, exist_ok=True)

def main() -> None:
    # Candidate architecture from implementation plan: MobileNetV3-Small, 224x224, 16 classes
    base = tf.keras.applications.MobileNetV3Small(
        input_shape=(224, 224, 3),
        include_top=False,
        weights=None,  # No download needed for Phase 2 latency/compatibility smoke test
        pooling="avg",
        include_preprocessing=False,
    )
    inputs = tf.keras.Input(shape=(224, 224, 3), name="image")
    x = base(inputs, training=False)
    outputs = tf.keras.layers.Dense(16, activation="softmax", name="class_scores")(x)
    model = tf.keras.Model(inputs, outputs)

    def rep_data():
        rng = np.random.default_rng(42)
        for _ in range(32):
            yield [rng.uniform(-1.0, 1.0, size=(1, 224, 224, 3)).astype(np.float32)]

    converter = tf.lite.TFLiteConverter.from_keras_model(model)
    converter.optimizations = [tf.lite.Optimize.DEFAULT]
    converter.representative_dataset = rep_data
    converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
    converter.inference_input_type = tf.int8
    converter.inference_output_type = tf.int8

    tflite_bytes = converter.convert()
    OUT_PATH.write_bytes(tflite_bytes)
    print(f"Wrote {OUT_PATH} ({len(tflite_bytes):,} bytes)")

    # Verify tensor dtypes locally
    interp = tf.lite.Interpreter(model_content=tflite_bytes)
    interp.allocate_tensors()
    in_det = interp.get_input_details()[0]
    out_det = interp.get_output_details()[0]
    print("Input :", in_det["shape"], in_det["dtype"], in_det["quantization"])
    print("Output:", out_det["shape"], out_det["dtype"], out_det["quantization"])

if __name__ == "__main__":
    main()