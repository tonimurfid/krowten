FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY server.py reranker.py get_embedding_function.py populate_database.py query_data.py ./
COPY backend/ ./backend/
COPY rag-chat/src/data/corpusChunks.json ./rag-chat/src/data/corpusChunks.json

RUN mkdir -p /app/storage

ENV DATABASE_URL=sqlite:////app/storage/krowten_app.db
ENV PORT=8000

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')" || exit 1

CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000"]
