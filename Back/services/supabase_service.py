"""
Supabase Service - Database and storage operations.
"""

from supabase import create_client, Client
from config import SUPABASE_URL, SUPABASE_KEY, SUPABASE_SERVICE_ROLE_KEY
import uuid
from datetime import datetime, timedelta
from typing import Optional, List, Dict, Any, Union

_client: Client = None


def _get_client() -> Client:
    global _client
    if _client is None:
        active_key = SUPABASE_SERVICE_ROLE_KEY if SUPABASE_SERVICE_ROLE_KEY else SUPABASE_KEY
        _client = create_client(SUPABASE_URL, active_key)
    return _client



# ── Image Storage ────────────────────────────────────────────────────────────

def _optimize_image_for_storage(image_bytes: bytes) -> tuple[bytes, str]:
    """Compress high-resolution camera photos to fast-loading web quality (<300KB) to prevent storage upload timeouts."""
    try:
        from io import BytesIO
        from PIL import Image
        img = Image.open(BytesIO(image_bytes))
        if img.mode in ("RGBA", "P"):
            img = img.convert("RGB")
        # Resize if larger than 1280px while maintaining aspect ratio
        img.thumbnail((1280, 1280), Image.Resampling.LANCZOS)
        buf = BytesIO()
        img.save(buf, format="JPEG", quality=82, optimize=True)
        return buf.getvalue(), "jpg"
    except Exception:
        return image_bytes, "jpg"


async def upload_image(image_bytes: bytes, filename: str, user_id: str) -> str:
    """Upload image to Supabase storage bucket. Returns public URL."""
    try:
        client = _get_client()
        # Compress and standardize image to prevent network timeouts on slow connections
        upload_bytes, ext = _optimize_image_for_storage(image_bytes)
        storage_path = f"{user_id}/{uuid.uuid4().hex}.{ext}"

        client.storage.from_("plant-images").upload(
            storage_path,
            upload_bytes,
            file_options={"content-type": f"image/{ext}", "upsert": "true"},
        )

        return client.storage.from_("plant-images").get_public_url(storage_path)
    except Exception as e:
        print(f"[Storage Warning] Could not upload image to Supabase bucket: {e}")
        return ""


def extract_storage_info(image_url: str):
    """Extracts (bucket_name, relative_path) from a Supabase image URL."""
    if not image_url:
        return None, None
    for bucket in ["plant-images", "plant-image"]:
        marker = f"/{bucket}/"
        if marker in image_url:
            path = image_url.split(marker, 1)[1].split("?")[0].strip()
            return bucket, path
    return None, None


async def delete_storage_image(image_url: str) -> bool:
    """Deletes an image file from Supabase storage bucket given its public URL."""
    bucket, storage_path = extract_storage_info(image_url)
    if not bucket or not storage_path:
        return False
    try:
        client = _get_client()
        res = client.storage.from_(bucket).remove([storage_path])
        print(f"[Supabase Storage] Successfully deleted '{storage_path}' from bucket '{bucket}': {res}")
        return True
    except Exception as e:
        print(f"[Storage Warning] Could not delete image from Supabase bucket: {e}")
        return False


# ── Scan History ─────────────────────────────────────────────────────────────

async def save_scan(
    user_id: str,
    image_url: str,
    disease: str,
    confidence: float,
    severity: str,
    is_healthy: bool,
    advisory: str,
    predictions: list,
    location: str = None,
    plot_id: str = None,
    plot_name: str = None,
) -> dict:
    """Save a scan record to the database with optional farm plot linkage."""
    try:
        client = _get_client()

        advisory_payload = {
            "text": advisory,
            "severity": severity,
            "plot_id": plot_id,
            "plot_name": plot_name,
            "scan_mode": "other" if (not plot_id or plot_name == "Other") else "plot",
        }

        # Try inserting into 'detections' table
        try:
            record = {
                "user_id": user_id,
                "crop_name": disease.split("_")[0] if "_" in disease else "Crop",
                "disease_name": disease,
                "confidence": confidence,
                "image_url": image_url,
                "top_predictions": predictions,
                "advisory": advisory_payload,
                "location": location,
            }
            if plot_id:
                # Also attempt column if schema has plot_id
                try:
                    record["plot_id"] = plot_id
                    result = client.table("detections").insert(record).execute()
                    return result.data[0] if result.data else record
                except Exception:
                    record.pop("plot_id", None)
            result = client.table("detections").insert(record).execute()
            return result.data[0] if result.data else record
        except Exception:
            # Fallback to 'scans' table
            record = {
                "user_id": user_id,
                "image_url": image_url,
                "disease": disease,
                "confidence": confidence,
                "severity": severity,
                "is_healthy": is_healthy,
                "advisory": advisory,
                "predictions": predictions,
                "location": location,
                "scanned_at": datetime.utcnow().isoformat(),
            }
            if plot_id:
                record["plot_id"] = plot_id
            result = client.table("scans").insert(record).execute()
            return result.data[0] if result.data else record
    except Exception as e:
        print(f"[Database Warning] Save scan failed: {e}")
        return {}


async def get_user_scans(user_id: str, limit: int = 50) -> list:
    """Get scan history for a user from detections table, strictly isolated to user_id."""
    if not user_id:
        return []
    client = _get_client()
    try:
        query = client.table("detections").select("*").eq("user_id", user_id)
        result = query.order("created_at", desc=True).limit(limit).execute()
        raw_scans = result.data or []

        formatted = []
        for s in raw_scans:
            advisory_obj = s.get("advisory")
            advisory_text = ""
            severity = "moderate"
            plot_id_val = s.get("plot_id")
            plot_name_val = None
            treatment_val = s.get("treatment_applied")
            deducted_at_val = s.get("deducted_at")
            deducted_item_val = None
            deducted_amount_val = None
            status_val = s.get("status")
            cured_at_val = s.get("cured_at")

            scan_mode_val = s.get("scan_mode")

            if isinstance(advisory_obj, dict):
                advisory_text = advisory_obj.get("text") or ""
                severity = advisory_obj.get("severity") or "moderate"
                if not scan_mode_val:
                    scan_mode_val = advisory_obj.get("scan_mode")
                if not status_val:
                    status_val = advisory_obj.get("status")
                if not cured_at_val:
                    cured_at_val = advisory_obj.get("cured_at")
                if not plot_id_val:
                    plot_id_val = advisory_obj.get("plot_id")
                plot_name_val = advisory_obj.get("plot_name")
                if not treatment_val:
                    treatment_val = advisory_obj.get("treatment_applied")
                if not deducted_at_val:
                    deducted_at_val = advisory_obj.get("deducted_at")
                deducted_item_val = advisory_obj.get("deducted_item")
                deducted_amount_val = advisory_obj.get("deducted_amount")
            elif isinstance(advisory_obj, str):
                advisory_text = advisory_obj
                try:
                    import json
                    parsed_adv = json.loads(advisory_obj)
                    if isinstance(parsed_adv, dict):
                        if not scan_mode_val:
                            scan_mode_val = parsed_adv.get("scan_mode")
                        if not status_val:
                            status_val = parsed_adv.get("status")
                        if not cured_at_val:
                            cured_at_val = parsed_adv.get("cured_at")
                        if not treatment_val:
                            treatment_val = parsed_adv.get("treatment_applied")
                        if not plot_id_val:
                            plot_id_val = parsed_adv.get("plot_id")
                        if not plot_name_val:
                            plot_name_val = parsed_adv.get("plot_name")
                        if not deducted_at_val:
                            deducted_at_val = parsed_adv.get("deducted_at")
                        if not deducted_item_val:
                            deducted_item_val = parsed_adv.get("deducted_item")
                        if not deducted_amount_val:
                            deducted_amount_val = parsed_adv.get("deducted_amount")
                except Exception:
                    pass

            if scan_mode_val == "other" or plot_name_val in ("Other", "General") or (not plot_id_val and not plot_name_val):
                plot_id_val = None
                plot_name_val = "Other"
                scan_mode_val = "other"

            formatted.append({
                "id": s.get("id"),
                "user_id": s.get("user_id"),
                "crop_name": s.get("crop_name"),
                "disease": s.get("disease_name"),
                "disease_name": s.get("disease_name"),
                "confidence": s.get("confidence"),
                "image_url": s.get("image_url"),
                "severity": severity,
                "status": status_val,
                "cured_at": cured_at_val,
                "is_healthy": "healthy" in (s.get("disease_name") or "").lower(),
                "advisory": advisory_text,
                "advisory_data": advisory_obj if isinstance(advisory_obj, dict) else {},
                "predictions": s.get("top_predictions") or [],
                "location": s.get("location"),
                "plot_id": plot_id_val,
                "plot_name": plot_name_val,
                "scan_mode": scan_mode_val,
                "treatment_applied": treatment_val,
                "deducted_at": deducted_at_val,
                "deducted_item": deducted_item_val,
                "deducted_amount": deducted_amount_val,
                "scanned_at": s.get("created_at"),
                "created_at": s.get("created_at"),
            })
        return formatted
    except Exception as e:
        print(f"[Database Warning] get_user_scans on detections failed: {e}")
        try:
            res2 = client.table("scans").select("*").eq("user_id", user_id).order("scanned_at", desc=True).limit(limit).execute()
            return res2.data or []
        except Exception:
            return []
    except Exception as e:
        print(f"[Database Warning] get_user_scans on detections failed: {e}")
        try:
            res2 = client.table("scans").select("*").eq("user_id", user_id).order("scanned_at", desc=True).limit(limit).execute()
            return res2.data or []
        except Exception:
            return []


async def get_scan_by_id(scan_id: str, user_id: str) -> dict:
    """Get a specific scan by ID from detections."""
    client = _get_client()
    try:
        res = client.table("detections").select("*").eq("id", scan_id).execute()
        if res.data and len(res.data) > 0:
            s = res.data[0]
            advisory_obj = s.get("advisory")
            if isinstance(advisory_obj, str):
                try:
                    import json
                    parsed_adv = json.loads(advisory_obj)
                    if isinstance(parsed_adv, dict):
                        advisory_obj = parsed_adv
                except Exception:
                    pass
            advisory_text = advisory_obj.get("text") if isinstance(advisory_obj, dict) else (advisory_obj or "")
            severity = advisory_obj.get("severity") if isinstance(advisory_obj, dict) else "moderate"
            plot_id_val = s.get("plot_id") or (advisory_obj.get("plot_id") if isinstance(advisory_obj, dict) else None)
            plot_name_val = s.get("plot_name") or (advisory_obj.get("plot_name") if isinstance(advisory_obj, dict) else None)
            treatment_val = s.get("treatment_applied") or (advisory_obj.get("treatment_applied") if isinstance(advisory_obj, dict) else None)
            deducted_at_val = s.get("deducted_at") or (advisory_obj.get("deducted_at") if isinstance(advisory_obj, dict) else None)

            scan_mode_val = s.get("scan_mode") or (advisory_obj.get("scan_mode") if isinstance(advisory_obj, dict) else None)
            if scan_mode_val == "other" or plot_name_val in ("Other", "General") or (not plot_id_val and not plot_name_val):
                plot_id_val = None
                plot_name_val = "Other"
                scan_mode_val = "other"

            return {
                "id": s.get("id"),
                "user_id": s.get("user_id"),
                "crop_name": s.get("crop_name"),
                "disease": s.get("disease_name"),
                "disease_name": s.get("disease_name"),
                "confidence": s.get("confidence"),
                "image_url": s.get("image_url"),
                "severity": severity,
                "is_healthy": "healthy" in (s.get("disease_name") or "").lower(),
                "advisory": advisory_text,
                "predictions": s.get("top_predictions") or [],
                "location": s.get("location"),
                "plot_id": plot_id_val,
                "plot_name": plot_name_val,
                "scan_mode": scan_mode_val,
                "treatment_applied": treatment_val,
                "deducted_at": deducted_at_val,
                "scanned_at": s.get("created_at"),
                "created_at": s.get("created_at"),
            }
    except Exception as e:
        print(f"[Database Warning] get_scan_by_id on detections failed: {e}")

    try:
        result = client.table("scans").select("*").eq("id", scan_id).eq("user_id", user_id).single().execute()
        return result.data
    except Exception:
        return None


async def delete_scan(scan_id: str, user_id: str = None, token: str = None, image_url: str = None) -> bool:
    """Delete a scan record from detections (and scans table fallback) and its storage image."""
    client = _get_client()
    target_image_url = image_url

    # 1. Look up image_url before deleting row if not provided
    if not target_image_url:
        try:
            row = client.table("detections").select("image_url").eq("id", scan_id).execute()
            if row.data and len(row.data) > 0 and row.data[0].get("image_url"):
                target_image_url = row.data[0]["image_url"]
            else:
                row_scans = client.table("scans").select("image_url").eq("id", scan_id).execute()
                if row_scans.data and len(row_scans.data) > 0 and row_scans.data[0].get("image_url"):
                    target_image_url = row_scans.data[0]["image_url"]
        except Exception as ex:
            print(f"[Database Warning] Could not fetch image_url before deletion: {ex}")

    # 2. Delete database row from detections / scans
    deleted = False
    try:
        if token:
            client.postgrest.auth(token)
        res = client.table("detections").delete().eq("id", scan_id).execute()
        if token:
            active_key = SUPABASE_SERVICE_ROLE_KEY if SUPABASE_SERVICE_ROLE_KEY else SUPABASE_KEY
            client.postgrest.auth(active_key)

        if res.data and len(res.data) > 0:
            deleted = True
        else:
            try:
                res_scans = client.table("scans").delete().eq("id", scan_id).execute()
                if res_scans.data and len(res_scans.data) > 0:
                    deleted = True
            except Exception:
                pass
            if not deleted:
                deleted = len(res.data or []) > 0
    except Exception as e:
        print(f"[Database Warning] delete on detections failed: {e}")
        try:
            res = client.table("scans").delete().eq("id", scan_id).execute()
            deleted = len(res.data or []) > 0
        except Exception:
            deleted = False

    # 3. Clean up image file from Supabase storage bucket
    if target_image_url:
        await delete_storage_image(target_image_url)

    return deleted


async def delete_batch_scans(scan_ids: list[str], image_urls: list[str] = None, user_id: str = None, token: str = None) -> dict:
    """Delete multiple scan records from detections/scans and their files from storage."""
    if not scan_ids:
        return {"deleted_count": 0, "storage_deleted": 0}

    client = _get_client()
    urls_to_delete = list(image_urls or [])

    # If image_urls not provided, fetch them from DB first
    if not urls_to_delete:
        try:
            res = client.table("detections").select("image_url").in_("id", scan_ids).execute()
            if res.data:
                urls_to_delete.extend([r["image_url"] for r in res.data if r.get("image_url")])
            res_scans = client.table("scans").select("image_url").in_("id", scan_ids).execute()
            if res_scans.data:
                urls_to_delete.extend([r["image_url"] for r in res_scans.data if r.get("image_url") and r["image_url"] not in urls_to_delete])
        except Exception as e:
            print(f"[Database Warning] Error fetching image_urls for batch delete: {e}")

    # Delete records from detections
    deleted_count = 0
    try:
        if token:
            client.postgrest.auth(token)
        res_del = client.table("detections").delete().in_("id", scan_ids).execute()
        if token:
            active_key = SUPABASE_SERVICE_ROLE_KEY if SUPABASE_SERVICE_ROLE_KEY else SUPABASE_KEY
            client.postgrest.auth(active_key)
        deleted_count = len(res_del.data or [])
    except Exception as e:
        print(f"[Database Warning] Batch delete on detections failed: {e}")

    # Also clean up scans fallback
    try:
        res_s = client.table("scans").delete().in_("id", scan_ids).execute()
        if res_s.data:
            deleted_count = max(deleted_count, len(res_s.data))
    except Exception:
        pass

    # Clean up storage files
    storage_deleted = 0
    for u in urls_to_delete:
        try:
            if await delete_storage_image(u):
                storage_deleted += 1
        except Exception:
            pass

    return {"deleted_count": deleted_count, "storage_deleted": storage_deleted}



async def get_disease_stats(user_id: str) -> dict:
    """Get disease statistics for a user's dashboard."""
    if not user_id:
        return {"total_scans": 0, "healthy_scans": 0, "diseases_detected": 0, "top_disease": None}
    client = _get_client()
    try:
        query = client.table("detections").select("disease_name, confidence, advisory, created_at").eq("user_id", user_id)
        result = query.execute()
        scans = result.data or []

        total = len(scans)
        healthy = sum(1 for s in scans if "healthy" in (s.get("disease_name") or "").lower())
        diseased = total - healthy

        disease_counts = {}
        for s in scans:
            d = s.get("disease_name", "Unknown")
            disease_counts[d] = disease_counts.get(d, 0) + 1

        return {
            "total_scans": total,
            "healthy_count": healthy,
            "diseased_count": diseased,
            "disease_frequency": disease_counts,
        }
    except Exception as e:
        print(f"[Stats Error] {e}")
        return {
            "total_scans": 0,
            "healthy_count": 0,
            "diseased_count": 0,
            "disease_frequency": {},
        }


# ── Chat History Storage ───────────────────────────────────────────────────

async def save_chat_message(
    user_id: str,
    user_query: str,
    bot_response: str,
    session_id: str = None,
    language: str = "en"
) -> list:
    """Save user query and AI bot response rows into chat_messages table matching database schema."""
    try:
        client = _get_client()

        if not user_id or not (isinstance(user_id, str) and len(user_id) == 36 and "-" in user_id):
            return []
        valid_uuid = user_id

        now = datetime.utcnow()
        user_time = now.isoformat()
        assistant_time = (now + timedelta(milliseconds=100)).isoformat()

        rows = [
            {
                "user_id": valid_uuid,
                "sender": "user",
                "message": user_query,
                "language": language,
                "created_at": user_time,
            },
            {
                "user_id": valid_uuid,
                "sender": "assistant",
                "message": bot_response,
                "language": language,
                "created_at": assistant_time,
            },
        ]

        if session_id:
            rows[0]["session_id"] = session_id
            rows[1]["session_id"] = session_id

        try:
            result = client.table("chat_messages").insert(rows).execute()
            print(f"[Supabase DB Success] Saved {len(result.data or [])} messages to chat_messages table!")
            return result.data or []
        except Exception as e1:
            # Fallback without session_id/created_at if table columns differ
            for r in rows:
                r.pop("session_id", None)
            try:
                result = client.table("chat_messages").insert(rows).execute()
                return result.data or []
            except Exception:
                for r in rows:
                    r.pop("created_at", None)
                result = client.table("chat_messages").insert(rows).execute()
                return result.data or []
    except Exception as e:
        print(f"[Database Warning] save_chat_message failed: {e}")
        return []


async def get_user_chat_history(user_id: str, limit: int = 200) -> list:
    """Fetch stored chat messages for user from chat_messages table."""
    if not user_id or not (isinstance(user_id, str) and len(user_id) == 36 and "-" in user_id):
        return []
    try:
        client = _get_client()
        res = client.table("chat_messages").select("*").eq("user_id", user_id).order("created_at", desc=False).limit(limit).execute()
        data = res.data or []
        # Ensure user rows always strictly precede assistant responses for matching or close timestamps
        data.sort(key=lambda x: (x.get("created_at") or "", 0 if x.get("sender") == "user" else 1))
        return data
    except Exception as e:
        print(f"[Database Warning] get_user_chat_history failed: {e}")
        return []


async def delete_chat_thread_messages(user_id: str, session_id: str = None) -> bool:
    """Delete chat thread messages for a specific session_id from Supabase database."""
    try:
        client = _get_client()
        if session_id and len(str(session_id)) > 0:
            query = client.table("chat_messages").delete().eq("session_id", str(session_id))
            if user_id and len(str(user_id)) == 36:
                query = query.eq("user_id", user_id)
            query.execute()
            print(f"[Supabase DB Delete] Deleted session_id {session_id}")
            return True
        return False
    except Exception as e:
        print(f"[Database Warning] delete_chat_thread_messages failed: {e}")
        return False


# ── Farm Plots ─────────────────────────────────────────────────────────────

async def get_user_plots(user_id: str) -> list:
    """Fetch all farm plots belonging to a user."""
    try:
        client = _get_client()
        res = client.table("farm_plots").select("*").eq("user_id", user_id).order("created_at", desc=True).execute()
        return res.data or []
    except Exception as e:
        print(f"[Database Warning] get_user_plots failed: {e}")
        return []


async def get_plot_by_id(plot_id: str, user_id: str) -> dict:
    """Fetch single farm plot by ID."""
    try:
        client = _get_client()
        res = client.table("farm_plots").select("*").eq("id", plot_id).eq("user_id", user_id).single().execute()
        return res.data
    except Exception as e:
        print(f"[Database Warning] get_plot_by_id failed: {e}")
        return None


async def create_plot(user_id: str, data: dict) -> dict:
    """Create a new farm plot record."""
    client = _get_client()
    row = {
        "user_id": user_id,
        "plot_name": data.get("plot_name"),
        "area": float(data.get("area", 1.0)),
        "area_unit": data.get("area_unit", "Acres"),
        "crop": data.get("crop", "Unknown"),
        "sowing_date": data.get("sowing_date") or None,
        "soil_type": data.get("soil_type") or None,
        "notes": data.get("notes") or None,
    }
    res = client.table("farm_plots").insert(row).execute()
    return res.data[0] if res.data else row


async def update_plot(plot_id: str, user_id: str, data: dict) -> dict:
    """Update an existing farm plot record, including harvest status and lifecycle details."""
    client = _get_client()
    update_data = {
        "updated_at": datetime.utcnow().isoformat(),
    }
    allowed_fields = [
        "plot_name", "area", "area_unit", "crop", "sowing_date",
        "soil_type", "notes", "status", "harvest_date", "harvest_yield", "harvest_notes"
    ]
    for field in allowed_fields:
        if field in data:
            if field == "area":
                update_data[field] = float(data[field])
            else:
                update_data[field] = data[field] or None

    try:
        res = client.table("farm_plots").update(update_data).eq("id", plot_id).eq("user_id", user_id).execute()
        return res.data[0] if res.data else update_data
    except Exception as e:
        print(f"[Supabase Warning] Direct update_plot with all fields failed: {e}. Retrying core fields...")
        # Fallback to core fields if extra columns like status or harvest_date don't exist in table
        core_fields = ["plot_name", "area", "area_unit", "crop", "sowing_date", "soil_type", "notes"]
        core_data = {k: v for k, v in update_data.items() if k in core_fields or k == "updated_at"}
        # If harvest info was sent, append to notes so it is saved
        if data.get("harvest_date"):
            harvest_tag = f"[HARVESTED on {data.get('harvest_date')}: Yield {data.get('harvest_yield', 'N/A')} - {data.get('harvest_notes', '')}]"
            curr_notes = core_data.get("notes") or ""
            if harvest_tag not in curr_notes:
                core_data["notes"] = f"{curr_notes}\n{harvest_tag}".strip()
        try:
            res2 = client.table("farm_plots").update(core_data).eq("id", plot_id).eq("user_id", user_id).execute()
            merged = {**core_data, **data}
            return res2.data[0] if res2.data else merged
        except Exception as e2:
            print(f"[Supabase Error] Core update_plot failed: {e2}")
            return {**update_data, **data}


async def delete_plot(plot_id: str, user_id: str) -> bool:
    """Delete a farm plot."""
    client = _get_client()
    client.table("farm_plots").delete().eq("id", plot_id).eq("user_id", user_id).execute()
    return True


# ── Farm Inventory ──────────────────────────────────────────────────────────

async def get_user_inventory(user_id: str) -> list:
    """Fetch all inventory/medicine cabinet items belonging to a user."""
    try:
        client = _get_client()
        res = client.table("farm_inventory").select("*").eq("user_id", user_id).order("category").execute()
        return res.data or []
    except Exception as e:
        print(f"[Database Warning] get_user_inventory failed: {e}")
        return []


async def get_inventory_item_by_id(item_id: str, user_id: str) -> dict:
    """Fetch single inventory item by ID."""
    try:
        client = _get_client()
        res = client.table("farm_inventory").select("*").eq("id", item_id).eq("user_id", user_id).single().execute()
        return res.data
    except Exception as e:
        print(f"[Database Warning] get_inventory_item_by_id failed: {e}")
        return None


async def create_inventory_item(user_id: str, data: dict) -> dict:
    """Create a new farm inventory item."""
    client = _get_client()
    row = {
        "user_id": user_id,
        "item_name": data.get("item_name"),
        "category": data.get("category", "Other"),
        "quantity": float(data.get("quantity", 0)),
        "unit": data.get("unit", "ml"),
        "active_ingredient": data.get("active_ingredient") or None,
        "expiry_date": data.get("expiry_date") or None,
        "notes": data.get("notes") or None,
    }
    res = client.table("farm_inventory").insert(row).execute()
    return res.data[0] if res.data else row


async def update_inventory_item(item_id: str, user_id: str, data: dict) -> dict:
    """Update an existing farm inventory item."""
    client = _get_client()
    update_data = {
        "updated_at": datetime.utcnow().isoformat(),
    }
    for field in ["item_name", "category", "quantity", "unit", "active_ingredient", "expiry_date", "notes"]:
        if field in data:
            if field == "quantity":
                update_data[field] = float(data[field])
            else:
                update_data[field] = data[field] or None

    res = client.table("farm_inventory").update(update_data).eq("id", item_id).eq("user_id", user_id).execute()
    return res.data[0] if res.data else {}


async def delete_inventory_item(item_id: str, user_id: str) -> bool:
    """Delete an inventory item."""
    client = _get_client()
    client.table("farm_inventory").delete().eq("id", item_id).eq("user_id", user_id).execute()
    return True


async def deduct_inventory_item(
    user_id: str,
    item_name: str = None,
    item_id: str = None,
    amount: float = 0.0,
    unit: str = "g",
    plot_id: str = None,
    scan_id: str = None,
    disease_name: str = None,
) -> dict:
    """
    Deduct a specified dosage from the user's shed inventory and record treatment.
    Handles unit conversions (g to kg, ml to L) and updates the scan record.
    """
    client = _get_client()
    target_item = None

    if item_id:
        target_item = await get_inventory_item_by_id(item_id, user_id)

    if not target_item and item_name:
        items = await get_user_inventory(user_id)
        clean_search = item_name.strip().lower()

        # 1. Exact or substring match
        for it in items:
            it_name = (it.get("item_name") or "").lower()
            it_act = (it.get("active_ingredient") or "").lower()
            if clean_search in it_name or it_name in clean_search or clean_search in it_act or it_act in clean_search:
                target_item = it
                break

        # 2. Token match on main chemical name (e.g. "mancozeb", "chlorothalonil")
        if not target_item:
            words = [w for w in clean_search.replace("%", "").split() if len(w) > 3]
            for it in items:
                it_name = (it.get("item_name") or "").lower()
                if any(w in it_name for w in words):
                    target_item = it
                    break

    if not target_item:
        raise Exception(f"Item '{item_name or item_id}' not found in your shed inventory.")

    curr_qty = float(target_item.get("quantity") or 0.0)
    item_unit = (target_item.get("unit") or "g").strip().lower()
    deduct_unit = (unit or item_unit).strip().lower()
    deduct_amt = float(amount or 0.0)

    # Unit conversions
    if item_unit == "kg" and deduct_unit in ("g", "gm", "grams"):
        converted_deduct = deduct_amt / 1000.0
    elif item_unit in ("g", "gm", "grams") and deduct_unit == "kg":
        converted_deduct = deduct_amt * 1000.0
    elif item_unit in ("l", "liter", "liters") and deduct_unit in ("ml", "milliliters"):
        converted_deduct = deduct_amt / 1000.0
    elif item_unit in ("ml", "milliliters") and deduct_unit in ("l", "liter", "liters"):
        converted_deduct = deduct_amt * 1000.0
    else:
        converted_deduct = deduct_amt

    new_qty = max(0.0, round(curr_qty - converted_deduct, 2))

    update_payload = {
        "quantity": new_qty,
        "updated_at": datetime.utcnow().isoformat()
    }
    client.table("farm_inventory").update(update_payload).eq("id", target_item["id"]).eq("user_id", user_id).execute()
    target_item["quantity"] = new_qty

    treatment_summary = f"Applied {deduct_amt}{unit} {target_item.get('item_name')} from Shed"

    # Update scan record if scan_id provided
    if scan_id:
        try:
            res_scan = client.table("detections").select("advisory").eq("id", scan_id).execute()
            if res_scan.data:
                adv = res_scan.data[0].get("advisory")
                if isinstance(adv, dict):
                    adv["treatment_applied"] = treatment_summary
                    adv["deducted_at"] = datetime.utcnow().isoformat()
                    adv["deducted_item"] = target_item.get("item_name")
                    adv["deducted_amount"] = f"{deduct_amt}{unit}"
                    client.table("detections").update({"advisory": adv}).eq("id", scan_id).execute()
        except Exception as e:
            print(f"[Warning] Failed to update scan with treatment: {e}")

    return {
        "success": True,
        "message": f"Deducted {deduct_amt}{unit} of {target_item.get('item_name')}. Remaining in shed: {new_qty} {target_item.get('unit')}.",
        "item": target_item,
        "deducted_amount": deduct_amt,
        "unit": unit,
        "remaining_quantity": new_qty,
        "treatment_applied": treatment_summary
    }


async def get_plot_scans(plot_id: str, user_id: str, limit: int = 15) -> list:
    """Fetch disease detections and treatment logs for a specific farm plot."""
    all_scans = await get_user_scans(user_id, limit=60)
    plot_info = await get_plot_by_id(plot_id, user_id)

    matching = []
    for s in all_scans:
        # Exclude other/quick scans
        if s.get("plot_name") in ("Other", "General") or s.get("scan_mode") == "other":
            continue
        # Match strictly by explicit plot_id or matching plot_name
        if s.get("plot_id") and s.get("plot_id") == plot_id:
            matching.append(s)
        elif plot_info and s.get("plot_name") and s.get("plot_name").strip().lower() == plot_info.get("plot_name", "").strip().lower():
            matching.append(s)

    return matching[:limit]


async def update_scan_status(
    scan_id: str,
    user_id: str,
    status: str,
    cured_at: Optional[str] = None,
    treatment_applied: Optional[str] = None
) -> dict:
    """Update status (e.g. 'cured', 'in_observation', 'untreated') of a scan."""
    client = _get_client()
    try:
        res = client.table("detections").select("advisory").eq("id", scan_id).execute()
        adv = {}
        if res.data and res.data[0].get("advisory"):
            raw = res.data[0]["advisory"]
            if isinstance(raw, dict):
                adv = dict(raw)
            elif isinstance(raw, str):
                try:
                    import json
                    adv = json.loads(raw)
                except Exception:
                    adv = {"text": raw}

        adv["status"] = status
        if cured_at:
            adv["cured_at"] = cured_at
        if treatment_applied:
            adv["treatment_applied"] = treatment_applied

        # Update detections
        try:
            client.table("detections").update({
                "status": status,
                "advisory": adv
            }).eq("id", scan_id).execute()
        except Exception:
            client.table("detections").update({
                "advisory": adv
            }).eq("id", scan_id).execute()

        return {"success": True, "status": status, "cured_at": cured_at}
    except Exception as e:
        print(f"[Supabase Warning] update_scan_status failed: {e}")
        return {"success": False, "error": str(e)}








