from pydantic import BaseModel
from datetime import datetime
from typing import Optional, Any, Dict

class BugReportBase(BaseModel):
    device_id: str
    bug_type: str
    severity: str
    description: Optional[str] = None

class BugReportCreate(BugReportBase):
    test_run_id: Optional[int] = None
    screenshot_path: Optional[str] = None
    screenshot_url: Optional[str] = None
    metadata_json: Optional[Dict[str, Any]] = None

class BugReportResponse(BugReportBase):
    id: int
    test_run_id: Optional[int] = None
    screenshot_path: Optional[str] = None
    screenshot_url: Optional[str] = None
    metadata_json: Optional[Dict[str, Any]] = None
    detected_at: datetime

    class Config:
        from_attributes = True
