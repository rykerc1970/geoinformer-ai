# 6. ML Teaching Guide (Defense Q&A)

Plain-language answers to the questions asked while preparing the capstone defense. Every number here comes from the v8c training run (`model_release/evaluation_report.json`, `training/geoinformer_rocks_v8c_colab.ipynb`) unless marked "approx.". See `07_V8C_RESULTS_AND_HONEST_NOTES.md` for the full results and caveats.

## 1. The pipeline in one picture

    Data (16 rock classes) -> audit + split
        -> 2 TEACHERS fine-tuned (PyTorch): DINOv2-Base, ConvNeXt-Small
        -> teacher ensemble produces soft targets
        -> STUDENTS trained by distillation (TensorFlow/Keras)
        -> best student converted to INT8 TFLite (LiteRT)
        -> temperature + confidence thresholds calibrated on the INT8 model
        -> Raspberry Pi 3B runs the small INT8 student only

Teachers are big and accurate but too slow for a Pi 3B. The student is small and fast. The student learns from the teachers, so it ends up better than it would from labels alone.

## 2. Why two teachers and not one?

Think of asking two different geology experts instead of one. Each makes different mistakes. When they agree you can trust the answer more. When they disagree, the image is probably hard.

| | DINOv2-Base | ConvNeXt-Small |
| :--- | :--- | :--- |
| Family | Vision Transformer (ViT) | Modern convolutional network (CNN) |
| Pre-training | Self-supervised on a very large image set, no labels (`facebook/dinov2-base`) | Supervised, ImageNet-22k then fine-tuned on ImageNet-1k (`convnext_small.fb_in22k_ft_in1k` via `timm`) |
| Strength | Global shape, context, strong general visual features | Local texture and fine grain, which matters for rocks |
| How we fine-tuned it | Last 4 transformer blocks + LayerNorm + MLP head, differential learning rate (backbone 2.5e-5, head 4e-4), AMP fp16, MixUp p=0.20, 14 epochs | Full network, drop-rate 0.35, AMP fp16, 2-view test-time augmentation |

Both are fine-tuned on our rock images, then blended into an ensemble. A guard makes sure the blend is never worse on validation than the best single teacher.

Measured on our 450-image holdout: DINOv2 70.67%, ConvNeXt-Small 64.44%, ensemble 71.33%.

Why it helps: one model has blind spots. Two architectures with different inductive biases (global attention vs local convolution) cover each other, and their averaged probabilities make better distillation targets than either alone.

## 3. How many students were trained, and which won?

In the v8c run, **2 students** were trained and compared after INT8 conversion:

| Student | FP32 val | INT8 val | INT8 macro-F1 | Size | CPU latency (Colab) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **MobileNetV2, width 1.4, multi-scale (`mobilenetv2_14_ms3`)** | 66.67% | **62.44%** | 0.607 | 5.48 MB | 23.5 ms/img |
| DenseNet121, multi-scale (`densenet121_ms2`) | 62.00% | 28.22% | 0.247 | 7.48 MB | 94.2 ms/img |

- **Winner:** MobileNetV2 1.4. It was selected as champion and shipped in `model_release/`.
- **DenseNet121 collapsed on INT8:** accuracy dropped from 62% to 28% after quantization. It is also about 4x slower and larger. Rejected.
- Earlier rounds also rejected `MobileNetV3Large`: it lost about 30 points after INT8 and crashed the XNNPACK delegate on the Pi (see `02_AI_ACCURACY_EVIDENCE.md`).

How the student learns (distillation): loss = 0.40 x hard-label loss + 0.60 x KL divergence to the teacher ensemble, with distillation temperature 3.0 in logit space. Phase 1 trains 12 epochs (AdamW, lr 9e-4). Phase 2 fine-tunes the tail with BatchNormalization frozen (lr 6e-5 cosine decay), which keeps the INT8 conversion clean.

## 4. Model inventory

| Model | Role | Where it runs | Ships to Pi? | Approx. parameters |
| :--- | :--- | :--- | :--- | :--- |
| DINOv2-Base | Teacher 1 (also prototype filter in the data audit) | Colab GPU, PyTorch + Hugging Face `transformers` | No | ~86 M |
| ConvNeXt-Small | Teacher 2 | Colab GPU, PyTorch + `timm` | No | ~50 M |
| CLIP ViT-B/32 | Data audit only: drops non-rock or noisy web images | Colab GPU, `transformers` | No | ~150 M |
| MobileNetV2 1.4 (multi-scale head) | Student, **champion** | Trained in TensorFlow/Keras, deployed as INT8 TFLite | **Yes** | ~6 M |
| DenseNet121 | Student, rejected (INT8 collapse) | TensorFlow/Keras | No | ~8 M |

Parameter counts are approximate, from the public architectures, and are not read from our files.

## 5. What do PyTorch, transformers, and TFLite do?

- **PyTorch**: the deep-learning framework used to fine-tune the two teachers (autograd, GPU training, AMP).
- **`transformers` (Hugging Face)**: a library of pre-trained models. We load DINOv2 and CLIP through it. It sits on top of PyTorch. It is a library, not a model. Do not confuse it with the "transformer" architecture, which DINOv2 and CLIP use inside.
- **`timm`**: another PyTorch model library, used for ConvNeXt-Small.
- **TensorFlow / Keras**: used for the student because the TFLite converter is mature and the INT8 path is well tested on the Pi.
- **TFLite / LiteRT (`ai_edge_litert`)**: the lightweight runtime that executes the `.tflite` file on the Pi. It does no training. With XNNPACK it makes CPU inference fast on the Pi 3B's ARM cores.

## 6. Weights vs parameters

- **Parameters** are all the numbers the model learns: weights, biases, and BatchNorm scale/shift (plus running statistics, which are stored but not trained by gradient).
- **Weights** usually means the connection strengths (the big matrices and filters). In casual speech people say "weights" for all learned numbers. In a precise answer: weights are a subset of parameters.
- "Model weights file" = the saved learned numbers. Our `model_int8.tflite` stores them as 8-bit integers.

## 7. What is quantization, and INT8 vs INT4?

Quantization stores numbers with fewer bits. FP32 uses 32 bits per number. INT8 uses 8 bits (256 levels), so the model is about 4x smaller and integer math is faster on CPU.

| | FP32 | INT8 (ours) | INT4 |
| :--- | :--- | :--- | :--- |
| Levels per number | ~4 billion | 256 | 16 |
| Size vs FP32 | 1x | ~1/4 | ~1/8 |
| Accuracy risk | none | small if calibrated | higher, usually needs special training |
| Support on Pi 3B + LiteRT/XNNPACK | yes | **yes, well supported** | not a supported path for our model, so not used |

We chose full-INT8 because it is the standard, supported, fast path on the Pi 3B with a small accuracy loss. Our champion lost 4.2 points from FP32 to INT8 on validation (66.67% to 62.44%). DenseNet lost 33.8 points, which is why it was rejected.

## 8. When does quantization happen?

After training, not during it. This is **post-training quantization (PTQ)**:

1. Train the student in FP32.
2. Run the TFLite converter with a **representative dataset** (a few hundred real images, mixing full-crop and inner-crop views). The converter watches the activation ranges and picks scale and zero-point values per tensor.
3. Output: a full-INT8 `.tflite` (input and output are int8 too).
4. Evaluate the INT8 file itself, not the FP32 one. All v8c numbers above are INT8 numbers.

Freezing BatchNorm in the fine-tune phase keeps activation ranges stable, which makes step 2 cleaner.

## 9. Temperature scaling and the confidence gate

Raw softmax probabilities are often over- or under-confident. **Temperature scaling** divides the logits by one number T before softmax. T is fit by minimizing negative log-likelihood on the validation set (`calibration_method: nll_temperature_scaling_val`). It does not change which class wins, only how confident the number is. Our fitted value: **T = 1.0596** (close to 1, so the model was already close to calibrated).

Not to be confused with the **distillation temperature** (3.0), which only softens teacher targets during training and is not used on the Pi.

The Pi then applies thresholds (`model_release/calibration.json`):
- `accepted_threshold = 0.68`: confidence at or above this is "Accepted". On validation, accepted predictions were 88.78% accurate.
- `unknown_floor = 0.35`: below this the answer is "Unknown".
- Between the two: "Verify" (student checks hardness, streak, mass).

On the 450-image test set the accepted predictions were **86.15% accurate at 43.3% coverage**. This is selective accuracy, not top-1 accuracy. The honest top-1 on that set is 60.67%.

## 10. Top-1 vs selective accuracy vs Pi-bench

- **Top-1**: percent of all images where the first guess is right. INT8 holdout: 60.67%.
- **Selective accuracy**: accuracy only on images the model chose to answer. 86.15% on 43.3% of images. It is higher because hard images are left out.
- **Pi-bench**: 24 in-scope photos taken with the real Pi camera and lab setup. These images were **never used for training or tuning**. Student INT8 got 7/24 single-view, 8/24 dual-view, 9/24 with 4 rotations. The teacher got 12/24 dual-view.

The gap between holdout (internet and museum photos) and Pi-bench (our camera) is the domain gap. Closing it needs more photos from the real station.

## 11. Short defense answers

- *Why distillation?* A Pi 3B cannot run DINOv2 or ConvNeXt in real time. The student keeps part of their knowledge at 5.48 MB and 23.5 ms per image (Colab CPU).
- *Why not just train the small model?* A student trained only on labels does worse. Teacher soft targets carry class-similarity information.
- *Is 80% reached?* Not as top-1. We report selective accuracy and Pi-bench honestly. See `07_V8C_RESULTS_AND_HONEST_NOTES.md`.
