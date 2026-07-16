from fastapi import APIRouter
from typing import Dict, Any

router = APIRouter(prefix="/analytics", tags=["analytics"])

@router.get("/metrics/{test_run_id}")
def get_metrics(test_run_id: int):
    # Returns mock analytics series data for graphing
    return {
        "test_run_id": test_run_id,
        "timeline_seconds": [0, 5, 10, 15, 20, 25, 30],
        "cpu_usage": [12, 25, 35, 45, 98, 0, 0], # Drop to 0 after crash at 23s
        "memory_usage_mb": [180, 240, 310, 420, 890, 0, 0],
        "fps": [60, 59, 58, 45, 24, 0, 0],
        "network_sent_kb": [15, 40, 22, 100, 350, 0, 0]
    }
