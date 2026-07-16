from sqlalchemy import Column, Integer, String, DateTime, JSON
from datetime import datetime
from app.database.base import Base

class Settings(Base):
    __tablename__ = "settings"

    id = Column(Integer, primary_key=True, index=True)
    category = Column(String, unique=True, index=True, nullable=False) # e.g. "api_keys", "emulator_profile", "notifications"
    config_data = Column(JSON, nullable=False) # dictionary of specific key-values
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
