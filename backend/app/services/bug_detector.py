"""
BugDetectorService — Automated in-session bug detection for the GameQA AI Platform.

Detects the following categories automatically during a running agent session:
  1. Crash           — ADB logcat FATAL EXCEPTION / ANR / process death
  2. Freeze          — Consecutive identical screencap pixel hashes (no frame change)
  3. Missing Popup   — Victory/Failure state classified but no popup found by CV
  4. Incorrect Reward — Coins drop when they should increase after victory
  5. Hint Not Added  — Hint count unchanged after hint-tap was issued
  6. Coin Not Updated — Coins frozen after N consecutive moves
  7. Impossible Board — Solver finds 0 moves AND no empty cells remain
  8. Animation Missing — Identical successive frames during a transition event
  9. UI Overlap       — Two CV bounding boxes overlap >40%
"""
import io
import os
import time
import hashlib
import logging
import subprocess
import threading
from datetime import datetime
from typing import Dict, Any, List, Optional, Tuple

from app.database.session import SessionLocal
from app.models.bug_report import BugReport
from app.services.ocr_service import LiveOCRService
from app.services.cv_service import LiveCVService
from app.services.board_detector import BoardDetectorService
from app.services.game_state_detector import GameStateDetectorService
from app.services.emulator_detector import EmulatorDetectorService

logger = logging.getLogger(__name__)

# Bug severity map
SEVERITY = {
    "Crash": "critical",
    "Freeze": "critical",
    "Missing Popup": "high",
    "Incorrect Reward": "high",
    "Hint Not Added": "medium",
    "Coin Not Updated": "medium",
    "Impossible Board": "high",
    "Animation Missing": "low",
    "UI Overlap": "low",
}

SCREENSHOT_BASE_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "bug_screenshots"
)


class BugDetectorService:
    _instance = None
    _lock = threading.Lock()

    def __new__(cls):
        with cls._lock:
            if not cls._instance:
                cls._instance = super().__new__(cls)
                cls._instance._initialized = False
        return cls._instance

    def __init__(self):
        if self._initialized:
            return
        self._initialized = True
        self.active_monitors: Dict[str, Dict[str, Any]] = {}
        self.ocr = LiveOCRService()
        self.cv = LiveCVService()
        self.board = BoardDetectorService()
        self.state_detector = GameStateDetectorService()
        self.emulator = EmulatorDetectorService()

    # ─────────────────────────────── Public API ──────────────────────────────

    def start_monitoring(
        self,
        device_id: str,
        test_run_id: Optional[int] = None,
        is_mock: bool = False,
    ) -> Dict[str, Any]:
        if device_id in self.active_monitors and self.active_monitors[device_id]["running"]:
            return {"status": "success", "message": "Bug monitor already running."}

        stop_event = threading.Event()
        bugs: List[Dict[str, Any]] = []

        thread = threading.Thread(
            target=self._run_monitor_loop,
            args=(device_id, test_run_id, is_mock, stop_event, bugs),
            daemon=True,
        )
        self.active_monitors[device_id] = {
            "thread": thread,
            "stop_event": stop_event,
            "bugs": bugs,
            "running": True,
            "test_run_id": test_run_id,
        }
        thread.start()
        logger.info(f"Bug monitor started for device: {device_id}")
        return {"status": "success", "message": "Bug monitor started."}

    def stop_monitoring(self, device_id: str) -> Dict[str, Any]:
        if device_id not in self.active_monitors:
            return {"status": "failed", "error": "No monitor found for this device."}
        m = self.active_monitors[device_id]
        m["stop_event"].set()
        m["running"] = False
        return {"status": "success", "message": "Bug monitor stop signal sent."}

    def get_status(self, device_id: str) -> Dict[str, Any]:
        if device_id not in self.active_monitors:
            return {"running": False, "bugs": [], "bug_count": 0}
        m = self.active_monitors[device_id]
        if not m["thread"].is_alive():
            m["running"] = False
        return {
            "running": m["running"],
            "bugs": m["bugs"],
            "bug_count": len(m["bugs"]),
        }

    # ─────────────────────────── Monitor Loop ────────────────────────────────

    def _run_monitor_loop(
        self,
        device_id: str,
        test_run_id: Optional[int],
        is_mock: bool,
        stop_event: threading.Event,
        bugs: List[Dict[str, Any]],
    ):
        logger.info(f"Bug detection loop started [{device_id}] mock={is_mock}")

        # Stateful context shared across checks
        ctx: Dict[str, Any] = {
            "prev_frame_hash": None,
            "prev_frame_hash_2": None,  # two-step for animation check
            "prev_coins": None,
            "prev_hints": None,
            "hint_tap_pending": False,
            "hint_tap_time": 0.0,
            "coins_stable_since": time.time(),
            "moves_since_stable": 0,
            "transition_active": False,
            "last_state": None,
            "freeze_start": None,
            "reported": set(),          # deduplicate within a short window
        }

        check_interval = 3.0  # seconds between full checks

        while not stop_event.is_set():
            try:
                # ── 1. Capture raw screenshot bytes ──────────────────────
                frame_bytes = self._capture_raw_bytes(device_id, is_mock)

                # ── 2. Compute frame hash for freeze / animation checks ──
                frame_hash = hashlib.md5(frame_bytes).hexdigest() if frame_bytes else None

                # ── 3. Run OCR / CV / State once per cycle ───────────────
                ocr = self.ocr.extract_game_metrics(device_id, is_mock)
                cv_elems = self.cv.detect_ui_elements(device_id, is_mock)
                state_data = self.state_detector.detect_game_state(device_id, is_mock)
                board_data = self.board.detect_puzzle_board(device_id, is_mock)

                current_state = state_data.get("state", "Unknown")

                detected_bugs: List[Dict[str, Any]] = []

                # ── Check 1: Crash ────────────────────────────────────────
                crash_bug = self._check_crash(device_id, is_mock)
                if crash_bug:
                    detected_bugs.append(crash_bug)

                # ── Check 2: Freeze ───────────────────────────────────────
                freeze_bug = self._check_freeze(frame_hash, ctx)
                if freeze_bug:
                    detected_bugs.append(freeze_bug)

                # ── Check 3: Missing Popup ───────────────────────────────
                popup_bug = self._check_missing_popup(current_state, cv_elems, ctx)
                if popup_bug:
                    detected_bugs.append(popup_bug)

                # ── Check 4: Incorrect Reward ────────────────────────────
                reward_bug = self._check_incorrect_reward(ocr, current_state, ctx)
                if reward_bug:
                    detected_bugs.append(reward_bug)

                # ── Check 5: Hint Not Added ──────────────────────────────
                hint_bug = self._check_hint_not_added(ocr, ctx)
                if hint_bug:
                    detected_bugs.append(hint_bug)

                # ── Check 6: Coin Not Updated ────────────────────────────
                coin_bug = self._check_coin_not_updated(ocr, ctx)
                if coin_bug:
                    detected_bugs.append(coin_bug)

                # ── Check 7: Impossible Board ────────────────────────────
                board_bug = self._check_impossible_board(board_data, current_state)
                if board_bug:
                    detected_bugs.append(board_bug)

                # ── Check 8: Animation Missing ───────────────────────────
                anim_bug = self._check_animation_missing(frame_hash, current_state, ctx)
                if anim_bug:
                    detected_bugs.append(anim_bug)

                # ── Check 9: UI Overlap ───────────────────────────────────
                overlap_bug = self._check_ui_overlap(cv_elems)
                if overlap_bug:
                    detected_bugs.append(overlap_bug)

                # ── Persist all detected bugs ─────────────────────────────
                for bug in detected_bugs:
                    dedup_key = f"{bug['bug_type']}:{bug['description'][:40]}"
                    if dedup_key in ctx["reported"]:
                        continue
                    ctx["reported"].add(dedup_key)

                    # Auto-capture screenshot
                    screenshot_path, screenshot_url = self._capture_screenshot(
                        device_id, bug["bug_type"], frame_bytes
                    )
                    bug["screenshot_path"] = screenshot_path
                    bug["screenshot_url"] = screenshot_url
                    bug["detected_at"] = datetime.utcnow().isoformat()

                    # Save to DB
                    self._save_bug_report(device_id, test_run_id, bug)

                    # Append to live feed list (newest first)
                    bugs.insert(0, bug)
                    logger.warning(
                        f"[BUG] {bug['bug_type']} ({bug['severity']}) — {bug['description']}"
                    )

                # ── Advance context state ─────────────────────────────────
                ctx["prev_frame_hash_2"] = ctx["prev_frame_hash"]
                ctx["prev_frame_hash"] = frame_hash
                ctx["last_state"] = current_state

                # Clear dedupe set every 60 s to allow re-reporting
                if int(time.time()) % 60 < check_interval:
                    ctx["reported"].clear()

            except Exception as e:
                logger.error(f"Bug monitor loop error [{device_id}]: {e}")

            stop_event.wait(check_interval)

        self.active_monitors[device_id]["running"] = False
        logger.info(f"Bug detection loop terminated [{device_id}]")

    # ─────────────────────── Individual Checkers ─────────────────────────────

    def _check_crash(self, device_id: str, is_mock: bool) -> Optional[Dict[str, Any]]:
        """Check ADB logcat for crash / ANR / fatal exception signals."""
        if is_mock:
            # Mock: simulate a rare crash at a specific timestamp
            if int(time.time()) % 120 == 0:
                return self._make_bug(
                    "Crash",
                    "Mock fatal exception: NullPointerException in RenderingEngine.reloadResources",
                    {"logcat_line": "FATAL EXCEPTION: main — NullPointerException"},
                )
            return None

        if not self.emulator.adb_path:
            return None

        try:
            result = subprocess.run(
                [self.emulator.adb_path, "-s", device_id, "logcat", "-d", "-t", "100"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=5,
            )
            logcat = result.stdout.decode("utf-8", errors="ignore")
            crash_signals = [
                "FATAL EXCEPTION",
                "ANR in",
                "Application Not Responding",
                "Process: com.",
                "java.lang.RuntimeException",
                "ActivityManager: Force finishing activity",
            ]
            for line in logcat.splitlines():
                for signal in crash_signals:
                    if signal in line:
                        return self._make_bug(
                            "Crash",
                            f"ADB logcat crash signal detected: {line.strip()[:120]}",
                            {"logcat_line": line.strip()},
                        )
        except Exception as e:
            logger.debug(f"Crash check logcat error: {e}")
        return None

    def _check_freeze(
        self, frame_hash: Optional[str], ctx: Dict[str, Any]
    ) -> Optional[Dict[str, Any]]:
        """Detect freeze: identical frame hash for 3+ consecutive checks (~9 s)."""
        if frame_hash is None:
            return None

        if frame_hash == ctx["prev_frame_hash"] == ctx["prev_frame_hash_2"]:
            if ctx["freeze_start"] is None:
                ctx["freeze_start"] = time.time()
            elapsed = time.time() - ctx["freeze_start"]
            if elapsed >= 9.0:
                return self._make_bug(
                    "Freeze",
                    f"Screen frozen for {int(elapsed)}s — no pixel change detected across 3 consecutive frames.",
                    {"frame_hash": frame_hash, "frozen_seconds": int(elapsed)},
                )
        else:
            ctx["freeze_start"] = None
        return None

    def _check_missing_popup(
        self,
        current_state: str,
        cv_elems: List[Dict],
        ctx: Dict[str, Any],
    ) -> Optional[Dict[str, Any]]:
        """Detect Victory/Failure classified but no popup overlay found by CV."""
        if current_state not in ("Victory", "Failure"):
            return None

        popup_labels = {"Victory", "Failure", "Reward Popup"}
        found_popup = any(e["label"] in popup_labels for e in cv_elems)

        if not found_popup:
            return self._make_bug(
                "Missing Popup",
                f"State classified as '{current_state}' but no matching popup envelope detected by CV.",
                {"classified_state": current_state, "cv_labels": [e["label"] for e in cv_elems]},
            )
        return None

    def _check_incorrect_reward(
        self,
        ocr: Dict[str, Any],
        current_state: str,
        ctx: Dict[str, Any],
    ) -> Optional[Dict[str, Any]]:
        """Detect coins value decreasing immediately after a Victory/Reward state."""
        coins_str = str(ocr.get("coins", "0")).replace(",", "")
        digits = [c for c in coins_str if c.isdigit()]
        if not digits:
            return None
        current_coins = int("".join(digits))

        prev = ctx.get("prev_coins")
        ctx["prev_coins"] = current_coins

        if (
            prev is not None
            and current_state in ("Victory", "Reward Popup")
            and current_coins < prev
        ):
            drop = prev - current_coins
            return self._make_bug(
                "Incorrect Reward",
                f"Coins dropped by {drop} (from {prev} → {current_coins}) during a '{current_state}' state — expected increase.",
                {"prev_coins": prev, "current_coins": current_coins, "state": current_state},
            )
        return None

    def _check_hint_not_added(
        self, ocr: Dict[str, Any], ctx: Dict[str, Any]
    ) -> Optional[Dict[str, Any]]:
        """Detect if hints count unchanged >5 s after a hint tap was issued."""
        hints_str = str(ocr.get("hints", "N/A"))
        digits = [c for c in hints_str if c.isdigit()]
        current_hints = int(digits[0]) if digits else None

        prev = ctx.get("prev_hints")
        ctx["prev_hints"] = current_hints

        # Signal a pending check when count drops (agent used a hint)
        if prev is not None and current_hints is not None and current_hints < prev:
            ctx["hint_tap_pending"] = True
            ctx["hint_tap_time"] = time.time()

        if (
            ctx["hint_tap_pending"]
            and current_hints is not None
            and prev is not None
            and current_hints == prev
            and (time.time() - ctx["hint_tap_time"]) > 5.0
        ):
            ctx["hint_tap_pending"] = False
            return self._make_bug(
                "Hint Not Added",
                f"Hint count ({current_hints}) unchanged 5 s after a hint-tap event — hint may not have been applied.",
                {"expected_hint_change": True, "hint_count": current_hints},
            )
        return None

    def _check_coin_not_updated(
        self, ocr: Dict[str, Any], ctx: Dict[str, Any]
    ) -> Optional[Dict[str, Any]]:
        """Detect coins frozen for >30 s while moves are being made."""
        coins_str = str(ocr.get("coins", "0")).replace(",", "")
        digits = [c for c in coins_str if c.isdigit()]
        current_coins = int("".join(digits)) if digits else None

        prev = ctx.get("prev_coins_stable")
        if prev is None:
            ctx["prev_coins_stable"] = current_coins
            ctx["coins_stable_since"] = time.time()
            ctx["moves_since_stable"] = 0
            return None

        if current_coins != prev:
            # Coins changed — reset stable timer
            ctx["prev_coins_stable"] = current_coins
            ctx["coins_stable_since"] = time.time()
            ctx["moves_since_stable"] = 0
        else:
            ctx["moves_since_stable"] += 1
            elapsed = time.time() - ctx["coins_stable_since"]
            if elapsed > 30.0 and ctx["moves_since_stable"] >= 5:
                # Reset to avoid re-reporting immediately
                ctx["coins_stable_since"] = time.time()
                ctx["moves_since_stable"] = 0
                return self._make_bug(
                    "Coin Not Updated",
                    f"Coins value ({current_coins}) unchanged for {int(elapsed)}s despite {ctx['moves_since_stable']} solver cycles.",
                    {"coins": current_coins, "stable_seconds": int(elapsed)},
                )
        return None

    def _check_impossible_board(
        self, board_data: Dict[str, Any], current_state: str
    ) -> Optional[Dict[str, Any]]:
        """Detect impossible board: no empty cells AND no valid match pairs found."""
        if current_state != "Gameplay":
            return None

        cells_grid = board_data.get("cells", [])
        if not cells_grid:
            return None

        flat = [cell for row in cells_grid for cell in row]
        empty_count = sum(1 for c in flat if c.get("is_empty", True))
        active_cells = [c for c in flat if not c.get("is_empty") and c.get("value") is not None]

        # Check for any valid move (equal or sum-to-10)
        has_move = False
        for i in range(len(active_cells) - 1):
            v1 = active_cells[i]["value"]
            v2 = active_cells[i + 1]["value"]
            if v1 == v2 or (v1 + v2) == 10:
                has_move = True
                break

        if not has_move and empty_count == 0 and len(active_cells) > 0:
            return self._make_bug(
                "Impossible Board",
                f"Board has {len(active_cells)} active cells, 0 empty cells, and 0 valid match pairs — no solver escape possible.",
                {
                    "active_cells": len(active_cells),
                    "empty_cells": empty_count,
                    "board_box": board_data.get("box"),
                },
            )
        return None

    def _check_animation_missing(
        self,
        frame_hash: Optional[str],
        current_state: str,
        ctx: Dict[str, Any],
    ) -> Optional[Dict[str, Any]]:
        """Detect animation missing: identical frames during a known transition event."""
        transition_states = {"Loading Screen", "Victory", "Failure", "Reward Popup"}
        was_transition = ctx.get("last_state") in transition_states

        if not was_transition:
            ctx["transition_active"] = current_state in transition_states
            return None

        # During or just after a transition: frames should differ
        if (
            frame_hash is not None
            and frame_hash == ctx["prev_frame_hash"]
            and frame_hash == ctx["prev_frame_hash_2"]
            and was_transition
        ):
            return self._make_bug(
                "Animation Missing",
                f"Identical frames detected during '{ctx['last_state']}' transition — expected screen animation is absent.",
                {"transition_state": ctx["last_state"], "frame_hash": frame_hash},
            )
        return None

    def _check_ui_overlap(
        self, cv_elems: List[Dict[str, Any]]
    ) -> Optional[Dict[str, Any]]:
        """Detect UI overlap: two CV bounding boxes share >40% intersection area."""
        for i in range(len(cv_elems)):
            for j in range(i + 1, len(cv_elems)):
                e1 = cv_elems[i]
                e2 = cv_elems[j]
                iou = self._compute_iou(e1.get("box", []), e2.get("box", []))
                if iou > 0.40:
                    return self._make_bug(
                        "UI Overlap",
                        f"UI Overlap detected between '{e1['label']}' and '{e2['label']}' (IoU={iou:.0%}).",
                        {
                            "element_a": e1["label"],
                            "element_b": e2["label"],
                            "iou": round(iou, 3),
                            "box_a": e1.get("box"),
                            "box_b": e2.get("box"),
                        },
                    )
        return None

    # ────────────────────────── Utilities ────────────────────────────────────

    def _make_bug(
        self,
        bug_type: str,
        description: str,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        return {
            "bug_type": bug_type,
            "severity": SEVERITY.get(bug_type, "medium"),
            "description": description,
            "metadata_json": metadata or {},
            "screenshot_path": None,
            "screenshot_url": None,
            "detected_at": datetime.utcnow().isoformat(),
        }

    def _capture_raw_bytes(self, device_id: str, is_mock: bool) -> Optional[bytes]:
        """Return raw PNG bytes from ADB screencap or a dummy payload in mock mode."""
        if is_mock:
            # Return a minimal fake PNG payload so hash comparisons work
            t_bucket = int(time.time() / 3)  # changes every 3 s in mock
            return f"MOCK_FRAME_{device_id}_{t_bucket}".encode()

        if not self.emulator.adb_path:
            return None
        try:
            res = subprocess.run(
                [self.emulator.adb_path, "-s", device_id, "exec-out", "screencap", "-p"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=6,
            )
            if res.returncode == 0 and len(res.stdout) > 0:
                return res.stdout
        except Exception as e:
            logger.debug(f"screencap bytes error [{device_id}]: {e}")
        return None

    def _capture_screenshot(
        self,
        device_id: str,
        bug_type: str,
        frame_bytes: Optional[bytes],
    ) -> Tuple[Optional[str], Optional[str]]:
        """Save screenshot PNG to disk and return (abs_path, api_url)."""
        if not frame_bytes:
            return None, None
        try:
            safe_device = device_id.replace(":", "_").replace("-", "_")
            safe_bug = bug_type.replace(" ", "_").lower()
            ts = datetime.utcnow().strftime("%Y%m%d_%H%M%S_%f")
            filename = f"{safe_bug}_{ts}.png"
            folder = os.path.join(SCREENSHOT_BASE_DIR, safe_device)
            os.makedirs(folder, exist_ok=True)
            abs_path = os.path.join(folder, filename)

            # Only write real PNG bytes; mock payloads are text — write as-is for preview
            with open(abs_path, "wb") as f:
                f.write(frame_bytes)

            api_url = f"/api/bugs/screenshot/{safe_device}/{filename}"
            return abs_path, api_url
        except Exception as e:
            logger.error(f"Screenshot save error: {e}")
            return None, None

    def _save_bug_report(
        self,
        device_id: str,
        test_run_id: Optional[int],
        bug: Dict[str, Any],
    ):
        """Insert a BugReport row into PostgreSQL."""
        db = SessionLocal()
        try:
            row = BugReport(
                test_run_id=test_run_id,
                device_id=device_id,
                bug_type=bug["bug_type"],
                severity=bug["severity"],
                description=bug["description"],
                screenshot_path=bug.get("screenshot_path"),
                screenshot_url=bug.get("screenshot_url"),
                metadata_json=bug.get("metadata_json"),
                detected_at=datetime.utcnow(),
            )
            db.add(row)
            db.commit()
            db.refresh(row)
            bug["id"] = row.id  # back-fill the generated ID
        except Exception as e:
            logger.error(f"Failed to save bug report to DB: {e}")
            db.rollback()
        finally:
            db.close()

    @staticmethod
    def _compute_iou(box_a: List, box_b: List) -> float:
        """Compute Intersection-over-Union for two [x, y, w, h] boxes."""
        if len(box_a) < 4 or len(box_b) < 4:
            return 0.0
        ax1, ay1, aw, ah = box_a[0], box_a[1], box_a[2], box_a[3]
        bx1, by1, bw, bh = box_b[0], box_b[1], box_b[2], box_b[3]
        ax2, ay2 = ax1 + aw, ay1 + ah
        bx2, by2 = bx1 + bw, by1 + bh

        ix1 = max(ax1, bx1)
        iy1 = max(ay1, by1)
        ix2 = min(ax2, bx2)
        iy2 = min(ay2, by2)

        if ix2 <= ix1 or iy2 <= iy1:
            return 0.0

        inter = (ix2 - ix1) * (iy2 - iy1)
        union = aw * ah + bw * bh - inter
        return inter / union if union > 0 else 0.0
