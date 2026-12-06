"""
Predict Router - Disease detection via image upload.
"""

from urllib.parse import unquote
from fastapi import APIRouter, UploadFile, File, Header, Form, HTTPException
from services.model_service import predict_disease
from services.groq_service import get_disease_advisory
from services.supabase_service import upload_image, save_scan, get_user_plots, get_plot_by_id, get_user_inventory

router = APIRouter(prefix="/api", tags=["prediction"])


@router.post("/predict")
async def predict(
    file: UploadFile = File(...),
    plot_id: str = Form(None),
    plot_name: str = Form(None),
    plot_crop: str = Form(None),
    scan_mode: str = Form(None),
    x_user_id: str = Header(None, alias="X-User-Id"),
    x_location: str = Header(None, alias="X-Location"),
    x_plot_id: str = Header(None, alias="X-Plot-Id"),
    x_plot_name: str = Header(None, alias="X-Plot-Name"),
    x_plot_crop: str = Header(None, alias="X-Plot-Crop"),
    x_scan_mode: str = Header(None, alias="X-Scan-Mode"),
):
    """
    Upload a plant leaf image and get disease prediction with advisory.
    Returns top-3 predictions, severity level, and treatment recommendations
    tailored to the farmer's plot area and available inventory.
    """
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image")

    image_bytes = await file.read()

    if len(image_bytes) == 0:
        raise HTTPException(status_code=400, detail="Empty file uploaded")

    # Run CNN prediction
    result = predict_disease(image_bytes)

    # Determine scan mode: 'plot' vs 'other' (quick leaf scan without affecting plot records)
    effective_scan_mode = (scan_mode or x_scan_mode or "plot").lower()
    is_other_scan = (effective_scan_mode == "other" or not (plot_id or x_plot_id))

    active_plot_id = None if is_other_scan else (plot_id or x_plot_id)
    if active_plot_id in ("none", "null", "", "undefined"):
        active_plot_id = None
        is_other_scan = True

    active_plot_name = "Other" if is_other_scan else (plot_name or (unquote(x_plot_name) if x_plot_name else None))
    active_plot_crop = None if is_other_scan else (plot_crop or (unquote(x_plot_crop) if x_plot_crop else None))

    plot_info = None
    user_inventory = []

    if x_user_id and not is_other_scan:
        try:
            if active_plot_id:
                plot_info = await get_plot_by_id(active_plot_id, x_user_id)
            user_inventory = await get_user_inventory(x_user_id)
        except Exception as err:
            print(f"[Resource Fetch Warning]: {err}")
    elif x_user_id:
        try:
            user_inventory = await get_user_inventory(x_user_id)
        except Exception:
            pass

    if not plot_info and active_plot_id and not is_other_scan:
        plot_info = {
            "id": active_plot_id,
            "plot_name": active_plot_name or "Plot",
            "crop": active_plot_crop or "",
        }

    # Crop Mismatch Guard: If a plot was selected, verify the scanned leaf matches that plot's crop
    crop_mismatch = False
    mismatch_message = None
    original_target_plot_name = None

    if plot_info:
        original_target_plot_name = plot_info.get("plot_name") or active_plot_name
        disease_str = (result.get("primary_disease") or "").lower().strip()
        clean_disease = disease_str.replace("_", " ")
        detected_crop = clean_disease.split()[0] if clean_disease else ""
        plot_crop = (plot_info.get("crop") or active_plot_crop or "").lower().strip()

        crop_synonyms = [
            {"rice", "paddy", "dhan"},
            {"pepper", "chili", "chilli", "mirch", "capsicum"},
            {"corn", "maize", "makka"},
            {"potato", "aloo"},
            {"tomato", "tamatar"},
            {"cotton", "kapas"},
            {"wheat", "gehu"},
            {"sugarcane", "ganna"},
            {"soybean", "soya"},
            {"grape", "grapes", "angur"},
            {"apple", "seb"},
            {"banana", "kela"},
        ]

        def check_crop_match(d_crop, p_crop):
            if not p_crop or not d_crop:
                return True
            if d_crop in p_crop or p_crop in d_crop:
                return True
            for syn in crop_synonyms:
                if any(s in d_crop for s in syn) and any(s in p_crop for s in syn):
                    return True
            return False

        is_match = check_crop_match(detected_crop, plot_crop)

        if not is_match:
            crop_mismatch = True
            mismatch_message = (
                f"Crop Mismatch Guard: Detected {detected_crop.capitalize()}, but '{plot_info.get('plot_name')}' "
                f"is registered for {plot_info.get('crop')}. To protect your field records, this diagnosis was saved under General Scans instead."
            )
            # Unlink plot so timeline stays clean
            plot_info = None

    result["crop_mismatch"] = crop_mismatch
    result["mismatch_message"] = mismatch_message
    if crop_mismatch:
        result["mismatched_target_plot"] = original_target_plot_name

    # Get advisory from Groq LLM (only if disease detected and is a valid leaf)
    advisory = None
    if result.get("is_non_plant"):
        alert_msg = result.get("smart_alert", {}).get("message") if result.get("smart_alert") else "No leaf clearly detected. Please remove fingers/shadows and frame only the leaf."
        advisory = f"❌ {alert_msg}"
    elif not result["is_healthy"]:
        try:
            advisory = await get_disease_advisory(
                disease=result["primary_disease"],
                severity=result["severity"],
                confidence=result["primary_confidence"],
                plot_info=plot_info,
                inventory=user_inventory,
            )
        except Exception as e:
            import traceback
            print(f"[Groq Advisory Error Exception]: {e}")
            traceback.print_exc()
            advisory = f"⚠️ Groq Advisory Error: {e}"

    result["advisory"] = advisory
    result["plot_info"] = plot_info

    # Always upload image to Supabase storage bucket (works for guest & authenticated users)
    upload_user_id = x_user_id or "guest"
    try:
        image_url = await upload_image(image_bytes, file.filename, upload_user_id)
        result["image_url"] = image_url

        if x_user_id:
            resolved_plot_id = None if is_other_scan else ((plot_info.get("id") if plot_info else None) or (None if crop_mismatch else active_plot_id))
            resolved_plot_name = "Other" if is_other_scan else ((plot_info.get("plot_name") if plot_info else None) or (None if crop_mismatch else active_plot_name))
            scan_record = await save_scan(
                user_id=x_user_id,
                image_url=image_url,
                disease=result["primary_disease"],
                confidence=result["primary_confidence"],
                severity=result["severity"],
                is_healthy=result["is_healthy"],
                advisory=advisory or "",
                predictions=result["predictions"],
                location=x_location,
                plot_id=resolved_plot_id,
                plot_name=resolved_plot_name,
            )
            result["scan_id"] = scan_record.get("id")
            result["plot_id"] = resolved_plot_id
            result["is_other"] = is_other_scan
    except Exception as e:
        print(f"[Storage Warning] {e}")
        result["storage_error"] = str(e)

    return result
