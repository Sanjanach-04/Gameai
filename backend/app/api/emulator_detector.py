import re
import subprocess
import logging
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from typing import List, Dict, Any, Optional
from app.services.emulator_detector import EmulatorDetectorService
from app.services.ocr_service import LiveOCRService
from app.services.cv_service import LiveCVService
from app.services.board_detector import BoardDetectorService
from app.services.game_state_detector import GameStateDetectorService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/emulator", tags=["emulator"])
detector_service = EmulatorDetectorService()
ocr_service = LiveOCRService()
cv_service = LiveCVService()
board_service = BoardDetectorService()
state_detector_service = GameStateDetectorService()

@router.get("/detect", response_model=List[Dict[str, Any]])
def get_detected_emulators():
    """
    Scans the local host environment and retrieves all configured and running Android Studio emulators.
    """
    return detector_service.detect_emulators()

def generate_mock_screen_svg(t_factor: int, device_name: str) -> str:
    """
    Generates a procedurally animated vector SVG representing a running Android dashboard.
    """
    x_pos = (t_factor * 8) % 240 + 60
    y_pos = (t_factor * 4) % 320 + 160
    fps = 60 - (t_factor % 4)
    ram = 320 + (t_factor % 10) * 8
    
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 640" width="100%" height="100%">
      <rect width="360" height="640" fill="#090d16"/>
      
      <!-- Grid backdrop patterns -->
      <defs>
        <pattern id="grid" width="30" height="30" patternUnits="userSpaceOnUse">
          <path d="M 30 0 L 0 0 0 30" fill="none" stroke="#151e33" stroke-width="1"/>
        </pattern>
      </defs>
      <rect width="360" height="640" fill="url(#grid)"/>
      
      <!-- Mock Game Graphics -->
      <rect x="30" y="120" width="300" height="400" rx="16" fill="#0e172a" stroke="#1e293b" stroke-width="2"/>
      
      <!-- Vector moving targets representing automated tests -->
      <circle cx="{x_pos}" cy="{y_pos}" r="22" fill="#06b6d4" fill-opacity="0.8" stroke="#22d3ee" stroke-width="2"/>
      <circle cx="{360 - x_pos}" cy="{640 - y_pos}" r="15" fill="#ec4899" fill-opacity="0.7" stroke="#f472b6" stroke-width="2"/>
      
      <!-- Tap coordinate selector target -->
      <line x1="{x_pos}" y1="0" x2="{x_pos}" y2="640" stroke="#06b6d4" stroke-width="0.5" stroke-dasharray="4"/>
      <line x1="0" y1="{y_pos}" x2="360" y2="{y_pos}" stroke="#06b6d4" stroke-width="0.5" stroke-dasharray="4"/>
      
      <!-- System Overlays -->
      <rect x="40" y="440" width="280" height="60" rx="8" fill="#1e293b" opacity="0.9"/>
      <text x="60" y="465" font-family="monospace" font-size="11" fill="#38bdf8" font-weight="bold">AI Agent Exploring...</text>
      <text x="60" y="485" font-family="monospace" font-size="10" fill="#94a3b8">Targeting: Taps &amp; Swipes</text>
      
      <!-- Top Status bar -->
      <rect width="360" height="24" fill="#000" fill-opacity="0.6"/>
      <text x="20" y="16" font-family="sans-serif" font-size="10" font-weight="bold" fill="#94a3b8">GameQA AI</text>
      <text x="310" y="16" font-family="monospace" font-size="10" fill="#94a3b8">12:00</text>
      
      <!-- Diagnostic Stats widgets -->
      <rect x="30" y="40" width="300" height="64" rx="12" fill="#1e293b" fill-opacity="0.5" stroke="#334155" stroke-width="1"/>
      <text x="50" y="65" font-family="sans-serif" font-size="12" font-weight="bold" fill="#fff">{device_name}</text>
      <text x="50" y="85" font-family="monospace" font-size="10" fill="#38bdf8">FPS: {fps} | RAM: {ram}MB</text>
      
      <circle cx="290" cy="70" r="6" fill="#10b981"/>
    </svg>"""
    return svg

@router.get("/screen/{device_id}")
def get_emulator_screen(
    device_id: str,
    is_mock: bool = Query(False),
    t: Optional[str] = Query(None)
):
    """
    Captures the real-time device screen frame using adb exec-out screencap or procedurals.
    """
    if is_mock:
        t_val = 0
        if t:
            # Parse last digits out of timestamp
            nums = re.findall(r"\d+", t)
            if nums:
                t_val = int(nums[-1])
        
        device_name = device_id.replace("_", " ").title()
        svg_content = generate_mock_screen_svg(t_val, device_name)
        return Response(content=svg_content.encode("utf-8"), media_type="image/svg+xml")

    # Real device screen capture using adb exec-out screencap -p (raw binary png)
    if not detector_service.adb_path:
        raise HTTPException(status_code=500, detail="Android SDK ADB command was not located.")

    try:
        # Execute non-translating exec-out command
        res = subprocess.run(
            [detector_service.adb_path, "-s", device_id, "exec-out", "screencap", "-p"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=5
        )
        if res.returncode == 0 and len(res.stdout) > 0:
            return Response(content=res.stdout, media_type="image/png")
        else:
            logger.error(f"Screencap failed for {device_id}: {res.stderr.decode('utf-8', errors='ignore')}")
            # If real device screencap fails, fallback to a clean grey SVG error screen
            error_svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 640" width="100%" height="100%">
              <rect width="360" height="640" fill="#090d16"/>
              <text x="180" y="320" font-family="sans-serif" font-size="12" fill="#ef4444" font-weight="bold" text-anchor="middle">DEVICE OFFLINE / DISCONNECTED</text>
              <text x="180" y="340" font-family="sans-serif" font-size="10" fill="#64748b" text-anchor="middle">({device_id})</text>
            </svg>"""
            return Response(content=error_svg.encode("utf-8"), media_type="image/svg+xml")
    except Exception as e:
        logger.error(f"ADB screencap command timed out or crashed: {e}")
        raise HTTPException(status_code=500, detail=f"Screencap command execution error: {str(e)}")

@router.get("/ocr/{device_id}")
def get_emulator_ocr(
    device_id: str,
    is_mock: bool = Query(False)
):
    """
    Performs OCR analysis on the current emulator screen to extract key game metrics.
    """
    data = ocr_service.extract_game_metrics(device_id, is_mock)
    return {
        "status": "success",
        "data": data
    }

@router.get("/cv/{device_id}")
def get_emulator_cv(
    device_id: str,
    is_mock: bool = Query(False)
):
    """
    Performs Computer Vision (CV) analysis using OpenCV on the emulator screenshot to detect UI widgets.
    """
    data = cv_service.detect_ui_elements(device_id, is_mock)
    return {
        "status": "success",
        "detections": data
    }

@router.get("/board/{device_id}")
def get_emulator_board(
    device_id: str,
    is_mock: bool = Query(False)
):
    """
    Performs Computer Vision board segmentation analysis on the screenshot to parse active grid cells.
    """
    data = board_service.detect_puzzle_board(device_id, is_mock)
    return {
        "status": "success",
        "board": data
    }

@router.get("/game-state/{device_id}")
def get_emulator_game_state(
    device_id: str,
    is_mock: bool = Query(False)
):
    """
    Performs Computer Vision and OCR analysis to classify the current running state of the game.
    """
    data = state_detector_service.detect_game_state(device_id, is_mock)
    return {
        "status": "success",
        "game_state": data
    }
