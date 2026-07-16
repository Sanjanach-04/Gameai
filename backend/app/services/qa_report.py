"""
QAReportService — Generates professional QA reports from gameplay session data.

Sections included:
  - Executive Summary
  - Level Statistics (time, hints, add-row, coins per level)
  - Difficulty Classification (per-level + overall)
  - Bug Report (all detected bugs with severity)
  - Observations (auto-generated from data patterns)
  - Recommendations (actionable suggestions derived from findings)

Export formats: PDF · Excel · CSV · HTML
"""
import io
import csv
import logging
import os
from datetime import datetime
from typing import Dict, Any, List, Optional, Tuple

from app.database.session import SessionLocal
from app.models.test_run import TestRun
from app.models.bug_report import BugReport
from app.services.difficulty_analyzer import DifficultyAnalyzerService, LABEL_CONFIG

logger = logging.getLogger(__name__)

# ── Optional library guards ────────────────────────────────────────────────────
try:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.platypus import (
        SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
        HRFlowable, KeepTogether
    )
    from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
    REPORTLAB_OK = True
except ImportError:
    REPORTLAB_OK = False
    logger.warning("reportlab not installed — PDF export will be unavailable.")

try:
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter
    OPENPYXL_OK = True
except ImportError:
    OPENPYXL_OK = False
    logger.warning("openpyxl not installed — Excel export will be unavailable.")

try:
    from jinja2 import Environment, BaseLoader
    JINJA2_OK = True
except ImportError:
    JINJA2_OK = False
    logger.warning("jinja2 not installed — HTML export will use basic templating.")


# ── Color palette for reports ──────────────────────────────────────────────────
SEVERITY_COLORS = {
    "critical": "#ef4444",
    "high":     "#f97316",
    "medium":   "#f59e0b",
    "low":      "#94a3b8",
}

DIFFICULTY_COLORS = {
    "Very Easy": "#10b981",
    "Easy":      "#3b82f6",
    "Medium":    "#f59e0b",
    "Hard":      "#f97316",
    "Very Hard": "#ef4444",
}


class QAReportService:
    def __init__(self):
        self.analyzer = DifficultyAnalyzerService()

    # ────────────────────────── Data Assembly ─────────────────────────────────

    def build_report_data(
        self,
        game_id: Optional[int] = None,
        test_run_ids: Optional[List[int]] = None,
        is_mock: bool = False,
    ) -> Dict[str, Any]:
        """
        Queries PostgreSQL and assembles all data sections needed for the QA report.
        Returns a unified dict consumed by all export renderers.
        """
        if is_mock:
            return self._build_mock_data()

        db = SessionLocal()
        try:
            # ── 1. Load TestRun rows ─────────────────────────────────────────
            q = db.query(TestRun).filter(TestRun.status == "completed")
            if game_id:
                q = q.filter(TestRun.game_id == game_id)
            if test_run_ids:
                q = q.filter(TestRun.id.in_(test_run_ids))
            runs = q.order_by(TestRun.level, TestRun.start_time).all()

            # ── 2. Load BugReport rows ───────────────────────────────────────
            bq = db.query(BugReport)
            if test_run_ids:
                bq = bq.filter(BugReport.test_run_id.in_(test_run_ids))
            bugs = bq.order_by(BugReport.severity, BugReport.detected_at).all()

            if not runs and not bugs:
                return self._build_mock_data()

            return self._assemble(runs, bugs)
        finally:
            db.close()

    def _assemble(self, runs: list, bugs: list) -> Dict[str, Any]:
        """Convert ORM rows into a serializable report dict."""
        # Per-level aggregation
        by_level: Dict[int, List] = {}
        for r in runs:
            by_level.setdefault(r.level or 0, []).append(r)

        level_rows = []
        for lvl in sorted(by_level.keys()):
            lvl_runs = by_level[lvl]
            n = len(lvl_runs)
            avg = lambda attr: round(sum(getattr(r, attr) or 0 for r in lvl_runs) / n, 1)

            diff = self.analyzer.analyze_session(
                completion_time=int(avg("time_taken")),
                hints_used=int(avg("hint_usage")),
                add_row_usage=int(avg("add_row_usage")),
                retries=int(avg("retries")),
                moves=int(avg("moves")),
                level=lvl,
            )
            level_rows.append({
                "level": lvl,
                "sessions": n,
                "avg_time": avg("time_taken"),
                "avg_hints": avg("hint_usage"),
                "avg_add_row": avg("add_row_usage"),
                "avg_coins_earned": avg("coins_earned"),
                "avg_coins_spent": avg("coins_spent"),
                "difficulty_label": diff["label"],
                "difficulty_score": diff["score_pct"],
                "difficulty_color": diff["color"],
            })

        # Overall difficulty
        if level_rows:
            overall_score = sum(r["difficulty_score"] for r in level_rows) / len(level_rows)
            overall_label = self.analyzer._classify(overall_score / 100)
        else:
            overall_score, overall_label = 0.0, "N/A"

        # Bug summary
        bug_rows = [{
            "id": b.id,
            "bug_type": b.bug_type,
            "severity": b.severity,
            "description": b.description,
            "device_id": b.device_id,
            "detected_at": b.detected_at.isoformat() if b.detected_at else "",
            "screenshot_url": b.screenshot_url,
        } for b in bugs]

        by_sev = {}
        for b in bugs:
            by_sev[b.severity] = by_sev.get(b.severity, 0) + 1

        observations = self._generate_observations(level_rows, bug_rows, by_sev)
        recommendations = self._generate_recommendations(level_rows, bug_rows, by_sev)

        return {
            "generated_at": datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC"),
            "total_sessions": len(runs),
            "total_levels": len(level_rows),
            "total_bugs": len(bugs),
            "overall_difficulty": overall_label,
            "overall_difficulty_score": round(overall_score, 1),
            "level_rows": level_rows,
            "bug_rows": bug_rows,
            "bugs_by_severity": by_sev,
            "observations": observations,
            "recommendations": recommendations,
        }

    # ────────────────────── Auto Observations & Recs ──────────────────────────

    def _generate_observations(
        self, level_rows: list, bug_rows: list, by_sev: dict
    ) -> List[str]:
        obs = []
        if not level_rows:
            return ["No completed gameplay sessions found."]

        hardest = max(level_rows, key=lambda r: r["difficulty_score"])
        easiest = min(level_rows, key=lambda r: r["difficulty_score"])
        most_hints = max(level_rows, key=lambda r: r["avg_hints"])
        most_retries = max(level_rows, key=lambda r: r["avg_add_row"])

        obs.append(
            f"A total of {sum(r['sessions'] for r in level_rows)} gameplay sessions "
            f"were recorded across {len(level_rows)} levels."
        )
        obs.append(
            f"Level {hardest['level']} is the most difficult ({hardest['difficulty_label']}, "
            f"score {hardest['difficulty_score']:.0f}/100)."
        )
        obs.append(
            f"Level {easiest['level']} is the easiest ({easiest['difficulty_label']}, "
            f"score {easiest['difficulty_score']:.0f}/100)."
        )
        obs.append(
            f"Level {most_hints['level']} had the highest average hint usage "
            f"({most_hints['avg_hints']:.1f} hints/session)."
        )
        obs.append(
            f"Level {most_retries['level']} required the most Add Row actions on average "
            f"({most_retries['avg_add_row']:.1f} per session)."
        )

        crit = by_sev.get("critical", 0)
        high = by_sev.get("high", 0)
        if crit > 0:
            obs.append(f"{crit} critical bug(s) detected — immediate attention required.")
        if high > 0:
            obs.append(f"{high} high-severity bug(s) recorded during testing.")
        if not bug_rows:
            obs.append("No bugs were detected during the test run.")

        return obs

    def _generate_recommendations(
        self, level_rows: list, bug_rows: list, by_sev: dict
    ) -> List[str]:
        recs = []
        if not level_rows:
            return ["Run at least one complete gameplay session before generating recommendations."]

        hard_levels = [r for r in level_rows if r["difficulty_label"] in ("Hard", "Very Hard")]
        if hard_levels:
            lvl_nums = ", ".join(f"#{r['level']}" for r in hard_levels[:5])
            recs.append(
                f"Review level design for {lvl_nums} — classified as Hard or Very Hard. "
                "Consider reducing board complexity or adding more generous hint availability."
            )

        high_hint = [r for r in level_rows if r["avg_hints"] > 4]
        if high_hint:
            hint_lvls = ", ".join(f"#{r['level']}" for r in high_hint)
            recs.append(
                f"Levels {hint_lvls} show excessive hint usage "
                "(avg > 4). Balance the initial board generation to reduce player frustration."
            )

        high_add_row = [r for r in level_rows if r["avg_add_row"] > 8]
        if high_add_row:
            addrow_lvls = ", ".join(f"#{r['level']}" for r in high_add_row)
            recs.append(
                f"Levels {addrow_lvls} require frequent "
                "Add Row activations (avg > 8). Ensure the solver always has at least one valid "
                "match pair without Add Row for the first N moves."
            )

        if by_sev.get("critical", 0) > 0:
            recs.append(
                "CRITICAL: Fix all crash and freeze bugs before the next release candidate. "
                "Run stability regression tests with ADB logcat monitoring enabled."
            )
        if by_sev.get("high", 0) > 0:
            recs.append(
                "Address all high-severity bugs (Missing Popup, Incorrect Reward, Impossible Board) "
                "in the next sprint — they directly impact gameplay correctness."
            )

        coin_issues = [b for b in bug_rows if b["bug_type"] in ("Coin Not Updated", "Incorrect Reward")]
        if coin_issues:
            recs.append(
                f"{len(coin_issues)} economy-related bug(s) detected. "
                "Audit the coin delta calculation and reward trigger pipeline."
            )

        if not recs:
            recs.append(
                "No critical issues found. Continue monitoring with longer test sessions "
                "to surface edge-case bugs in later levels."
            )

        return recs

    # ─────────────────────────── PDF Export ───────────────────────────────────

    def export_pdf(self, data: Dict[str, Any]) -> bytes:
        if not REPORTLAB_OK:
            raise RuntimeError("reportlab is not installed. Run: pip install reportlab")

        buf = io.BytesIO()
        doc = SimpleDocTemplate(
            buf,
            pagesize=A4,
            rightMargin=2 * cm,
            leftMargin=2 * cm,
            topMargin=2 * cm,
            bottomMargin=2 * cm,
            title="GameQA AI — QA Report",
        )

        styles = getSampleStyleSheet()
        # Custom styles
        h1 = ParagraphStyle("H1", parent=styles["Heading1"], fontSize=20,
                            textColor=colors.HexColor("#0ea5e9"), spaceAfter=6)
        h2 = ParagraphStyle("H2", parent=styles["Heading2"], fontSize=13,
                            textColor=colors.HexColor("#38bdf8"), spaceAfter=4, spaceBefore=14)
        body = ParagraphStyle("Body", parent=styles["Normal"], fontSize=9,
                              textColor=colors.HexColor("#cbd5e1"), leading=14)
        small = ParagraphStyle("Small", parent=body, fontSize=8,
                               textColor=colors.HexColor("#94a3b8"))
        bullet = ParagraphStyle("Bullet", parent=body, leftIndent=12, bulletIndent=4,
                                bulletText="•")

        story = []

        # ── Cover header ────────────────────────────────────────────────────
        story.append(Paragraph("GameQA AI — Automated QA Report", h1))
        story.append(Paragraph(f"Generated: {data['generated_at']}", small))
        story.append(HRFlowable(width="100%", thickness=1, color=colors.HexColor("#1e293b")))
        story.append(Spacer(1, 10))

        # ── Executive Summary ────────────────────────────────────────────────
        story.append(Paragraph("Executive Summary", h2))
        summary_data = [
            ["Metric", "Value"],
            ["Total Sessions", str(data["total_sessions"])],
            ["Total Levels Tested", str(data["total_levels"])],
            ["Total Bugs Detected", str(data["total_bugs"])],
            ["Overall Difficulty", data["overall_difficulty"]],
            ["Difficulty Score", f"{data['overall_difficulty_score']:.1f} / 100"],
        ]
        story.append(self._pdf_table(summary_data))
        story.append(Spacer(1, 12))

        # ── Level Statistics ─────────────────────────────────────────────────
        story.append(Paragraph("Level Statistics", h2))
        level_header = ["Level", "Sessions", "Avg Time(s)", "Hints", "Add Row",
                        "Coins Earned", "Coins Spent", "Difficulty"]
        level_data = [level_header]
        for r in data["level_rows"]:
            level_data.append([
                str(r["level"]),
                str(r["sessions"]),
                f"{r['avg_time']:.0f}",
                f"{r['avg_hints']:.1f}",
                f"{r['avg_add_row']:.1f}",
                f"{r['avg_coins_earned']:.0f}",
                f"{r['avg_coins_spent']:.0f}",
                r["difficulty_label"],
            ])
        story.append(self._pdf_table(level_data, col_widths=[1.4*cm, 1.8*cm, 2*cm, 1.5*cm,
                                                               2*cm, 2.5*cm, 2.5*cm, 2.5*cm]))
        story.append(Spacer(1, 12))

        # ── Bug Report ───────────────────────────────────────────────────────
        story.append(Paragraph("Bug Report", h2))
        if data["bug_rows"]:
            bug_header = ["#", "Type", "Severity", "Description", "Device", "Detected"]
            bug_data = [bug_header]
            for b in data["bug_rows"]:
                bug_data.append([
                    str(b.get("id", "")),
                    b["bug_type"],
                    b["severity"].upper(),
                    b["description"][:70] + ("..." if len(b["description"]) > 70 else ""),
                    b["device_id"][:20],
                    b["detected_at"][:16],
                ])
            story.append(self._pdf_table(bug_data, col_widths=[0.8*cm, 2.8*cm, 2*cm,
                                                                 5.5*cm, 2.5*cm, 2.5*cm]))
        else:
            story.append(Paragraph("✓ No bugs detected during this test run.", body))
        story.append(Spacer(1, 12))

        # ── Observations ─────────────────────────────────────────────────────
        story.append(Paragraph("Observations", h2))
        for obs in data["observations"]:
            story.append(Paragraph(obs, bullet))
        story.append(Spacer(1, 12))

        # ── Recommendations ───────────────────────────────────────────────────
        story.append(Paragraph("Recommendations", h2))
        for i, rec in enumerate(data["recommendations"], 1):
            story.append(Paragraph(f"{i}. {rec}", body))
            story.append(Spacer(1, 4))

        doc.build(story)
        return buf.getvalue()

    def _pdf_table(self, data: list, col_widths=None) -> Table:
        table = Table(data, colWidths=col_widths, repeatRows=1)
        style = TableStyle([
            # Header
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
            ("TEXTCOLOR",  (0, 0), (-1, 0), colors.HexColor("#38bdf8")),
            ("FONTNAME",   (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE",   (0, 0), (-1, 0), 8),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1),
             [colors.HexColor("#0f1929"), colors.HexColor("#111827")]),
            ("TEXTCOLOR",  (0, 1), (-1, -1), colors.HexColor("#cbd5e1")),
            ("FONTNAME",   (0, 1), (-1, -1), "Helvetica"),
            ("FONTSIZE",   (0, 1), (-1, -1), 8),
            ("GRID",       (0, 0), (-1, -1), 0.4, colors.HexColor("#1e293b")),
            ("ALIGN",      (0, 0), (-1, -1), "LEFT"),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ])
        table.setStyle(style)
        return table

    # ─────────────────────────── Excel Export ─────────────────────────────────

    def export_excel(self, data: Dict[str, Any]) -> bytes:
        if not OPENPYXL_OK:
            raise RuntimeError("openpyxl is not installed. Run: pip install openpyxl")

        wb = openpyxl.Workbook()

        # ── Summary sheet ────────────────────────────────────────────────────
        ws = wb.active
        ws.title = "Summary"
        self._xl_header(ws, "GameQA AI — QA Report", data["generated_at"])
        ws.append([])
        summary_rows = [
            ("Total Sessions", data["total_sessions"]),
            ("Total Levels", data["total_levels"]),
            ("Total Bugs", data["total_bugs"]),
            ("Overall Difficulty", data["overall_difficulty"]),
            ("Difficulty Score", f"{data['overall_difficulty_score']:.1f} / 100"),
        ]
        for label, val in summary_rows:
            row_idx = ws.max_row + 1
            ws.append([label, val])
            ws[f"A{row_idx}"].font = Font(bold=True, color="94A3B8")
            ws[f"B{row_idx}"].font = Font(color="E2E8F0")

        # ── Level Stats sheet ─────────────────────────────────────────────────
        ws2 = wb.create_sheet("Level Statistics")
        headers = ["Level", "Sessions", "Avg Time (s)", "Avg Hints", "Avg Add Row",
                   "Avg Coins Earned", "Avg Coins Spent", "Difficulty", "Score"]
        self._xl_table_headers(ws2, headers)
        for r in data["level_rows"]:
            row = [
                r["level"], r["sessions"], r["avg_time"], r["avg_hints"],
                r["avg_add_row"], r["avg_coins_earned"], r["avg_coins_spent"],
                r["difficulty_label"], r["difficulty_score"],
            ]
            ws2.append(row)
            # Color the difficulty cell
            diff_color = r["difficulty_color"].replace("#", "")
            ws2.cell(row=ws2.max_row, column=8).font = Font(color=diff_color, bold=True)
        self._xl_autofit(ws2)

        # ── Bug Report sheet ──────────────────────────────────────────────────
        ws3 = wb.create_sheet("Bugs")
        bug_headers = ["ID", "Type", "Severity", "Description", "Device", "Detected"]
        self._xl_table_headers(ws3, bug_headers)
        sev_fill = {
            "critical": "7F1D1D", "high": "7C2D12",
            "medium":   "78350F", "low":  "1E293B",
        }
        for b in data["bug_rows"]:
            ws3.append([
                b.get("id", ""), b["bug_type"], b["severity"].upper(),
                b["description"], b["device_id"], b["detected_at"][:16],
            ])
            fill_color = sev_fill.get(b["severity"], "1E293B")
            for col in range(1, 7):
                ws3.cell(row=ws3.max_row, column=col).fill = PatternFill(
                    fill_type="solid", fgColor=fill_color)
        self._xl_autofit(ws3)

        # ── Observations sheet ────────────────────────────────────────────────
        ws4 = wb.create_sheet("Observations & Recs")
        ws4.append(["#", "Observation"])
        self._xl_table_headers(ws4, ["#", "Observation"])
        for i, obs in enumerate(data["observations"], 1):
            ws4.append([i, obs])
        ws4.append([])
        ws4.append(["#", "Recommendation"])
        for i, rec in enumerate(data["recommendations"], 1):
            ws4.append([i, rec])
        self._xl_autofit(ws4)

        # Global dark background
        for sheet in wb.worksheets:
            sheet.sheet_properties.tabColor = "0EA5E9"
            for row in sheet.iter_rows():
                for cell in row:
                    if cell.fill.fill_type == "none" or not cell.fill.fgColor.rgb:
                        cell.fill = PatternFill(fill_type="solid", fgColor="0B1120")
                    if not cell.font or not cell.font.color:
                        cell.font = Font(color="CBD5E1")

        buf = io.BytesIO()
        wb.save(buf)
        return buf.getvalue()

    def _xl_header(self, ws, title: str, subtitle: str):
        ws.append([title])
        ws["A1"].font = Font(bold=True, size=14, color="0EA5E9")
        ws.append([subtitle])
        ws["A2"].font = Font(size=9, color="64748B")

    def _xl_table_headers(self, ws, headers: list):
        ws.append(headers)
        for col, _ in enumerate(headers, 1):
            cell = ws.cell(row=ws.max_row, column=col)
            cell.font = Font(bold=True, color="38BDF8")
            cell.fill = PatternFill(fill_type="solid", fgColor="0F172A")
            cell.alignment = Alignment(horizontal="center")

    def _xl_autofit(self, ws):
        for col in ws.columns:
            max_len = max((len(str(cell.value or "")) for cell in col), default=10)
            ws.column_dimensions[get_column_letter(col[0].column)].width = min(max_len + 4, 60)

    # ─────────────────────────── CSV Export ───────────────────────────────────

    def export_csv(self, data: Dict[str, Any]) -> bytes:
        buf = io.StringIO()
        writer = csv.writer(buf)

        writer.writerow(["GameQA AI — QA Report"])
        writer.writerow(["Generated", data["generated_at"]])
        writer.writerow([])

        writer.writerow(["=== SUMMARY ==="])
        writer.writerow(["Total Sessions", data["total_sessions"]])
        writer.writerow(["Total Levels", data["total_levels"]])
        writer.writerow(["Total Bugs", data["total_bugs"]])
        writer.writerow(["Overall Difficulty", data["overall_difficulty"]])
        writer.writerow(["Difficulty Score", f"{data['overall_difficulty_score']:.1f}"])
        writer.writerow([])

        writer.writerow(["=== LEVEL STATISTICS ==="])
        writer.writerow(["Level", "Sessions", "Avg Time(s)", "Hints", "Add Row",
                         "Coins Earned", "Coins Spent", "Difficulty", "Score"])
        for r in data["level_rows"]:
            writer.writerow([
                r["level"], r["sessions"], r["avg_time"], r["avg_hints"],
                r["avg_add_row"], r["avg_coins_earned"], r["avg_coins_spent"],
                r["difficulty_label"], r["difficulty_score"],
            ])
        writer.writerow([])

        writer.writerow(["=== BUG REPORT ==="])
        writer.writerow(["ID", "Type", "Severity", "Description", "Device", "Detected"])
        for b in data["bug_rows"]:
            writer.writerow([
                b.get("id", ""), b["bug_type"], b["severity"],
                b["description"], b["device_id"], b["detected_at"][:16],
            ])
        writer.writerow([])

        writer.writerow(["=== OBSERVATIONS ==="])
        for i, obs in enumerate(data["observations"], 1):
            writer.writerow([i, obs])
        writer.writerow([])

        writer.writerow(["=== RECOMMENDATIONS ==="])
        for i, rec in enumerate(data["recommendations"], 1):
            writer.writerow([i, rec])

        return buf.getvalue().encode("utf-8")

    # ─────────────────────────── HTML Export ──────────────────────────────────

    def export_html(self, data: Dict[str, Any]) -> str:
        severity_badge = {
            "critical": "background:#7f1d1d;color:#fca5a5;",
            "high":     "background:#7c2d12;color:#fdba74;",
            "medium":   "background:#78350f;color:#fcd34d;",
            "low":      "background:#1e293b;color:#94a3b8;",
        }

        def sev_style(s):
            return severity_badge.get(s, severity_badge["low"])

        def diff_color(label):
            return DIFFICULTY_COLORS.get(label, "#94a3b8")

        level_rows_html = ""
        for r in data["level_rows"]:
            dc = diff_color(r["difficulty_label"])
            level_rows_html += f"""
            <tr>
              <td>{r['level']}</td>
              <td>{r['sessions']}</td>
              <td>{r['avg_time']:.0f}s</td>
              <td>{r['avg_hints']:.1f}</td>
              <td>{r['avg_add_row']:.1f}</td>
              <td>+{r['avg_coins_earned']:.0f}</td>
              <td>-{r['avg_coins_spent']:.0f}</td>
              <td><span class="badge" style="background:{dc}20;color:{dc};border:1px solid {dc}60">{r['difficulty_label']}</span></td>
              <td>{r['difficulty_score']:.1f}</td>
            </tr>"""

        bug_rows_html = ""
        for b in data["bug_rows"]:
            bs = sev_style(b["severity"])
            bug_rows_html += f"""
            <tr>
              <td>{b.get('id','')}</td>
              <td>{b['bug_type']}</td>
              <td><span class="badge" style="{bs}">{b['severity'].upper()}</span></td>
              <td style="max-width:320px">{b['description']}</td>
              <td><code>{b['device_id']}</code></td>
              <td>{b['detected_at'][:16]}</td>
            </tr>"""

        obs_html = "".join(f"<li>{o}</li>" for o in data["observations"])
        rec_html = "".join(f"<li>{r}</li>" for r in data["recommendations"])

        bugs_by_sev_html = ""
        for sev, count in data["bugs_by_severity"].items():
            c = {"critical":"#ef4444","high":"#f97316","medium":"#f59e0b","low":"#94a3b8"}.get(sev,"#94a3b8")
            bugs_by_sev_html += f'<div class="chip" style="border-color:{c};color:{c}">{sev.upper()} <strong>{count}</strong></div>'

        return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>GameQA AI — QA Report</title>
<style>
  *{{box-sizing:border-box;margin:0;padding:0}}
  body{{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#080b11;color:#cbd5e1;padding:40px 32px;line-height:1.6}}
  h1{{font-size:28px;font-weight:800;background:linear-gradient(90deg,#38bdf8,#818cf8);-webkit-background-clip:text;-webkit-text-fill-color:transparent;margin-bottom:4px}}
  h2{{font-size:15px;font-weight:700;color:#38bdf8;margin:32px 0 12px;padding-bottom:6px;border-bottom:1px solid #1e293b}}
  .meta{{font-size:11px;color:#475569;margin-bottom:28px}}
  .summary-grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:16px;margin-bottom:8px}}
  .stat-card{{background:#0f1929;border:1px solid #1e293b;border-radius:12px;padding:16px}}
  .stat-card .val{{font-size:22px;font-weight:800;color:#e2e8f0}}
  .stat-card .lbl{{font-size:11px;color:#64748b;margin-top:2px}}
  table{{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:8px}}
  th{{background:#0f172a;color:#38bdf8;padding:9px 12px;text-align:left;font-weight:700;letter-spacing:.05em;font-size:10px;text-transform:uppercase}}
  td{{padding:8px 12px;border-bottom:1px solid #1e293b;color:#cbd5e1;vertical-align:middle}}
  tr:nth-child(even) td{{background:#0b1120}}
  tr:hover td{{background:#111827}}
  .badge{{padding:2px 8px;border-radius:99px;font-size:10px;font-weight:700}}
  .chip{{display:inline-block;padding:4px 10px;border-radius:99px;border:1px solid;font-size:11px;margin-right:6px}}
  code{{background:#1e293b;padding:1px 6px;border-radius:4px;font-size:11px;color:#94a3b8}}
  ul,ol{{padding-left:20px;font-size:13px;color:#94a3b8;line-height:2}}
  li{{margin-bottom:4px}}
  .section{{background:#0b1120;border:1px solid #1e293b;border-radius:16px;padding:24px;margin-bottom:24px}}
  @media print{{body{{background:white;color:#111}}th{{background:#e2e8f0;color:#334155}}td{{border-color:#e2e8f0}}}}
</style>
</head>
<body>
<h1>GameQA AI — QA Report</h1>
<p class="meta">Generated: {data['generated_at']} &nbsp;|&nbsp; Sessions: {data['total_sessions']} &nbsp;|&nbsp; Levels: {data['total_levels']}</p>

<div class="section">
  <h2>Executive Summary</h2>
  <div class="summary-grid">
    <div class="stat-card"><div class="val">{data['total_sessions']}</div><div class="lbl">Sessions Recorded</div></div>
    <div class="stat-card"><div class="val">{data['total_levels']}</div><div class="lbl">Levels Tested</div></div>
    <div class="stat-card"><div class="val">{data['total_bugs']}</div><div class="lbl">Bugs Detected</div></div>
    <div class="stat-card"><div class="val" style="color:{diff_color(data['overall_difficulty'])}">{data['overall_difficulty']}</div><div class="lbl">Overall Difficulty</div></div>
    <div class="stat-card"><div class="val">{data['overall_difficulty_score']:.1f}<span style="font-size:12px;color:#475569">/100</span></div><div class="lbl">Difficulty Score</div></div>
  </div>
  <div style="margin-top:12px">{bugs_by_sev_html}</div>
</div>

<div class="section">
  <h2>Level Statistics</h2>
  <table>
    <tr><th>Level</th><th>Sessions</th><th>Avg Time</th><th>Hints</th><th>Add Row</th><th>Coins +</th><th>Coins −</th><th>Difficulty</th><th>Score</th></tr>
    {level_rows_html}
  </table>
</div>

<div class="section">
  <h2>Bug Report</h2>
  {'<table><tr><th>#</th><th>Type</th><th>Severity</th><th>Description</th><th>Device</th><th>Detected</th></tr>' + bug_rows_html + '</table>' if data['bug_rows'] else '<p style="color:#10b981">✓ No bugs detected during this test run.</p>'}
</div>

<div class="section">
  <h2>Observations</h2>
  <ul>{obs_html}</ul>
</div>

<div class="section">
  <h2>Recommendations</h2>
  <ol>{rec_html}</ol>
</div>

</body>
</html>"""

    # ─────────────────────────── Mock Data ────────────────────────────────────

    def _build_mock_data(self) -> Dict[str, Any]:
        import random
        random.seed(7)

        level_rows = []
        for lvl in range(1, 9):
            base = lvl / 8.0
            ct = int(35 + base * 450 + random.gauss(0, 20))
            hu = max(0, int(base * 8 + random.gauss(0, 1)))
            ar = max(0, int(base * 12 + random.gauss(0, 2)))
            rt = max(0, int(base * 4 + random.gauss(0, 0.5)))
            mv = max(8, int(20 + base * 70 + random.gauss(0, 8)))
            ce = max(0, int(50 - base * 20 + random.gauss(0, 5)))
            cs = max(0, int(base * 15 + random.gauss(0, 3)))
            diff = self.analyzer.analyze_session(ct, hu, ar, rt, mv, level=lvl)
            level_rows.append({
                "level": lvl,
                "sessions": random.randint(3, 8),
                "avg_time": ct,
                "avg_hints": round(hu, 1),
                "avg_add_row": round(ar, 1),
                "avg_coins_earned": ce,
                "avg_coins_spent": cs,
                "difficulty_label": diff["label"],
                "difficulty_score": diff["score_pct"],
                "difficulty_color": diff["color"],
            })

        overall_score = sum(r["difficulty_score"] for r in level_rows) / len(level_rows)
        overall_label = self.analyzer._classify(overall_score / 100)

        bug_rows = [
            {"id": 1, "bug_type": "Crash", "severity": "critical",
             "description": "FATAL EXCEPTION: NullPointerException in RenderingEngine.reloadResources",
             "device_id": "emulator-5554", "detected_at": "2026-07-15T10:12:03", "screenshot_url": None},
            {"id": 2, "bug_type": "Missing Popup", "severity": "high",
             "description": "Victory state classified but no overlay popup detected by CV pipeline.",
             "device_id": "emulator-5554", "detected_at": "2026-07-15T10:24:11", "screenshot_url": None},
            {"id": 3, "bug_type": "Coin Not Updated", "severity": "medium",
             "description": "Coins OCR value unchanged for 34s despite 7 solver moves completing.",
             "device_id": "emulator-5554", "detected_at": "2026-07-15T10:37:52", "screenshot_url": None},
            {"id": 4, "bug_type": "UI Overlap", "severity": "low",
             "description": "Hint Button and Add Row overlap detected (IoU=0.52).",
             "device_id": "emulator-5554", "detected_at": "2026-07-15T10:45:00", "screenshot_url": None},
        ]
        by_sev = {"critical": 1, "high": 1, "medium": 1, "low": 1}

        observations = self._generate_observations(level_rows, bug_rows, by_sev)
        recommendations = self._generate_recommendations(level_rows, bug_rows, by_sev)

        return {
            "generated_at": datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC"),
            "total_sessions": sum(r["sessions"] for r in level_rows),
            "total_levels": len(level_rows),
            "total_bugs": len(bug_rows),
            "overall_difficulty": overall_label,
            "overall_difficulty_score": round(overall_score, 1),
            "level_rows": level_rows,
            "bug_rows": bug_rows,
            "bugs_by_severity": by_sev,
            "observations": observations,
            "recommendations": recommendations,
            "is_mock": True,
        }
