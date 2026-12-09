"""
Krowten V3 FastAPI Application Entrypoint.

Mounts the modular monolith routers (health, conversations, feedback) backed by
SQLite/SQLAlchemy while preserving backward-compatible `POST /chat` behavior.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
import logging
import os
import threading
import urllib.request

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware

from backend.config import settings
from backend.database import init_db
from backend.routers import auth, conversations, feedback, health
from backend.schemas import QueryRequest
from backend.services import rag_service

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger("krowten.server")


def _download_fts5_corpus_if_needed() -> None:
    """Download the slim 11,326-chunk FTS5 SQLite index on cloud boot if CORPUS_FTS_URL is set."""
    url = os.getenv("CORPUS_FTS_URL", "").strip()
    if not url.startswith("https://"):
        return
    target_path = os.path.join(settings.chroma_path, "chroma.sqlite3")
    if os.path.exists(target_path) and os.path.getsize(target_path) > 1_000_000:
        return
    try:
        os.makedirs(settings.chroma_path, exist_ok=True)
        tmp_path = f"{target_path}.downloading"
        logger.info("Downloading 11,326-chunk FTS5 corpus from %s", url)
        req = urllib.request.Request(url, headers={"User-Agent": "Krowten-Academic-RAG/3.0"})
        with urllib.request.urlopen(req, timeout=60) as resp, open(tmp_path, "wb") as out:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                out.write(chunk)
        os.replace(tmp_path, target_path)
        logger.info("FTS5 corpus ready at %s (%d bytes)", target_path, os.path.getsize(target_path))
    except Exception as exc:
        logger.warning("Could not download FTS5 corpus from CORPUS_FTS_URL: %s", exc)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    if settings.jwt_secret == "krowten-local-dev-jwt-secret-change-in-prod":
        logger.warning(
            "Security notice: JWT_SECRET is using the default local-dev placeholder. "
            "Set a strong random JWT_SECRET in .env before production deployment."
        )
    if os.getenv("CORPUS_FTS_URL", "").strip():
        threading.Thread(target=_download_fts5_corpus_if_needed, daemon=True).start()
    yield


app = FastAPI(
    title=settings.app_name,
    description=(
        "Two-stage Retrieval-Augmented Generation API for Computer Networking, Wireless Systems, "
        "Cybersecurity, Operating Systems, and Computer Architecture coursework with SQLite persistence."
    ),
    version=settings.app_version,
    lifespan=lifespan,
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=r"^https://[a-z0-9-]*?(krowten|chatbot-matkul-network|rag-chat)[a-z0-9-]*\.vercel\.app$",
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Session-Id", "Authorization"],
)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(conversations.router)
app.include_router(feedback.router)

# Compatibility shims for existing tests that patch server.get_vector_db / server.get_llm_client
get_vector_db = rag_service.get_vector_db
get_llm_client = rag_service.get_llm_client
user_chat_count = rag_service._rate_limit_hits
query_cache = rag_service._query_cache


@app.post("/chat", tags=["legacy"])
async def chat(query: QueryRequest, request: Request):
    """Stateless compatibility endpoint preserved from Krowten V2."""
    client_ip = request.client.host if request.client else "127.0.0.1"
    if not rag_service.check_rate_limit(client_ip):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit reached. Please wait before sending more queries.",
        )

    try:
        db_override = get_vector_db() if get_vector_db is not rag_service.get_vector_db else None
        llm_override = get_llm_client() if get_llm_client is not rag_service.get_llm_client else None
        return await rag_service.execute_rag_pipeline(
            query_text=query.query_text,
            top_k=query.top_k,
            top_n=query.top_n,
            vector_db_override=db_override,
            llm_client_override=llm_override,
        )
    except Exception as exc:
        logger.error("Error processing /chat query: %s", exc)
        raise HTTPException(status_code=500, detail="Internal error while processing query.") from exc


def main():
    import uvicorn

    init_db()
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8000")))


if __name__ == "__main__":
    main()
