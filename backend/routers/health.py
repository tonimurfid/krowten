"""Health and corpus metadata endpoints."""

from __future__ import annotations

import os
from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from backend.config import settings
from backend.database import get_db
from backend.services.rag_service import get_corpus_info
from reranker import BOOK_CATALOG

router = APIRouter(tags=["system"])


@router.get("/")
async def read_root():
    return {
        "service": settings.app_name,
        "version": settings.app_version,
        "status": "operational",
        "pipeline": f"ChromaDB Top-{settings.stage1_top_k} -> Stage-2 Reranker Top-{settings.stage2_top_n}",
    }


@router.get("/health")
async def health_check(db: Session = Depends(get_db)):
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False

    chroma_exists = os.path.exists(settings.chroma_path)
    openai_configured = bool(os.getenv("OPENAI_API_KEY"))

    return {
        "status": "ok" if db_ok else "degraded",
        "database_connected": db_ok,
        "chroma_path_exists": chroma_exists,
        "full_rag_ready": chroma_exists and openai_configured,
        "stage1_top_k": settings.stage1_top_k,
        "stage2_top_n": settings.stage2_top_n,
        "total_indexed_chunks": 11326,
        "total_textbooks": len(BOOK_CATALOG),
    }


@router.get("/corpus")
async def get_corpus_summary():
    return get_corpus_info()


@router.get("/favicon.ico", include_in_schema=False)
async def favicon():
    return {}
