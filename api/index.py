"""Vercel Serverless ASGI entrypoint mounting Krowten V3 FastAPI backend at /api/*."""

from __future__ import annotations

import os
import sys

# Ensure repository root is importable when Vercel loads api/index.py
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

# Serverless-safe writable /tmp defaults (overridable via Vercel Environment Variables)
os.environ.setdefault("DATABASE_URL", "sqlite:////tmp/krowten_app.db")
os.environ.setdefault("CHROMA_PATH", "/tmp/krowten_chroma")
os.environ.setdefault(
    "CORPUS_FTS_URL",
    "https://github.com/tonimurfid/krowten/releases/download/v3.0.0-corpus/krowten-fts5-11326.sqlite3",
)
os.environ.setdefault("LLM_MODEL", "deepseek-flash")
os.environ.setdefault("LLM_BASE_URL", "https://api.deepseek.com")

from backend.database import init_db  # noqa: E402
from server import app as fastapi_app  # noqa: E402

# Initialize SQLite tables eagerly on cold start
init_db()


class _StripApiPrefixASGI:
    """Strip leading `/api` prefix from Vercel rewrites before delegating to FastAPI."""

    def __init__(self, inner_app):
        self._inner = inner_app

    async def __call__(self, scope, receive, send):
        if scope.get("type") in ("http", "websocket"):
            path = scope.get("path", "")
            if path == "/api":
                scope = dict(scope, path="/")
            elif path.startswith("/api/"):
                scope = dict(scope, path=path[4:])
        await self._inner(scope, receive, send)


app = _StripApiPrefixASGI(fastapi_app)
