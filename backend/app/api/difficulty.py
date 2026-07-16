import logging
from fastapi import APIRouter, Query, HTTPException
from typing import Optional
from pydantic import BaseModel

from app.services.difficulty_analyzer import DifficultyAnalyzerService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/difficulty", tags=["difficulty"])
analyzer = DifficultyAnalyzerService()


# ── Schema ─────────────────────────────────────────────────────────────────────

class CustomAnalysisRequest(BaseModel):
    completion_time: int   # seconds
    hints_used: int
    add_row_usage: int
    retries: int
    moves: int


# ── Endpoints ──────────────────────────────────────────────────────────────────

@router.get("/report")
def get_difficulty_report(
    game_id: Optional[int] = Query(None, description="Filter by game ID"),
    level: Optional[int] = Query(None, description="Filter by specific level number"),
    is_mock: bool = Query(False, description="Return realistic mock data"),
    limit: int = Query(200, ge=1, le=500),
):
    """
    Generate a full difficulty analysis report aggregated across all stored
    TestRun sessions matching the optional filters.

    Returns overall difficulty label, per-level breakdowns, metric averages,
    label distribution, and individual session scores.
    """
    if is_mock:
        return analyzer._generate_mock_report()

    return analyzer.generate_difficulty_report(game_id=game_id, level=level, limit=limit)


@router.get("/session/{test_run_id}")
def analyze_session_by_id(test_run_id: int):
    """
    Analyse a single TestRun session by its database ID.
    Returns difficulty label, score, feature contributions, and raw inputs.
    """
    result = analyzer.analyze_from_test_run_id(test_run_id)
    if "error" in result:
        raise HTTPException(status_code=404, detail=result["error"])
    return result


@router.post("/analyze")
def analyze_custom_inputs(body: CustomAnalysisRequest):
    """
    One-shot difficulty classification for ad-hoc metric inputs.
    Useful for the frontend sandbox / difficulty calculator widget.
    """
    return analyzer.analyze_custom(
        completion_time=body.completion_time,
        hints_used=body.hints_used,
        add_row_usage=body.add_row_usage,
        retries=body.retries,
        moves=body.moves,
    )


@router.get("/labels")
def get_label_definitions():
    """
    Returns the 5 difficulty label definitions, score ranges, colors, and weights
    used by the analyzer — useful for rendering the frontend legend.
    """
    from app.services.difficulty_analyzer import LABEL_CONFIG, WEIGHTS, METRIC_RANGES, DIFFICULTY_LABELS
    return {
        "labels": DIFFICULTY_LABELS,
        "config": LABEL_CONFIG,
        "weights": WEIGHTS,
        "metric_ranges": METRIC_RANGES,
    }
