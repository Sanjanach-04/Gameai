import os
import subprocess
import logging
import platform
from typing import Dict, Any, Optional
from app.services.emulator_detector import EmulatorDetectorService

logger = logging.getLogger(__name__)

# Global dictionary to persist active emulator processes during runtime
ACTIVE_PROCESSES: Dict[str, subprocess.Popen] = {}

# Dictionary to track boot status for mock/sandbox emulators
# avd_name -> progress percentage (0 - 100)
MOCK_BOOT_STATES: Dict[str, int] = {}
MOCK_ONLINE_STATES: Dict[str, bool] = {}

class EmulatorService:
    def __init__(self):
        self.detector = EmulatorDetectorService()

    def start_emulator(self, avd_name: str, is_mock: bool = False) -> Dict[str, Any]:
        """
        Starts an Android Virtual Device (AVD).
        """
        logger.info(f"Start emulator request: {avd_name} (is_mock={is_mock})")
        
        if is_mock:
            MOCK_BOOT_STATES[avd_name] = 0
            MOCK_ONLINE_STATES[avd_name] = False
            return {
                "status": "success",
                "message": f"Mock emulator '{avd_name}' start initiated.",
                "booting": True
            }

        if not self.detector.emulator_path:
            return {
                "status": "error",
                "message": "Android Emulator executable was not found. Please install Android SDK."
            }

        # Check if already running
        running = self.detector.get_running_devices()
        for r in running:
            if avd_name.lower() in r["name"].lower():
                return {
                    "status": "warning",
                    "message": f"Emulator '{avd_name}' is already running as {r['device_id']}"
                }

        try:
            # Set system-specific flags to launch detached process
            creationflags = 0
            if platform.system().lower() == "windows":
                # 0x00000008 is DETACHED_PROCESS, ensures window keeps running separately
                creationflags = 0x00000008

            # Run Popen in background
            proc = subprocess.Popen(
                [self.detector.emulator_path, "-avd", avd_name],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=creationflags
            )
            ACTIVE_PROCESSES[avd_name] = proc
            return {
                "status": "success",
                "message": f"AVD '{avd_name}' boot pipeline initiated.",
                "booting": True
            }
        except Exception as e:
            logger.error(f"Failed to boot AVD '{avd_name}': {e}")
            return {
                "status": "error",
                "message": f"Failed to start emulator subprocess: {str(e)}"
            }

    def stop_emulator(self, avd_name: str, device_id: Optional[str] = None, is_mock: bool = False) -> Dict[str, Any]:
        """
        Terminates a running emulator instance.
        """
        logger.info(f"Stop emulator request: {avd_name} (device_id={device_id}, is_mock={is_mock})")

        if is_mock:
            MOCK_BOOT_STATES.pop(avd_name, None)
            MOCK_ONLINE_STATES[avd_name] = False
            return {
                "status": "success",
                "message": f"Mock emulator '{avd_name}' shut down successfully."
            }

        # 1. Kill via ADB emu kill if device is online
        if device_id and self.detector.adb_path:
            try:
                # adb -s emulator-5554 emu kill
                subprocess.run(
                    [self.detector.adb_path, "-s", device_id, "emu", "kill"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=5
                )
                logger.info(f"Cleanly terminated {device_id} using adb emu kill")
            except Exception as e:
                logger.warning(f"Failed adb emu kill for {device_id}: {e}")

        # 2. Kill the subprocess directly if we have the reference
        proc = ACTIVE_PROCESSES.pop(avd_name, None)
        if proc:
            try:
                proc.terminate()
                proc.wait(timeout=2)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass

        return {
            "status": "success",
            "message": f"Shutdown command sent to AVD '{avd_name}'."
        }

    def restart_emulator(self, avd_name: str, device_id: Optional[str] = None, is_mock: bool = False) -> Dict[str, Any]:
        """
        Restarts the emulator.
        """
        self.stop_emulator(avd_name, device_id, is_mock)
        return self.start_emulator(avd_name, is_mock)

    def get_boot_status(self, avd_name: str, device_id: Optional[str] = None, is_mock: bool = False) -> Dict[str, Any]:
        """
        Retrieves real-time boot status/progress for the specified AVD.
        """
        if is_mock:
            # Simulate a loader sequence
            current = MOCK_BOOT_STATES.get(avd_name)
            if current is None:
                # Default states
                is_online = MOCK_ONLINE_STATES.get(avd_name, True) # Mock starts as online
                return {
                    "progress": 100 if is_online else 0,
                    "status": "completed" if is_online else "offline",
                    "details": "Ready" if is_online else "Powered Off"
                }
                
            if current >= 100:
                MOCK_ONLINE_STATES[avd_name] = True
                MOCK_BOOT_STATES.pop(avd_name, None) # Remove from booting dict
                return {
                    "progress": 100,
                    "status": "completed",
                    "details": "Ready"
                }
                
            # Increment progress by 20% on each check
            next_progress = current + 20
            MOCK_BOOT_STATES[avd_name] = next_progress
            
            details = "Initializing system kernel..."
            if next_progress >= 40:
                details = "Loading graphical boot animations..."
            if next_progress >= 80:
                details = "Starting Android package manager..."
                
            return {
                "progress": next_progress,
                "status": "booting",
                "details": details
            }

        # Real AVD boot check
        if not self.detector.adb_path:
            return {"progress": 0, "status": "offline", "details": "ADB not found"}

        # If not connected in adb, it's either starting or offline
        if not device_id:
            # Check if there is an active subprocess handle running
            if avd_name in ACTIVE_PROCESSES:
                return {
                    "progress": 15,
                    "status": "booting",
                    "details": "Initializing QEMU subsystem..."
                }
            return {
                "progress": 0,
                "status": "offline",
                "details": "Powered Off"
            }

        try:
            # Query ADB sys.boot_completed
            res = subprocess.run(
                [self.detector.adb_path, "-s", device_id, "shell", "getprop", "sys.boot_completed"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=3,
                encoding="utf-8",
                errors="ignore"
            )
            
            if res.returncode == 0 and res.stdout.strip() == "1":
                return {
                    "progress": 100,
                    "status": "completed",
                    "details": "Ready"
                }

            # Check if boot animation is still running
            anim_res = subprocess.run(
                [self.detector.adb_path, "-s", device_id, "shell", "getprop", "init.svc.bootanim"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=3,
                encoding="utf-8",
                errors="ignore"
            )
            if anim_res.returncode == 0 and anim_res.stdout.strip() == "running":
                return {
                    "progress": 65,
                    "status": "booting",
                    "details": "Running system boot animations..."
                }

            return {
                "progress": 30,
                "status": "booting",
                "details": "Mounting system filesystems..."
            }
        except Exception as e:
            logger.error(f"Error checking boot properties for {device_id}: {e}")
            return {
                "progress": 15,
                "status": "booting",
                "details": "ADB connection established..."
            }

    # Stubs kept unchanged from previous versions
    async def start_emulator_session(self, game_id: int, device_model: str) -> Dict[str, Any]:
        return {
            "session_id": "emu_session_77a9be3b22",
            "ws_url": "ws://localhost:8000/ws/emulator/emu_session_77a9be3b22",
            "vnc_url": "http://localhost:6080/vnc.html?autoconnect=true",
            "status": "connected",
            "device": device_model
        }

    async def stop_emulator_session(self, session_id: str) -> bool:
        return True

    async def send_device_command(self, session_id: str, action: str, params: Dict[str, Any]) -> Dict[str, Any]:
        return {"status": "success", "action": action}
