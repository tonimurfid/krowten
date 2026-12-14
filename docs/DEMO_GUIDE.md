# Krowten V3 Five-Minute Interview Demo Guide (`docs/DEMO_GUIDE.md`)

## Pre-Demo Startup (2 Terminals or Docker Compose)

**Option A — Local Python + React Build (Fastest):**
```bash
# Terminal 1: Start FastAPI backend (auto-creates krowten_app.db)
uvicorn server:app --host 127.0.0.1 --port 8000

# Terminal 2: Serve production React build (or `npm start` for dev)
python3 -m http.server 4174 --bind 127.0.0.1 --directory rag-chat/build
```
Open: `http://127.0.0.1:4174` (and Swagger OpenAPI docs at `http://127.0.0.1:8000/docs`).

**Option B — Docker Compose:**
```bash
docker compose up --build
```

---

## 5-Minute Walkthrough Script

### Minute 0:00 – 0:45 | Problem & Product Overview
- **Say:** "Krowten is an academic RAG workspace I built for Computer Networking, Wireless, Cybersecurity, and OS coursework. It indexes 8 standard textbooks (11,326 chunks in ChromaDB) and pairs two-stage retrieval + reranking with a fullstack FastAPI + SQLite + React application."
- **Show:** Point to the calm workspace UI: left sidebar (`krowten.`, `+ New chat`, `RECENT`), top bar (`Connected` green status backed by `GET /health`), and welcome suggestions.

### Minute 0:45 – 2:00 | Live Conversation Creation, RAG Query & Citations
- **Action:** Click **`+ New chat`**, then click or type:
  > *"How does TCP establish a connection using the three-way handshake?"*
- **Explain while loading:** "React sends `POST /conversations/{id}/messages` with an `X-Session-Id` header. FastAPI loads recent history from SQLite, retrieves Top-15 candidates, runs our Stage-2 reranker (`reranker.py`) down to Top-5, calls the LLM with an untrusted-context security boundary, and atomically commits both messages + citation JSON to SQLite."
- **Action:** Click the **`Sources · 5 retrieved passages`** card below the answer to open the right `SourcesDrawer`.
- **Show:** Point out the exact textbook (*Computer Networking: A Top-Down Approach*), page number, Stage-1 vector score vs Stage-2 rerank score, rank promotion (`Promoted +N`), and `retrieval_mode`.

### Minute 2:00 – 3:00 | Fullstack CRUD & Persistence Proof
- **Action 1 (Rename):** Hover the conversation in the sidebar, click the pencil icon, rename it to **`TCP handshake`**, press `Enter` (`PATCH /conversations/{id}`).
- **Action 2 (Feedback):** Click **`Helpful`** on the assistant message (`POST /messages/{id}/feedback`).
- **Action 3 (Reload Persistence):** Press **`Ctrl+R` / Refresh** in the browser.
- **Say:** "After a full reload, the sidebar still shows `TCP handshake`, the message thread reloads from SQLite, and the `Helpful` feedback state persists."
- **Action 4 (Follow-up):** Ask a second question from the corpus:
  > *"Compare OSPF intra-AS link-state routing and BGP inter-AS path-vector routing."*

### Minute 3:00 – 4:15 | Architecture: SQLite vs. ChromaDB & Tests
- **Show briefly:** Open `http://127.0.0.1:8000/docs` (FastAPI OpenAPI) and explain:
  - **SQLite + SQLAlchemy (`backend/models.py`)**: owns `conversations`, `messages`, and `feedback` with `ON DELETE CASCADE` and `session_id` isolation.
  - **ChromaDB (`chroma/`)**: owns `11,326` textbook embeddings (`text-embedding-3-small`) for semantic recall.
  - **Honest fallback transparency**: if the backend goes offline, the UI explicitly displays an amber `Offline fallback (135 passages)` banner with `Retry connection` instead of pretending the backend is live.
- **Show test results:** Mention `pytest` (12 passing backend/DB/reranker tests including engine-restart persistence) and Jest (4 passing frontend flow tests).

### Minute 4:15 – 5:00 | Honest Limitations & Production Next Steps
- **Say:** "For an interview-ready modular monolith, I kept auth lightweight using `X-Session-Id` isolation and SQLite. For multi-user public production, I would upgrade to JWT/OAuth2 authentication, PostgreSQL, SSE token streaming, and an offline evaluation benchmark (Recall@K / MRR) on labeled exam questions."
