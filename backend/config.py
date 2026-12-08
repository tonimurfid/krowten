"""Centralized runtime configuration for the Krowten FastAPI backend."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import List

from dotenv import load_dotenv

load_dotenv()


def _parse_csv(raw: str, default: List[str]) -> List[str]:
    items = [item.strip() for item in (raw or "").split(",") if item.strip()]
    return items or list(default)


@dataclass
class Settings:
    app_name: str = "Krowten Academic RAG API"
    app_version: str = "3.0.0"

    # Relational application database (SQLite via SQLAlchemy)
    database_url: str = field(
        default_factory=lambda: os.getenv("DATABASE_URL", "sqlite:///./krowten_app.db")
    )

    # Vector store & retrieval parameters
    chroma_path: str = field(default_factory=lambda: os.getenv("CHROMA_PATH", "chroma"))
    fallback_corpus_path: str = field(
        default_factory=lambda: os.getenv(
            "FALLBACK_CORPUS_PATH", "rag-chat/src/data/corpusChunks.json"
        )
    )
    stage1_top_k: int = field(default_factory=lambda: int(os.getenv("STAGE1_TOP_K", "15")))
    stage2_top_n: int = field(default_factory=lambda: int(os.getenv("STAGE2_TOP_N", "5")))
    history_window: int = field(default_factory=lambda: int(os.getenv("HISTORY_WINDOW", "6")))

    # LLM provider & timeouts
    llm_model: str = field(default_factory=lambda: os.getenv("LLM_MODEL", "deepseek-flash"))
    llm_base_url: str = field(
        default_factory=lambda: os.getenv("LLM_BASE_URL", "https://api.deepseek.com")
    )
    llm_timeout_sec: float = field(
        default_factory=lambda: float(os.getenv("LLM_TIMEOUT_SEC", "20.0"))
    )
    llm_max_tokens: int = field(
        default_factory=lambda: int(os.getenv("LLM_MAX_TOKENS", "1024"))
    )

    # Security & rate limiting
    cors_origins: List[str] = field(
        default_factory=lambda: _parse_csv(
            os.getenv("CORS_ORIGINS", ""),
            [
                "http://localhost:3000",
                "http://127.0.0.1:3000",
                "http://localhost:4174",
                "http://127.0.0.1:4174",
                "https://chatbot-matkul-network-git-main-tonimurfids-projects.vercel.app",
            ],
        )
    )
    rate_limit_per_window: int = field(
        default_factory=lambda: int(os.getenv("MAX_CHATS_PER_IP", "60"))
    )
    rate_limit_window_sec: int = field(
        default_factory=lambda: int(os.getenv("RATE_LIMIT_WINDOW_SEC", "600"))
    )
    cache_ttl_sec: int = field(default_factory=lambda: int(os.getenv("CACHE_TTL_SEC", "600")))
    default_session_id: str = "default-local-session"
    jwt_secret: str = field(
        default_factory=lambda: os.getenv("JWT_SECRET", "krowten-local-dev-jwt-secret-change-in-prod")
    )
    jwt_expire_hours: int = field(
        default_factory=lambda: int(os.getenv("JWT_EXPIRE_HOURS", "24"))
    )
    google_client_id: str = field(
        default_factory=lambda: os.getenv("GOOGLE_CLIENT_ID", "").strip()
    )


settings = Settings()
