from pydantic import BaseModel
from datetime import datetime
from typing import Optional, Dict, Any

class ReportBase(BaseModel):
    test_run_id: int
    summary: Optional[str] = None
    bugs_found: int = 0
    performance_score: int = 100

class ReportCreate(ReportBase):
    metrics_summary: Optional[Dict[str, Any]] = None
    failures_json: Optional[Any] = None

class ReportResponse(ReportBase):
    id: int
    metrics_summary: Optional[Dict[str, Any]] = None
    failures_json: Optional[Any] = None
    created_at: datetime

    class Config:
        from_attributes = True
