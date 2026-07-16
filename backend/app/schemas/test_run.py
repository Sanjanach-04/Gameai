from pydantic import BaseModel
from datetime import datetime
from typing import Optional, List, Any

class TestRunBase(BaseModel):
    game_id: int
    device_model: Optional[str] = None

class TestRunCreate(TestRunBase):
    pass

class TestRunResponse(TestRunBase):
    id: int
    status: str
    duration_seconds: int
    steps_executed: int
    logs_json: Optional[Any] = None
    created_at: datetime
    completed_at: Optional[datetime] = None

    # Automated Game Session Tracking Detections
    level: int
    start_time: datetime
    end_time: Optional[datetime] = None
    time_taken: int
    hint_usage: int
    add_row_usage: int
    moves: int
    retries: int
    coins_earned: int
    coins_spent: int
    daily_reward: Optional[str] = None
    daily_challenge: Optional[str] = None
    milestone_reward: Optional[str] = None

    class Config:
        from_attributes = True
