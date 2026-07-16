"""
APKComparisonService — Side-by-side QA comparison between two game/APK versions.

Compares across 8 dimensions using aggregated TestRun + BugReport data:
  1. Difficulty        — weighted score per level (via DifficultyAnalyzerService)
  2. Completion Time   — avg seconds per session
  3. Coins             — avg earned / spent per session
  4. Hints             — avg hints per session
  5. Add Row           — avg add-row usage per session
  6. Animations        — inferred from CV bug reports (Animation Missing)
  7. Performance       — inferred from Crash + Freeze bugs, avg time stability
  8. Bugs              — total count + by severity breakdown

For each metric, a delta and direction (+improvement / -regression / neutral) is computed.
Auto-generated observations surface key findings.
"""

import logging
import random
from typing import Dict, Any, List, Optional
from datetime import datetime

from app.database.session import SessionLocal
from app.models.game import Game
from app.models.test_run import TestRun
from app.models.bug_report import BugReport
from app.services.difficulty_analyzer import DifficultyAnalyzerService

logger = logging.getLogger(__name__)

analyzer = DifficultyAnalyzerService()


class APKComparisonService:

    # ── Public ────────────────────────────────────────────────────────────────

    def list_games(self) -> List[Dict[str, Any]]:
        """Return all registered games/APKs that have at least one completed session."""
        db = SessionLocal()
        try:
            games = db.query(Game).order_by(Game.created_at.desc()).all()
            result = []
            for g in games:
                session_count = (
                    db.query(TestRun)
                    .filter(TestRun.game_id == g.id, TestRun.status == "completed")
                    .count()
                )
                bug_count = (
                    db.query(BugReport)
                    .join(TestRun, BugReport.test_run_id == TestRun.id, isouter=True)
                    .filter(TestRun.game_id == g.id)
                    .count()
                )
                result.append({
                    "id": g.id,
                    "title": g.title,
                    "version": g.version or "—",
                    "package_name": g.package_name or "—",
                    "game_type": g.game_type,
                    "status": g.status,
                    "session_count": session_count,
                    "bug_count": bug_count,
                    "created_at": g.created_at.isoformat() if g.created_at else "",
                })
            return result
        finally:
            db.close()

    def compare(
        self,
        game_id_a: int,
        game_id_b: int,
        is_mock: bool = False,
    ) -> Dict[str, Any]:
        """
        Run a side-by-side comparison between two game IDs.
        Returns structured data ready for the frontend report renderer.
        """
        if is_mock:
            return self._mock_comparison(game_id_a, game_id_b)

        db = SessionLocal()
        try:
            game_a = db.query(Game).filter(Game.id == game_id_a).first()
            game_b = db.query(Game).filter(Game.id == game_id_b).first()

            if not game_a or not game_b:
                return {"error": "One or both games not found."}

            runs_a = self._get_runs(db, game_id_a)
            runs_b = self._get_runs(db, game_id_b)
            bugs_a = self._get_bugs(db, game_id_a)
            bugs_b = self._get_bugs(db, game_id_b)

            metrics_a = self._compute_metrics(runs_a, bugs_a)
            metrics_b = self._compute_metrics(runs_b, bugs_b)

            return self._build_report(game_a, game_b, metrics_a, metrics_b)
        finally:
            db.close()

    # ── Data Fetchers ─────────────────────────────────────────────────────────

    def _get_runs(self, db, game_id: int) -> list:
        return (
            db.query(TestRun)
            .filter(TestRun.game_id == game_id, TestRun.status == "completed")
            .all()
        )

    def _get_bugs(self, db, game_id: int) -> list:
        return (
            db.query(BugReport)
            .join(TestRun, BugReport.test_run_id == TestRun.id, isouter=True)
            .filter(TestRun.game_id == game_id)
            .all()
        )

    # ── Metric Computation ────────────────────────────────────────────────────

    def _compute_metrics(self, runs: list, bugs: list) -> Dict[str, Any]:
        n = len(runs) or 1

        def avg(attr):
            return sum(getattr(r, attr) or 0 for r in runs) / n

        # Difficulty: aggregate across all sessions
        if runs:
            diff_result = analyzer.analyze_session(
                completion_time=int(avg("time_taken")),
                hints_used=int(avg("hint_usage")),
                add_row_usage=int(avg("add_row_usage")),
                retries=int(avg("retries")),
                moves=int(avg("moves")),
            )
            diff_score = diff_result["score_pct"]
            diff_label = diff_result["label"]
        else:
            diff_score, diff_label = 0.0, "N/A"

        # Bug counts by severity
        by_sev: Dict[str, int] = {}
        for b in bugs:
            by_sev[b.severity] = by_sev.get(b.severity, 0) + 1

        # Animation health: penalise based on Animation Missing + UI Overlap bugs
        anim_bugs = sum(1 for b in bugs if b.bug_type in ("Animation Missing", "UI Overlap"))
        anim_score = max(0.0, 100.0 - anim_bugs * 15)

        # Performance health: penalise crashes and freezes
        perf_bugs = sum(1 for b in bugs if b.bug_type in ("Crash", "Freeze"))
        perf_score = max(0.0, 100.0 - perf_bugs * 20)

        return {
            "session_count": len(runs),
            "difficulty_score": round(diff_score, 1),
            "difficulty_label": diff_label,
            "avg_time": round(avg("time_taken"), 1),
            "avg_coins_earned": round(avg("coins_earned"), 1),
            "avg_coins_spent": round(avg("coins_spent"), 1),
            "avg_hints": round(avg("hint_usage"), 2),
            "avg_add_row": round(avg("add_row_usage"), 2),
            "animation_score": round(anim_score, 1),
            "performance_score": round(perf_score, 1),
            "total_bugs": len(bugs),
            "bugs_by_severity": by_sev,
            "bug_types": self._bug_type_counts(bugs),
        }

    def _bug_type_counts(self, bugs: list) -> Dict[str, int]:
        d: Dict[str, int] = {}
        for b in bugs:
            d[b.bug_type] = d.get(b.bug_type, 0) + 1
        return d

    # ── Report Builder ────────────────────────────────────────────────────────

    def _build_report(
        self,
        game_a, game_b,
        metrics_a: Dict[str, Any],
        metrics_b: Dict[str, Any],
    ) -> Dict[str, Any]:

        def delta(key: str, lower_is_better: bool = False) -> Dict[str, Any]:
            va = metrics_a[key]
            vb = metrics_b[key]
            if isinstance(va, str) or isinstance(vb, str):
                return {"a": va, "b": vb, "delta": None, "winner": None}
            diff = round(vb - va, 2)
            pct = round((diff / va * 100), 1) if va != 0 else None
            # "winner" = which is better (b wins if improved vs a)
            if diff == 0:
                winner = "tie"
            elif lower_is_better:
                winner = "b" if diff < 0 else "a"
            else:
                winner = "b" if diff > 0 else "a"
            return {
                "a": va,
                "b": vb,
                "delta": diff,
                "delta_pct": pct,
                "winner": winner,
                "direction": "improved" if winner == "b" else ("regressed" if winner == "a" else "tie"),
            }

        metrics = {
            "difficulty":        delta("difficulty_score", lower_is_better=True),
            "completion_time":   delta("avg_time", lower_is_better=True),
            "coins_earned":      delta("avg_coins_earned"),
            "coins_spent":       delta("avg_coins_spent", lower_is_better=True),
            "hints":             delta("avg_hints", lower_is_better=True),
            "add_row":           delta("avg_add_row", lower_is_better=True),
            "animation_score":   delta("animation_score"),
            "performance_score": delta("performance_score"),
            "total_bugs":        delta("total_bugs", lower_is_better=True),
        }

        # Score card: how many dimensions did B win?
        b_wins = sum(1 for m in metrics.values() if m.get("winner") == "b")
        a_wins = sum(1 for m in metrics.values() if m.get("winner") == "a")
        ties   = sum(1 for m in metrics.values() if m.get("winner") == "tie")

        observations = self._generate_observations(
            game_a, game_b, metrics_a, metrics_b, metrics
        )

        return {
            "generated_at": datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC"),
            "game_a": {
                "id": game_a.id,
                "title": game_a.title,
                "version": game_a.version or "—",
                "package_name": game_a.package_name or "—",
                "session_count": metrics_a["session_count"],
            },
            "game_b": {
                "id": game_b.id,
                "title": game_b.title,
                "version": game_b.version or "—",
                "package_name": game_b.package_name or "—",
                "session_count": metrics_b["session_count"],
            },
            "scorecard": {
                "a_wins": a_wins,
                "b_wins": b_wins,
                "ties": ties,
                "overall_winner": "b" if b_wins > a_wins else ("a" if a_wins > b_wins else "tie"),
            },
            "metrics": metrics,
            "raw_a": metrics_a,
            "raw_b": metrics_b,
            "observations": observations,
        }

    # ── Observations ──────────────────────────────────────────────────────────

    def _generate_observations(
        self,
        game_a, game_b,
        ma: Dict, mb: Dict,
        metrics: Dict,
    ) -> List[str]:
        obs = []
        na, nb = game_a.title, game_b.title

        for key, label, unit, lower_better in [
            ("difficulty",      "difficulty score",   "/100", True),
            ("completion_time", "avg completion time", "s",    True),
            ("hints",           "avg hint usage",      "",     True),
            ("add_row",         "avg Add Row usage",   "",     True),
            ("animation_score", "animation health",   "/100", False),
            ("performance_score","performance score",  "/100", False),
            ("total_bugs",      "total bug count",     "",     True),
        ]:
            m = metrics.get(key, {})
            if m.get("delta") is None:
                continue
            winner = m.get("winner")
            delta  = m.get("delta", 0)
            pct    = m.get("delta_pct")
            pct_str = f" ({abs(pct):.1f}%)" if pct is not None else ""
            if winner == "b":
                obs.append(
                    f"{nb} improved {label} by {abs(delta):.1f}{unit}{pct_str} vs {na}."
                )
            elif winner == "a":
                obs.append(
                    f"{nb} regressed in {label} by {abs(delta):.1f}{unit}{pct_str} compared to {na}."
                )
            else:
                obs.append(f"{label.capitalize()} is unchanged between versions.")

        bug_delta = metrics.get("total_bugs", {})
        if bug_delta.get("delta", 0) < 0:
            obs.append(f"Bug count reduced from {bug_delta['a']} to {bug_delta['b']} — a positive regression fix.")
        elif bug_delta.get("delta", 0) > 0:
            obs.append(f"New bugs introduced: {int(bug_delta['delta'])} additional issues in {nb}.")

        return obs

    # ── Mock Data ─────────────────────────────────────────────────────────────

    def _mock_comparison(self, game_id_a: int, game_id_b: int) -> Dict[str, Any]:
        random.seed(42)

        ma = {
            "session_count": 24,
            "difficulty_score": 58.3,
            "difficulty_label": "Medium",
            "avg_time": 187.4,
            "avg_coins_earned": 142.0,
            "avg_coins_spent": 38.0,
            "avg_hints": 3.2,
            "avg_add_row": 5.8,
            "animation_score": 85.0,
            "performance_score": 80.0,
            "total_bugs": 7,
            "bugs_by_severity": {"critical": 1, "high": 2, "medium": 3, "low": 1},
            "bug_types": {"Crash": 1, "Missing Popup": 2, "Coin Not Updated": 1,
                          "Animation Missing": 2, "UI Overlap": 1},
        }
        mb = {
            "session_count": 19,
            "difficulty_score": 51.7,
            "difficulty_label": "Medium",
            "avg_time": 161.2,
            "avg_coins_earned": 158.0,
            "avg_coins_spent": 29.0,
            "avg_hints": 2.4,
            "avg_add_row": 4.1,
            "animation_score": 100.0,
            "performance_score": 100.0,
            "total_bugs": 3,
            "bugs_by_severity": {"high": 1, "medium": 1, "low": 1},
            "bug_types": {"Missing Popup": 1, "UI Overlap": 1, "Coin Not Updated": 1},
        }

        class FakeGame:
            def __init__(self, gid, title, version):
                self.id = gid
                self.title = title
                self.version = version
                self.package_name = f"com.example.game{gid}"

        ga = FakeGame(game_id_a, "Number Match v1.4.2", "1.4.2")
        gb = FakeGame(game_id_b, "Number Match v1.5.0", "1.5.0")

        report = self._build_report(ga, gb, ma, mb)
        report["is_mock"] = True
        return report
