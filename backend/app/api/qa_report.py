import logging
from fastapi import APIRouter, Query, HTTPException
from fastapi.responses import Response, StreamingResponse
from typing import Optional, List

from app.services.qa_report import QAReportService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/qa-report", tags=["qa-report"])
report_service = QAReportService()


# ── Preview (JSON) ─────────────────────────────────────────────────────────────

@router.get("/preview")
def get_report_preview(
    game_id: Optional[int] = Query(None),
    is_mock: bool = Query(False),
):
    """
    Returns the full assembled QA report data as JSON — used by the
    frontend to render a live preview before exporting.
    """
    return report_service.build_report_data(game_id=game_id, is_mock=is_mock)


# ── PDF Export ─────────────────────────────────────────────────────────────────

@router.get("/export/pdf")
def export_pdf(
    game_id: Optional[int] = Query(None),
    is_mock: bool = Query(False),
):
    """
    Generates and streams a professional PDF QA report.
    """
    try:
        data = report_service.build_report_data(game_id=game_id, is_mock=is_mock)
        pdf_bytes = report_service.export_pdf(data)
        filename = f"qa_report_{data['generated_at'].replace(' ', '_').replace(':', '-')}.pdf"
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.error(f"PDF export error: {e}")
        raise HTTPException(status_code=500, detail=f"PDF generation failed: {str(e)}")


# ── Excel Export ───────────────────────────────────────────────────────────────

@router.get("/export/excel")
def export_excel(
    game_id: Optional[int] = Query(None),
    is_mock: bool = Query(False),
):
    """
    Generates and streams an Excel (.xlsx) QA report with multiple sheets.
    """
    try:
        data = report_service.build_report_data(game_id=game_id, is_mock=is_mock)
        excel_bytes = report_service.export_excel(data)
        filename = f"qa_report_{data['generated_at'].replace(' ', '_').replace(':', '-')}.xlsx"
        return Response(
            content=excel_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.error(f"Excel export error: {e}")
        raise HTTPException(status_code=500, detail=f"Excel generation failed: {str(e)}")


# ── CSV Export ─────────────────────────────────────────────────────────────────

@router.get("/export/csv")
def export_csv(
    game_id: Optional[int] = Query(None),
    is_mock: bool = Query(False),
):
    """
    Generates and streams a multi-section CSV QA report.
    """
    try:
        data = report_service.build_report_data(game_id=game_id, is_mock=is_mock)
        csv_bytes = report_service.export_csv(data)
        filename = f"qa_report_{data['generated_at'].replace(' ', '_').replace(':', '-')}.csv"
        return Response(
            content=csv_bytes,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except Exception as e:
        logger.error(f"CSV export error: {e}")
        raise HTTPException(status_code=500, detail=f"CSV generation failed: {str(e)}")


# ── HTML Export ────────────────────────────────────────────────────────────────

@router.get("/export/html")
def export_html(
    game_id: Optional[int] = Query(None),
    is_mock: bool = Query(False),
):
    """
    Generates and streams an inline-styled dark-theme HTML QA report.
    Printable and shareable without any external CSS dependencies.
    """
    try:
        data = report_service.build_report_data(game_id=game_id, is_mock=is_mock)
        html_str = report_service.export_html(data)
        filename = f"qa_report_{data['generated_at'].replace(' ', '_').replace(':', '-')}.html"
        return Response(
            content=html_str.encode("utf-8"),
            media_type="text/html",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except Exception as e:
        logger.error(f"HTML export error: {e}")
        raise HTTPException(status_code=500, detail=f"HTML generation failed: {str(e)}")
