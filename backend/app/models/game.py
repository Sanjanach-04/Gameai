from sqlalchemy import Column, Integer, String, DateTime, JSON
from datetime import datetime
from app.database.base import Base

class Game(Base):
    __tablename__ = "games"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, index=True, nullable=False)
    package_name = Column(String, unique=True, index=True, nullable=True) # For APKs/Play Store
    game_type = Column(String, nullable=False) # "apk", "play_store", "web"
    file_path = Column(String, nullable=True) # local path if APK
    play_store_url = Column(String, nullable=True)
    web_url = Column(String, nullable=True)
    version = Column(String, nullable=True)
    size_bytes = Column(Integer, nullable=True)
    status = Column(String, default="completed") # "downloading", "processing", "completed", "failed"
    error_message = Column(String, nullable=True)
    metadata_json = Column(JSON, nullable=True) # permissions, SDK levels, etc.
    created_at = Column(DateTime, default=datetime.utcnow)
