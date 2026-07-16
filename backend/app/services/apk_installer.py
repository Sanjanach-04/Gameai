import os
import re
import tempfile
import zipfile
import subprocess
import logging
from typing import Dict, Any, Optional, List
from app.services.emulator_detector import EmulatorDetectorService

logger = logging.getLogger(__name__)

# Persistent database mapping for mock device installs
# Key: {game_id}_{device_id} -> status ("installed", "not_installed")
MOCK_INSTALL_REGISTRY: Dict[str, str] = {}

class APKInstallerService:
    def __init__(self):
        self.detector = EmulatorDetectorService()

    def check_is_installed(self, package_name: str, device_id: str, is_mock: bool = False, game_id: Optional[int] = None) -> bool:
        """
        Queries the device directly (using pm list packages) to verify if the app is installed.
        """
        if is_mock and game_id:
            key = f"{game_id}_{device_id}"
            return MOCK_INSTALL_REGISTRY.get(key) == "installed"

        if not self.detector.adb_path or not device_id:
            return False

        try:
            # pm list packages com.example.package
            res = subprocess.run(
                [self.detector.adb_path, "-s", device_id, "shell", "pm", "list", "packages", package_name],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=5,
                encoding="utf-8",
                errors="ignore"
            )
            if res.returncode == 0:
                output = res.stdout.strip()
                # Check for exact package match
                for line in output.split("\n"):
                    if line.strip() == f"package:{package_name}":
                        return True
        except Exception as e:
            logger.error(f"Failed to query package check via ADB: {e}")
            
        return False

    def install_game(self, game_id: int, file_path: str, package_name: str, device_id: str, is_mock: bool = False) -> Dict[str, Any]:
        """
        Deploys an APK or XAPK package onto a target emulator.
        """
        logger.info(f"Install request: Game ID {game_id} on Device {device_id} (is_mock={is_mock})")

        if is_mock:
            key = f"{game_id}_{device_id}"
            MOCK_INSTALL_REGISTRY[key] = "installed"
            return {
                "status": "success",
                "message": f"Successfully deployed game onto mock virtual bed '{device_id}'."
            }

        if not self.detector.adb_path:
            return {
                "status": "failed",
                "error": "ADB executable was not found. Configure Android SDK."
            }

        if not os.path.exists(file_path):
            return {
                "status": "failed",
                "error": f"Game package binary not found in repository uploads: {file_path}"
            }

        # Check if XAPK
        if file_path.lower().endswith(".xapk"):
            return self._install_xapk(file_path, device_id)
            
        # Standard APK
        return self._install_apk(file_path, device_id)

    def _install_apk(self, file_path: str, device_id: str) -> Dict[str, Any]:
        """
        Executes standard adb install commands.
        """
        try:
            # adb -s device_id install -r file_path
            res = subprocess.run(
                [self.detector.adb_path, "-s", device_id, "install", "-r", file_path],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=60,
                encoding="utf-8",
                errors="ignore"
            )
            
            output = f"{res.stdout}\n{res.stderr}"
            if res.returncode == 0 and "Success" in output:
                return {
                    "status": "success",
                    "message": "Package successfully installed and verified on emulator."
                }
            else:
                # Parse ADB install failures
                error_details = self._parse_install_error(output)
                return {
                    "status": "failed",
                    "error": error_details
                }
        except Exception as e:
            logger.error(f"Subprocess crash during APK install: {e}")
            return {
                "status": "failed",
                "error": f"ADB subprocess failed: {str(e)}"
            }

    def _install_xapk(self, file_path: str, device_id: str) -> Dict[str, Any]:
        """
        Installs multiple splits from an XAPK bundle.
        """
        # Create temp folder to unpack splits
        with tempfile.TemporaryDirectory() as temp_dir:
            try:
                # Extract XAPK (it is a zip archive)
                with zipfile.ZipFile(file_path, 'r') as zip_ref:
                    zip_ref.extractall(temp_dir)
                    
                # Collect all .apk files
                apk_files = [
                    os.path.join(temp_dir, f) 
                    for f in os.listdir(temp_dir) 
                    if f.lower().endswith(".apk")
                ]
                
                if not apk_files:
                    return {
                        "status": "failed",
                        "error": "Corrupted XAPK bundle: No internal APK splits found."
                    }
                
                # Execute adb install-multiple -r [apks]
                cmd = [self.detector.adb_path, "-s", device_id, "install-multiple", "-r"] + apk_files
                res = subprocess.run(
                    cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    timeout=90,
                    encoding="utf-8",
                    errors="ignore"
                )
                
                output = f"{res.stdout}\n{res.stderr}"
                if res.returncode == 0 and "Success" in output:
                    return {
                        "status": "success",
                        "message": "XAPK splits successfully installed and verified on emulator."
                    }
                else:
                    error_details = self._parse_install_error(output)
                    return {
                        "status": "failed",
                        "error": f"XAPK Installation Failed: {error_details}"
                    }
            except Exception as e:
                logger.error(f"XAPK installer crash: {e}")
                return {
                    "status": "failed",
                    "error": f"XAPK installer failed: {str(e)}"
                }

    def _parse_install_error(self, output: str) -> str:
        """
        Parses adb console outputs to extract failure details.
        """
        # Check for matching patterns: [INSTALL_FAILED_...]
        match = re.search(r"INSTALL_FAILED_[A-Z_]+", output)
        if match:
            failure_code = match.group(0)
            
            # User-friendly translations
            translations = {
                "INSTALL_FAILED_UPDATE_INCOMPATIBLE": "Update Incompatible: Signatures mismatch or package downgrade. Uninstall old app first.",
                "INSTALL_FAILED_VERSION_DOWNGRADE": "Version Downgrade: An equal or higher version is already installed on the emulator.",
                "INSTALL_FAILED_OLDER_SDK": "SDK Mismatch: The APK target Android SDK is newer than the Emulator OS version.",
                "INSTALL_FAILED_CPU_ABI_INCOMPATIBLE": "Architecture Incompatible: The APK was built for ARM devices, but this emulator is x86_64.",
                "INSTALL_FAILED_NO_MATCHING_ABIS": "Architecture Incompatible: This emulator does not support the APK CPU architectures.",
                "INSTALL_FAILED_INSUFFICIENT_STORAGE": "Insufficient Storage: The virtual device storage disk is full.",
                "INSTALL_FAILED_INVALID_APK": "Invalid Package: The APK binary appears corrupted or has parse errors."
            }
            return translations.get(failure_code, f"Installation failed with code: {failure_code}")
            
        if "device not found" in output.lower():
            return "Device Disconnected: Target emulator was not found or is offline."
        if "timeout" in output.lower():
            return "Connection Timeout: ADB took too long to transfer and install package."
            
        return output.strip().split("\n")[-1] or "Unknown ADB terminal error."
