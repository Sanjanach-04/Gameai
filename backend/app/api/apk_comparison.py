import logging
from fastapi import APIRouter, Query, HTTPException
from typing import Optional

from app.services.apk_comparison import APKComparisonService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/apk-comparison", tags=["apk-comparison"])
service = APKComparisonService()


@router.get("/games")
def list_games():
    """
    Returns all registered games/APKs with session and bug counts.
    Used to populate the two APK picker dropdowns.
    """
    return service.list_games()


@router.get("/compare")
def compare_apks(
    game_a: int = Query(..., description="Game ID for APK A (baseline)"),
    game_b: int = Query(..., description="Game ID for APK B (target)"),
    is_mock: bool = Query(False, description="Return realistic mock comparison"),
):
    """
    Run a side-by-side comparison between two APK/game versions.

    Returns an 8-dimension metric comparison with deltas, winners,
    scorecard, observations, and raw metric data for both versions.
    """
    if game_a == game_b and not is_mock:
        raise HTTPException(
            status_code=400,
            detail="Cannot compare a game against itself. Select two different versions."
        )

    result = service.compare(game_a, game_b, is_mock=is_mock)

    if "error" in result:
        raise HTTPException(status_code=404, detail=result["error"])

    return result
