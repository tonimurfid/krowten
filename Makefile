.PHONY: help dev-backend dev-frontend test test-backend test-frontend build docker-up docker-down

help:
	@echo "Krowten V3 Developer Commands:"
	@echo "  make dev-backend   - Start FastAPI backend with hot reload on :8000"
	@echo "  make dev-frontend  - Start React dev server on :3000"
	@echo "  make test          - Run full backend (pytest) + frontend (Jest) suites"
	@echo "  make build         - Build production React bundle"
	@echo "  make docker-up     - Build and run fullstack containers via Docker Compose"
	@echo "  make docker-down   - Stop and remove Docker Compose containers"

dev-backend:
	uvicorn server:app --host 127.0.0.1 --port 8000 --reload

dev-frontend:
	cd rag-chat && npm start

test-backend:
	pytest -v test_rag.py tests/test_api_and_db.py

test-frontend:
	cd rag-chat && CI=true npm test -- --watchAll=false

test: test-backend test-frontend

build:
	cd rag-chat && CI=true npm run build

docker-up:
	docker compose up --build

docker-down:
	docker compose down
