# Krowten V3 Interview Preparation Guide (`docs/INTERVIEW_PREPARATION.md`)

Prepared for the technical interview on **December 9, 2026 (13:30 WIB)** covering fullstack development, AI integration, existing system maintenance, and AI-assisted coding.

> **Honesty Guardrail:** Krowten V3 is a deterministic two-stage RAG pipeline (ChromaDB retrieval -> Stage-2 reranking -> grounded LLM synthesis), **not** an autonomous multi-tool agent. When discussing agentic workflows, reference your PT. DOT Indonesia FSD pipeline separately and keep Krowten's capabilities strictly accurate.

---

## 1. Describe a project where you built an AI agent or integrated an LLM into a system.
- **30–60s Answer:** "I built Krowten, a fullstack academic RAG application for computer networking and cybersecurity coursework. Rather than sending raw user prompts directly to an LLM, I paired a FastAPI + SQLite backend with an 11,326-chunk ChromaDB textbook index and a two-stage retrieval-plus-reranking pipeline (`Top-15 -> Top-5`) so every answer is grounded in verifiable textbook pages and persisted across sessions."
- **Deep Technical Explanation:** React (`src/api/client.js`) sends `POST /conversations/{id}/messages` with `X-Session-Id`. `backend/routers/conversations.py` validates the payload via Pydantic (`schemas.py`), loads the last 6 messages from SQLite (`models.py`), calls `backend/services/rag_service.py` (ChromaDB similarity search -> `reranker.py` Voyage AI or Hybrid BM25+Semantic reranker -> OpenAI-compatible LLM with `<retrieved_context>` prompt-injection boundaries), and atomically commits user + assistant messages + JSON citations/telemetry.
- **Source References:** `backend/services/rag_service.py`, `reranker.py`, `backend/routers/conversations.py`.
- **Likely Follow-ups:** How do you prevent hallucinations? What happens if ChromaDB or the LLM times out?
- **Avoid Exaggerating:** Do not call Krowten an autonomous agent or claim tool-calling/streaming if not implemented.

## 2. How did you choose the model, and how do prompt engineering, retrieval, and tool calling work?
- **30–60s Answer:** "I separated embedding (`text-embedding-3-small` for cost-effective dense recall across 11,326 chunks) from generation (any OpenAI-compatible chat model such as DeepSeek or OpenAI via `LLM_BASE_URL`), and inserted a Stage-2 reranker (`reranker.py`) because raw vector search frequently ranks book prefaces or index pages above dense protocol sections."
- **Deep Technical Explanation:** Stage 1 retrieves `K=15` candidates for recall; Stage 2 uses Voyage `rerank-2-lite` when `VOYAGE_API_KEY` is present or falls back to Hybrid BM25Okapi + bilingual technical synonym expansion + bigram phrase matching + TOC/index penalties (`Top-N=5`). Prompt engineering wraps excerpts in `<retrieved_context>` and instructs the model to treat them as untrusted reference data and cite `[1]..[5]`. Krowten uses deterministic RAG rather than dynamic tool calling.
- **Source References:** `get_embedding_function.py`, `reranker.py`, `backend/services/rag_service.py` (`SYSTEM_PROMPT`).
- **Likely Follow-ups:** Why `chunk_size=800` with `80` overlap? How would you evaluate retrieval quality quantitatively?

## 3. What was the hardest technical problem and how did you solve it?
- **30–60s Answer:** "Two real problems stood out: first, dense vector search alone often surfaced textbook index pages or homework questions ahead of actual protocol explanations; second, turning a stateless prototype into a reliable fullstack app where persistence, CORS, error handling, and offline fallback are honest and never silently hide failures."
- **Deep Technical Explanation:** Solved retrieval precision by introducing Stage-2 reranking with rank-delta telemetry (`initial_rank - final_rank`) and index/preface penalties. Solved fullstack reliability by introducing SQLite + SQLAlchemy (`PRAGMA foreign_keys=ON`, `ON DELETE CASCADE`, `X-Session-Id` isolation) and separating `full_rag`, `fallback_corpus`, and `client_offline` modes explicitly in the API response and UI banner.
- **Source References:** `reranker.py`, `backend/database.py`, `backend/services/rag_service.py`, `rag-chat/src/App.js`.

## 4. How did you use AI coding tools the last time you wrote code?
- **30–60s Answer:** "I used an AI coding agent in a structured audit-plan-implement-verify loop to upgrade Krowten from a stateless prototype into a modular fullstack app. I did not accept generated code blindly: I ran baseline tests first, audited security and accessibility with automated scripts, required a clean modular monolith instead of over-engineered frameworks, and verified every CRUD flow and viewport in a real browser."
- **Deep Technical Explanation:** Point to `docs/AUDIT.md` (baseline audit before coding), `DESIGN.md` (explicit palette & contrast verification via `contrast-check.py`), `tests/test_api_and_db.py` (12 automated pytest tests), `rag-chat/src/App.test.js` (4 Jest tests), and `docs/AI_ASSISTED_DEVELOPMENT_LOG.md`.
- **Preparation Note:** Review `backend/models.py`, `backend/routers/conversations.py`, and `rag-chat/src/api/client.js` yourself before the interview so you can walk through every line from memory.

## 5. Describe an example of incorrect AI-generated code and how you detected and fixed it.
- **30–60s Answer:** "During our audit and verification of Krowten, we caught multiple concrete AI-generated defects: wildcard CORS (`allow_origins=['*']` combined with `allow_credentials=True`, which browsers reject), `rag-chat/src/App.test.js` crashing immediately on ESM `react-markdown` imports, non-text border contrast failing WCAG 1.4.11 (`1.31:1` vs `3.0:1`), and mobile tap targets under `44x44px`."
- **Deep Technical Explanation:** Detected via `pytest`, `CI=true npm test`, `contrast-check.py`, and Playwright bounding-box checks. Fixed by replacing wildcard CORS with explicit `CORS_ORIGINS`, mocking `MarkdownRenderer` cleanly in Jest, raising interactive border contrast to `3.77:1–3.85:1` (`#737E78`/`#7B8680`), and enforcing `min-h-[44px]` across interactive controls.
- **Source References:** `docs/AI_ASSISTED_DEVELOPMENT_LOG.md`, `docs/AUDIT.md`, `server.py`, `rag-chat/src/index.css`.

## 6. Explain a system you built from frontend to backend.
- **30–60s Answer:** "Krowten V3 spans React (modular `Sidebar`, `SourcesDrawer`, `SettingsModal`, `api/client.js`) -> FastAPI modular monolith (`routers/`, `services/`, `schemas.py`) -> dual persistence: SQLite via SQLAlchemy for `conversations`, `messages`, and `feedback`, plus ChromaDB for 11,326 textbook embeddings, all packaged with Docker Compose."
- **Source References:** `docs/ARCHITECTURE.md` (architecture, ERD, and sequence diagrams).

## 7. Where can we review your work?
- **30–60s Answer:** "You can inspect the repository at `github.com/tonimurfid/chatbot_matkul_network` (Krowten V3 on branch `feat/krowten-v3`), my portfolio at `fatoni.dev`, and live demo at `bit.ly/krowten`. I can also run Krowten locally right now with FastAPI + SQLite + React to walk through persistence and reranking live."

## 8. What recent AI tools or models have you personally tried?
- **Preparation Note (Personalize Before Interview):** Mention only tools/models you have actually used (e.g., Claude Code, Codex CLI, Antigravity, DeepSeek, OpenAI `text-embedding-3-small`, Voyage reranker, Hugging Face / PyTorch models from your CV). Be ready to explain one concrete strength and one limitation of each.

## 9. Describe how you approach an existing codebase written by another developer.
- **30–60s Answer:** "I start by reading the entrypoint, config, dependencies, and git history, then run baseline tests and start the app to separate what actually works from what the README claims. I write down P0/P1/P2 findings (like `docs/AUDIT.md`), add characterization tests before refactoring, and refactor incrementally rather than rewriting everything from scratch."
- **Source References:** `docs/AUDIT.md`.

## 10. What are the current limitations of your application?
- **30–60s Answer:** "Four honest limitations: (1) isolation uses a browser `X-Session-Id` header rather than full JWT/OAuth2 user authentication; (2) SQLite is ideal for single-node local/demo deployments but should migrate to PostgreSQL for high-concurrency multi-user production; (3) responses return as complete JSON rather than SSE token streaming; and (4) I have not yet run a labeled academic Recall@K / MRR benchmark across all 8 textbooks."
- **Avoid Exaggerating:** Own these limitations directly and explain the exact migration path (SQLAlchemy `DATABASE_URL` swap to PostgreSQL, FastAPI `StreamingResponse` for SSE, OAuth2/JWT middleware).
