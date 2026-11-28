#!/usr/bin/env python3
import csv
import json
import random
from pathlib import Path

import numpy as np
import tensorflow as tf
import yaml
from PIL import Image, ImageOps
from sklearn.metrics import classification_report, f1_score
from sklearn.utils.class_weight import compute_class_weight


def set_seeds(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    tf.random.set_seed(seed)


def load_class_map(path: Path) -> tuple[list[dict], dict[str, int]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    classes = sorted(data["classes"], key=lambda c: c["index"])
    id_to_idx = {c["id"]: c["index"] for c in classes}
    assert [c["index"] for c in classes] == list(range(len(classes))), "Non-contiguous class indices"
    return classes, id_to_idx


def preprocess_uint8(path: Path, size: int) -> np.ndarray:
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        im = ImageOps.fit(im, (size, size), method=Image.Resampling.BILINEAR)
        return np.asarray(im, dtype=np.uint8)


def load_splits(manifest_path: Path, id_to_idx: dict[str, int], size: int):
    rows_by_split: dict[str, list[tuple[Path, int, str]]] = {"train": [], "val": []}
    split_specimens: dict[str, set[str]] = {"train": set(), "val": set(), "calibration": set(), "test": set()}

    with manifest_path.open("r", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            split = row["split"].strip()
            cls_id = row["class_id"].strip()
            spec_id = row.get("specimen_id", "").strip()
            rel = (row.get("relative_path") or row.get("path") or "").strip()
            if split in split_specimens and spec_id:
                split_specimens[split].add(spec_id)
            if split in rows_by_split and cls_id in id_to_idx:
                rows_by_split[split].append((Path(rel), id_to_idx[cls_id], spec_id))

    splits = list(split_specimens.keys())
    for i in range(len(splits)):
        for j in range(i + 1, len(splits)):
            overlap = split_specimens[splits[i]] & split_specimens[splits[j]]
            if overlap:
                raise RuntimeError(f"Specimen leakage between {splits[i]} and {splits[j]}: {len(overlap)} IDs")

    out = {}
    for split, items in rows_by_split.items():
        print(f"Pre-decoding {len(items)} '{split}' images into {size}x{size} RGB uint8...")
        x = np.empty((len(items), size, size, 3), dtype=np.uint8)
        y = np.empty((len(items),), dtype=np.int32)
        for idx, (p, label, _) in enumerate(items):
            x[idx] = preprocess_uint8(p, size)
            y[idx] = label
        out[split] = (x, y)
    return out["train"], out["val"]


def make_dataset(
    x_uint8: np.ndarray,
    y_int: np.ndarray,
    num_classes: int,
    batch_size: int,
    training: bool,
    seed: int,
) -> tf.data.Dataset:
    ds = tf.data.Dataset.from_tensor_slices((x_uint8, y_int))
    if training:
        ds = ds.shuffle(buffer_size=len(x_uint8), seed=seed, reshuffle_each_iteration=True)

    def _map(img_u8, label):
        img = tf.cast(img_u8, tf.float32) * (1.0 / 127.5) - 1.0
        if training:
            img = tf.image.random_flip_left_right(img)
            img = tf.image.random_flip_up_down(img)
            k = tf.random.uniform([], minval=0, maxval=4, dtype=tf.int32)
            img = tf.image.rot90(img, k=k)
            frac = tf.random.uniform([], minval=0.86, maxval=1.0, dtype=tf.float32)
            crop_sz = tf.cast(tf.round(frac * 224.0), tf.int32)
            img = tf.image.random_crop(img, size=[crop_sz, crop_sz, 3])
            img = tf.image.resize(img, [224, 224], method=tf.image.ResizeMethod.BILINEAR)
            img = tf.image.random_brightness(img, max_delta=0.12)
            img = tf.image.random_contrast(img, lower=0.90, upper=1.10)
            img = tf.clip_by_value(img, -1.0, 1.0)
        y_oh = tf.one_hot(label, depth=num_classes, dtype=tf.float32)
        return img, y_oh

    ds = ds.map(_map, num_parallel_calls=tf.data.AUTOTUNE)
    return ds.batch(batch_size).prefetch(tf.data.AUTOTUNE)


class MacroF1Checkpoint(tf.keras.callbacks.Callback):
    def __init__(self, val_ds: tf.data.Dataset, y_val: np.ndarray, save_path: Path, patience: int):
        super().__init__()
        self.val_ds = val_ds
        self.y_val = y_val
        self.save_path = save_path
        self.patience = patience
        self.best_score = -1.0
        self.wait = 0
        self.best_epoch = 0
        self.history: list[dict] = []

    def on_epoch_end(self, epoch, logs=None):
        logs = logs or {}
        probs = self.model.predict(self.val_ds, verbose=0)
        preds = np.argmax(probs, axis=1)
        macro_f1 = float(f1_score(self.y_val, preds, average="macro", zero_division=0))
        val_acc = float(np.mean(preds == self.y_val))
        logs["val_macro_f1"] = macro_f1
        self.history.append({
            "epoch": int(epoch + 1),
            "loss": float(logs.get("loss", 0.0)),
            "accuracy": float(logs.get("accuracy", 0.0)),
            "val_loss": float(logs.get("val_loss", 0.0)),
            "val_accuracy": val_acc,
            "val_macro_f1": macro_f1,
        })
        print(f" — val_macro_f1: {macro_f1:.4f} (best: {max(self.best_score, macro_f1):.4f})")
        if macro_f1 > self.best_score + 1e-4:
            self.best_score = macro_f1
            self.best_epoch = int(epoch + 1)
            self.wait = 0
            self.model.save(self.save_path)
        else:
            self.wait += 1
            if self.wait >= self.patience:
                print(f"Early stopping at epoch {epoch + 1}; best val_macro_f1={self.best_score:.4f} (epoch {self.best_epoch})")
                self.model.stop_training = True


def build_model(num_classes: int, size: int, dropout_rate: float, weight_decay: float) -> tf.keras.Model:
    backbone = tf.keras.applications.MobileNetV3Small(
        input_shape=(size, size, 3),
        include_top=False,
        weights="imagenet",
        include_preprocessing=False,
        minimalistic=False,
    )
    backbone.trainable = False
    inputs = tf.keras.Input(shape=(size, size, 3), name="image_input")
    x = backbone(inputs, training=False)
    x = tf.keras.layers.GlobalAveragePooling2D(name="global_pool")(x)
    x = tf.keras.layers.Dropout(dropout_rate, name="head_dropout")(x)
    outputs = tf.keras.layers.Dense(
        num_classes,
        activation="softmax",
        kernel_regularizer=tf.keras.regularizers.l2(weight_decay),
        name="class_probs",
    )(x)
    return tf.keras.Model(inputs=inputs, outputs=outputs, name="geoinformer_mv3_small")


def main() -> None:
    cfg = yaml.safe_load(Path("training/configs/training.yaml").read_text(encoding="utf-8"))
    tcfg = cfg["training"]
    set_seeds(tcfg["seed"])

    artifacts_dir = Path(cfg["paths"]["artifacts_dir"])
    artifacts_dir.mkdir(parents=True, exist_ok=True)
    size = int(cfg["preprocessing"]["input_size"])

    classes, id_to_idx = load_class_map(Path(cfg["paths"]["class_map_json"]))
    num_classes = len(classes)
    (x_train, y_train), (x_val, y_val) = load_splits(Path(cfg["paths"]["manifest_csv"]), id_to_idx, size)

    raw_cw = compute_class_weight("balanced", classes=np.arange(num_classes), y=y_train)
    damped_cw = np.power(raw_cw, float(tcfg["class_weight_power"]))
    damped_cw = damped_cw / np.mean(damped_cw)
    class_weight = {i: float(w) for i, w in enumerate(damped_cw)}

    train_ds = make_dataset(x_train, y_train, num_classes, tcfg["batch_size"], training=True, seed=tcfg["seed"])
    val_ds = make_dataset(x_val, y_val, num_classes, tcfg["batch_size"], training=False, seed=tcfg["seed"])

    model = build_model(num_classes, size, tcfg["dropout_rate"], tcfg["weight_decay"])
    best_path = artifacts_dir / "best_float_model.keras"

    print("\n=== Stage 1: Classifier Head Warm-Up (backbone frozen) ===")
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=float(tcfg["stage1_lr"])),
        loss=tf.keras.losses.CategoricalCrossentropy(label_smoothing=float(tcfg["label_smoothing"])),
        metrics=["accuracy"],
    )
    ckpt1 = MacroF1Checkpoint(val_ds, y_val, best_path, patience=tcfg["stage1_epochs"])
    model.fit(train_ds, validation_data=val_ds, epochs=int(tcfg["stage1_epochs"]), class_weight=class_weight, callbacks=[ckpt1], verbose=2)

    model = tf.keras.models.load_model(best_path)
    backbone = next(l for l in model.layers if isinstance(l, tf.keras.Model))
    backbone.trainable = True
    split_idx = int(len(backbone.layers) * float(tcfg["stage2_unfreeze_from_fraction"]))
    for idx, layer in enumerate(backbone.layers):
        layer.trainable = not isinstance(layer, tf.keras.layers.BatchNormalization) and idx >= split_idx
    trainable_count = sum(1 for l in backbone.layers if l.trainable)
    print(f"\n=== Stage 2: Fine-Tuning ({trainable_count}/{len(backbone.layers)} backbone layers trainable; BN frozen) ===")

    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=float(tcfg["stage2_lr"])),
        loss=tf.keras.losses.CategoricalCrossentropy(label_smoothing=float(tcfg["label_smoothing"])),
        metrics=["accuracy"],
    )
    ckpt2 = MacroF1Checkpoint(val_ds, y_val, best_path, patience=int(tcfg["early_stopping_patience"]))
    ckpt2.best_score = ckpt1.best_score
    reduce_lr = tf.keras.callbacks.ReduceLROnPlateau(
        monitor="val_loss", factor=0.5, patience=int(tcfg["reduce_lr_patience"]), min_lr=1e-6, verbose=1
    )
    model.fit(
        train_ds,
        validation_data=val_ds,
        epochs=int(tcfg["stage2_epochs"]),
        class_weight=class_weight,
        callbacks=[reduce_lr, ckpt2],
        verbose=2,
    )

    best_model = tf.keras.models.load_model(best_path)
    val_probs = best_model.predict(val_ds, verbose=0)
    val_preds = np.argmax(val_probs, axis=1)
    val_acc = float(np.mean(val_preds == y_val))
    val_f1 = float(f1_score(y_val, val_preds, average="macro", zero_division=0))

    print("\n=== Best Float Checkpoint — Validation Set Summary ===")
    print(f"Val Top-1 Accuracy : {val_acc:.4f}")
    print(f"Val Macro F1       : {val_f1:.4f}")
    print(classification_report(y_val, val_preds, target_names=[c["id"] for c in classes], digits=3, zero_division=0))

    summary = {
        "best_val_top1": val_acc,
        "best_val_macro_f1": val_f1,
        "train_samples": int(len(y_train)),
        "val_samples": int(len(y_val)),
        "stage1_history": ckpt1.history,
        "stage2_history": ckpt2.history,
    }
    (artifacts_dir / "training_history.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"Saved best model -> {best_path}")


if __name__ == "__main__":
    main()