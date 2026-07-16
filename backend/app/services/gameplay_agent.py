import re
import time
import logging
import threading
from datetime import datetime
from typing import Dict, Any, List, Optional, Tuple

from app.database.session import SessionLocal
from app.models.game import Game
from app.models.test_run import TestRun

from app.services.board_detector import BoardDetectorService
from app.services.game_state_detector import GameStateDetectorService
from app.services.input_automation import InputAutomationService
from app.services.cv_service import LiveCVService
from app.services.ocr_service import LiveOCRService

logger = logging.getLogger(__name__)

class GameplayAgentService:
    _instance = None
    _lock = threading.Lock()

    def __new__(cls, *args, **kwargs):
        with cls._lock:
            if not cls._instance:
                cls._instance = super(GameplayAgentService, cls).__new__(cls)
                cls._instance.active_runs = {}
        return cls._instance

    def __init__(self):
        # Prevent re-initialization inside singleton
        if hasattr(self, "_initialized"):
            return
        self._initialized = True
        self.board_detector = BoardDetectorService()
        self.state_detector = GameStateDetectorService()
        self.input_automation = InputAutomationService()
        self.cv_service = LiveCVService()
        self.ocr_service = LiveOCRService()

    def start_agent(self, device_id: str, is_mock: bool = False) -> Dict[str, Any]:
        """
        Spawns a background thread solving Number Match puzzle iterations.
        """
        if device_id in self.active_runs and self.active_runs[device_id]["running"]:
            return {"status": "success", "message": "Gameplay agent is already executing."}

        stop_event = threading.Event()
        logs = [{"time": self._get_time(), "text": "AI Gameplay Agent initialized.", "level": "info"}]
        
        thread = threading.Thread(
            target=self._run_loop,
            args=(device_id, stop_event, logs, is_mock),
            daemon=True
        )
        
        self.active_runs[device_id] = {
            "thread": thread,
            "stop_event": stop_event,
            "logs": logs,
            "running": True
        }
        thread.start()
        
        return {"status": "success", "message": "AI gameplay thread started successfully."}

    def stop_agent(self, device_id: str) -> Dict[str, Any]:
        """
        Sends abort signal to the running agent thread.
        """
        if device_id not in self.active_runs:
            return {"status": "failed", "error": "No executing agent found for this device."}
            
        run = self.active_runs[device_id]
        run["stop_event"].set()
        run["running"] = False
        run["logs"].insert(0, {"time": self._get_time(), "text": "AI Gameplay Agent stopped by user request.", "level": "warning"})
        
        return {"status": "success", "message": "AI gameplay thread stop signal sent."}

    def get_agent_status(self, device_id: str) -> Dict[str, Any]:
        """
        Retrieves running flags and operations logs.
        """
        if device_id not in self.active_runs:
            return {"status": "idle", "logs": []}
        
        run = self.active_runs[device_id]
        # Check if thread is dead
        if not run["thread"].is_alive():
            run["running"] = False
            
        return {
            "status": "running" if run["running"] else "idle",
            "logs": run["logs"]
        }

    def _get_time(self) -> str:
        return time.strftime("%H:%M:%S")

    def _run_loop(self, device_id: str, stop_event: threading.Event, logs: List[Dict[str, Any]], is_mock: bool):
        logger.info(f"AI Gameplay loop started for device: {device_id} (is_mock={is_mock})")
        
        # 1. Initialize Database Session
        db = SessionLocal()
        test_run_id = None
        
        try:
            # Query or build default Game index row to prevent foreign key errors
            game = db.query(Game).first()
            if not game:
                game = Game(
                    name="Number Match Puzzle",
                    package_name="com.easybrain.number.match",
                    version="1.0.0",
                    size="45MB",
                    status="active"
                )
                db.add(game)
                db.commit()
                db.refresh(game)
            
            # Create a new TestRun row in PostgreSQL database
            test_run = TestRun(
                game_id=game.id,
                status="running",
                device_model=f"AVD {device_id}",
                start_time=datetime.utcnow(),
                created_at=datetime.utcnow()
            )
            db.add(test_run)
            db.commit()
            db.refresh(test_run)
            test_run_id = test_run.id
            logger.info(f"Registered TestRun in PostgreSQL: ID={test_run_id}")
            
        except Exception as e:
            logger.error(f"Failed to record starting TestRun in database: {e}")

        # Initialize tracking metrics
        level = 1
        hint_usage = 0
        add_row_usage = 0
        moves = 0
        coins_earned = 0
        coins_spent = 0
        daily_reward = None
        daily_challenge = None
        milestone_reward = None
        current_coins = None

        last_board_state = None
        stuck_cycles = 0

        # Fallback button coordinates on standard 360x640 scaling
        hint_coords = (70, 480)
        add_row_coords = (180, 480)

        try:
            while not stop_event.is_set():
                time.sleep(2.5) # Loop sleep interval

                # 2. Check Game State
                state_data = self.state_detector.detect_game_state(device_id, is_mock)
                current_state = state_data["state"]
                
                logs.insert(0, {
                    "time": self._get_time(),
                    "text": f"Screen State classified: '{current_state}' (confidence: {int(state_data['confidence']*100)}%)",
                    "level": "info"
                })

                # Check state terminal rules
                if current_state == "Victory":
                    logs.insert(0, {"time": self._get_time(), "text": "Victory screen detected. Solved puzzle!", "level": "success"})
                    break
                elif current_state == "Failure":
                    logs.insert(0, {"time": self._get_time(), "text": "Failure / Game Over screen detected.", "level": "error"})
                    break
                elif current_state == "Ads":
                    logs.insert(0, {"time": self._get_time(), "text": "Ad active. Waiting...", "level": "warning"})
                    time.sleep(3.0)
                    continue
                elif current_state == "Pause":
                    logs.insert(0, {"time": self._get_time(), "text": "Game paused. Tapping Resume...", "level": "warning"})
                    self.input_automation.tap(device_id, 180, 320, is_mock)
                    continue
                elif current_state == "Loading Screen":
                    logs.insert(0, {"time": self._get_time(), "text": "Loading content...", "level": "info"})
                    continue
                elif current_state == "Home Screen":
                    logs.insert(0, {"time": self._get_time(), "text": "Home screen active. Tapping Play...", "level": "info"})
                    self.input_automation.tap(device_id, 180, 420, is_mock)
                    continue

                # 3. Fetch Live OCR Stats
                ocr_metrics = self.ocr_service.extract_game_metrics(device_id, is_mock)
                if ocr_metrics:
                    # Parse Level value
                    lvl_str = ocr_metrics.get("level", "1")
                    lvl_nums = re.findall(r"\d+", lvl_str)
                    if lvl_nums:
                        level = int(lvl_nums[0])

                    # Parse rewards & challenges details
                    daily_reward = ocr_metrics.get("daily_reward")
                    daily_challenge = ocr_metrics.get("daily_challenge")
                    milestone_reward = ocr_metrics.get("milestone_reward")

                    # Track coins diffs
                    coins_str = ocr_metrics.get("coins", "0")
                    c_nums = re.findall(r"\d+", coins_str.replace(",", ""))
                    if c_nums:
                        c_val = int(c_nums[0])
                        if current_coins is not None:
                            diff = c_val - current_coins
                            if diff > 0:
                                coins_earned += diff
                            elif diff < 0:
                                coins_spent += abs(diff)
                        current_coins = c_val

                # 4. Fetch Puzzle Board Grid
                board_data = self.board_detector.detect_puzzle_board(device_id, is_mock)
                cells = board_data.get("cells", [])

                if not cells or len(cells) < 9:
                    logs.insert(0, {"time": self._get_time(), "text": "Could not parse grid cells. Retrying...", "level": "warning"})
                    stuck_cycles += 1
                    if stuck_cycles >= 6:
                        logs.insert(0, {"time": self._get_time(), "text": "Freeze detected. Stopping agent.", "level": "error"})
                        break
                    continue

                # Compare state signature to track screen freezes
                flat_state_sig = []
                for r in range(9):
                    for c in range(9):
                        flat_state_sig.append(str(cells[r][c]["value"] or 0))
                board_signature = "-".join(flat_state_sig)

                if board_signature == last_board_state:
                    stuck_cycles += 1
                    logs.insert(0, {"time": self._get_time(), "text": f"Grid signature unchanged. Stuck count: {stuck_cycles}/5", "level": "warning"})
                    if stuck_cycles >= 5:
                        logs.insert(0, {"time": self._get_time(), "text": "Freeze confirmed. Halting solver agent.", "level": "error"})
                        break
                else:
                    stuck_cycles = 0
                    last_board_state = board_signature

                # 5. Scan valid match moves
                move = self._find_valid_move(cells)
                
                if move:
                    cell1, cell2 = move
                    v1, r1, c1 = cell1["value"], cell1["row"], cell1["col"]
                    v2, r2, c2 = cell2["value"], cell2["row"], cell2["col"]
                    
                    logs.insert(0, {
                        "time": self._get_time(),
                        "text": f"Found Match: {v1} at ({r1+1},{c1+1}) and {v2} at ({r2+1},{c2+1})",
                        "level": "success"
                    })

                    # Solve coordinates
                    cx1 = cell1["box"][0] + cell1["box"][2] / 2.0
                    cy1 = cell1["box"][1] + cell1["box"][3] / 2.0
                    cx2 = cell2["box"][0] + cell2["box"][2] / 2.0
                    cy2 = cell2["box"][1] + cell2["box"][3] / 2.0

                    self.input_automation.tap(device_id, cx1, cy1, is_mock)
                    time.sleep(0.35)
                    self.input_automation.tap(device_id, cx2, cy2, is_mock)
                    
                    # Update solver stats
                    moves += 1
                    
                else:
                    # No moves found -> Tap Add Row
                    logs.insert(0, {
                        "time": self._get_time(),
                        "text": "No valid matches found on board. Tapping 'Add Row'...",
                        "level": "info"
                    })
                    
                    cx, cy = add_row_coords
                    cv_elems = self.cv_service.detect_ui_elements(device_id, is_mock)
                    for el in cv_elems:
                        if el["label"] == "Add Row":
                            box = el["box"]
                            cx = box[0] + box[2] / 2.0
                            cy = box[1] + box[3] / 2.0
                            break

                    self.input_automation.tap(device_id, cx, cy, is_mock)
                    add_row_usage += 1

                    # Request hint fallback if stuck
                    if stuck_cycles >= 2:
                        logs.insert(0, {
                            "time": self._get_time(),
                            "text": "Stuck condition detected. Triggering 'Hint'...",
                            "level": "warning"
                        })
                        hx, hy = hint_coords
                        for el in cv_elems:
                            if el["label"] == "Hint Button":
                              box = el["box"]
                              hx = box[0] + box[2] / 2.0
                              hy = box[1] + box[3] / 2.0
                              break
                        self.input_automation.tap(device_id, hx, hy, is_mock)
                        hint_usage += 1

                # 6. Periodically update stats in PostgreSQL DB
                if test_run_id:
                    try:
                        db_tr = db.query(TestRun).filter(TestRun.id == test_run_id).first()
                        if db_tr:
                            db_tr.level = level
                            db_tr.hint_usage = hint_usage
                            db_tr.add_row_usage = add_row_usage
                            db_tr.moves = moves
                            db_tr.steps_executed = moves
                            db_tr.coins_earned = coins_earned
                            db_tr.coins_spent = coins_spent
                            db_tr.daily_reward = daily_reward
                            db_tr.daily_challenge = daily_challenge
                            db_tr.milestone_reward = milestone_reward
                            
                            # Update duration
                            cur_time = datetime.utcnow()
                            db_tr.end_time = cur_time
                            db_tr.time_taken = int((cur_time - db_tr.start_time).total_seconds())
                            db_tr.duration_seconds = db_tr.time_taken
                            
                            db.commit()
                    except Exception as e:
                        logger.error(f"Error saving intermediate stats in loop: {e}")
                        db.rollback()

        except Exception as e:
            logger.error(f"AI Gameplay Agent loop crash: {e}")
            if test_run_id:
                try:
                    db_tr = db.query(TestRun).filter(TestRun.id == test_run_id).first()
                    if db_tr:
                        db_tr.status = "failed"
                        db_tr.logs_json = {"error": f"Agent crashed: {str(e)}"}
                        db.commit()
                except:
                    pass

        # 7. Finalize and record stats in PostgreSQL DB on loop exit
        if test_run_id:
            try:
                db_tr = db.query(TestRun).filter(TestRun.id == test_run_id).first()
                if db_tr:
                    db_tr.level = level
                    db_tr.hint_usage = hint_usage
                    db_tr.add_row_usage = add_row_usage
                    db_tr.moves = moves
                    db_tr.steps_executed = moves
                    db_tr.coins_earned = coins_earned
                    db_tr.coins_spent = coins_spent
                    db_tr.daily_reward = daily_reward
                    db_tr.daily_challenge = daily_challenge
                    db_tr.milestone_reward = milestone_reward
                    
                    # Final timestamps
                    final_time = datetime.utcnow()
                    db_tr.end_time = final_time
                    db_tr.completed_at = final_time
                    db_tr.time_taken = int((final_time - db_tr.start_time).total_seconds())
                    db_tr.duration_seconds = db_tr.time_taken
                    
                    # Final status
                    db_tr.status = "completed" if current_state == "Victory" else "failed"
                    
                    db.commit()
                    logger.info(f"Finalized and saved TestRun statistics: ID={test_run_id}")
            except Exception as e:
                logger.error(f"Failed to commit final TestRun logs: {e}")
            finally:
                db.close()

        self.active_runs[device_id]["running"] = False
        logger.info(f"AI Gameplay loop terminated for device: {device_id}")

    def _find_valid_move(self, cells: List[List[Dict[str, Any]]]) -> Optional[Tuple[Dict[str, Any], Dict[str, Any]]]:
        """
        Ten Pair / Number Match Solver rules:
        Finds pairs that are adjacent (horizontally or vertically) and equal or summing to 10.
        """
        # Flatten non-empty cells
        flat_cells = []
        for r in range(9):
            for c in range(9):
                cell = cells[r][c]
                if not cell["is_empty"] and cell["value"] is not None:
                    flat_cells.append(cell)

        # 1. Check Horizontal Adjacency (Consecutive items in flat list)
        for i in range(len(flat_cells) - 1):
            c1 = flat_cells[i]
            c2 = flat_cells[i + 1]
            if self._is_match(c1["value"], c2["value"]):
                return (c1, c2)

        # 2. Check Vertical Adjacency
        # Group active cells by column index
        cols_cells = {c: [] for c in range(9)}
        for cell in flat_cells:
            cols_cells[cell["col"]].append(cell)

        for col, col_cells in cols_cells.items():
            for i in range(len(col_cells) - 1):
                c1 = col_cells[i]
                c2 = col_cells[i + 1]
                if self._is_match(c1["value"], c2["value"]):
                    return (c1, c2)

        return None

    def _is_match(self, v1: int, v2: int) -> bool:
        return (v1 == v2) or (v1 + v2 == 10)
