"""
QAAssistantService — AI-powered QA assistant grounded in real gameplay metrics.

Architecture:
  1. ContextBuilder   — pulls all relevant data from TestRun + BugReport + Game tables
  2. IntentClassifier — detects question category (level, comparison, hints, dropoff, bugs)
  3. PromptBuilder    — builds a focused, evidence-rich prompt for the LLM
  4. LLMClient        — calls Gemini (if API key set) or falls back to rule-based engine
  5. ResponseFormatter — structures the final answer with evidence and suggestions

Supported question categories:
  - level_difficulty  : "Why is level 7 difficult?"
  - build_comparison  : "Compare build A and build B"
  - hint_analysis     : "Which level uses the most hints?"
  - player_dropoff    : "Why are users dropping?"
  - bug_analysis      : "What bugs are affecting players?"
  - general           : catch-all
"""

import os
import re
import json
import logging
import asyncio
from typing import Dict, Any, List, Optional, Tuple
from datetime import datetime

from app.database.session import SessionLocal
from app.models.test_run import TestRun
from app.models.bug_report import BugReport
from app.models.game import Game
from app.services.difficulty_analyzer import DifficultyAnalyzerService

logger = logging.getLogger(__name__)

difficulty_analyzer = DifficultyAnalyzerService()

# ── Intent patterns ───────────────────────────────────────────────────────────

INTENT_PATTERNS = {
    "level_difficulty": [
        r"level\s+(\d+)",
        r"why.*(hard|difficult|easy|level)",
        r"(hard|difficult).*(level|stage)",
        r"level.*(score|rating|analysis|why)",
    ],
    "build_comparison": [
        r"compar(e|ing|ison)",
        r"build\s+[ab]",
        r"version\s+(a|b|1|2)",
        r"vs\.?|versus",
        r"difference",
        r"apk\s+(a|b)",
    ],
    "hint_analysis": [
        r"hint(s)?",
        r"most.*hint",
        r"which.*level.*hint",
        r"hint.*usage",
    ],
    "player_dropoff": [
        r"drop(ping|off|out)?",
        r"quit(ting)?",
        r"churn",
        r"why.*(fail|lose|exit|leave|stop)",
        r"player.*(leaving|quit|drop)",
        r"retention",
    ],
    "bug_analysis": [
        r"bug(s)?",
        r"crash(ing|ed)?",
        r"freeze|frozen",
        r"error(s)?",
        r"issue(s)?",
        r"problem(s)?",
    ],
}


class QAAssistantService:

    def __init__(self):
        self.gemini_api_key = os.getenv("GEMINI_API_KEY", "")
        self._context_cache: Optional[Dict] = None
        self._context_cache_time: float = 0

    # ── Public entry point ────────────────────────────────────────────────────

    async def chat(
        self,
        message: str,
        game_id: Optional[int] = None,
        conversation_history: Optional[List[Dict]] = None,
    ) -> Dict[str, Any]:
        """
        Main chat handler. Builds context, classifies intent,
        and returns a structured response with evidence + suggestions.
        """
        intent, level_hint = self._classify_intent(message)
        context = self._build_context(game_id)

        if self.gemini_api_key:
            answer, evidence = await self._ask_gemini(
                message, intent, context, conversation_history or []
            )
        else:
            answer, evidence = self._rule_based_answer(message, intent, context, level_hint)

        suggestions = self._generate_suggestions(intent, context, level_hint)

        return {
            "answer": answer,
            "intent": intent,
            "evidence": evidence,
            "suggestions": suggestions,
            "context_snapshot": self._summarize_context(context),
            "generated_at": datetime.utcnow().isoformat(),
        }

    # ── Intent Classifier ─────────────────────────────────────────────────────

    def _classify_intent(self, message: str) -> Tuple[str, Optional[int]]:
        msg_lower = message.lower()

        # Extract level number if mentioned
        level_match = re.search(r"level\s+(\d+)", msg_lower)
        level_hint = int(level_match.group(1)) if level_match else None

        for intent, patterns in INTENT_PATTERNS.items():
            for pattern in patterns:
                if re.search(pattern, msg_lower):
                    return intent, level_hint

        return "general", level_hint

    # ── Context Builder ───────────────────────────────────────────────────────

    def _build_context(self, game_id: Optional[int] = None) -> Dict[str, Any]:
        """
        Pulls a rich context snapshot from PostgreSQL, caches for 30s.
        Falls back to mock data if DB unavailable.
        """
        import time
        if self._context_cache and (time.time() - self._context_cache_time) < 30:
            return self._context_cache

        try:
            db = SessionLocal()
            try:
                q = db.query(TestRun).filter(TestRun.status == "completed")
                if game_id:
                    q = q.filter(TestRun.game_id == game_id)
                runs = q.order_by(TestRun.level, TestRun.start_time).limit(300).all()

                bq = db.query(BugReport)
                if game_id:
                    bq = bq.join(TestRun, BugReport.test_run_id == TestRun.id, isouter=True)
                    bq = bq.filter(TestRun.game_id == game_id)
                bugs = bq.order_by(BugReport.severity).limit(200).all()

                games = db.query(Game).limit(20).all()

                ctx = self._assemble_context(runs, bugs, games)
                self._context_cache = ctx
                self._context_cache_time = time.time()
                return ctx
            finally:
                db.close()
        except Exception as e:
            logger.warning(f"DB unavailable, using mock context: {e}")
            return self._mock_context()

    def _assemble_context(self, runs: list, bugs: list, games: list) -> Dict[str, Any]:
        # Per-level aggregation
        by_level: Dict[int, list] = {}
        for r in runs:
            by_level.setdefault(r.level or 0, []).append(r)

        level_stats = []
        for lvl in sorted(by_level.keys()):
            lvl_runs = by_level[lvl]
            n = len(lvl_runs)
            def avg(attr):
                return round(sum(getattr(r, attr) or 0 for r in lvl_runs) / n, 2)

            diff = difficulty_analyzer.analyze_session(
                completion_time=int(avg("time_taken")),
                hints_used=int(avg("hint_usage")),
                add_row_usage=int(avg("add_row_usage")),
                retries=int(avg("retries")),
                moves=int(avg("moves")),
                level=lvl,
            )
            level_stats.append({
                "level": lvl,
                "sessions": n,
                "avg_time": avg("time_taken"),
                "avg_hints": avg("hint_usage"),
                "avg_add_row": avg("add_row_usage"),
                "avg_retries": avg("retries"),
                "avg_moves": avg("moves"),
                "avg_coins_earned": avg("coins_earned"),
                "difficulty_label": diff["label"],
                "difficulty_score": diff["score_pct"],
            })

        # Bug summary
        bug_by_type: Dict[str, int] = {}
        bug_by_severity: Dict[str, int] = {}
        for b in bugs:
            bug_by_type[b.bug_type] = bug_by_type.get(b.bug_type, 0) + 1
            bug_by_severity[b.severity] = bug_by_severity.get(b.severity, 0) + 1

        # Overall metrics
        total_n = len(runs) or 1
        def global_avg(attr):
            return round(sum(getattr(r, attr) or 0 for r in runs) / total_n, 2)

        return {
            "total_sessions": len(runs),
            "total_levels": len(level_stats),
            "total_bugs": len(bugs),
            "games": [{"id": g.id, "title": g.title, "version": g.version} for g in games],
            "level_stats": level_stats,
            "bug_by_type": bug_by_type,
            "bug_by_severity": bug_by_severity,
            "global_avg_time": global_avg("time_taken"),
            "global_avg_hints": global_avg("hint_usage"),
            "global_avg_add_row": global_avg("add_row_usage"),
            "global_avg_retries": global_avg("retries"),
            "has_real_data": len(runs) > 0,
        }

    def _summarize_context(self, ctx: Dict) -> Dict[str, Any]:
        """Compact version for the frontend context indicator."""
        return {
            "total_sessions": ctx.get("total_sessions", 0),
            "total_levels": ctx.get("total_levels", 0),
            "total_bugs": ctx.get("total_bugs", 0),
            "has_real_data": ctx.get("has_real_data", False),
        }

    # ── Gemini LLM ────────────────────────────────────────────────────────────

    async def _ask_gemini(
        self,
        message: str,
        intent: str,
        context: Dict,
        history: List[Dict],
    ) -> Tuple[str, List[str]]:
        """
        Calls Gemini 1.5 Flash with a focused, context-rich prompt.
        Returns (answer_text, evidence_list).
        """
        try:
            import google.generativeai as genai
            genai.configure(api_key=self.gemini_api_key)
            model = genai.GenerativeModel("gemini-1.5-flash")

            system_prompt = self._build_system_prompt(context)
            full_prompt = f"{system_prompt}\n\nUser question: {message}"

            # Include conversation history
            chat_parts = []
            for h in history[-6:]:  # last 3 turns
                chat_parts.append({"role": h["role"], "parts": [h["content"]]})
            chat_parts.append({"role": "user", "parts": [full_prompt]})

            response = await asyncio.to_thread(
                model.generate_content,
                [p["parts"][0] for p in chat_parts],
            )

            answer = response.text.strip()
            evidence = self._extract_evidence(answer, context)
            return answer, evidence

        except ImportError:
            logger.warning("google-generativeai not installed, falling back to rule-based.")
            return self._rule_based_answer(message, intent, context, None)
        except Exception as e:
            logger.error(f"Gemini API error: {e}")
            answer, evidence = self._rule_based_answer(message, intent, context, None)
            return answer + f"\n\n*(Gemini unavailable: {str(e)[:80]})*", evidence

    def _build_system_prompt(self, context: Dict) -> str:
        level_stats = context.get("level_stats", [])
        bugs = context.get("bug_by_type", {})
        bug_sev = context.get("bug_by_severity", {})

        level_lines = []
        for ls in level_stats[:15]:
            level_lines.append(
                f"  Level {ls['level']}: difficulty={ls['difficulty_label']} "
                f"({ls['difficulty_score']:.0f}/100), "
                f"avg_time={ls['avg_time']:.0f}s, "
                f"hints={ls['avg_hints']:.1f}, "
                f"add_row={ls['avg_add_row']:.1f}, "
                f"retries={ls['avg_retries']:.1f}, "
                f"sessions={ls['sessions']}"
            )

        bug_lines = [f"  {bt}: {cnt}" for bt, cnt in bugs.items()]
        sev_lines = [f"  {s}: {c}" for s, c in bug_sev.items()]

        return f"""You are GameQA Copilot — an expert AI QA analyst for a mobile puzzle game called "Number Match".
Your role is to answer developer questions grounded entirely in real gameplay telemetry data.

Always:
- Reference specific level numbers, metric values, and bug counts from the data
- Give actionable recommendations (not vague advice)
- Keep answers concise but evidence-rich (3-5 paragraphs max)
- Format with clear sections when helpful

== LIVE GAMEPLAY DATA CONTEXT ==

Sessions analysed: {context.get('total_sessions', 0)}
Total levels: {context.get('total_levels', 0)}
Total bugs detected: {context.get('total_bugs', 0)}
Global avg completion time: {context.get('global_avg_time', 0):.1f}s
Global avg hint usage: {context.get('global_avg_hints', 0):.2f}
Global avg Add Row usage: {context.get('global_avg_add_row', 0):.2f}

Per-Level Statistics:
{chr(10).join(level_lines) if level_lines else "  No level data available."}

Bug Type Breakdown:
{chr(10).join(bug_lines) if bug_lines else "  No bugs detected."}

Bug Severity:
{chr(10).join(sev_lines) if sev_lines else "  No bugs detected."}
"""

    # ── Rule-Based Fallback Engine ────────────────────────────────────────────

    def _rule_based_answer(
        self,
        message: str,
        intent: str,
        context: Dict,
        level_hint: Optional[int],
    ) -> Tuple[str, List[str]]:
        handlers = {
            "level_difficulty": self._answer_level_difficulty,
            "build_comparison": self._answer_build_comparison,
            "hint_analysis":    self._answer_hint_analysis,
            "player_dropoff":   self._answer_player_dropoff,
            "bug_analysis":     self._answer_bug_analysis,
            "general":          self._answer_general,
        }
        handler = handlers.get(intent, self._answer_general)
        return handler(context, level_hint)

    def _answer_level_difficulty(
        self, ctx: Dict, level_hint: Optional[int]
    ) -> Tuple[str, List[str]]:
        level_stats = ctx.get("level_stats", [])
        if not level_stats:
            return self._no_data_response()

        if level_hint:
            ls = next((l for l in level_stats if l["level"] == level_hint), None)
            if ls:
                dl = ls["difficulty_label"]
                score = ls["difficulty_score"]
                evidence = [
                    f"Level {level_hint} difficulty: {dl} ({score:.0f}/100)",
                    f"Avg completion time: {ls['avg_time']:.0f}s",
                    f"Avg hints: {ls['avg_hints']:.1f} per session",
                    f"Avg Add Row: {ls['avg_add_row']:.1f} per session",
                    f"Avg retries: {ls['avg_retries']:.1f} per session",
                ]
                answer = (
                    f"**Level {level_hint}** is classified as **{dl}** with a difficulty score of "
                    f"**{score:.0f}/100** based on {ls['sessions']} recorded sessions.\n\n"
                )
                if ls["avg_hints"] > 4:
                    answer += f"Players are relying heavily on hints ({ls['avg_hints']:.1f} avg) — "
                    answer += "this suggests the board generation is producing configurations with no obvious moves.\n\n"
                if ls["avg_add_row"] > 7:
                    answer += f"High Add Row usage ({ls['avg_add_row']:.1f} avg) indicates players are frequently exhausting available pairs. "
                    answer += "Consider ensuring at least 2-3 valid pairs exist at board generation.\n\n"
                if ls["avg_retries"] > 2:
                    answer += f"Retry rate ({ls['avg_retries']:.1f} avg) is elevated — players are restarting rather than completing. "
                    answer += "This is a strong signal of frustration-driven churn at this level.\n\n"
                if ls["avg_time"] > 300:
                    answer += f"Sessions take {ls['avg_time']:.0f}s on average, well above the global mean — players are stuck for extended periods."
                return answer.strip(), evidence
            else:
                return (
                    f"No session data found for level {level_hint}. "
                    "The level may not have been tested yet or the level number differs from the stored data.",
                    []
                )
        else:
            # Hardest level overall
            hardest = max(level_stats, key=lambda l: l["difficulty_score"])
            easiest = min(level_stats, key=lambda l: l["difficulty_score"])
            evidence = [
                f"Hardest: Level {hardest['level']} ({hardest['difficulty_label']}, {hardest['difficulty_score']:.0f}/100)",
                f"Easiest: Level {easiest['level']} ({easiest['difficulty_label']}, {easiest['difficulty_score']:.0f}/100)",
                f"Levels analysed: {len(level_stats)}",
            ]
            answer = (
                f"Across **{len(level_stats)} levels** analysed:\n\n"
                f"- **Hardest**: Level {hardest['level']} — {hardest['difficulty_label']} "
                f"(score {hardest['difficulty_score']:.0f}/100, {hardest['avg_time']:.0f}s avg, "
                f"{hardest['avg_hints']:.1f} hints, {hardest['avg_retries']:.1f} retries)\n"
                f"- **Easiest**: Level {easiest['level']} — {easiest['difficulty_label']} "
                f"(score {easiest['difficulty_score']:.0f}/100)\n\n"
                "Specify a level number (e.g. 'Why is Level 7 difficult?') for a detailed breakdown."
            )
            return answer, evidence

    def _answer_hint_analysis(
        self, ctx: Dict, level_hint: Optional[int]
    ) -> Tuple[str, List[str]]:
        level_stats = ctx.get("level_stats", [])
        if not level_stats:
            return self._no_data_response()

        sorted_by_hints = sorted(level_stats, key=lambda l: l["avg_hints"], reverse=True)
        top3 = sorted_by_hints[:3]
        global_avg = ctx.get("global_avg_hints", 0)

        evidence = [
            f"Level {l['level']}: {l['avg_hints']:.2f} hints avg ({l['sessions']} sessions)"
            for l in top3
        ]
        evidence.append(f"Global avg hints: {global_avg:.2f}")

        lines = "\n".join(
            f"  {i+1}. **Level {l['level']}** — {l['avg_hints']:.2f} hints/session "
            f"({l['difficulty_label']}, {l['sessions']} sessions)"
            for i, l in enumerate(top3)
        )
        answer = (
            f"The levels with highest hint usage are:\n\n{lines}\n\n"
            f"The global average is **{global_avg:.2f} hints per session**. "
            f"Levels with >2× the average hint rate suggest board configurations "
            "that don't provide enough visible number pairs at the start.\n\n"
            "**Recommendation:** Review the board generator seed for these levels. "
            "Ensure at least 3–4 matching pairs are visible at game start before the hint system is triggered."
        )
        return answer, evidence

    def _answer_player_dropoff(
        self, ctx: Dict, level_hint: Optional[int]
    ) -> Tuple[str, List[str]]:
        level_stats = ctx.get("level_stats", [])
        bug_by_type = ctx.get("bug_by_type", {})
        if not level_stats:
            return self._no_data_response()

        # Identify high-retry / high-addrow levels as dropoff candidates
        high_retry = [l for l in level_stats if l["avg_retries"] > 2]
        high_addrow = [l for l in level_stats if l["avg_add_row"] > 8]
        hard_levels = [l for l in level_stats if l["difficulty_label"] in ("Hard", "Very Hard")]

        evidence = [
            f"{len(hard_levels)} level(s) classified Hard/Very Hard",
            f"{len(high_retry)} level(s) with avg retries > 2",
            f"{len(high_addrow)} level(s) with avg Add Row > 8",
        ]
        if bug_by_type.get("Crash"):
            evidence.append(f"{bug_by_type['Crash']} crash bug(s) detected — could cause silent exits")
        if bug_by_type.get("Freeze"):
            evidence.append(f"{bug_by_type['Freeze']} freeze bug(s) — contribute to forced exits")

        answer = "**Player drop-off analysis based on gameplay telemetry:**\n\n"
        if hard_levels:
            lvl_nums = ", ".join(f"Level {l['level']}" for l in hard_levels[:5])
            answer += f"**High difficulty:** {lvl_nums} are classified as Hard/Very Hard. "
            answer += "Players encountering these consecutively without sufficient reward are likely to churn.\n\n"
        if high_retry:
            retry_nums = ", ".join(f"Level {l['level']}" for l in high_retry[:4])
            answer += f"**Frustration signal:** {retry_nums} show avg retry rates >2. "
            answer += "Repeated failures without perceived progress are a leading indicator of session abandonment.\n\n"
        if bug_by_type.get("Crash") or bug_by_type.get("Freeze"):
            answer += "**Stability issues:** Detected crashes and/or freezes force involuntary exits. "
            answer += "Fix these as a priority — forced exits have a disproportionate negative impact on retention.\n\n"
        answer += "**Recommendation:** Add a progressive difficulty buffer after consecutive Hard levels, "
        answer += "and increase the hint/Add Row allowance on retry sequences to reduce frustration."
        return answer, evidence

    def _answer_build_comparison(
        self, ctx: Dict, level_hint: Optional[int]
    ) -> Tuple[str, List[str]]:
        games = ctx.get("games", [])
        if len(games) < 2:
            return (
                "To compare two builds, please select them from the **APK Comparison** page "
                "where you can pick two specific game versions for a full side-by-side report. "
                "If you have at least two registered games in the system, the comparison will "
                "cover difficulty, time, coins, hints, animations, performance, and bugs.",
                ["Navigate to: APK Comparison page"]
            )

        ga, gb = games[0], games[1]
        answer = (
            f"I can see **{len(games)} registered build(s)** in the system. "
            f"The two most recent are **{ga['title']} v{ga['version']}** and "
            f"**{gb['title']} v{gb['version']}**.\n\n"
            "For a full side-by-side comparison across all 9 dimensions (difficulty, time, coins, "
            "hints, add-row, animations, performance, and bugs), use the **APK Comparison** page "
            "and select these two builds from the dropdowns.\n\n"
            "I can also tell you about the overall difficulty curve or top bugs for either version if you ask specifically."
        )
        evidence = [f"Build: {g['title']} v{g['version']}" for g in games[:3]]
        return answer, evidence

    def _answer_bug_analysis(
        self, ctx: Dict, level_hint: Optional[int]
    ) -> Tuple[str, List[str]]:
        bug_by_type = ctx.get("bug_by_type", {})
        bug_by_sev = ctx.get("bug_by_severity", {})
        total = ctx.get("total_bugs", 0)

        if not bug_by_type:
            return ("No bugs have been detected yet. Run the Bug Monitor from the Live Testing page to begin automated detection.", [])

        sorted_bugs = sorted(bug_by_type.items(), key=lambda x: x[1], reverse=True)
        evidence = [f"{bt}: {cnt}" for bt, cnt in sorted_bugs[:5]]
        evidence += [f"Severity {s}: {c}" for s, c in bug_by_sev.items()]

        top_bug = sorted_bugs[0]
        crit = bug_by_sev.get("critical", 0)
        high = bug_by_sev.get("high", 0)

        answer = f"**{total} total bugs** detected across all sessions:\n\n"
        for bt, cnt in sorted_bugs[:5]:
            answer += f"- **{bt}**: {cnt} occurrence(s)\n"
        answer += "\n"
        if crit > 0:
            answer += f"⚠️ **{crit} CRITICAL bug(s)** require immediate attention before the next release. "
        if high > 0:
            answer += f"**{high} high-severity bug(s)** should be resolved in the current sprint. "
        if top_bug[0] == "Crash":
            answer += "\n\nCrashes are the top issue — check ADB logcat for stack traces and identify the failing Activity/Service."
        elif top_bug[0] == "Animation Missing":
            answer += "\n\nAnimation issues dominate — review the asset pipeline for missing sprite sheets or incorrect animation state triggers."
        elif top_bug[0] in ("Coin Not Updated", "Incorrect Reward"):
            answer += "\n\nEconomy integrity bugs are prevalent — audit the reward calculation pipeline and coin delta logic."
        return answer, evidence

    def _answer_general(
        self, ctx: Dict, level_hint: Optional[int]
    ) -> Tuple[str, List[str]]:
        total_s = ctx.get("total_sessions", 0)
        total_l = ctx.get("total_levels", 0)
        total_b = ctx.get("total_bugs", 0)
        has_data = ctx.get("has_real_data", False)

        level_stats = ctx.get("level_stats", [])
        hardest = max(level_stats, key=lambda l: l["difficulty_score"]) if level_stats else None
        most_hints = max(level_stats, key=lambda l: l["avg_hints"]) if level_stats else None

        data_note = "" if has_data else "\n\n*(Currently showing demo context — run actual test sessions to populate live data.)*"

        answer = (
            f"I'm **GameQA Copilot**, your AI QA analyst. Here's what I know about this game right now:\n\n"
            f"- **{total_s} gameplay sessions** recorded across **{total_l} levels**\n"
            f"- **{total_b} bugs** detected (check the Bug Monitor for details)\n"
        )
        if hardest:
            answer += f"- **Hardest level**: Level {hardest['level']} ({hardest['difficulty_label']}, score {hardest['difficulty_score']:.0f}/100)\n"
        if most_hints:
            answer += f"- **Most hint-dependent**: Level {most_hints['level']} ({most_hints['avg_hints']:.1f} hints/session)\n"

        answer += (
            "\n\nYou can ask me things like:\n"
            "- *Why is Level 7 difficult?*\n"
            "- *Which level uses the most hints?*\n"
            "- *Why are players dropping off?*\n"
            "- *Compare Build A and Build B*\n"
            "- *What bugs are affecting players?*"
        )
        answer += data_note
        return answer, []

    # ── Suggestions ───────────────────────────────────────────────────────────

    def _generate_suggestions(
        self, intent: str, ctx: Dict, level_hint: Optional[int]
    ) -> List[str]:
        level_stats = ctx.get("level_stats", [])
        suggestions = {
            "level_difficulty": [
                "Ask: Which level uses the most hints?",
                "Ask: Why are players dropping off?",
                "Navigate to: Difficulty Analysis page for the full breakdown",
            ],
            "build_comparison": [
                "Navigate to: APK Comparison page",
                "Ask: What bugs are affecting players?",
            ],
            "hint_analysis": [
                "Ask: Why is that level so difficult?",
                "Ask: Why are users dropping?",
                "Navigate to: Difficulty Analysis page",
            ],
            "player_dropoff": [
                "Ask: What bugs are causing crashes?",
                "Ask: Which level has the most retries?",
                "Navigate to: QA Report for the full analysis",
            ],
            "bug_analysis": [
                "Navigate to: Bug Reports page for screenshots",
                "Navigate to: Live Testing to start Bug Monitor",
                "Ask: Why are users dropping?",
            ],
            "general": [
                "Ask: Why is Level 7 difficult?",
                "Ask: Which level uses the most hints?",
                "Ask: Why are users dropping off?",
            ],
        }
        base = suggestions.get(intent, suggestions["general"])
        if level_hint and level_stats:
            harder = [l for l in level_stats if l["level"] > level_hint]
            if harder:
                next_hard = min(harder, key=lambda l: l["level"])
                base = [f"Ask: Why is Level {next_hard['level']} difficult?"] + base[:2]
        return base[:3]

    # ── Helpers ───────────────────────────────────────────────────────────────

    def _extract_evidence(self, answer: str, ctx: Dict) -> List[str]:
        """Pull numeric facts from context that appear relevant to the answer."""
        evidence = []
        level_stats = ctx.get("level_stats", [])
        for ls in level_stats:
            if str(ls["level"]) in answer:
                evidence.append(
                    f"Level {ls['level']}: {ls['difficulty_label']} ({ls['difficulty_score']:.0f}/100), "
                    f"time={ls['avg_time']:.0f}s, hints={ls['avg_hints']:.1f}, retries={ls['avg_retries']:.1f}"
                )
        return evidence[:5]

    def _no_data_response(self) -> Tuple[str, List[str]]:
        return (
            "No gameplay session data is available yet. "
            "Please run at least one complete AI test session from the **Live Testing** page "
            "so that level metrics can be recorded. Once sessions are stored, I can provide "
            "detailed level-by-level analysis.",
            []
        )

    # ── Mock context ──────────────────────────────────────────────────────────

    def _mock_context(self) -> Dict[str, Any]:
        import random
        random.seed(99)
        level_stats = []
        for lvl in range(1, 11):
            base = lvl / 10.0
            ct = int(30 + base * 500 + random.gauss(0, 20))
            hu = max(0, round(base * 8 + random.gauss(0, 1), 2))
            ar = max(0, round(base * 12 + random.gauss(0, 2), 2))
            rt = max(0, round(base * 4 + random.gauss(0, 0.5), 2))
            mv = max(5, int(20 + base * 70 + random.gauss(0, 8)))
            diff = difficulty_analyzer.analyze_session(ct, int(hu), int(ar), int(rt), mv, level=lvl)
            level_stats.append({
                "level": lvl,
                "sessions": random.randint(3, 8),
                "avg_time": ct,
                "avg_hints": hu,
                "avg_add_row": ar,
                "avg_retries": rt,
                "avg_moves": mv,
                "avg_coins_earned": max(0, round(60 - base * 20, 1)),
                "difficulty_label": diff["label"],
                "difficulty_score": diff["score_pct"],
            })
        return {
            "total_sessions": sum(l["sessions"] for l in level_stats),
            "total_levels": len(level_stats),
            "total_bugs": 7,
            "games": [
                {"id": 1, "title": "Number Match v1.4.2", "version": "1.4.2"},
                {"id": 2, "title": "Number Match v1.5.0", "version": "1.5.0"},
            ],
            "level_stats": level_stats,
            "bug_by_type": {
                "Crash": 1, "Missing Popup": 2, "Coin Not Updated": 1,
                "Animation Missing": 2, "UI Overlap": 1,
            },
            "bug_by_severity": {"critical": 1, "high": 2, "medium": 3, "low": 1},
            "global_avg_time": round(sum(l["avg_time"] for l in level_stats) / 10, 1),
            "global_avg_hints": round(sum(l["avg_hints"] for l in level_stats) / 10, 2),
            "global_avg_add_row": round(sum(l["avg_add_row"] for l in level_stats) / 10, 2),
            "global_avg_retries": round(sum(l["avg_retries"] for l in level_stats) / 10, 2),
            "has_real_data": False,
        }
