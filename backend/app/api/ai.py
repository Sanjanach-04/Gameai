import logging
from fastapi import APIRouter, HTTPException
from typing import Dict, Any, List, Optional
from pydantic import BaseModel

from app.services.qa_assistant import QAAssistantService
from app.services.ai_service import AIService  # keep legacy test-plan endpoint

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ai", tags=["ai"])

qa_assistant = QAAssistantService()
legacy_ai = AIService()


# ── Schemas ────────────────────────────────────────────────────────────────────

class ChatRequest(BaseModel):
    message: str
    game_id: Optional[int] = None
    conversation_history: Optional[List[Dict[str, str]]] = None


# ── QA Assistant chat ──────────────────────────────────────────────────────────

@router.post("/chat")
async def chat_assistant(body: ChatRequest):
    """
    Main AI QA chat endpoint. Accepts a natural-language question and returns
    a structured response grounded in live gameplay metrics:
      - answer        : markdown-formatted AI response
      - intent        : detected question category
      - evidence      : supporting data points cited from the DB
      - suggestions   : follow-up questions / navigation hints
      - context_snapshot : summary of the data used
    """
    if not body.message.strip():
        raise HTTPException(status_code=400, detail="message is required")

    return await qa_assistant.chat(
        message=body.message,
        game_id=body.game_id,
        conversation_history=body.conversation_history,
    )


# ── Legacy test plan endpoint (kept for backwards compat) ──────────────────────

@router.post("/generate-plan/{game_id}")
async def generate_plan(game_id: int):
    return await legacy_ai.generate_test_plan(game_id)


# ── Context snapshot ───────────────────────────────────────────────────────────

@router.get("/context")
async def get_context(game_id: Optional[int] = None):
    """
    Returns the current gameplay data context that the assistant uses
    to answer questions — useful for the frontend context indicator.
    """
    ctx = qa_assistant._build_context(game_id)
    return qa_assistant._summarize_context(ctx)
