import os
import logging
from fastapi import APIRouter, Query, HTTPException
from fastapi.responses import FileResponse
from typing import List, Optional

from app.services.bug_detector import BugDetectorService, SCREENSHOT_BASE_DIR
from app.schemas.bug_report import BugReportResponse
from app.database.session import SessionLocal
from app.models.bug_report import BugReport

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/bugs", tags=["bugs"])
bug_detector = BugDetectorService()


# ──────────────────────────── Monitor Control ────────────────────────────────

@router.post("/start/{device_id}")
def start_bug_monitor(
    device_id: str,
    test_run_id: Optional[int] = Query(None),
    is_mock: bool = Query(False),
):
    """
    Start automated bug monitoring for a device.
    Spawns a background thread checking all 9 bug conditions continuously.
    """
    return bug_detector.start_monitoring(device_id, test_run_id, is_mock)


@router.post("/stop/{device_id}")
def stop_bug_monitor(device_id: str):
    """
    Send stop signal to the bug monitoring thread for a device.
    """
    return bug_detector.stop_monitoring(device_id)


@router.get("/status/{device_id}")
def get_bug_monitor_status(device_id: str):
    """
    Returns the current running status, live bug feed, and total bug count for a device.
    """
    return bug_detector.get_status(device_id)


# ──────────────────────────── DB Reports ─────────────────────────────────────

@router.get("/reports", response_model=List[BugReportResponse])
def list_bug_reports(
    device_id: Optional[str] = Query(None),
    bug_type: Optional[str] = Query(None),
    severity: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """
    List all stored bug reports from PostgreSQL, with optional filters.
    """
    db = SessionLocal()
    try:
        q = db.query(BugReport)
        if device_id:
            q = q.filter(BugReport.device_id == device_id)
        if bug_type:
            q = q.filter(BugReport.bug_type == bug_type)
        if severity:
            q = q.filter(BugReport.severity == severity)
        reports = q.order_by(BugReport.detected_at.desc()).offset(offset).limit(limit).all()
        return reports
    finally:
        db.close()


@router.get("/reports/{report_id}", response_model=BugReportResponse)
def get_bug_report(report_id: int):
    """
    Fetch a single bug report by ID.
    """
    db = SessionLocal()
    try:
        report = db.query(BugReport).filter(BugReport.id == report_id).first()
        if not report:
            raise HTTPException(status_code=404, detail="Bug report not found.")
        return report
    finally:
        db.close()


@router.get("/summary")
def get_bug_summary(device_id: Optional[str] = Query(None)):
    """
    Returns aggregate counts grouped by bug_type and severity.
    """
    db = SessionLocal()
    try:
        q = db.query(BugReport)
        if device_id:
            q = q.filter(BugReport.device_id == device_id)
        all_bugs = q.all()

        by_type: dict = {}
        by_severity = {"critical": 0, "high": 0, "medium": 0, "low": 0}

        for b in all_bugs:
            by_type[b.bug_type] = by_type.get(b.bug_type, 0) + 1
            if b.severity in by_severity:
                by_severity[b.severity] += 1

        return {
            "total": len(all_bugs),
            "by_type": by_type,
            "by_severity": by_severity,
        }
    finally:
        db.close()


# ──────────────────────────── Screenshot Serving ─────────────────────────────

@router.get("/screenshot/{device_id}/{filename}")
def serve_screenshot(device_id: str, filename: str):
    """
    Serves a bug screenshot PNG file from disk.
    """
    safe_device = device_id.replace(":", "_").replace("-", "_")
    abs_path = os.path.join(SCREENSHOT_BASE_DIR, safe_device, filename)

    if not os.path.isfile(abs_path):
        raise HTTPException(status_code=404, detail=f"Screenshot not found: {filename}")

    return FileResponse(abs_path, media_type="image/png")
