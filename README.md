# Krowten V3 — Academic RAG Workspace (FastAPI + SQLite + ChromaDB + React)

**Krowten** is a fullstack academic Retrieval-Augmented Generation (RAG) workspace for **Computer Networking, Wireless Communications, Cybersecurity, Operating Systems, and Computer Architecture** coursework.

It pairs a **modular FastAPI + SQLite/SQLAlchemy backend** (persistent conversations, messages, and feedback with session isolation) with a **two-stage RAG + Reranking pipeline** (`ChromaDB Top-15 -> Stage-2 Reranker Top-5` over `11,326` indexed textbook chunks) and a **calm, accessible React + Tailwind CSS workspace**.

---

## Architecture Overview

- **Frontend (`rag-chat/`):** React + Tailwind CSS workspace (`Sidebar`, `SourcesDrawer`, `SettingsModal`, `api/client.js`) with explicit backend connection status, conversation CRUD (create, switch, inline rename, confirmed delete), Markdown rendering, copy-to-clipboard, thumbs up/down feedback, and collapsible Stage-1/Stage-2 source inspection.
- **Backend (`server.py` + `backend/`):** Modular FastAPI monolith separating `config.py`, `database.py`, `models.py`, `schemas.py`, `services/rag_service.py`, `services/conversation_service.py`, and `routers/` (`health.py`, `conversations.py`, `feedback.py`).
- **Application Database (SQLite + SQLAlchemy):** Persists `conversations`, `messages` (including citations and telemetry JSON), and `feedback` with `PRAGMA foreign_keys=ON`, `ON DELETE CASCADE`, and `X-Session-Id` session isolation.
- **Vector Database (ChromaDB):** Stores `11,326` textbook chunks (`chunk_size=800`, `overlap=80`, `text-embedding-3-small`) across 8 standard textbooks.

See detailed diagrams and learning guides in [`docs/`](./docs/):
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — System architecture, ERD, sequence diagram, failure modes, and trade-offs
- [`docs/AUDIT.md`](./docs/AUDIT.md) — Baseline repository audit and prioritized findings
- [`docs/FULLSTACK_LEARNING_GUIDE.md`](./docs/FULLSTACK_LEARNING_GUIDE.md) — Fullstack concepts mapped directly to Krowten's code
- [`docs/INTERVIEW_PREPARATION.md`](./docs/INTERVIEW_PREPARATION.md) — Technical interview Q&A and honesty guardrails
- [`docs/AI_ASSISTED_DEVELOPMENT_LOG.md`](./docs/AI_ASSISTED_DEVELOPMENT_LOG.md) — Real issues found and fixed during development
- [`docs/DEMO_GUIDE.md`](./docs/DEMO_GUIDE.md) — 5-minute live demo walkthrough
- [`DESIGN.md`](./DESIGN.md) — Design direction, WCAG AA contrast verification, and dials

---

## Quick Start (Local Development)

### 1. Backend (FastAPI + SQLite)
```bash
cp .env.example .env
pip install -r requirements.txt
uvicorn server:app --host 127.0.0.1 --port 8000
```
- SQLite database (`krowten_app.db`) is initialized automatically on startup.
- OpenAPI Swagger UI: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/health`

### 2. Frontend (React)
```bash
cd rag-chat
npm install --legacy-peer-deps
npm start
```
Production build:
```bash
cd rag-chat
CI=true npm run build
```

### 3. Docker Compose (Backend + Frontend + Persistent SQLite Volume)
```bash
docker compose up --build
```
- Frontend: `http://127.0.0.1:4174`
- Backend API: `http://127.0.0.1:8000`

---

## Running Automated Tests

### Backend (`pytest`)
```bash
pytest -v test_rag.py tests/test_api_and_db.py
```

### Frontend (`Jest + React Testing Library`)
```bash
cd rag-chat
CI=true npm test -- --watchAll=false
```

---

## REST API Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Database connectivity, ChromaDB status, and pipeline configuration |
| `GET` | `/corpus` | Indexed textbook catalog (`8` books, `11,326` chunks) |
| `GET` | `/conversations` | List conversations scoped to `X-Session-Id` |
| `POST` | `/conversations` | Create a new conversation (`201 Created`) |
| `GET` | `/conversations/{id}` | Retrieve conversation detail with ordered messages and feedback |
| `PATCH` | `/conversations/{id}` | Rename a conversation |
| `DELETE` | `/conversations/{id}` | Delete a conversation and cascade-delete its messages & feedback (`204`) |
| `GET` | `/conversations/{id}/messages` | List messages for a conversation |
| `POST` | `/conversations/{id}/messages` | Run 2-stage RAG + Reranking + LLM and persist the exchange (`201`) |
| `POST` | `/messages/{id}/feedback` | Save or update thumbs `up`/`down` feedback (`201`) |
| `POST` | `/chat` | Stateless legacy endpoint preserved for backward compatibility |

---

## Retrieval & Fallback Transparency

Krowten explicitly distinguishes its execution modes in both API responses (`retrieval_mode`) and the UI:
1. **`full_rag`**: Backend ChromaDB (`11,326` chunks) + Stage-2 reranking + LLM synthesis + SQLite persistence.
2. **`fallback_corpus`**: Backend server-side fallback over the `135`-passage subset when ChromaDB or `OPENAI_API_KEY` is unavailable (still persists to SQLite).
3. **`client_offline`**: Optional browser-side fallback over the `135`-passage subset when the FastAPI server is unreachable (explicitly labeled in an amber banner; does not persist to SQLite).

> **Licensing Note:** Commercial textbook PDFs are gitignored and remain local only. The `135`-passage fallback subset in `rag-chat/src/data/corpusChunks.json` is intended strictly for local/educational demonstration; for wide public redistribution, replace it with open-licensed educational resources (OER).
