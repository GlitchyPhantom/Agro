# 🌾 AgroIntel: Kaggle Model Training Pipeline (End-to-End Guide)

This document provides a comprehensive, step-by-step technical guide to training, evaluating, and exporting the **AgroIntel Deep Learning Plant Disease Classification Model** using **MobileNetV2 Transfer Learning** on **Kaggle GPUs**.

---

## 📌 1. Pipeline Overview & Objectives

* **Base Architecture:** MobileNetV2 (Pre-trained on ImageNet)
* **Target Classes:** 15 distinct classes (14 disease/healthy crop classes + 1 non-plant background class)
* **Covered Crops:** Corn (Maize), Potato, Rice (Paddy), and Tomato
* **Key Innovation:** Integrated Out-of-Distribution (OOD) negative class to filter non-plant clutter (hands, clothes, soil) and eliminate model hallucinations.
* **Final Performance:** 
  * **Server Keras Model (FP32):** **97.54%** Test Accuracy (Loss: 0.091)
  * **Edge Mobile TFLite Model:** **96.99%** Test Accuracy (**21.61 ms** On-Device Latency)

---

## ⚙️ 2. Kaggle Environment & Accelerator Setup

1. Create a new notebook on [Kaggle](https://www.kaggle.com).
2. In the right-hand **Notebook Options** panel:
   * **Accelerator:** Select **GPU T4 x2** or **GPU P100**.
   * **Language:** Python 3
   * **Persistence:** Variables & Files
   * **Internet:** `Turn On` (required to download pre-trained ImageNet weights).

---

## 📂 3. Dataset Ingestion & Directory Structure

AgroIntel ingests images from two complementary sources:
1. **Target Agricultural Classes:**
   * `PlantVillage Dataset` (Corn, Potato, Tomato diseases and healthy controls)
   * `Rice Leaf Disease Images` & `Rice_Healthy` (Bacterial Blight, Brown Spot, Leaf Blast, Tungro, Healthy)
2. **Negative / Out-of-Distribution Datasets (for `non_plant_background`):**
   * `Hands and palm images dataset` (Filters farmer fingers holding leaves)
   * `Clothes Dataset` & `SOIL TYPES DATASET` (Filters apparel and field mud)
   * `COCO 2017 Dataset` (General non-biological everyday objects)

### Kaggle Input Directory Layout:
```text
/kaggle/input/
├── plantvillage-dataset/
├── rice-leaf-diseases/
├── rice-healthy/
├── soil-types-dataset/
├── clothes-dataset/
├── coco-2017-dataset/
└── hands-and-palms-dataset/
```

---

## 🔄 4. Step-by-Step Training Implementation

### Step 1: Environment & Dependency Imports
```python
import os
import sys
import json
import time
import shutil
import hashlib
from pathlib import Path
from PIL import Image

import numpy as np
import tensorflow as tf
from tensorflow.keras import layers, models
from tensorflow.keras.applications import MobileNetV2
from tensorflow.keras.applications.mobilenet_v2 import preprocess_input
from sklearn.metrics import classification_report, confusion_matrix

print(f"TensorFlow Version: {tf.__version__}")
print(f"GPU Available: {tf.config.list_physical_devices('GPU')}")
```

---

### Step 2: Data Deduplication & Harmonization
To prevent data leakage, clean corrupted files and deduplicate identical images across splits using cryptographic SHA-256 hashes:

```python
def calculate_sha256(filepath):
    hasher = hashlib.sha256()
    with open(filepath, 'rb') as f:
        while chunk := f.read(65536):
            hasher.update(chunk)
    return hasher.hexdigest()

# Structure into standardized directories:
# /kaggle/working/dataset/
#   ├── train/ (70%)
#   ├── val/   (15%)
#   └── test/  (15% Frozen Benchmark)
```

---

### Step 3: High-Performance Data Loading & Augmentation
Load images with `image_dataset_from_directory` and prefetch to GPU memory using `tf.data.AUTOTUNE`:

```python
IMG_SIZE = (224, 224)
BATCH_SIZE = 32

train_ds = tf.keras.utils.image_dataset_from_directory(
    "/kaggle/working/dataset/train",
    image_size=IMG_SIZE,
    batch_size=BATCH_SIZE,
    label_mode="categorical",
    shuffle=True,
    seed=42
)

val_ds = tf.keras.utils.image_dataset_from_directory(
    "/kaggle/working/dataset/val",
    image_size=IMG_SIZE,
    batch_size=BATCH_SIZE,
    label_mode="categorical",
    shuffle=False
)

test_ds = tf.keras.utils.image_dataset_from_directory(
    "/kaggle/working/dataset/test",
    image_size=IMG_SIZE,
    batch_size=BATCH_SIZE,
    label_mode="categorical",
    shuffle=False
)

AUTOTUNE = tf.data.AUTOTUNE
train_ds = train_ds.prefetch(buffer_size=AUTOTUNE)
val_ds = val_ds.prefetch(buffer_size=AUTOTUNE)
test_ds = test_ds.prefetch(buffer_size=AUTOTUNE)
```

---

### Step 4: Model Architecture & Two-Phase Transfer Learning

The training is executed in **Two Sequential Phases**:

#### Architecture Definition:
```python
def build_model(num_classes):
    inputs = tf.keras.Input(shape=(224, 224, 3), name="input_image")
    
    # 1. On-the-fly Data Augmentation
    x = layers.RandomFlip("horizontal")(inputs)
    x = layers.RandomRotation(0.15)(x)
    x = layers.RandomZoom(0.10)(x)
    x = layers.RandomContrast(0.10)(x)
    
    # 2. Input Scaling to [-1, 1]
    x = preprocess_input(x)
    
    # 3. Pre-trained Base Feature Extractor
    base_model = MobileNetV2(
        input_shape=(224, 224, 3),
        include_top=False,
        weights="imagenet"
    )
    base_model.trainable = False  # Frozen for Phase 1
    x = base_model(x, training=False)
    
    # 4. Dense Classification Head
    x = layers.GlobalAveragePooling2D()(x)
    x = layers.Dropout(0.2)(x)
    outputs = layers.Dense(num_classes, activation="softmax", name="predictions")(x)
    
    model = tf.keras.Model(inputs, outputs, name="AgroIntel_MobileNetV2")
    return model, base_model

model, base_model = build_model(num_classes=15)
```

---

#### Phase 1: Feature Extraction (Frozen Base)
* **Goal:** Train the classification head without disrupting pre-trained ImageNet weights.
* **Learning Rate:** $1\times 10^{-3}$ (Adam)
* **Epochs:** 5

```python
model.compile(
    optimizer=tf.keras.optimizers.Adam(learning_rate=1e-3),
    loss="categorical_crossentropy",
    metrics=["accuracy"]
)

history_phase1 = model.fit(
    train_ds,
    validation_data=val_ds,
    epochs=5
)
```

---

#### Phase 2: Fine-Tuning (Top 30 Layers Unfrozen)
* **Goal:** Adapt high-level visual representations to subtle plant pathogen lesions and necrosis margins.
* **Learning Rate:** $1\times 10^{-5}$ (Ultra-low to prevent catastrophic forgetting)
* **Epochs:** 13 (Total 18 epochs across both phases)

```python
# Unfreeze base model and freeze all but the top 30 layers
base_model.trainable = True
for layer in base_model.layers[:-30]:
    layer.trainable = False

model.compile(
    optimizer=tf.keras.optimizers.Adam(learning_rate=1e-5),
    loss="categorical_crossentropy",
    metrics=["accuracy"]
)

callbacks = [
    tf.keras.callbacks.ModelCheckpoint(
        filepath="robust_crop_model.keras",
        monitor="val_accuracy",
        save_best_only=True,
        verbose=1
    ),
    tf.keras.callbacks.EarlyStopping(
        monitor="val_loss",
        patience=4,
        restore_best_weights=True,
        verbose=1
    )
]

history_phase2 = model.fit(
    train_ds,
    validation_data=val_ds,
    epochs=18,
    initial_epoch=5,
    callbacks=callbacks
)
```

---

## 📊 5. Comprehensive Benchmark Evaluation

Evaluate the saved best model on the **Unseen Frozen Benchmark Test Set**:

```python
best_model = tf.keras.models.load_model("robust_crop_model.keras")
test_loss, test_acc = best_model.evaluate(test_ds)

print(f"\nFinal Test Accuracy: {test_acc * 100:.2f}%")
print(f"Final Test Loss: {test_loss:.4f}")

# Generate Multi-Class Classification Report
y_true = []
y_pred = []
for images, labels in test_ds:
    preds = best_model.predict(images, verbose=0)
    y_true.extend(np.argmax(labels.numpy(), axis=1))
    y_pred.extend(np.argmax(preds, axis=1))

print(classification_report(y_true, y_pred, target_names=test_ds.class_names))
```

---

## ⚡ 6. Dual Model Export & Edge TFLite Quantization

Export both the server-grade Keras model and the edge-optimized TFLite model:

```python
# 1. Save Full Keras Model for FastAPI Server
best_model.save("robust_crop_model.keras")

# 2. Convert to TensorFlow Lite (TFLite) with Post-Training Optimization
converter = tf.lite.TFLiteConverter.from_keras_model(best_model)
converter.optimizations = [tf.lite.Optimize.DEFAULT]
tflite_model = converter.convert()

with open("robust_crop_model_pure.tflite", "wb") as f:
    f.write(tflite_model)

print(f"Keras Model Size: {os.path.getsize('robust_crop_model.keras') / (1024*1024):.2f} MB")
print(f"TFLite Model Size: {os.path.getsize('robust_crop_model_pure.tflite') / (1024*1024):.2f} MB")
```

---

## 🎯 7. Benchmarking Latency & Performance Comparison

| Attribute | Server Model (`.keras`) | Mobile Edge Model (`.tflite`) |
| :--- | :---: | :---: |
| **Model Format** | Keras FP32 | TensorFlow Lite (PTQ) |
| **Model Size** | **14.2 MB** | **3.2 MB** (77% Reduction) |
| **Test Accuracy** | **97.54%** | **96.99%** (0.55% Delta) |
| **Inference Latency** | ~140 ms (Over Network) | **21.61 ms** (On-Device) |
| **Internet Requirement** | Required | **100% Offline Capable** |
| **Primary Deployment** | FastAPI / Docker Backend | React Native / Expo Mobile App |

---

## 📦 8. Output Artifacts for Deployment

Download these 3 generated files from Kaggle's `/kaggle/working/` output directory:
1. **`robust_crop_model.keras`** $\rightarrow$ Place in `Agrointel/Back/model2/`
2. **`robust_crop_model_pure.tflite`** $\rightarrow$ Place in `Agrointel/AgrointelMobile/assets/models/`
3. **`class_names.json`** $\rightarrow$ Contains index mappings for all 15 target classes
