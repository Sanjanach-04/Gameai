from pydantic import BaseModel
from datetime import datetime
from typing import Optional, Dict, Any

class GameBase(BaseModel):
    title: str
    game_type: str # "apk", "play_store", "web"
    play_store_url: Optional[str] = None
    web_url: Optional[str] = None
    version: Optional[str] = None

class GameCreate(GameBase):
    pass

class GameResponse(GameBase):
    id: int
    package_name: Optional[str] = None
    file_path: Optional[str] = None
    size_bytes: Optional[int] = None
    status: str
    error_message: Optional[str] = None
    metadata_json: Optional[Dict[str, Any]] = None
    created_at: datetime

    class Config:
        from_attributes = True
