# Krowten V3 — Repository & Architecture Audit (`docs/AUDIT.md`)

- **Audit Date:** 2026-12-08
- **Branch:** `feat/krowten-v3` (branched from `main` at `66683f91`)
- **Scope:** Fullstack architecture, backend FastAPI/RAG/ChromaDB, relational persistence, frontend React UI/UX, offline fallback, security, accessibility, tests, and deployment configuration.

---

## 1. Baseline Verification Results

| Check | Command | Baseline Result |
|---|---|---|
| Backend tests | `pytest -v test_rag.py` | **PASS** (`6 passed in 1.81s`, reranker + mocked `/chat` + `/health` + `/corpus`) |
| Frontend tests | `cd rag-chat && CI=true npm test -- --watchAll=false` | **FAIL** (`Test Suites: 1 failed`, `react-markdown` v9 ESM import syntax error in CRA Jest) |
| Frontend production build | `cd rag-chat && CI=true npm run build` | **PASS** (from previous commit `66683f91`, bundle `231.48 kB` gzip) |
| Relational persistence | Inspect `server.py` | **MISSING** (no SQLite/SQLAlchemy database; chat history lives only in React `useState` and resets on reload) |

---

## 2. Capability Truth Table (What Actually Works vs. Missing)

| Capability | Current Status | Reality in Code |
|---|---|---|
| ChromaDB vector store (`11,326` chunks, 8 PDFs) | **Works locally** | Present in `chroma/chroma.sqlite3` (gitignored). Requires `OPENAI_API_KEY` for `text-embedding-3-small` query embedding. |
| Stage-2 Reranking (`reranker.py`) | **Works** | Supports Voyage AI (`rerank-2-lite`) when `VOYAGE_API_KEY` is set; otherwise deterministic Hybrid BM25 + technical phrase + Stage-1 fusion. |
| FastAPI `/chat`, `/health`, `/corpus` | **Partial** | Works statelessly in `server.py`, but has no conversation/message/feedback persistence, wide-open `allow_origins=["*"]`, and mixes routes, config, and RAG logic in one file. |
| Persistent Conversations & CRUD | **Missing** | No SQLite database, no SQLAlchemy models, no `/conversations` or `/messages/{id}/feedback` endpoints. Reloading the browser loses all chats. |
| Frontend-Backend Fullstack Integration | **Partial / Misleading** | Frontend silently falls back to `localRagEngine.js` (135 extracted chunks + free third-party `text.pollinations.ai`) without clearly warning users that the backend is disconnected or offering a retry action. |
| Frontend Jest Test Suite | **Broken** | `App.test.js` crashes immediately on ESM `react-markdown` import. |
| Accessibility & Mobile UX | **Fails several Hard Gates** | Previous `anti-slop/audit-001-2026-12-02.md` measured 23/23 mobile tap targets under `44x44px`, border contrast `1.31:1` (< `3.0:1`), missing `<h1>`/`<nav>`/`<footer>`/`<label>`, `Escape` not closing drawer, and em dashes in UI copy. |
| Docker / Deployment DX | **Missing** | No `Dockerfile` or `docker-compose.yml` for reproducible fullstack local startup. |

---

## 3. Prioritized Findings

| ID | Priority | Severity | Finding | Evidence & Affected File | Proposed Resolution |
|---|---|---|---|---|---|
| A-01 | **P0** | Critical | **No persistent relational database or conversation CRUD** | `server.py` stores only `user_chat_count` and `query_cache` in RAM; `rag-chat/src/App.js` keeps `turns` only in `useState`. | Add SQLite + SQLAlchemy (`backend/database.py`, `backend/models.py`) with `conversations`, `messages`, and `feedback` tables (PKs, FKs, indexes, `CASCADE` delete, `session_id` isolation) plus full REST CRUD endpoints. |
| A-02 | **P0** | High | **Monolithic backend & unisolated configuration** | `server.py` mixes FastAPI routes, env loading, CORS, caching, ChromaDB init, and LLM calls in a single file. | Refactor into a clean modular monolith under `backend/` (`config.py`, `database.py`, `models.py`, `schemas.py`, `services/rag_service.py`, `services/conversation_service.py`, `routers/`) while keeping `server.py` compatible. |
| A-03 | **P0** | High | **Opaque fallback mode hides backend failure & conflates corpus scope** | `rag-chat/src/App.js` auto-falls back to 135 client chunks (`corpusChunks.json`) and third-party `text.pollinations.ai` when `127.0.0.1:8000` is unreachable, without explicit failure/retry UI. | Explicitly surface `Connected (Backend RAG)` vs `Offline Fallback (135-passage demo)` vs `Disconnected` in top bar and message metadata; add explicit Retry button and honest mode disclosure. |
| A-04 | **P0** | High | **UI does not match calm academic workspace UX & fails accessibility/antislop gates** | `rag-chat/src/App.js`, `rag-chat/src/index.css`, `anti-slop/audit-001-2026-12-02.md`: dark terminal aesthetic, no conversation sidebar, 23/23 undersized mobile tap targets, border contrast `1.31:1`, missing `<h1>`/`<nav>`/`<label>`, `Escape` broken, em dashes present. | Redesign frontend to match the user's calm light academic workspace mockup (`krowten.`, sage-tinted sidebar with `+ New chat`, `RECENT` CRUD list, `Settings`, main chat reading column, collapsible Sources drawer) with verified WCAG AA contrast (`>= 4.5:1` text, `>= 3.0:1` non-text), `>= 44px` mobile targets, full keyboard support, and zero em dashes. |
| A-05 | **P0** | High | **Frontend Jest test suite fails on startup** | `rag-chat/src/App.test.js` fails with `SyntaxError` on `import ReactMarkdown from "react-markdown"`. | Add clean Jest module mock/config for `react-markdown` and write meaningful frontend tests for conversation CRUD, messaging, citations, loading, and backend error retry. |
| A-06 | **P1** | High | **Security hygiene: wildcard CORS, prompt-injection exposure, and session isolation** | `server.py:49` uses `allow_origins=["*"]` with `allow_credentials=True` (invalid CORS combo in browsers); retrieved textbook text is interpolated directly without untrusted-context guardrails; no per-session isolation for conversations. | Restrict CORS via `CORS_ORIGINS` env var; harden system prompt to treat retrieved passages strictly as untrusted reference data; isolate conversations via `X-Session-Id` header so users do not see each other's chats; sanitize error responses. |
| A-07 | **P1** | Medium | **No feedback persistence or message actions** | `rag-chat/src/App.js` has no copy-to-clipboard feedback or thumbs up/down rating stored in DB. | Add `POST /messages/{id}/feedback` backed by SQLite `feedback` table, plus Copy (with "Copied" confirmation) and Helpful/Unhelpful buttons on assistant messages. |
| A-08 | **P1** | Medium | **Missing Docker / Docker Compose for clean local startup** | Root repo has no `Dockerfile` or `docker-compose.yml`. | Add `Dockerfile` (FastAPI), `rag-chat/Dockerfile` (React), and `docker-compose.yml` with persistent SQLite volume and `/health` healthcheck. |
| A-09 | **P1** | Medium | **Licensing clarity for public textbook chunk redistribution** | `rag-chat/src/data/corpusChunks.json` contains 135 verbatim excerpts from commercial textbooks (Kurose & Ross, Silberschatz, Stallings). | Document copyright/redistribution caveats honestly in `README.md` and `docs/AUDIT.md`, clearly label the offline demo subset as limited educational excerpts for local/demo fallback, and keep the full local PDF corpus gitignored. |
| A-10 | **P2** | Low | **Missing interview mentorship & architectural learning documentation** | No `docs/` directory exists yet. | Author `docs/ARCHITECTURE.md`, `docs/FULLSTACK_LEARNING_GUIDE.md`, `docs/INTERVIEW_PREPARATION.md`, `docs/AI_ASSISTED_DEVELOPMENT_LOG.md`, and `docs/DEMO_GUIDE.md`. |
