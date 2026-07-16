import os
from fastapi import APIRouter, HTTPException, Query, Response
from fastapi.responses import FileResponse
from typing import List, Dict, Any
from app.services.screen_recorder import ScreenRecorderService

router = APIRouter(prefix="/emulator", tags=["emulator"])
recorder_service = ScreenRecorderService()

@router.post("/record/start")
def start_screen_recording(payload: Dict[str, Any]):
    avd_name = payload.get("avd_name")
    device_id = payload.get("device_id")
    is_mock = payload.get("is_mock", False)
    
    if not avd_name or not device_id:
        raise HTTPException(status_code=400, detail="avd_name and device_id are required")
        
    return recorder_service.start_recording(avd_name, device_id, is_mock)

@router.post("/record/stop")
def stop_screen_recording(payload: Dict[str, Any]):
    device_id = payload.get("device_id")
    
    if not device_id:
        raise HTTPException(status_code=400, detail="device_id is required")
        
    res = recorder_service.stop_recording(device_id)
    if res["status"] == "failed":
        raise HTTPException(status_code=500, detail=res["error"])
        
    return res

@router.get("/recordings", response_model=List[Dict[str, Any]])
def list_screen_recordings():
    """
    Retrieves metadata listings for all stored emulator screen captures.
    """
    return recorder_service.list_recordings()

@router.get("/recordings/{filename}")
def get_screen_recording_file(filename: str):
    """
    Streams the requested MP4 recording container for browser replay rendering.
    """
    file_path = os.path.join(recorder_service.recordings_dir, filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Recording file not found")
    return FileResponse(file_path, media_type="video/mp4")

@router.delete("/recordings/{recording_id}")
def delete_screen_recording(recording_id: str):
    success = recorder_service.delete_recording(recording_id)
    if not success:
        raise HTTPException(status_code=404, detail="Recording not found")
    return {"status": "success", "message": "Recording deleted successfully"}
