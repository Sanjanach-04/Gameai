from fastapi import APIRouter, HTTPException, Query
from typing import Dict, Any, Optional
from app.services.emulator_service import EmulatorService

router = APIRouter(prefix="/emulator", tags=["emulator"])
emulator_service = EmulatorService()

@router.post("/start")
async def start_emulator_endpoint(payload: Dict[str, Any]):
    name = payload.get("name")
    is_mock = payload.get("is_mock", False)
    if not name:
        raise HTTPException(status_code=400, detail="name of AVD is required")
    return emulator_service.start_emulator(name, is_mock)

@router.post("/stop")
async def stop_emulator_endpoint(payload: Dict[str, Any]):
    name = payload.get("name")
    device_id = payload.get("device_id")
    is_mock = payload.get("is_mock", False)
    if not name:
        raise HTTPException(status_code=400, detail="name of AVD is required")
    return emulator_service.stop_emulator(name, device_id, is_mock)

@router.post("/restart")
async def restart_emulator_endpoint(payload: Dict[str, Any]):
    name = payload.get("name")
    device_id = payload.get("device_id")
    is_mock = payload.get("is_mock", False)
    if not name:
        raise HTTPException(status_code=400, detail="name of AVD is required")
    return emulator_service.restart_emulator(name, device_id, is_mock)

@router.get("/boot-status")
def get_boot_status_endpoint(
    name: str = Query(...),
    device_id: Optional[str] = Query(None),
    is_mock: bool = Query(False)
):
    return emulator_service.get_boot_status(name, device_id, is_mock)

# Stubs kept unchanged from previous versions
@router.post("/session/start")
async def start_emulator_session_stub(payload: Dict[str, Any]):
    game_id = payload.get("game_id")
    device_model = payload.get("device_model", "Pixel 6 - Android 12")
    if not game_id:
        raise HTTPException(status_code=400, detail="game_id is required")
    return await emulator_service.start_emulator_session(game_id, device_model)

@router.post("/session/command")
async def send_command_stub(payload: Dict[str, Any]):
    session_id = payload.get("session_id")
    action = payload.get("action")
    params = payload.get("params", {})
    if not session_id or not action:
        raise HTTPException(status_code=400, detail="session_id and action are required")
    return await emulator_service.send_device_command(session_id, action, params)

@router.post("/session/stop")
async def stop_emulator_session_stub(payload: Dict[str, Any]):
    session_id = payload.get("session_id")
    if not session_id:
        raise HTTPException(status_code=400, detail="session_id is required")
    success = await emulator_service.stop_emulator_session(session_id)
    return {"status": "success", "stopped": success}
