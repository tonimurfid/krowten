# Contributing to Krowten

Thank you for your interest in contributing to Krowten.

## Local Development Setup

1. Clone the repository and create a feature branch:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. Copy the environment template and configure your local credentials:
   ```bash
   cp .env.example .env
   ```
3. Start the backend and frontend (or use `Makefile` targets):
   ```bash
   make dev-backend
   make dev-frontend
   ```
   Or run the full stack in containers:
   ```bash
   make docker-up
   ```

## Running Tests

Every pull request must pass both backend and frontend automated test suites:

```bash
make test
```

Individual suites:
- Backend: `pytest -v test_rag.py tests/test_api_and_db.py`
- Frontend: `cd rag-chat && CI=true npm test -- --watchAll=false && CI=true npm run build`

## Standards

- Never commit `.env`, API keys, SQLite database files (`*.db`), or large textbook PDFs.
- Keep commits focused and follow Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- Ensure every new API endpoint has Pydantic validation, ownership scoping, and at least one automated test.
