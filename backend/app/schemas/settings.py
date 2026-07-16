from pydantic import BaseModel
from datetime import datetime
from typing import Dict, Any

class SettingsBase(BaseModel):
    category: str
    config_data: Dict[str, Any]

class SettingsCreate(SettingsBase):
    pass

class SettingsResponse(SettingsBase):
    id: int
    updated_at: datetime

    class Config:
        from_attributes = True
