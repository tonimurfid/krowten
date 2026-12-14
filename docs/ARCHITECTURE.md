# Krowten V3 Architecture (`docs/ARCHITECTURE.md`)

## 1. High-Level System Architecture

Krowten V3 is a **modular monolith fullstack AI application** that separates **application persistence (SQLite + SQLAlchemy)** from **semantic textbook retrieval (ChromaDB + Stage-2 Reranker)**.

```mermaid
flowchart LR
    subgraph Client["Frontend (React + Tailwind CSS)"]
        UI["Sidebar + ChatWorkspace + SourcesDrawer + SettingsModal"]
        API["src/api/client.js (REST + X-Session-Id)"]
        OFF["Offline 135-Passage Fallback (Explicitly Labeled)"]
        UI --> API
        UI -. "Only when backend offline & allowed" .-> OFF
    end

    subgraph Backend["FastAPI Modular Monolith (server.py + backend/)"]
        R1["routers/health.py (/health, /corpus)"]
        R2["routers/conversations.py (CRUD + /messages)"]
        R3["routers/feedback.py (/messages/{id}/feedback)"]
        CS["services/conversation_service.py"]
        RS["services/rag_service.py"]
        RR["reranker.py (Voyage AI / Hybrid BM25+Semantic)"]
    end

    subgraph Data["Dual-Store Persistence Layer"]
        SQL[("SQLite (krowten_app.db) Conversations · Messages · Feedback")]
        CHR[("ChromaDB (chroma/) 11,326 Textbook Chunks")]
        LLM["OpenAI-Compatible LLM (DeepSeek / OpenAI / Free API)"]
    end

    API --> R1
    API --> R2
    API --> R3
    R2 --> CS
    R2 --> RS
    R3 --> CS
    CS --> SQL
    RS --> CHR
    RS --> RR
    RS --> LLM
```

---

## 2. Responsibilities by Layer

| Layer | Files | Responsibility |
|---|---|---|
| **Frontend UI** | `rag-chat/src/App.js`, `Sidebar.jsx`, `SourcesDrawer.jsx`, `SettingsModal.jsx` | Renders conversation rail, Markdown answers, inline sources bar, collapsible reranking inspector, copy/feedback actions, and explicit connection status. |
| **Frontend API Client** | `rag-chat/src/api/client.js` | Encapsulates `fetch` calls, `AbortController` timeouts, `X-Session-Id` header persistence, and uniform error normalization. |
| **Backend Entrypoint & Config** | `server.py`, `backend/config.py` | Initializes SQLite schema on startup, configures restricted `CORS_ORIGINS`, mounts modular routers, and retains legacy `POST /chat`. |
| **Application Database (SQLite)** | `backend/database.py`, `backend/models.py`, `backend/services/conversation_service.py` | Stores relational entities (`conversations`, `messages`, `feedback`) with foreign-key cascading deletes, indexes, and per-session isolation. |
| **Vector Database (ChromaDB)** | `chroma/`, `populate_database.py`, `get_embedding_function.py` | Stores `11,326` textbook chunks (`chunk_size=800`, `overlap=80`) embedded with `text-embedding-3-small` for Stage-1 semantic candidate recall. |
| **RAG & Reranking Service** | `backend/services/rag_service.py`, `reranker.py` | Runs Stage-1 retrieval (`Top-K=15`), Stage-2 reranking (`Top-N=5`), prompt-injection-safe prompt assembly, conversation history windowing, latency telemetry, and honest fallback modes. |

---

## 3. Relational Database ERD (SQLite + SQLAlchemy)

```mermaid
erDiagram
    CONVERSATIONS ||--o{ MESSAGES : "has many (CASCADE)"
    MESSAGES ||--o{ FEEDBACK : "has many (CASCADE)"

    CONVERSATIONS {
        string id PK "UUID"
        string session_id "Indexed session isolation key"
        string title "Auto-titled or user-renamed"
        datetime created_at
        datetime updated_at
    }

    MESSAGES {
        string id PK "UUID"
        string conversation_id FK "ON DELETE CASCADE"
        string role "user | assistant | system"
        text content
        string model "LLM or fallback identifier"
        string retrieval_mode "full_rag | fallback_corpus"
        float response_time "Seconds"
        text citations_json "Stage-2 reranked citations"
        text telemetry_json "Stage-1/2 latency & rank gain"
        datetime created_at
    }

    FEEDBACK {
        string id PK "UUID"
        string message_id FK "ON DELETE CASCADE"
        string session_id "Indexed"
        string rating "up | down"
        text comment "Optional"
        datetime created_at
    }
```

**Why SQLite AND ChromaDB?**
- **SQLite** excels at transactional CRUD, foreign keys, `ORDER BY updated_at DESC`, renaming conversations, and cascading deletes.
- **ChromaDB** excels at approximate nearest-neighbor (ANN) vector similarity search over `11,326` embeddings. Using a vector store as a relational CRUD database (or vice versa) would break either data integrity or retrieval speed.

---

## 4. End-to-End Request-Response Sequence

```mermaid
sequenceDiagram
    participant U as User (Browser)
    participant FE as React + apiClient
    participant API as FastAPI (/conversations/{id}/messages)
    participant DB as SQLite (SQLAlchemy)
    participant RAG as ChromaDB + Stage-2 Reranker
    participant LLM as OpenAI-Compatible LLM

    U->>FE: Submit question
    FE->>API: POST /conversations/{id}/messages (X-Session-Id)
    API->>DB: Verify conversation ownership + load last 6 messages
    API->>RAG: Stage-1 similarity search (Top-K = 15)
    RAG->>RAG: Stage-2 Rerank (Voyage AI / Hybrid BM25+Semantic -> Top-N = 5)
    API->>LLM: System prompt (untrusted context boundary) + history + Top-5 excerpts
    LLM-->>API: Grounded academic answer with inline citations
    API->>DB: Atomic commit (user message + assistant message + citations + telemetry)
    API-->>FE: 201 Created (conversation, user_message, assistant_message)
    FE-->>U: Render Markdown answer + clickable Sources bar
```

---

## 5. Failure Handling & Mode Transparency

| Failure Scenario | System Behavior | User Visibility |
|---|---|---|
| FastAPI server offline | Frontend shows `Offline fallback (135 passages)` banner with `Retry connection` button. | Explicit amber banner; user can disable offline fallback in Settings. |
| ChromaDB / OpenAI embedding key unavailable on backend | `rag_service.py` falls back to server-side 135-passage JSON subset and marks `retrieval_mode: "fallback_corpus"`. | Labeled `Backend fallback corpus (135 passages)` on the message and Sources drawer. |
| External LLM timeout / 5xx | `rag_service.py` returns deterministic grounded summary from Top-4 reranked excerpts and marks `generation_mode: "deterministic_fallback"`. | Explicit notice in message body and telemetry. |
| Invalid payload / cross-session access | Pydantic returns `422 Unprocessable Entity`; cross-session ID returns `404 Not Found`. | Error alert banner in workspace without leaking stack traces. |

---

## 6. Key Architectural Trade-Offs

1. **Modular Monolith vs. Microservices**: A single FastAPI service with cleanly separated `routers/`, `services/`, `models.py`, and `schemas.py` avoids network serialization overhead and deployment complexity while staying easy to split later.
2. **Session-Header Isolation (`X-Session-Id`) vs. Full OAuth/JWT**: Enables immediate zero-friction local and interview demos while preventing cross-browser conversation leakage; full authentication (JWT/OAuth + PostgreSQL) is documented as a P2 production upgrade.
3. **Synchronous JSON Response vs. SSE Token Streaming**: Standard JSON `POST` keeps atomic DB persistence and citation telemetry simple and reliable; true SSE streaming is documented as a P2 enhancement.
