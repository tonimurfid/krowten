# Security Policy

## Supported Versions

| Version | Status |
| --- | --- |
| `3.x` (`feat/krowten-v3` / `main`) | Actively maintained |
| `2.x` and earlier | End of life |

## Reporting a Vulnerability

If you discover a security issue in Krowten, please do not open a public GitHub issue containing exploit details. Instead, report it privately to the repository maintainer via GitHub Security Advisories or direct email with:

1. A clear description of the vulnerability and affected file or endpoint.
2. Minimal reproduction steps or proof-of-concept request.
3. Expected vs. observed impact.

We aim to acknowledge reports within 48 hours and publish a fix promptly.

## Security Architecture Summary

Krowten implements defense-in-depth controls across the API, RAG pipeline, frontend, and container layers:

- **Secrets Management:** API keys (`API_KEY`, `OPENAI_API_KEY`, `JWT_SECRET`, `GOOGLE_CLIENT_ID`) are loaded exclusively from environment variables (`.env` is excluded from Git via `.gitignore` and from Docker build contexts via `.dockerignore`).
- **Authentication & Authorization:**
  - Passwords are hashed with PBKDF2-HMAC-SHA256 (200,000 iterations, random 128-bit salt, constant-time `hmac.compare_digest`).
  - Access tokens use HS256 JWTs with strict `alg`/`typ` header allowlisting and expiration checks.
  - Google Sign-In verifies ID tokens server-side against Google's `tokeninfo` endpoint (`aud`, `iss`, `exp`, and `email_verified`).
  - Conversation, message, and feedback endpoints enforce strict per-user (`user:<id>`) or per-session (`X-Session-Id`) ownership isolation.
- **Abuse Prevention:** Sliding-window per-IP rate limiting protects both RAG query endpoints and authentication endpoints (`/auth/register`, `/auth/login`, `/auth/google`).
- **RAG Prompt-Injection Boundary:** Retrieved textbook chunks are isolated inside `<retrieved_context>` tags with explicit system instructions treating retrieved text strictly as untrusted reference data.
- **Database Safety:** All relational queries use SQLAlchemy parameterized statements with SQLite `PRAGMA foreign_keys=ON`. Tier-2 FTS5 queries sanitize and quote search tokens before executing read-only parameterized `MATCH` queries.
- **HTTP & Frontend Hardening:** Both FastAPI and Nginx send `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`. Markdown rendering disallows raw HTML and restricts rendered links to `http://`/`https://` with `rel="noopener noreferrer"`.
- **Container Isolation:** The backend Docker image runs under a dedicated non-root user (`appuser`) and mounts the ChromaDB index read-only (`:ro`).
