# Krowten V3 Fullstack Learning Guide (`docs/FULLSTACK_LEARNING_GUIDE.md`)

A practical guide mapping core fullstack concepts directly to the actual files and functions in Krowten V3, written for an AI/ML Engineer preparing for a fullstack + AI engineering interview.

---

## 1. React Components & Props
- **Simple explanation:** A React component is a JavaScript function that returns UI markup (JSX). **Props** are read-only inputs passed from a parent component to a child component.
- **Where in Krowten:** `rag-chat/src/components/Sidebar.jsx` (`Sidebar`), `SourcesDrawer.jsx` (`SourcesDrawer`), `SettingsModal.jsx` (`SettingsModal`), rendered by `rag-chat/src/App.js`.
- **Actual code (`rag-chat/src/App.js`):**
  ```jsx
  <SourcesDrawer
    isOpen={Boolean(inspectedMessage)}
    onClose={() => setInspectedMessageId(null)}
    message={inspectedMessage}
  />
  ```
- **Why needed:** Splits a 600-line monolith into focused, testable units where `App.js` owns shared state and child components handle presentation.
- **If it failed:** Missing props or mutating props directly causes stale renders or `TypeError` crashes when opening the Sources drawer.
- **Interview Q&A:** *Q: Why keep state in `App.js` and pass callbacks like `onSelectConversation` down to `Sidebar`?* **A:** Lifting state up gives a single source of truth so selecting or deleting a conversation in `Sidebar` immediately updates both `ChatWorkspace` and `SourcesDrawer`.

## 2. State (`useState`) & Side Effects (`useEffect`)
- **Simple explanation:** `useState` stores reactive UI data (like `conversations`, `messages`, `isSending`) that triggers a re-render when updated. `useEffect` runs side effects after render, such as fetching initial data or listening for the `Escape` key.
- **Where in Krowten:** `rag-chat/src/App.js` (`loadWorkspace` inside `useEffect`) and `rag-chat/src/components/SourcesDrawer.jsx` (`keydown` listener).
- **Actual code (`rag-chat/src/components/SourcesDrawer.jsx`):**
  ```jsx
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);
  ```
- **Why needed:** Automatically loads persisted conversations on page load and cleans up event listeners to avoid memory leaks.
- **If it failed:** Omitting the dependency array or cleanup causes infinite fetch loops or leaking `keydown` handlers.
- **Interview Q&A:** *Q: Why does `useEffect` return a cleanup function?* **A:** To unregister event listeners or abort in-flight requests when a component unmounts or dependencies change.

## 3. Event Handling & Conditional Rendering
- **Simple explanation:** Event handlers (`onClick`, `onSubmit`, `onChange`) react to user actions; conditional rendering (`isLoading ? ... : ...`) swaps UI states cleanly.
- **Where in Krowten:** `rag-chat/src/App.js` (`handleSendMessage`, loading/empty/error blocks) and `Sidebar.jsx` (inline rename & delete confirmation).
- **Actual code (`rag-chat/src/App.js`):**
  ```jsx
  {isSending && <div role="status">Retrieving textbook passages...</div>}
  {errorState && <div role="alert">{errorState.message}</div>}
  ```
- **Why needed:** Gives users clear feedback across empty, loading, success, and error states instead of a silent blank screen.
- **If it failed:** Double submissions occur if `disabled={isSending}` is missing, or users do not know a request failed.
- **Interview Q&A:** *Q: How do you prevent duplicate message submissions?* **A:** Guard the handler with `if (!queryText || isSending) return;` and disable the submit button while `isSending` is `true`.

## 4. API Requests, `async/await`, HTTP Methods, JSON & Status Codes
- **Simple explanation:** The frontend communicates with FastAPI over HTTP using `fetch` with `async/await`, JSON payloads, standard REST verbs (`GET`, `POST`, `PATCH`, `DELETE`), and status codes (`200 OK`, `201 Created`, `204 No Content`, `400`, `404`, `422`, `429`, `500`).
- **Where in Krowten:** `rag-chat/src/api/client.js` (`requestJson`, `apiClient`).
- **Actual code (`rag-chat/src/api/client.js`):**
  ```js
  const resp = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", "X-Session-Id": sessionId },
    signal: controller.signal,
  });
  ```
- **Why needed:** Centralizes base URL, `X-Session-Id`, timeout (`AbortController`), and error parsing in one file.
- **If it failed:** Without `resp.ok` checks, `fetch` does NOT reject on `404` or `500`, causing silent bugs when parsing error JSON as data.
- **Interview Q&A:** *Q: Why use `PATCH` instead of `PUT` for renaming a conversation?* **A:** `PATCH /conversations/{id}` performs a partial update (only `title`), whereas `PUT` implies replacing the entire resource.

## 5. FastAPI Routing & Pydantic Validation
- **Simple explanation:** FastAPI maps URL paths + HTTP methods to Python functions using `APIRouter`, while Pydantic automatically validates incoming JSON types and constraints before business logic runs.
- **Where in Krowten:** `backend/routers/conversations.py` (`post_conversation_message`), `backend/schemas.py` (`MessageCreate`).
- **Actual code (`backend/schemas.py`):**
  ```python
  class MessageCreate(BaseModel):
      content: str = Field(..., min_length=1, max_length=4000)
      @field_validator("content")
      @classmethod
      def clean_content(cls, value: str) -> str:
          if not value.strip():
              raise ValueError("Message content cannot be empty.")
          return value.strip()
  ```
- **Why needed:** Rejects malformed/blank requests with `422 Unprocessable Entity` before touching SQLite or incurring LLM token costs.
- **If it failed:** Whitespace-only prompts or oversized payloads would pollute the database and waste LLM calls.
- **Interview Q&A:** *Q: What happens when a client sends `{"content": "   "}`?* **A:** Pydantic's `field_validator` raises a `ValueError`, and FastAPI returns HTTP `422` with structured validation details.

## 6. ORM (SQLAlchemy), Models, Primary/Foreign Keys, Relationships & CRUD
- **Simple explanation:** An ORM maps Python classes (`Conversation`, `Message`, `Feedback`) to SQLite tables using parameterized queries (preventing SQL injection). Primary keys uniquely identify rows; foreign keys enforce referential integrity.
- **Where in Krowten:** `backend/models.py`, `backend/database.py` (`PRAGMA foreign_keys=ON`), `backend/services/conversation_service.py` (`append_exchange`).
- **Actual code (`backend/models.py`):**
  ```python
  conversation_id: Mapped[str] = mapped_column(
      String(36), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False, index=True
  )
  ```
- **Why needed:** Guarantees every message belongs to a real conversation and deleting a conversation atomically deletes its child messages and feedback.
- **If it failed:** Without `PRAGMA foreign_keys=ON` in SQLite, `ON DELETE CASCADE` is ignored and orphaned messages pile up.
- **Interview Q&A:** *Q: Why enable `PRAGMA foreign_keys=ON` on SQLite connections?* **A:** SQLite disables foreign-key enforcement by default for backward compatibility; enabling it via SQLAlchemy's `connect` event guarantees referential integrity and cascade deletes.

## 7. CORS, Environment Variables, Error Handling & Session Isolation
- **Simple explanation:** **CORS** controls which browser origins can call the API. **Environment variables** keep secrets out of Git. **Session isolation (`X-Session-Id`)** scopes DB queries so users cannot read other sessions' chats.
- **Where in Krowten:** `server.py` (`CORSMiddleware`), `backend/config.py` (`Settings`), `backend/routers/conversations.py` (`resolve_session_id`).
- **Actual code (`server.py`):**
  ```python
  app.add_middleware(
      CORSMiddleware,
      allow_origins=settings.cors_origins,
      allow_credentials=False,
      allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  )
  ```
- **Why needed:** Prevents cross-origin abuse, protects API keys, and ensures clean `404` responses when another session tries to access a conversation ID.
- **If it failed:** Wildcard `*` with `allow_credentials=True` violates browser CORS rules, and missing `session_id` filters would leak private chat histories.
- **Interview Q&A:** *Q: Why not store LLM API keys in React `.env` (`REACT_APP_*`)?* **A:** Any `REACT_APP_*` variable is bundled into public JavaScript visible in browser DevTools; server secrets must stay on the FastAPI backend.

## 8. Docker & Automated Testing (`pytest` + Jest)
- **Simple explanation:** **Docker Compose** packages backend + frontend + persistent SQLite volume into one reproducible command. **Pytest** and **Jest** verify API contracts, DB persistence, and UI flows automatically before every change.
- **Where in Krowten:** `Dockerfile`, `rag-chat/Dockerfile`, `docker-compose.yml`, `tests/test_api_and_db.py`, `rag-chat/src/App.test.js`.
- **Actual code (`tests/test_api_and_db.py`):** Uses `app.dependency_overrides[get_db]` with a temporary SQLite file per test, verifying persistence even after disposing and recreating the SQLAlchemy engine.
- **Why needed:** Eliminates "works on my machine" issues and catches regressions (like the CRA Jest `react-markdown` ESM import bug we fixed) immediately.
- **Interview Q&A:** *Q: How do you test FastAPI endpoints without hitting paid LLM APIs or corrupting your dev database?* **A:** Override the `get_db` dependency with an isolated `tmp_path` SQLite database and monkeypatch `get_vector_db` / `get_llm_client` with deterministic fakes, while keeping separate live E2E smoke tests for real integration verification.
