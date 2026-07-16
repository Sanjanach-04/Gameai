"""
DifficultyAnalyzerService — Classifies level difficulty from gameplay session metrics.

Classification inputs (from TestRun rows):
  - completion_time  : seconds to finish the level
  - hints_used       : number of hint assists triggered
  - add_row_usage    : number of add-row button presses
  - retries          : how many times the level was restarted
  - moves            : total solved cell-pair matches

Classification output:
  Very Easy | Easy | Medium | Hard | Very Hard

Algorithm:
  Each metric is normalized to a [0, 1] difficulty contribution using
  hand-tuned reference ranges derived from typical Number Match gameplay.
  A weighted sum produces a final difficulty score in [0, 1], which is
  then bucketed into 5 labels.
"""

import logging
import math
from typing import Dict, Any, List, Optional
from datetime import datetime

from app.database.session import SessionLocal
from app.models.test_run import TestRun

logger = logging.getLogger(__name__)

# ── Difficulty label definitions ──────────────────────────────────────────────

DIFFICULTY_LABELS = ["Very Easy", "Easy", "Medium", "Hard", "Very Hard"]

LABEL_CONFIG = {
    "Very Easy": {
        "color": "#10b981",  # emerald
        "score_range": (0.0, 0.20),
        "description": "Level is trivially solvable with minimal effort.",
    },
    "Easy": {
        "color": "#3b82f6",  # blue
        "score_range": (0.20, 0.40),
        "description": "Level is straightforward; experienced players solve quickly.",
    },
    "Medium": {
        "color": "#f59e0b",  # amber
        "score_range": (0.40, 0.60),
        "description": "Moderate challenge; some hints or extra rows expected.",
    },
    "Hard": {
        "color": "#f97316",  # orange
        "score_range": (0.60, 0.80),
        "description": "Challenging level; significant hints and retries typical.",
    },
    "Very Hard": {
        "color": "#ef4444",  # red
        "score_range": (0.80, 1.01),
        "description": "Extremely difficult; most sessions require many retries and hints.",
    },
}

# ── Metric reference ranges (min → trivial, max → hardest observed) ──────────

METRIC_RANGES = {
    "completion_time": {"min": 20, "max": 600},   # seconds
    "hints_used":      {"min": 0,  "max": 10},
    "add_row_usage":   {"min": 0,  "max": 15},
    "retries":         {"min": 0,  "max": 5},
    "moves":           {"min": 10, "max": 120},   # higher moves → harder
}

# ── Feature weights (must sum to 1.0) ────────────────────────────────────────

WEIGHTS = {
    "completion_time": 0.30,
    "hints_used":      0.25,
    "add_row_usage":   0.20,
    "retries":         0.15,
    "moves":           0.10,
}


class DifficultyAnalyzerService:

    # ── Public API ────────────────────────────────────────────────────────────

    def analyze_session(
        self,
        completion_time: int,
        hints_used: int,
        add_row_usage: int,
        retries: int,
        moves: int,
        level: Optional[int] = None,
    ) -> Dict[str, Any]:
        """
        Score a single gameplay session and return its difficulty classification.
        """
        score, contributions = self._compute_score(
            completion_time, hints_used, add_row_usage, retries, moves
        )
        label = self._classify(score)
        cfg = LABEL_CONFIG[label]

        return {
            "label": label,
            "score": round(score, 4),
            "score_pct": round(score * 100, 1),
            "color": cfg["color"],
            "description": cfg["description"],
            "level": level,
            "inputs": {
                "completion_time": completion_time,
                "hints_used": hints_used,
                "add_row_usage": add_row_usage,
                "retries": retries,
                "moves": moves,
            },
            "contributions": contributions,
        }

    def analyze_from_test_run_id(self, test_run_id: int) -> Dict[str, Any]:
        """
        Load a TestRun row from PostgreSQL and run difficulty analysis on it.
        """
        db = SessionLocal()
        try:
            run = db.query(TestRun).filter(TestRun.id == test_run_id).first()
            if not run:
                return {"error": f"TestRun #{test_run_id} not found."}

            return self.analyze_session(
                completion_time=run.time_taken or 0,
                hints_used=run.hint_usage or 0,
                add_row_usage=run.add_row_usage or 0,
                retries=run.retries or 0,
                moves=run.moves or 0,
                level=run.level,
            )
        finally:
            db.close()

    def generate_difficulty_report(
        self,
        game_id: Optional[int] = None,
        level: Optional[int] = None,
        limit: int = 200,
    ) -> Dict[str, Any]:
        """
        Aggregate all matching TestRun rows and build a comprehensive difficulty report.
        Returns per-level breakdowns, overall distribution, and trend data.
        """
        db = SessionLocal()
        try:
            q = db.query(TestRun).filter(TestRun.status == "completed")
            if game_id:
                q = q.filter(TestRun.game_id == game_id)
            if level:
                q = q.filter(TestRun.level == level)

            runs = q.order_by(TestRun.level, TestRun.start_time).limit(limit).all()

            if not runs:
                return self._generate_mock_report()

            # Build per-session analyses
            sessions = []
            for run in runs:
                analysis = self.analyze_session(
                    completion_time=run.time_taken or 0,
                    hints_used=run.hint_usage or 0,
                    add_row_usage=run.add_row_usage or 0,
                    retries=run.retries or 0,
                    moves=run.moves or 0,
                    level=run.level,
                )
                analysis["test_run_id"] = run.id
                analysis["started_at"] = run.start_time.isoformat() if run.start_time else None
                sessions.append(analysis)

            return self._build_report(sessions)

        finally:
            db.close()

    def analyze_custom(
        self,
        completion_time: int,
        hints_used: int,
        add_row_usage: int,
        retries: int,
        moves: int,
    ) -> Dict[str, Any]:
        """
        One-shot custom analysis for ad-hoc inputs from the frontend.
        """
        return self.analyze_session(
            completion_time=completion_time,
            hints_used=hints_used,
            add_row_usage=add_row_usage,
            retries=retries,
            moves=moves,
        )

    # ── Scoring Engine ────────────────────────────────────────────────────────

    def _normalize(self, value: float, key: str) -> float:
        """
        Clamp and normalize a metric value to [0, 1] using the reference range table.
        """
        r = METRIC_RANGES[key]
        lo, hi = r["min"], r["max"]
        if hi == lo:
            return 0.0
        normed = (value - lo) / (hi - lo)
        return max(0.0, min(1.0, normed))

    def _compute_score(
        self,
        completion_time: int,
        hints_used: int,
        add_row_usage: int,
        retries: int,
        moves: int,
    ):
        """
        Compute weighted difficulty score and per-feature contributions dict.
        """
        raw = {
            "completion_time": completion_time,
            "hints_used": hints_used,
            "add_row_usage": add_row_usage,
            "retries": retries,
            "moves": moves,
        }
        contributions = {}
        score = 0.0
        for key, weight in WEIGHTS.items():
            n = self._normalize(raw[key], key)
            contribution = round(n * weight, 4)
            contributions[key] = {
                "raw": raw[key],
                "normalized": round(n, 4),
                "weight": weight,
                "contribution": contribution,
            }
            score += contribution

        return round(score, 4), contributions

    def _classify(self, score: float) -> str:
        for label, cfg in LABEL_CONFIG.items():
            lo, hi = cfg["score_range"]
            if lo <= score < hi:
                return label
        return "Very Hard"  # fallback

    # ── Report Builder ────────────────────────────────────────────────────────

    def _build_report(self, sessions: List[Dict[str, Any]]) -> Dict[str, Any]:
        """
        Aggregate per-session analyses into a full report structure.
        """
        # Overall distribution
        distribution: Dict[str, int] = {label: 0 for label in DIFFICULTY_LABELS}
        score_sum = 0.0
        for s in sessions:
            distribution[s["label"]] = distribution.get(s["label"], 0) + 1
            score_sum += s["score"]

        overall_score = round(score_sum / len(sessions), 4) if sessions else 0.0
        overall_label = self._classify(overall_score)

        # Per-level aggregation
        by_level: Dict[int, List[Dict]] = {}
        for s in sessions:
            lvl = s.get("level") or 0
            by_level.setdefault(lvl, []).append(s)

        level_summaries = []
        for lvl in sorted(by_level.keys()):
            lvl_sessions = by_level[lvl]
            avg_score = sum(s["score"] for s in lvl_sessions) / len(lvl_sessions)
            avg_time = sum(s["inputs"]["completion_time"] for s in lvl_sessions) / len(lvl_sessions)
            avg_hints = sum(s["inputs"]["hints_used"] for s in lvl_sessions) / len(lvl_sessions)
            avg_add_row = sum(s["inputs"]["add_row_usage"] for s in lvl_sessions) / len(lvl_sessions)
            avg_retries = sum(s["inputs"]["retries"] for s in lvl_sessions) / len(lvl_sessions)
            avg_moves = sum(s["inputs"]["moves"] for s in lvl_sessions) / len(lvl_sessions)

            lvl_label = self._classify(avg_score)
            lvl_cfg = LABEL_CONFIG[lvl_label]

            level_summaries.append({
                "level": lvl,
                "session_count": len(lvl_sessions),
                "avg_score": round(avg_score, 4),
                "avg_score_pct": round(avg_score * 100, 1),
                "label": lvl_label,
                "color": lvl_cfg["color"],
                "avg_completion_time": round(avg_time, 1),
                "avg_hints": round(avg_hints, 2),
                "avg_add_row": round(avg_add_row, 2),
                "avg_retries": round(avg_retries, 2),
                "avg_moves": round(avg_moves, 1),
            })

        # Metric averages across all sessions
        def avg(key: str) -> float:
            vals = [s["inputs"][key] for s in sessions]
            return round(sum(vals) / len(vals), 2) if vals else 0.0

        return {
            "generated_at": datetime.utcnow().isoformat(),
            "session_count": len(sessions),
            "overall": {
                "label": overall_label,
                "score": overall_score,
                "score_pct": round(overall_score * 100, 1),
                "color": LABEL_CONFIG[overall_label]["color"],
                "description": LABEL_CONFIG[overall_label]["description"],
            },
            "distribution": distribution,
            "averages": {
                "completion_time": avg("completion_time"),
                "hints_used": avg("hints_used"),
                "add_row_usage": avg("add_row_usage"),
                "retries": avg("retries"),
                "moves": avg("moves"),
            },
            "level_breakdown": level_summaries,
            "sessions": sessions,
            "weights": WEIGHTS,
            "metric_ranges": METRIC_RANGES,
        }

    # ── Mock Data ─────────────────────────────────────────────────────────────

    def _generate_mock_report(self) -> Dict[str, Any]:
        """
        Returns a realistic mock report for dev/demo environments.
        """
        import time, random
        random.seed(42)

        mock_sessions = []
        for lvl in range(1, 11):
            for _ in range(random.randint(2, 5)):
                # Harder levels take longer and use more assists
                base = lvl / 10.0
                ct = int(30 + base * 500 + random.gauss(0, 30))
                hu = max(0, int(base * 9 + random.gauss(0, 1.5)))
                ar = max(0, int(base * 13 + random.gauss(0, 2)))
                rt = max(0, int(base * 4 + random.gauss(0, 0.8)))
                mv = max(5, int(20 + base * 80 + random.gauss(0, 10)))
                analysis = self.analyze_session(ct, hu, ar, rt, mv, level=lvl)
                analysis["test_run_id"] = lvl * 10 + _
                analysis["started_at"] = datetime.utcnow().isoformat()
                mock_sessions.append(analysis)

        report = self._build_report(mock_sessions)
        report["is_mock"] = True
        return report
