import subprocess
import logging
from typing import Dict, Any, Optional
from app.services.emulator_detector import EmulatorDetectorService

logger = logging.getLogger(__name__)

# Persistent database mapping for mock device running states
# Key: {game_id}_{device_id} -> status ("running", "stopped")
MOCK_RUNNING_REGISTRY: Dict[str, str] = {}

class APKLauncherService:
    def __init__(self):
        self.detector = EmulatorDetectorService()

    def check_is_running(self, package_name: str, device_id: str, is_mock: bool = False, game_id: Optional[int] = None) -> bool:
        """
        Checks if the package is currently the active focused foreground window on the target device.
        """
        if is_mock and game_id:
            key = f"{game_id}_{device_id}"
            return MOCK_RUNNING_REGISTRY.get(key) == "running"

        if not self.detector.adb_path or not device_id:
            return False

        try:
            # Query focused window properties via dumpsys window
            res = subprocess.run(
                [self.detector.adb_path, "-s", device_id, "shell", "dumpsys", "window", "windows"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=5,
                encoding="utf-8",
                errors="ignore"
            )
            if res.returncode == 0:
                output = res.stdout
                for line in output.split("\n"):
                    if "mCurrentFocus" in line and package_name in line:
                        return True
        except Exception as e:
            logger.error(f"Failed to query active window focus via ADB: {e}")
            
        return False

    def launch_game(self, game_id: int, package_name: str, device_id: str, is_mock: bool = False, main_activity: Optional[str] = None) -> Dict[str, Any]:
        """
        Launches the installed package onto the target device.
        """
        logger.info(f"Launch game request: {package_name} on {device_id} (is_mock={is_mock})")

        if is_mock:
            key = f"{game_id}_{device_id}"
            MOCK_RUNNING_REGISTRY[key] = "running"
            return {
                "status": "success",
                "package_name": package_name,
                "message": f"Successfully launched game package '{package_name}' on mock sandbox."
            }

        if not self.detector.adb_path:
            return {
                "status": "failed",
                "error": "ADB was not found. Configure Android SDK."
            }

        try:
            # Method 1: Launch using activity manager am start if main_activity is provided
            if main_activity:
                # Format check: package/activity
                act_target = main_activity
                if "/" not in act_target:
                    act_target = f"{package_name}/{main_activity}"
                    
                launch_res = subprocess.run(
                    [self.detector.adb_path, "-s", device_id, "shell", "am", "start", "-n", act_target],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    timeout=10,
                    encoding="utf-8",
                    errors="ignore"
                )
                output = f"{launch_res.stdout}\n{launch_res.stderr}"
                if launch_res.returncode == 0 and "Error" not in output:
                    return {
                        "status": "success",
                        "package_name": package_name,
                        "method": "am_start",
                        "message": "Application launch command sent successfully."
                    }

            # Method 2: Fallback to launcher category monkey command (bulletproof package launch)
            monkey_res = subprocess.run(
                [
                    self.detector.adb_path, "-s", device_id, "shell", "monkey", 
                    "-p", package_name, "-c", "android.intent.category.LAUNCHER", "1"
                ],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=10,
                encoding="utf-8",
                errors="ignore"
            )
            output = f"{monkey_res.stdout}\n{monkey_res.stderr}"
            if monkey_res.returncode == 0 and "error" not in output.lower():
                return {
                    "status": "success",
                    "package_name": package_name,
                    "method": "monkey_launcher",
                    "message": "Application launch command sent successfully via category intent."
                }
            else:
                return {
                    "status": "failed",
                    "error": f"Failed to launch game activity package: {output.strip().splitlines()[-1]}"
                }
        except Exception as e:
            logger.error(f"Error launching game package: {e}")
            return {
                "status": "failed",
                "error": f"Failed to execute launch subprocess: {str(e)}"
            }

    def close_game(self, game_id: int, package_name: str, device_id: str, is_mock: bool = False) -> Dict[str, Any]:
        """
        Forces a package to stop execution.
        """
        logger.info(f"Close game request: {package_name} on {device_id} (is_mock={is_mock})")

        if is_mock:
            key = f"{game_id}_{device_id}"
            MOCK_RUNNING_REGISTRY[key] = "stopped"
            return {
                "status": "success",
                "package_name": package_name,
                "message": f"Successfully stopped game package '{package_name}' on mock sandbox."
            }

        if not self.detector.adb_path:
            return {
                "status": "failed",
                "error": "ADB was not found."
            }

        try:
            # adb -s device_id shell am force-stop package_name
            res = subprocess.run(
                [self.detector.adb_path, "-s", device_id, "shell", "am", "force-stop", package_name],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=10
            )
            return {
                "status": "success",
                "package_name": package_name,
                "message": "Force close command completed."
            }
        except Exception as e:
            logger.error(f"Error closing game package: {e}")
            return {
                "status": "failed",
                "error": f"Failed to close application: {str(e)}"
            }
