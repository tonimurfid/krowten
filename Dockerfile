FROM python:3.11-slim

WORKDIR /app

# Create non-root runtime user
RUN addgroup --system --gid 1001 appgroup \
    && adduser --system --uid 1001 --gid 1001 --no-create-home appuser

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY server.py reranker.py get_embedding_function.py populate_database.py query_data.py ./
COPY backend/ ./backend/
COPY rag-chat/src/data/corpusChunks.json ./rag-chat/src/data/corpusChunks.json

RUN mkdir -p /app/storage /app/chroma \
    && chown -R appuser:appgroup /app

ENV DATABASE_URL=sqlite:////app/storage/krowten_app.db
ENV PORT=8000
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')" || exit 1

CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000"]
