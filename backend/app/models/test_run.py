from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, JSON
from datetime import datetime
from app.database.base import Base

class TestRun(Base):
    __tablename__ = "test_runs"

    id = Column(Integer, primary_key=True, index=True)
    game_id = Column(Integer, ForeignKey("games.id"), nullable=False)
    status = Column(String, default="queued") # "queued", "running", "completed", "failed"
    device_model = Column(String, nullable=True) # e.g. "Pixel 6 - Android 12"
    duration_seconds = Column(Integer, default=0)
    steps_executed = Column(Integer, default=0)
    logs_json = Column(JSON, nullable=True) # list of execution details or exceptions
    created_at = Column(DateTime, default=datetime.utcnow)
    completed_at = Column(DateTime, nullable=True)

    # Automated Game Session Tracking Detections
    level = Column(Integer, default=1)
    start_time = Column(DateTime, default=datetime.utcnow)
    end_time = Column(DateTime, nullable=True)
    time_taken = Column(Integer, default=0) # duration in seconds
    hint_usage = Column(Integer, default=0)
    add_row_usage = Column(Integer, default=0)
    moves = Column(Integer, default=0) # solved matches
    retries = Column(Integer, default=0) # level restart count
    coins_earned = Column(Integer, default=0)
    coins_spent = Column(Integer, default=0)
    daily_reward = Column(String, nullable=True)
    daily_challenge = Column(String, nullable=True)
    milestone_reward = Column(String, nullable=True)
