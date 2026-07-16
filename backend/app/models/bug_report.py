from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, JSON
from datetime import datetime
from app.database.base import Base

class BugReport(Base):
    __tablename__ = "bug_reports"

    id = Column(Integer, primary_key=True, index=True)
    test_run_id = Column(Integer, ForeignKey("test_runs.id"), nullable=True)
    device_id = Column(String, nullable=False, index=True)

    # Bug classification
    bug_type = Column(String, nullable=False)  # "Crash", "Freeze", "Missing Popup", etc.
    severity = Column(String, default="medium")  # "critical", "high", "medium", "low"
    description = Column(String, nullable=True)

    # Screenshot evidence
    screenshot_path = Column(String, nullable=True)  # absolute path on disk
    screenshot_url = Column(String, nullable=True)   # relative API URL for serving

    # Extra contextual info (logcat line, board JSON, OCR diff, etc.)
    metadata_json = Column(JSON, nullable=True)

    detected_at = Column(DateTime, default=datetime.utcnow)
