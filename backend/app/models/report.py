from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, JSON
from datetime import datetime
from app.database.base import Base

class Report(Base):
    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, index=True)
    test_run_id = Column(Integer, ForeignKey("test_runs.id"), nullable=False)
    summary = Column(String, nullable=True)
    bugs_found = Column(Integer, default=0)
    performance_score = Column(Integer, default=100) # 0 to 100
    metrics_summary = Column(JSON, nullable=True) # CPU peak, memory average, FPS chart endpoints, etc.
    failures_json = Column(JSON, nullable=True) # list of crash details, screenshot URIs
    created_at = Column(DateTime, default=datetime.utcnow)
