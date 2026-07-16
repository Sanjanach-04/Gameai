import os
import re
import subprocess
import logging
import platform
from typing import List, Dict, Any

logger = logging.getLogger(__name__)

class EmulatorDetectorService:
    def __init__(self):
        self.sdk_path = self._discover_sdk_path()
        self.adb_path = self._locate_tool("platform-tools", "adb")
        self.emulator_path = self._locate_tool("emulator", "emulator")
        logger.info(f"Android SDK: {self.sdk_path}, ADB: {self.adb_path}, Emulator: {self.emulator_path}")

    def _discover_sdk_path(self) -> str:
        """
        Attempts to discover Android SDK path using env variables or default OS locations.
        """
        # 1. Check environment variables
        for env_var in ["ANDROID_HOME", "ANDROID_SDK_ROOT"]:
            val = os.getenv(env_var)
            if val and os.path.exists(val):
                return val

        # 2. Check default standard locations
        home = os.path.expanduser("~")
        system = platform.system().lower()
        
        if system == "windows":
            standard_path = os.path.join(home, "AppData", "Local", "Android", "Sdk")
        elif system == "darwin":
            standard_path = os.path.join(home, "Library", "Android", "sdk")
        else: # Linux
            standard_path = os.path.join(home, "Android", "Sdk")

        if os.path.exists(standard_path):
            return standard_path
            
        return ""

    def _locate_tool(self, folder: str, binary_name: str) -> str:
        """
        Locates a binary tool (adb/emulator) within the Android SDK directory.
        """
        if not self.sdk_path:
            return ""
            
        ext = ".exe" if platform.system().lower() == "windows" else ""
        full_path = os.path.join(self.sdk_path, folder, f"{binary_name}{ext}")
        
        if os.path.exists(full_path):
            return full_path
            
        return ""

    def _get_avd_details(self, avd_name: str) -> Dict[str, Any]:
        """
        Parses config.ini file inside the AVD folder to extract configuration details.
        """
        avd_dir = os.path.join(os.path.expanduser("~"), ".android", "avd")
        ini_path = os.path.join(avd_dir, f"{avd_name}.ini")
        config_path = os.path.join(avd_dir, f"{avd_name}.avd", "config.ini")
        
        details = {
            "android_version": "Unknown",
            "device_model": avd_name.replace("_", " "),
        }

        # Check in .avd/config.ini first
        if os.path.exists(config_path):
            try:
                with open(config_path, "r", encoding="utf-8", errors="ignore") as f:
                    content = f.read()
                    
                # Look for target or sdk version
                target_match = re.search(r"target=(android-\d+)", content, re.IGNORECASE)
                if target_match:
                    details["android_version"] = target_match.group(1).replace("android-", "")
                else:
                    # Alternative search: image.sysdir.1
                    sysdir_match = re.search(r"image\.sysdir\.1=system-images[\\/]android-(\d+)", content, re.IGNORECASE)
                    if sysdir_match:
                        details["android_version"] = sysdir_match.group(1)

                # Look for device name config
                dev_match = re.search(r"hw\.device\.name=(.+)", content, re.IGNORECASE)
                if dev_match:
                    details["device_model"] = dev_match.group(1).replace("_", " ").title()
            except Exception as e:
                logger.error(f"Error reading AVD config for {avd_name}: {e}")

        # If android_version is still unknown, check parent .ini path target
        if details["android_version"] == "Unknown" and os.path.exists(ini_path):
            try:
                with open(ini_path, "r", encoding="utf-8", errors="ignore") as f:
                    content = f.read()
                target_match = re.search(r"target=(android-\d+)", content, re.IGNORECASE)
                if target_match:
                    details["android_version"] = target_match.group(1).replace("android-", "")
            except Exception:
                pass

        return details

    def get_installed_avds(self) -> List[Dict[str, Any]]:
        """
        Lists AVDs installed in the local system.
        """
        avds = []
        if not self.emulator_path:
            return avds

        try:
            # Run list-avds
            result = subprocess.run(
                [self.emulator_path, "-list-avds"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=5,
                encoding="utf-8",
                errors="ignore"
            )
            if result.returncode == 0:
                lines = result.stdout.strip().split("\n")
                for name in lines:
                    name = name.strip()
                    if name:
                        details = self._get_avd_details(name)
                        avds.append({
                            "name": name,
                            "android_version": details["android_version"],
                            "device_model": details["device_model"],
                        })
        except Exception as e:
            logger.error(f"Failed to execute emulator -list-avds: {e}")
            
        return avds

    def get_running_devices(self) -> List[Dict[str, Any]]:
        """
        Lists connected/running devices from ADB.
        """
        devices = []
        if not self.adb_path:
            return devices

        try:
            result = subprocess.run(
                [self.adb_path, "devices"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=5,
                encoding="utf-8",
                errors="ignore"
            )
            if result.returncode == 0:
                lines = result.stdout.strip().split("\n")
                # Skip the first line ("List of devices attached")
                for line in lines[1:]:
                    line = line.strip()
                    if not line:
                        continue
                    parts = re.split(r"\s+", line)
                    if len(parts) >= 2 and parts[1] == "device":
                        device_id = parts[0]
                        # Query properties
                        details = self._get_running_device_properties(device_id)
                        devices.append({
                            "device_id": device_id,
                            "android_version": details["version"],
                            "name": details["name"],
                        })
        except Exception as e:
            logger.error(f"Failed to execute adb devices: {e}")

        return devices

    def _get_running_device_properties(self, device_id: str) -> Dict[str, str]:
        """
        Queries running device properties using ADB getprop.
        """
        details = {"version": "Unknown", "name": "Android Device"}
        if not self.adb_path:
            return details

        try:
            # Query version release: ro.build.version.release
            ver_res = subprocess.run(
                [self.adb_path, "-s", device_id, "shell", "getprop", "ro.build.version.release"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=3,
                encoding="utf-8",
                errors="ignore"
            )
            if ver_res.returncode == 0 and ver_res.stdout.strip():
                details["version"] = ver_res.stdout.strip()

            # Query product model: ro.product.model
            name_res = subprocess.run(
                [self.adb_path, "-s", device_id, "shell", "getprop", "ro.product.model"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=3,
                encoding="utf-8",
                errors="ignore"
            )
            if name_res.returncode == 0 and name_res.stdout.strip():
                details["name"] = name_res.stdout.strip().replace("_", " ").title()
        except Exception as e:
            logger.error(f"Error querying properties for {device_id}: {e}")

        return details

    def detect_emulators(self) -> List[Dict[str, Any]]:
        """
        Combines installed AVDs and running ADB devices. Falls back to mock profiles if none are found.
        """
        installed = self.get_installed_avds()
        running = self.get_running_devices()
        
        merged_devices = []
        running_matched_ids = set()

        # 1. Process installed list
        for inst in installed:
            # Attempt to match with running
            # Emulator instances usually bind to emulator-5554, emulator-5556, etc.
            # We check if there's any running device with "emulator" in the ID
            matched_run = None
            for r in running:
                if r["device_id"] not in running_matched_ids:
                    # In standard setups, the running model contains parts of avd name or matches
                    # Let's match by name overlap or just bind the first unmatched running emulator
                    if "emulator" in r["device_id"].lower():
                        matched_run = r
                        running_matched_ids.add(r["device_id"])
                        break

            if matched_run:
                merged_devices.append({
                    "name": inst["device_model"],
                    "device_id": matched_run["device_id"],
                    "android_version": matched_run["android_version"],
                    "status": "online",
                    "is_mock": False
                })
            else:
                merged_devices.append({
                    "name": inst["device_model"],
                    "device_id": None,
                    "android_version": inst["android_version"],
                    "status": "offline",
                    "is_mock": False
                })

        # 2. Add remaining unmatched running devices
        for r in running:
            if r["device_id"] not in running_matched_ids:
                merged_devices.append({
                    "name": r["name"],
                    "device_id": r["device_id"],
                    "android_version": r["android_version"],
                    "status": "online",
                    "is_mock": False
                })

        # 3. Fallback to mock profiles for demonstration if empty
        if not merged_devices:
            merged_devices = [
                {
                    "name": "Pixel 6 Pro Sandbox",
                    "device_id": "emulator-5554",
                    "android_version": "12.0",
                    "status": "online",
                    "is_mock": True
                },
                {
                    "name": "Samsung Galaxy S22 Sandbox",
                    "device_id": "emulator-5556",
                    "android_version": "12.0",
                    "status": "online",
                    "is_mock": True
                },
                {
                    "name": "Pixel Tablet Workspace",
                    "device_id": None,
                    "android_version": "11.0",
                    "status": "offline",
                    "is_mock": True
                },
                {
                    "name": "Nexus 5X Legacy Profile",
                    "device_id": None,
                    "android_version": "9.0",
                    "status": "offline",
                    "is_mock": True
                }
            ]

        return merged_devices
