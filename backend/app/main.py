import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.auth import router as auth_router
from app.api.games import router as games_router
from app.api.emulator import router as emulator_router
from app.api.emulator_detector import router as emulator_detector_router
from app.api.screen_recorder import router as screen_recorder_router
from app.api.input_automation import router as input_automation_router
from app.api.gameplay_agent import router as gameplay_agent_router
from app.api.bug_detector import router as bug_detector_router
from app.api.difficulty import router as difficulty_router
from app.api.qa_report import router as qa_report_router
from app.api.apk_comparison import router as apk_comparison_router
from app.api.reports import router as reports_router
from app.api.analytics import router as analytics_router
from app.api.ai import router as ai_router
from app.utils.logger import setup_logger

from app.database.session import engine
from app.database.base import Base
import app.models # Register all models

# Initialize database tables
try:
    Base.metadata.create_all(bind=engine)
except Exception as e:
    print(f"Error creating database tables: {e}")

# Initialize logging
setup_logger()

app = FastAPI(
    title="GameQA AI Backend API",
    description="Backend API for automated AI-powered Android game testing platform.",
    version="1.0.0"
)

# CORS — reads ALLOWED_ORIGINS env var in production, falls back to wildcard for dev
_raw_origins = os.getenv("ALLOWED_ORIGINS", "*")
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(",")] if _raw_origins != "*" else ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include sub-routers under "/api" prefix
app.include_router(auth_router, prefix="/api")
app.include_router(games_router, prefix="/api")
app.include_router(emulator_router, prefix="/api")
app.include_router(emulator_detector_router, prefix="/api")
app.include_router(screen_recorder_router, prefix="/api")
app.include_router(input_automation_router, prefix="/api")
app.include_router(gameplay_agent_router, prefix="/api")
app.include_router(bug_detector_router, prefix="/api")
app.include_router(difficulty_router, prefix="/api")
app.include_router(qa_report_router, prefix="/api")
app.include_router(apk_comparison_router, prefix="/api")
app.include_router(reports_router, prefix="/api")
app.include_router(analytics_router, prefix="/api")
app.include_router(ai_router, prefix="/api")

@app.get("/health")
@app.get("/api/health")
def health_check():
    """
    Health check endpoint — available at both /health (Railway) and /api/health.
    """
    return {
        "status": "healthy",
        "service": "GameQA AI API Engine",
        "version": "1.0.0"
    }
