"""
Model Service - CNN model loading and inference for plant disease detection.
Loads the Keras model once at startup and provides prediction functionality.
"""

import ast
import json
import numpy as np
import tensorflow as tf
from PIL import Image
import io

from config import MODEL_PATH, CLASS_NAMES_PATH


# ── Load model once at module level ──────────────────────────────────────────
_model = None
_class_names = None


def _patch_keras_deserialization():
    """Patches Keras preprocessing layers to ignore deprecated parameters."""
    try:
        import keras.layers
        for layer_name in ['RandomRotation', 'RandomFlip', 'RandomZoom', 'RandomTranslation', 'RandomContrast']:
            if hasattr(keras.layers, layer_name):
                cls = getattr(keras.layers, layer_name)
                orig = cls.__init__
                def make_init(o):
                    def patched(self, *args, **kwargs):
                        kwargs.pop('value_range', None)
                        return o(self, *args, **kwargs)
                    return patched
                cls.__init__ = make_init(orig)
    except Exception:
        pass


def _get_model():
    global _model
    if _model is None:
        _patch_keras_deserialization()
        _model = tf.keras.models.load_model(MODEL_PATH, compile=False)
    return _model


def _get_class_names():
    global _class_names
    if _class_names is None:
        with open(CLASS_NAMES_PATH, "r", encoding="utf-8") as f:
            try:
                _class_names = json.load(f)
            except Exception:
                f.seek(0)
                content = f.read()
                try:
                    _class_names = ast.literal_eval(content)
                except Exception:
                    _class_names = [
                        line.strip().strip("[]',\"")
                        for line in content.splitlines()
                        if line.strip()
                    ]
    return _class_names


def _format_crop(label: str) -> str:
    if label == "non_plant_background":
        return "Non-Plant"
    parts = label.split("_")
    return parts[0].capitalize()


def _format_disease_title(label: str) -> str:
    if label == "non_plant_background":
        return "Non-Plant Background"
    parts = label.split("_")
    crop = parts[0].capitalize()
    disease = " ".join(parts[1:]).title() if len(parts) > 1 else "Healthy"
    return f"{crop} {disease}"


def predict_disease(image_bytes: bytes) -> dict:
    """
    Predict plant disease from image bytes.
    Uses Top-2 competition post-processing for Incipient / Early-Stage detection,
    Severity staging (Stage 1 / 2 / 3), and smart zoom / camera focus prompts.
    Returns top-3 predictions with confidence scores and smart alerts.
    """
    model = _get_model()
    class_names = _get_class_names()

    # Load and preprocess image
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    img = img.resize((224, 224))
    img_array = np.array(img, dtype=np.float32)
    img_array = np.expand_dims(img_array, axis=0)

    # Run inference
    prediction = model.predict(img_array, verbose=0)
    probs = prediction[0]

    # Get top-3 predictions
    top3_indices = np.argsort(probs)[::-1][:3]
    top3 = []
    for idx in top3_indices:
        label = class_names[idx].strip()
        confidence = float(probs[idx] * 100)
        is_healthy = "healthy" in label.lower() and label != "non_plant_background"
        top3.append({
            "label": label,
            "confidence": round(confidence, 2),
            "crop": _format_crop(label),
            "is_healthy": is_healthy,
        })

    # Evaluate Top-2 and Top-3 predictions for decision logic
    first = top3[0]
    second = top3[1]
    third = top3[2] if len(top3) > 2 else {"label": "none", "confidence": 0.0, "crop": "none"}
    diff = first["confidence"] - second["confidence"]

    is_non_plant = (first["label"] == "non_plant_background")
    is_incipient = False
    smart_alert = None
    stage = "Stage 0: Unaffected / Healthy"

    primary_disease = first["label"]
    primary_confidence = first["confidence"]
    is_healthy = first["is_healthy"]

    # ── CHANGE 2: The Background "Trapdoor" (Check Top-1, Top-2 & Top-3) ──────
    # If non_plant_background is #1, OR in Top-2 with >=15%, OR in Top-3 while Top-1 < 70%
    has_bg_trapdoor = (
        is_non_plant
        or (second["label"] == "non_plant_background" and second["confidence"] >= 15.0)
        or (third["label"] == "non_plant_background" and first["confidence"] < 70.0 and third["confidence"] >= 10.0)
    )

    if has_bg_trapdoor:
        is_non_plant = True
        is_healthy = False
        primary_disease = "non_plant_background"
        severity = "none"
        stage = "Non-Plant / Background Clutter"
        smart_alert = {
            "requires_zoom": True,
            "type": "framing_issue",
            "title": "Framing Issue: Non-Plant Object or Background Clutter",
            "message": "Framing Issue: Non-plant object or background clutter detected. Please frame only a single real crop leaf.",
            "camera_tip": "Tip: Hold the camera 10–15 cm away, remove fingers/shadows, and frame only the leaf."
        }

    # ── CHANGE 3: The "Cross-Crop Confusion" Test (Out-of-Distribution/Cartoon) ─
    # If Top-1 is under 70% AND Rank 2 is from a completely different crop (neither is background)
    elif (
        first["confidence"] < 70.0
        and first["crop"] != second["crop"]
        and first["crop"] != "Non-Plant"
        and second["crop"] != "Non-Plant"
    ):
        is_non_plant = True
        is_healthy = False
        primary_disease = "non_plant_background"
        severity = "none"
        stage = "Out-Of-Distribution / Invalid Object"
        smart_alert = {
            "requires_zoom": True,
            "type": "cross_crop_confusion",
            "title": "⚠️ Unrecognized Object: Not a Real Crop Leaf",
            "message": "⚠️ Image does not show a recognized crop leaf (Corn, Potato, Rice, Tomato). Please frame only a real, living crop leaf.",
            "camera_tip": "Tip: Avoid drawings, cartoons, or non-plant objects. Ensure leaf veins and textures are clearly visible."
        }

    # ── Scenario 1: Incipient / Early-Stage Spot (Healthy #1 vs Disease #2) ──
    # Valid only if Top-2 is a disease of the SAME crop with >= 15% presence
    elif first["is_healthy"] and (not second["is_healthy"]) and first["crop"] == second["crop"] and second["confidence"] >= 15.0:
        # Healthy dominates from distance, but clear spot lesion detected in localized region
        is_incipient = True
        is_healthy = False
        primary_disease = second["label"]
        primary_confidence = second["confidence"]
        severity = "mild"
        stage = "Stage 1: Incipient / Early Onset"
        dis_title = _format_disease_title(second["label"])

        smart_alert = {
            "requires_zoom": True,
            "type": "early_stage_spot",
            "title": f"🟡 Early-Stage Alert: Incipient {dis_title} Detected",
            "message": f"Leaf is predominantly healthy, but localized {dis_title} symptoms ({second['confidence']}%) were detected in small spots. Take a close-up photo to confirm before it spreads.",
            "camera_tip": "Tip: Hold the camera 10–15 cm away and tap your screen to focus on the brown/black spot."
        }

    # ── CHANGE 1: Raise the Bar for "Healthy" (The 75% Confidence Floor) ─────
    # If Top-1 is "Healthy", but confidence is below 75% (and not a same-crop early disease)
    elif first["is_healthy"] and first["confidence"] < 75.0:
        is_non_plant = True
        is_healthy = False
        primary_disease = "non_plant_background"
        severity = "none"
        stage = "Invalid Object / Unverified Texture"
        smart_alert = {
            "requires_zoom": True,
            "type": "low_confidence_healthy",
            "title": "⚠️ Unverified Leaf Texture: Below 75% Confidence",
            "message": "⚠️ Healthy leaf confidence is below the required 75% threshold. Image appears smooth or non-biological (e.g. paper, cloth, cartoon).",
            "camera_tip": "Tip: Photograph a real plant leaf with visible biological texture, veins, and natural lighting."
        }

    # ── Scenario 2: High Ambiguity / Borderline Margin (Close Competition) ────
    elif (not first["is_healthy"]) and diff < 15.0 and (not second["is_healthy"]):
        # Close competition between two diseases
        severity = "moderate"
        stage = "Stage 2: Borderline / Mixed Symptoms"
        dis1 = _format_disease_title(first["label"])
        dis2 = _format_disease_title(second["label"])

        smart_alert = {
            "requires_zoom": True,
            "type": "borderline_ambiguity",
            "title": "🔍 Borderline Diagnosis: Distant / Ambiguous Symptoms",
            "message": f"Symptoms are shared between {dis1} ({first['confidence']}%) and {dis2} ({second['confidence']}%). Take a closer macro photo to confirm the exact diagnosis.",
            "camera_tip": "Tip: Hold the camera 10–15 cm away and tap your screen to focus directly on the lesion center."
        }

    # ── Scenario 3: Disease #1, Healthy #2 with >= 20% (Active Spread) ─────────
    elif (not first["is_healthy"]) and second["is_healthy"] and second["confidence"] >= 20.0:
        severity = "moderate"
        stage = "Stage 2: Active Infection (Green tissue remaining)"
        if first["confidence"] < 68.0:
            dis1 = _format_disease_title(first["label"])
            smart_alert = {
                "requires_zoom": True,
                "type": "active_spread_zoom",
                "title": f"🟠 Active {dis1} Spread Detected",
                "message": f"Active lesions detected alongside healthy tissue. A close-up shot of the lesion margin helps verify infection spread.",
                "camera_tip": "Tip: Hold the camera 10–15 cm away and tap your screen to focus on the lesion edge."
            }

    # ── Scenario 4: Advanced Severe Infection (Disease dominates, Healthy < 5%)
    elif not first["is_healthy"]:
        if first["confidence"] >= 85.0:
            severity = "severe"
            stage = "Stage 3: Advanced Damage / Critical"
        else:
            severity = "moderate"
            stage = "Stage 2: Moderate Infection"

    # ── Scenario 5: Confident Clean Healthy ───────────────────────────────────
    else:
        severity = "none"
        stage = "Stage 0: Healthy Leaf (No Pathogen Symptoms)"

    return {
        "predictions": top3,
        "primary_disease": primary_disease,
        "primary_confidence": primary_confidence,
        "severity": severity,
        "stage": stage,
        "is_healthy": is_healthy,
        "is_non_plant": is_non_plant,
        "is_incipient": is_incipient,
        "smart_alert": smart_alert,
    }
