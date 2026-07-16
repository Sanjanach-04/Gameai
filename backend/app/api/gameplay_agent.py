from fastapi import APIRouter, HTTPException, Query
from typing import Dict, Any
from app.services.gameplay_agent import GameplayAgentService

router = APIRouter(prefix="/emulator/agent", tags=["gameplay_agent"])
agent_service = GameplayAgentService()

@router.post("/start")
def start_gameplay_agent(payload: Dict[str, Any]):
    device_id = payload.get("device_id")
    is_mock = payload.get("is_mock", False)
    
    if not device_id:
        raise HTTPException(status_code=400, detail="device_id parameter is required")
        
    res = agent_service.start_agent(device_id, is_mock)
    if res["status"] == "failed":
        raise HTTPException(status_code=500, detail=res["error"])
    return res

@router.post("/stop")
def stop_gameplay_agent(payload: Dict[str, Any]):
    device_id = payload.get("device_id")
    
    if not device_id:
        raise HTTPException(status_code=400, detail="device_id parameter is required")
        
    res = agent_service.stop_agent(device_id)
    if res["status"] == "failed":
        raise HTTPException(status_code=500, detail=res["error"])
    return res

@router.get("/status/{device_id}")
def get_gameplay_agent_status(device_id: str):
    if not device_id:
        raise HTTPException(status_code=400, detail="device_id parameter is required")
        
    return agent_service.get_agent_status(device_id)
