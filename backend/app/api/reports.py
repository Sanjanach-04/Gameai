from fastapi import APIRouter
from typing import List
from app.schemas.report import ReportResponse

router = APIRouter(prefix="/reports", tags=["reports"])

@router.get("/", response_model=List[ReportResponse])
def get_reports():
    return [
        {
            "id": 1,
            "test_run_id": 101,
            "summary": "Completed standard exploratory test. No system crashes detected. Minor layout overlap in store screen.",
            "bugs_found": 1,
            "performance_score": 92,
            "metrics_summary": {
                "peak_cpu": "45%",
                "avg_ram": "412MB",
                "avg_fps": 58
            },
            "failures_json": [
                {"type": "layout_warning", "description": "Overlapping text in buy-button", "severity": "low"}
            ],
            "created_at": "2026-07-15T12:00:00Z"
        },
        {
            "id": 2,
            "test_run_id": 102,
            "summary": "Test run aborted. Application crash occurred 23 seconds after launch on level transition.",
            "bugs_found": 3,
            "performance_score": 35,
            "metrics_summary": {
                "peak_cpu": "98%",
                "avg_ram": "890MB",
                "avg_fps": 24
            },
            "failures_json": [
                {"type": "fatal_crash", "description": "NullPointerException: RenderingEngine.reloadResources", "severity": "critical"}
            ],
            "created_at": "2026-07-15T13:30:00Z"
        }
    ]
