import re
import time
import logging
import subprocess
from typing import Dict, Any, Tuple
from app.services.emulator_detector import EmulatorDetectorService

logger = logging.getLogger(__name__)

class InputAutomationService:
    def __init__(self):
        self.detector = EmulatorDetectorService()

    def get_device_resolution(self, device_id: str) -> Tuple[int, int]:
        """
        Queries the device physical resolution using 'adb shell wm size'.
        Defaults to 360x640 if query fails.
        """
        if not self.detector.adb_path or not device_id:
            return (360, 640)
        try:
            res = subprocess.run(
                [self.detector.adb_path, "-s", device_id, "shell", "wm", "size"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=3,
                encoding="utf-8",
                errors="ignore"
            )
            if res.returncode == 0:
                match = re.search(r"Physical size:\s*(\d+)x(\d+)", res.stdout)
                if match:
                    return (int(match.group(1)), int(match.group(2)))
        except Exception as e:
            logger.error(f"Failed to query device resolution for {device_id}: {e}")
        return (360, 640)

    def _scale_coordinates(self, x: float, y: float, device_id: str) -> Tuple[int, int]:
        """
        Scales client coordinates (assumed normalized to 360x640 scale) to physical target pixels.
        """
        w_real, h_real = self.get_device_resolution(device_id)
        scaled_x = int((x / 360.0) * w_real)
        scaled_y = int((y / 640.0) * h_real)
        return (scaled_x, scaled_y)

    def tap(self, device_id: str, x: float, y: float, is_mock: bool = False) -> Dict[str, Any]:
        logger.info(f"Tap request: ({x}, {y}) on {device_id} (is_mock={is_mock})")
        if is_mock:
            return {"status": "success", "message": f"Mock tap registered at ({x}, {y})"}
            
        if not self.detector.adb_path:
            return {"status": "failed", "error": "ADB was not found."}

        rx, ry = self._scale_coordinates(x, y, device_id)
        try:
            # Command: adb -s device_id shell input tap rx ry
            subprocess.run(
                [self.detector.adb_path, "-s", device_id, "shell", "input", "tap", str(rx), str(ry)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=5
            )
            return {"status": "success", "message": f"Tap executed at physical coordinates ({rx}, {ry})"}
        except Exception as e:
            return {"status": "failed", "error": f"Failed to execute ADB tap: {str(e)}"}

    def double_tap(self, device_id: str, x: float, y: float, is_mock: bool = False) -> Dict[str, Any]:
        logger.info(f"Double tap request: ({x}, {y}) on {device_id} (is_mock={is_mock})")
        if is_mock:
            return {"status": "success", "message": f"Mock double tap registered at ({x}, {y})"}
            
        if not self.detector.adb_path:
            return {"status": "failed", "error": "ADB was not found."}

        rx, ry = self._scale_coordinates(x, y, device_id)
        try:
            # Send two input taps sequentially with a short sleep
            subprocess.run([self.detector.adb_path, "-s", device_id, "shell", "input", "tap", str(rx), str(ry)], timeout=5)
            time.sleep(0.1)
            subprocess.run([self.detector.adb_path, "-s", device_id, "shell", "input", "tap", str(rx), str(ry)], timeout=5)
            return {"status": "success", "message": f"Double tap executed at ({rx}, {ry})"}
        except Exception as e:
            return {"status": "failed", "error": f"Failed to execute double tap: {str(e)}"}

    def long_press(self, device_id: str, x: float, y: float, duration: int = 1000, is_mock: bool = False) -> Dict[str, Any]:
        logger.info(f"Long press request: ({x}, {y}) for {duration}ms on {device_id}")
        if is_mock:
            return {"status": "success", "message": f"Mock long press registered at ({x}, {y})"}

        if not self.detector.adb_path:
            return {"status": "failed", "error": "ADB was not found."}

        rx, ry = self._scale_coordinates(x, y, device_id)
        try:
            # Swipe with same start and end coordinates simulates long press
            # adb -s device_id shell input swipe rx ry rx ry duration
            subprocess.run(
                [
                    self.detector.adb_path, "-s", device_id, "shell", "input", "swipe",
                    str(rx), str(ry), str(rx), str(ry), str(duration)
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=5
            )
            return {"status": "success", "message": f"Long press executed at ({rx}, {ry})"}
        except Exception as e:
            return {"status": "failed", "error": f"Failed to execute long press: {str(e)}"}

    def swipe(self, device_id: str, x1: float, y1: float, x2: float, y2: float, duration: int = 400, is_mock: bool = False) -> Dict[str, Any]:
        logger.info(f"Swipe request: ({x1}, {y1}) -> ({x2}, {y2}) on {device_id} (is_mock={is_mock})")
        if is_mock:
            return {"status": "success", "message": f"Mock swipe executed from ({x1}, {y1}) to ({x2}, {y2})"}

        if not self.detector.adb_path:
            return {"status": "failed", "error": "ADB was not found."}

        rx1, ry1 = self._scale_coordinates(x1, y1, device_id)
        rx2, ry2 = self._scale_coordinates(x2, y2, device_id)
        try:
            # adb -s device_id shell input swipe rx1 ry1 rx2 ry2 duration
            subprocess.run(
                [
                    self.detector.adb_path, "-s", device_id, "shell", "input", "swipe",
                    str(rx1), str(ry1), str(rx2), str(ry2), str(duration)
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=5
            )
            return {"status": "success", "message": f"Swipe swipe executed: ({rx1}, {ry1}) -> ({rx2}, {ry2})"}
        except Exception as e:
            return {"status": "failed", "error": f"Failed to execute swipe: {str(e)}"}

    def send_keyevent(self, device_id: str, key_type: str, is_mock: bool = False) -> Dict[str, Any]:
        logger.info(f"Keyevent request: {key_type} on {device_id} (is_mock={is_mock})")
        if is_mock:
            return {"status": "success", "message": f"Mock keyevent '{key_type}' executed."}

        if not self.detector.adb_path:
            return {"status": "failed", "error": "ADB was not found."}

        # Match key to android keyevent code
        # Back = 4, Home = 3, Recents = 187
        key_code = None
        if key_type.upper() == "BACK":
            key_code = 4
        elif key_type.upper() == "HOME":
            key_code = 3
        elif key_type.upper() == "RECENTS":
            key_code = 187
            
        if key_code is None:
            return {"status": "failed", "error": f"Unsupported key type: {key_type}"}

        try:
            # adb -s device_id shell input keyevent key_code
            subprocess.run(
                [self.detector.adb_path, "-s", device_id, "shell", "input", "keyevent", str(key_code)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=5
            )
            return {"status": "success", "message": f"Keyevent {key_type} (code: {key_code}) executed."}
        except Exception as e:
            return {"status": "failed", "error": f"Failed to execute keyevent: {str(e)}"}
