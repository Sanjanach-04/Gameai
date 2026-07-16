from fastapi import APIRouter, HTTPException
from typing import Dict, Any
from app.services.input_automation import InputAutomationService

router = APIRouter(prefix="/emulator/input", tags=["input_automation"])
input_service = InputAutomationService()

@router.post("/tap")
def execute_tap_input(payload: Dict[str, Any]):
    device_id = payload.get("device_id")
    x = payload.get("x")
    y = payload.get("y")
    is_mock = payload.get("is_mock", False)
    
    if not device_id or x is None or y is None:
        raise HTTPException(status_code=400, detail="device_id, x, and y parameters are required")
        
    res = input_service.tap(device_id, float(x), float(y), is_mock)
    if res["status"] == "failed":
        raise HTTPException(status_code=500, detail=res["error"])
    return res

@router.post("/double-tap")
def execute_double_tap_input(payload: Dict[str, Any]):
    device_id = payload.get("device_id")
    x = payload.get("x")
    y = payload.get("y")
    is_mock = payload.get("is_mock", False)
    
    if not device_id or x is None or y is None:
        raise HTTPException(status_code=400, detail="device_id, x, and y parameters are required")
        
    res = input_service.double_tap(device_id, float(x), float(y), is_mock)
    if res["status"] == "failed":
        raise HTTPException(status_code=500, detail=res["error"])
    return res

@router.post("/long-press")
def execute_long_press_input(payload: Dict[str, Any]):
    device_id = payload.get("device_id")
    x = payload.get("x")
    y = payload.get("y")
    duration = payload.get("duration", 1000)
    is_mock = payload.get("is_mock", False)
    
    if not device_id or x is None or y is None:
        raise HTTPException(status_code=400, detail="device_id, x, and y parameters are required")
        
    res = input_service.long_press(device_id, float(x), float(y), int(duration), is_mock)
    if res["status"] == "failed":
        raise HTTPException(status_code=500, detail=res["error"])
    return res

@router.post("/swipe")
def execute_swipe_input(payload: Dict[str, Any]):
    device_id = payload.get("device_id")
    x1 = payload.get("x1")
    y1 = payload.get("y1")
    x2 = payload.get("x2")
    y2 = payload.get("y2")
    duration = payload.get("duration", 400)
    is_mock = payload.get("is_mock", False)
    
    if not device_id or x1 is None or y1 is None or x2 is None or y2 is None:
        raise HTTPException(status_code=400, detail="device_id, x1, y1, x2, and y2 parameters are required")
        
    res = input_service.swipe(device_id, float(x1), float(y1), float(x2), float(y2), int(duration), is_mock)
    if res["status"] == "failed":
        raise HTTPException(status_code=500, detail=res["error"])
    return res

@router.post("/keyevent")
def execute_keyevent_input(payload: Dict[str, Any]):
    device_id = payload.get("device_id")
    key_type = payload.get("key")
    is_mock = payload.get("is_mock", False)
    
    if not device_id or not key_type:
        raise HTTPException(status_code=400, detail="device_id and key parameters are required")
        
    res = input_service.send_keyevent(device_id, key_type, is_mock)
    if res["status"] == "failed":
        raise HTTPException(status_code=500, detail=res["error"])
    return res
