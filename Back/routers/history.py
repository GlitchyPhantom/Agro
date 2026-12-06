"""
History Router - Scan history and statistics.
"""

from fastapi import APIRouter, HTTPException, Header, Query
from pydantic import BaseModel
from typing import List, Optional
from services.supabase_service import get_user_scans, get_scan_by_id, delete_scan, delete_batch_scans, get_disease_stats

router = APIRouter(prefix="/api", tags=["history"])


class BatchDeleteRequest(BaseModel):
    scan_ids: List[str]
    image_urls: Optional[List[str]] = []


class UpdateScanStatusRequest(BaseModel):
    status: str
    cured_at: Optional[str] = None
    treatment_applied: Optional[str] = None


@router.get("/history")
async def get_history(
    x_user_id: str = Header(..., alias="X-User-Id"),
    limit: int = 50,
):
    """Get scan history for the authenticated user."""
    try:
        scans = await get_user_scans(x_user_id, limit)
        return {"scans": scans, "count": len(scans)}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/history/{scan_id}")
async def get_scan(
    scan_id: str,
    x_user_id: str = Header(..., alias="X-User-Id"),
):
    """Get a specific scan by ID."""
    try:
        scan = await get_scan_by_id(scan_id, x_user_id)
        if not scan:
            raise HTTPException(status_code=404, detail="Scan not found")
        return scan
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/history/{scan_id}")
async def remove_scan(
    scan_id: str,
    image_url: str = Query(None),
    x_user_id: str = Header(None, alias="X-User-Id"),
    authorization: str = Header(None, alias="Authorization"),
):
    """Delete a scan record and its file from Supabase storage."""
    try:
        token = None
        if authorization and authorization.startswith("Bearer "):
            token = authorization.split("Bearer ")[1].strip()
        deleted = await delete_scan(scan_id, x_user_id, token, image_url)
        return {"message": "Scan deleted successfully", "deleted": deleted}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/history/batch-delete")
async def batch_delete_history(
    req: BatchDeleteRequest,
    x_user_id: str = Header(None, alias="X-User-Id"),
    authorization: str = Header(None, alias="Authorization"),
):
    """Delete multiple scan records and their files from Supabase storage."""
    try:
        token = None
        if authorization and authorization.startswith("Bearer "):
            token = authorization.split("Bearer ")[1].strip()
        result = await delete_batch_scans(req.scan_ids, req.image_urls, x_user_id, token)
        return {"message": "Batch delete completed", **result}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.patch("/history/{scan_id}/status")
async def patch_scan_status(
    scan_id: str,
    req: UpdateScanStatusRequest,
    x_user_id: str = Header(..., alias="X-User-Id"),
):
    """Update status of a scan (e.g. mark as cured or in_observation)."""
    try:
        from services.supabase_service import update_scan_status
        result = await update_scan_status(scan_id, x_user_id, req.status, req.cured_at, req.treatment_applied)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/stats")
async def get_stats(
    x_user_id: str = Header(None, alias="X-User-Id"),
):
    """Get disease statistics for the dashboard."""
    try:
        if not x_user_id:
            return {"total_scans": 0, "healthy_scans": 0, "diseases_detected": 0, "top_disease": None}
        stats = await get_disease_stats(x_user_id)
        return stats
    except Exception as e:
        print(f"[Stats Error] {e}")
        return {"total_scans": 0, "healthy_scans": 0, "diseases_detected": 0, "top_disease": None}
