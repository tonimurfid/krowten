# AI-Assisted Development Log (`docs/AI_ASSISTED_DEVELOPMENT_LOG.md`)

An honest, factual engineering log of the Krowten V3 upgrade on branch `feat/krowten-v3`, documenting real problems found, agent proposals, bugs caught during verification, and decisions for owner review.

---

## 1. Baseline Audit & Real Defects Discovered

| Problem Identified | How It Was Detected | Resolution Implemented | Verification |
|---|---|---|---|
| **No relational persistence (`conversations`, `messages`, `feedback`)** | Inspected `server.py` and `rag-chat/src/App.js`; history lived only in React `useState`. | Built `backend/database.py`, `backend/models.py`, `backend/services/conversation_service.py`, and REST routers with SQLite `PRAGMA foreign_keys=ON` and `CASCADE` deletes. | `tests/test_api_and_db.py` (`test_conversation_full_crud_and_cascade_delete`, `test_database_persists_across_engine_restart`). |
| **Broken frontend Jest suite (`react-markdown` v9 ESM syntax error)** | Ran baseline `CI=true npm test -- --watchAll=false`; suite crashed before running 0 tests. | Mocked `./MarkdownRenderer` cleanly in `rag-chat/src/App.test.js` and wrote 4 end-to-end component flow tests (load history, create+send, rename+delete confirmation, offline banner+retry). | `CI=true npm test -- --watchAll=false` -> `4 passed`. |
| **Invalid CORS config (`allow_origins=["*"]` + `allow_credentials=True`)** | Static security review of `server.py`. | Replaced with explicit `CORS_ORIGINS` list in `backend/config.py` and `allow_credentials=False`. | Verified via live browser `127.0.0.1:4174` -> `127.0.0.1:8000` calls. |
| **Broken `uv` cache symlink (`/home/tonii/.cache/uv -> /media/tonii/LINUX-2/.cache/uv`)** | Baseline `uv run` failed with `os error 17` because the external partition was unmounted. | Used `UV_CACHE_DIR=/tmp/uv-cache` for reproducible local test & server execution without modifying host symlinks. | `pytest` (12 passed) and `uvicorn server:app` started cleanly. |
| **Accessibility & Anti-Slop defects in previous V2 dark UI** | Ran `antislop-human/contrast-check.py` (borders `1.31:1` < `3.0:1`), static scan (9 em dashes, missing `<h1>`/`<nav>`/`<footer>`/`<label>`), and Playwright mobile audit (23/23 tap targets `< 44px`, `Escape` not closing drawer). | Redesigned UI to match owner's light stone-sage mockup (`DESIGN.md`), verified all text (`>= 5.09:1`) and non-text borders (`3.77:1–3.85:1`) via `contrast-check.py`, enforced `min-h-[44px]`, added `Escape` handlers, semantic landmarks, and removed all em dashes. | Verified via `contrast-check.py`, `CI=true npm run build`, and 4-viewport Playwright audit. |
| **Silent offline fallback masking backend errors** | Code review of `rag-chat/src/App.js`. | Added explicit top-bar status (`Connected` / `Offline fallback (135 passages)` / `Disconnected`), amber fallback banner with `Retry connection`, and Settings toggle to disable fallback. | Verified in Jest (`App.test.js`) and live browser. |

---

## 2. Decisions Still Requiring Owner Review Before Merge / Public Deploy

1. **Merge & Push Authorization:** All Krowten V3 changes live on branch `feat/krowten-v3`. Per change-management rules, nothing has been merged or pushed to `main`.
2. **Vercel Production Backend URL:** The existing public demo (`https://bit.ly/krowten`) hosts the static React frontend on Vercel. Without a hosted FastAPI URL configured in `REACT_APP_API_BASE_URL`, Vercel visitors will see the honest `Offline fallback (135 passages)` banner.
3. **Textbook Excerpt Licensing:** `rag-chat/src/data/corpusChunks.json` holds 135 short excerpts from commercial textbooks for local/demo fallback. Before wide public distribution, consider replacing the public demo fallback corpus with open-licensed OER networking notes (e.g., *Computer Networks: A Systems Approach* CC-BY) while keeping the full PDF index local.
