"""
Krowten Academic RAG + Stage-2 Reranking FastAPI Server.

Provides two-stage retrieval-augmented generation over 8 computer networking,
wireless communication, cybersecurity, and operating systems textbooks
(11,326 indexed ChromaDB chunks).
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from reranker import BOOK_CATALOG, rerank_candidates

load_dotenv()

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger("krowten.server")

CHROMA_PATH = os.getenv("CHROMA_PATH", "chroma")
STAGE1_TOP_K = int(os.getenv("STAGE1_TOP_K", "15"))
STAGE2_TOP_N = int(os.getenv("STAGE2_TOP_N", "5"))
MAX_CHATS_PER_IP = int(os.getenv("MAX_CHATS_PER_IP", "50"))

PROMPT_TEMPLATE = """You are Krowten, an academic teaching assistant for Computer Networking, Wireless Systems, Cybersecurity, Operating Systems, and Computer Architecture coursework.

Use ONLY the retrieved and reranked textbook excerpts below to answer the student's question accurately.
- Cite the exact textbook and page number inline (e.g., [Computer Networking: A Top-Down Approach (8th Ed.), Page 256]).
- Respond in the same language as the student's question (Indonesian or English), while preserving standard technical terms (e.g., SYN, ACK, CSMA/CA, OSPF, BGP, CIA Triad).
- If the answer is not supported by the provided context, state clearly that the current textbook context does not cover that specific detail.

Reranked Textbook Context (Top-{top_n} from Top-{top_k} candidates):
{context}

---

Student Question: {question}
"""

app = FastAPI(
    title="Krowten Academic RAG + Reranking API",
    description="Two-stage Retrieval-Augmented Generation API for Computer Networking & Cybersecurity coursework.",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Lazy-initialized runtime resources so unit tests can import `app` without requiring active API keys
_db_instance = None
_llm_client = None
user_chat_count: Dict[str, int] = {}
query_cache: Dict[str, Dict[str, Any]] = {}


def get_vector_db():
    global _db_instance
    if _db_instance is None:
        from langchain_community.vectorstores import Chroma
        from get_embedding_function import get_embedding_function

        embedding_fn = get_embedding_function()
        _db_instance = Chroma(persist_directory=CHROMA_PATH, embedding_function=embedding_fn)
    return _db_instance


def get_llm_client():
    global _llm_client
    if _llm_client is None:
        from openai import OpenAI

        api_key = (
            os.getenv("API_KEY")
            or os.getenv("DEEPSEEK_API_KEY")
            or os.getenv("GROQ_API_KEY")
            or os.getenv("OPENAI_API_KEY")
            or "free-pollinations"
        )
        default_base = (
            "https://text.pollinations.ai/openai"
            if api_key == "free-pollinations"
            else "https://api.deepseek.com"
        )
        base_url = os.getenv("LLM_BASE_URL", default_base)
        _llm_client = OpenAI(api_key=api_key, base_url=base_url)
    return _llm_client


class QueryRequest(BaseModel):
    query_text: str = Field(..., min_length=1, description="Academic question from the user.")
    top_k: Optional[int] = Field(default=None, ge=3, le=30, description="Stage-1 candidate pool size.")
    top_n: Optional[int] = Field(default=None, ge=1, le=10, description="Stage-2 reranked context size.")


async def query_rag(
    query_text: str,
    top_k: int = STAGE1_TOP_K,
    top_n: int = STAGE2_TOP_N,
) -> Dict[str, Any]:
    cache_key = f"{query_text.strip().lower()}::{top_k}::{top_n}"
    if cache_key in query_cache:
        cached_res = dict(query_cache[cache_key])
        cached_res["cached"] = True
        return cached_res

    t_start = time.perf_counter()

    # Stage 1: Dense Candidate Retrieval from ChromaDB
    t_ret0 = time.perf_counter()
    db = get_vector_db()
    raw_candidates = await asyncio.to_thread(
        db.similarity_search_with_score,
        query_text,
        k=top_k,
    )
    retrieval_ms = round((time.perf_counter() - t_ret0) * 1000.0, 2)

    # Stage 2: Cross / Hybrid Reranking (Top-K -> Top-N)
    reranked_chunks, rerank_telemetry = rerank_candidates(
        query=query_text,
        raw_candidates=raw_candidates,
        top_n=top_n,
    )

    context_blocks = []
    for chunk in reranked_chunks:
        header = f"[Rank #{chunk.final_rank} | {chunk.formatted_citation} | Rerank={chunk.rerank_score:.2f} | Stage1={chunk.vector_score:.2f}]"
        context_blocks.append(f"{header}\n{chunk.content}")

    context_text = "\n\n---\n\n".join(context_blocks)
    prompt = PROMPT_TEMPLATE.format(
        top_n=len(reranked_chunks),
        top_k=len(raw_candidates),
        context=context_text,
        question=query_text,
    )

    # Stage 3: Grounded LLM Synthesis
    t_gen0 = time.perf_counter()
    client = get_llm_client()
    model_name = os.getenv("LLM_MODEL", "deepseek-chat")
    completion = await asyncio.to_thread(
        client.chat.completions.create,
        model=model_name,
        messages=[
            {
                "role": "system",
                "content": "You are Krowten, a rigorous academic AI assistant for computer networking and cybersecurity.",
            },
            {"role": "user", "content": prompt},
        ],
        stream=False,
    )
    generation_ms = round((time.perf_counter() - t_gen0) * 1000.0, 2)
    response_text = completion.choices[0].message.content

    total_elapsed = round(time.perf_counter() - t_start, 3)
    sources = [c.chunk_id for c in reranked_chunks]
    citations = [c.to_dict() for c in reranked_chunks]

    payload = {
        "response": response_text,
        "sources": sources,
        "citations": citations,
        "response_time": total_elapsed,
        "cached": False,
        "telemetry": {
            **rerank_telemetry,
            "retrieval_ms": retrieval_ms,
            "generation_ms": generation_ms,
            "total_ms": round(total_elapsed * 1000.0, 2),
            "llm_model": model_name,
        },
    }
    query_cache[cache_key] = payload
    return payload


@app.get("/")
async def read_root():
    return {
        "service": "Krowten Academic RAG + Reranking API",
        "version": "2.0.0",
        "status": "operational",
        "pipeline": f"ChromaDB Top-{STAGE1_TOP_K} -> Stage-2 Reranker Top-{STAGE2_TOP_N}",
    }


@app.get("/health")
async def health_check():
    return {
        "status": "ok",
        "chroma_path_exists": os.path.exists(CHROMA_PATH),
        "stage1_top_k": STAGE1_TOP_K,
        "stage2_top_n": STAGE2_TOP_N,
        "total_indexed_chunks": 11326,
        "total_textbooks": len(BOOK_CATALOG),
    }


@app.get("/corpus")
async def get_corpus_summary():
    books = [
        {
            "source": src,
            **info,
        }
        for src, info in BOOK_CATALOG.items()
    ]
    return {
        "total_chunks": 11326,
        "total_textbooks": len(books),
        "chunk_size": 800,
        "chunk_overlap": 80,
        "embedding_model": "text-embedding-3-small",
        "books": books,
    }


@app.get("/favicon.ico")
async def favicon():
    return {}


@app.post("/chat")
async def chat(query: QueryRequest, request: Request):
    client_ip = request.client.host if request.client else "127.0.0.1"

    if client_ip not in user_chat_count:
        user_chat_count[client_ip] = 0

    if user_chat_count[client_ip] >= MAX_CHATS_PER_IP:
        return {
            "response": "Batas sesi kueri untuk IP ini telah tercapai. Silakan muat ulang sesi atau coba kembali nanti.",
            "sources": [],
            "citations": [],
            "rate_limited": True,
            "telemetry": {
                "k_retrieved": 0,
                "top_n": 0,
                "reranker_model": "rate-limited",
                "rerank_ms": 0.0,
            },
        }

    user_chat_count[client_ip] += 1

    try:
        top_k = query.top_k or STAGE1_TOP_K
        top_n = query.top_n or STAGE2_TOP_N
        return await query_rag(query.query_text, top_k=top_k, top_n=top_n)
    except Exception as exc:
        logger.error("Error processing /chat query: %s", exc)
        raise HTTPException(status_code=500, detail=str(exc)) from exc


def main():
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8000")))


if __name__ == "__main__":
    main()
