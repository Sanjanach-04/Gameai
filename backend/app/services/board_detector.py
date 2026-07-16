import io
import time
import logging
import subprocess
from typing import List, Dict, Any, Optional
from app.services.emulator_detector import EmulatorDetectorService
from app.services.ocr_service import LiveOCRService

logger = logging.getLogger(__name__)

OPENCV_AVAILABLE = False
try:
    import cv2
    import numpy as np
    OPENCV_AVAILABLE = True
except ImportError:
    logger.warning("opencv-python is not installed. Board Detector will run in simulation mode.")

class BoardDetectorService:
    def __init__(self):
        self.detector = EmulatorDetectorService()
        self.ocr = LiveOCRService()

    def detect_puzzle_board(self, device_id: str, is_mock: bool = False) -> Dict[str, Any]:
        """
        Locates the puzzle board square boundary, segments into 9x9 cells, and maps OCR values.
        """
        if is_mock or not OPENCV_AVAILABLE:
            return self._generate_mock_board()

        try:
            if not self.detector.adb_path:
                return self._generate_mock_board()

            # Take screenshot bytes
            res = subprocess.run(
                [self.detector.adb_path, "-s", device_id, "exec-out", "screencap", "-p"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=5
            )
            if res.returncode != 0 or len(res.stdout) == 0:
                return self._generate_mock_board()

            # Load OpenCV matrix
            np_arr = np.frombuffer(res.stdout, np.uint8)
            img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
            if img is None:
                return self._generate_mock_board()

            height, width, _ = img.shape
            
            # Default center board box values scaled to standard 360x640 UI scaling
            board_x, board_y, board_w, board_h = 30, 160, 300, 300
            
            # Search for the actual grid boundary via contours
            gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            blurred = cv2.GaussianBlur(gray, (5, 5), 0)
            thresh = cv2.threshold(blurred, 60, 255, cv2.THRESH_BINARY)[1]
            contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            
            for c in contours:
                x, y, w, h = cv2.boundingRect(c)
                norm_x = int((x / width) * 360)
                norm_y = int((y / height) * 640)
                norm_w = int((w / width) * 360)
                norm_h = int((h / height) * 640)
                
                # Check for large square centered grid
                aspect_ratio = float(w) / h
                if 0.9 <= aspect_ratio <= 1.1 and 160 < norm_w < 320 and 120 < norm_y < 400:
                    board_x, board_y, board_w, board_h = norm_x, norm_y, norm_w, norm_h
                    break

            # Fetch OCR words list from the device
            raw_ocr = []
            if self.ocr.reader:
                try:
                    ocr_results = self.ocr.reader.readtext(img)
                    # Convert raw bounding coordinates relative to standard 360x640 scale
                    for item in ocr_results:
                        bbox, text, conf = item
                        if text and text.strip():
                            # Extract top-left coordinate
                            tx = int((bbox[0][0] / width) * 360)
                            ty = int((bbox[0][1] / height) * 640)
                            raw_ocr.append({
                                "text": text.strip(),
                                "x": tx,
                                "y": ty
                            })
                except Exception as e:
                    logger.error(f"Failed to query OCR list for board segmentation: {e}")

            # Segment rows and columns into 9x9 cells
            cell_w = board_w / 9.0
            cell_h = board_h / 9.0
            cells = []

            for r in range(9):
                row_cells = []
                for c in range(9):
                    cx = board_x + c * cell_w
                    cy = board_y + r * cell_h
                    
                    # Search if any OCR text is inside this cell and represents a number
                    cell_val = None
                    is_empty = True
                    
                    # Cell boundary centers
                    cell_cx = cx + cell_w / 2.0
                    cell_cy = cy + cell_h / 2.0
                    
                    for item in raw_ocr:
                        tx, ty, txt = item["x"], item["y"], item["text"]
                        # Check proximity to cell center
                        if abs(tx - cell_cx) < (cell_w / 1.5) and abs(ty - cell_cy) < (cell_h / 1.5):
                            # Verify if OCR matches a digit
                            digits = re.findall(r"\d", txt)
                            if digits:
                                cell_val = int(digits[0])
                                is_empty = False
                                break

                    row_cells.append({
                        "row": r,
                        "col": c,
                        "value": cell_val,
                        "is_empty": is_empty,
                        "box": [int(cx), int(cy), int(cell_w), int(cell_h)]
                    })
                cells.append(row_cells)

            return {
                "box": [board_x, board_y, board_w, board_h],
                "rows": 9,
                "columns": 9,
                "cells": cells
            }

        except Exception as e:
            logger.error(f"Error executing board detection: {e}")
            return self._generate_mock_board()

    def _generate_mock_board(self) -> Dict[str, Any]:
        """
        Returns a mock 9x9 Sudoku board that updates dynamically depending on timestamps.
        """
        t = int(time.time())
        # Base Sudoku grid layout
        grid = [
            [5, 3, 0, 0, 7, 0, 0, 0, 0],
            [6, 0, 0, 1, 9, 5, 0, 0, 0],
            [0, 9, 8, 0, 0, 0, 0, 6, 0],
            [8, 0, 0, 0, 6, 0, 0, 0, 3],
            [4, 0, 0, 8, 0, 3, 0, 0, 1],
            [7, 0, 0, 0, 2, 0, 0, 0, 6],
            [0, 6, 0, 0, 0, 0, 2, 8, 0],
            [0, 0, 0, 4, 1, 9, 0, 0, 5],
            [0, 0, 0, 0, 8, 0, 0, 7, 9]
        ]

        # Simulate dynamic puzzle solving steps: fill empty cells based on elapsed time cycles
        sec_cycle = (t // 8) % 6
        if sec_cycle >= 1:
            grid[0][2] = 4 # Solve first cell
        if sec_cycle >= 2:
            grid[0][3] = 6 # Solve second cell
        if sec_cycle >= 3:
            grid[1][1] = 7 # Solve third cell
        if sec_cycle >= 4:
            grid[1][2] = 2 # Solve fourth cell
        if sec_cycle >= 5:
            grid[2][0] = 1 # Solve fifth cell

        cells = []
        board_x, board_y, board_w, board_h = 30, 160, 300, 300
        cell_w = board_w / 9.0
        cell_h = board_h / 9.0

        for r in range(9):
            row_cells = []
            for c in range(9):
                val = grid[r][c]
                row_cells.append({
                    "row": r,
                    "col": c,
                    "value": val if val != 0 else None,
                    "is_empty": val == 0,
                    "box": [
                        int(board_x + c * cell_w),
                        int(board_y + r * cell_h),
                        int(cell_w),
                        int(cell_h)
                    ]
                })
            cells.append(row_cells)

        return {
            "box": [board_x, board_y, board_w, board_h],
            "rows": 9,
            "columns": 9,
            "cells": cells
        }
