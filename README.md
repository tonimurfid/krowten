# Krowten — Academic RAG + Stage-2 Reranking System

[![Live Workbench](https://img.shields.io/badge/Live_Workbench-bit.ly%2Fkrowten-1D4ED8?style=flat-square)](https://bit.ly/krowten)
[![Architecture](https://img.shields.io/badge/Pipeline-ChromaDB_Top--15_%E2%86%92_Stage--2_Rerank_Top--5-047857?style=flat-square)](#system-architecture)
[![Corpus](https://img.shields.io/badge/Indexed_Corpus-8_Textbooks_%C2%B7_11%2C326_Chunks-161615?style=flat-square)](#indexed-textbook-corpus)

**Krowten** is a two-stage **Retrieval-Augmented Generation (RAG) and Reranking** system engineered for university coursework in **Computer Networking, Wireless Communications, Cybersecurity, Operating Systems, and Computer Architecture**.

Instead of relying solely on single-stage dense vector similarity—which frequently ranks generic textbook prefaces or tables of contents above dense technical sections—Krowten pairs **Stage-1 Dense Candidate Retrieval (`Top-K = 15`)** from **ChromaDB** with a **Stage-2 Cross/Hybrid Reranker (`Top-N = 5`)** to improve page-level citation precision.

- **Live Editorial RAG Workbench**: [https://bit.ly/krowten](https://bit.ly/krowten)
- **Author**: [Fatoni Murfid Syaafii](https://fatoni.dev)

---

## System Architecture

```mermaid
flowchart LR
    subgraph Corpus["1. Academic Corpus Ingestion (populate_database.py)"]
        PDF["8 Standard Textbooks (PDF)"] --> Split["RecursiveCharacterTextSplitter (size=800, overlap=80)"]
        Split --> Embed["OpenAI text-embedding-3-small"]
        Embed --> Chroma[("ChromaDB Vector Store (11,326 Chunks)")]
    end

    subgraph Runtime["2. Two-Stage Retrieval + Reranking API (server.py + reranker.py)"]
        Query["Student Query (EN / ID)"] --> Stage1["Stage-1 Dense Retrieval (Top-K = 15)"]
        Chroma --> Stage1
        Stage1 --> Stage2["Stage-2 Reranker (Voyage rerank-2-lite / Hybrid BM25+Semantic → Top-N = 5)"]
        Stage2 --> Prompt["Citation-Grounded Academic Synthesis (DeepSeek / OpenAI)"]
    end

    subgraph Frontend["3. Krowten Editorial Workbench (rag-chat/)"]
        Presets["Coursework Domain & Exam Query Presets"]
        Stream["Academic Q&A with Inline Page Citations"]
        Inspector["Stage-1 vs Stage-2 Reranking & Excerpt Inspector"]
    end

    Prompt --> Stream
    Stage2 --> Inspector
```

### Key Engineering Highlights

1. **Two-Stage Retrieval + Reranking Pipeline (`reranker.py`)**:
   - **Stage 1 (Recall)**: Retrieves the top `K = 15` candidate chunks from ChromaDB (`text-embedding-3-small`) with deterministic chunk IDs (`data/<Textbook>.pdf:<page>:<chunk_index>`).
   - **Stage 2 (Precision)**: Re-scores candidates using **Voyage AI (`rerank-2-lite`)** when `VOYAGE_API_KEY` is configured, or falls back deterministically to the built-in **Hybrid Lexical-Semantic Reranker** (combining `BM25Okapi` term specificity, bilingual technical synonym expansion, exact n-gram phrase boost, table-of-contents penalty, and Stage-1 dense prior).
   - **Explicit Rank-Shift Telemetry**: Computes `initial_rank`, `final_rank`, `rank_delta` (`+Δ ↑`), `vector_score`, `rerank_score`, and stage latency (`ms`) for every cited textbook page.
2. **Dual-Engine Editorial Workbench (`rag-chat/`)**:
   - Connects automatically to the live FastAPI backend (`POST /chat`, `GET /health`, `GET /corpus`) when reachable.
   - Includes an embedded **Real-Corpus Client-Side Retrieval & Reranking Engine** over 140 high-signal verbatim chunks extracted directly from `chroma.sqlite3`, ensuring the live Vercel deployment ([bit.ly/krowten](https://bit.ly/krowten)) remains 100% interactive even when local GPU/API tunnels are offline.

---

## Indexed Textbook Corpus (`11,326 Chunks`)

All 8 reference textbooks are segmented using `RecursiveCharacterTextSplitter(chunk_size=800, chunk_overlap=80)` with page-level provenance metadata:

| # | Textbook Title | Authors | Domain | Indexed Chunks |
|---:|---|---|---|---:|
| 01 | *Operating System Concepts (10th Ed., 2018)* | A. Silberschatz, P. B. Galvin & G. Gagne | OS & Architecture | **4,981** |
| 02 | *Computer Organization and Architecture (10th Ed.)* | William Stallings | OS & Architecture | **2,985** |
| 03 | *Computer Networking: A Top-Down Approach (8th Ed., 2021)* | James F. Kurose & Keith W. Ross | Networking | **2,871** |
| 04 | *Wireless Communication Networks and Systems* | Cory Beard & William Stallings | Wireless | **189** |
| 05 | *Cable and Wireless Networks: Theory and Practice* | F. L. Lewis & E. Kranakis | Wireless | **168** |
| 06 | *Wireless Networking: Understanding Internetworking Challenges* | Jack L. Burbank et al. | Wireless | **65** |
| 07 | *Fundamentals of Information Systems Security* | David Kim & Michael G. Solomon | Cybersecurity | **53** |
| 08 | *Principles of Information Systems Security* | Gurpreet Dhillon | Cybersecurity | **14** |
| | **Total Indexed Vector Chunks** | | **4 Coursework Domains** | **11,326** |

---

## Repository Structure

```text
chatbot_matkul_network/
├── server.py                   # FastAPI application (/chat, /health, /corpus)
├── reranker.py                 # Stage-2 Reranking engine (Voyage AI + Hybrid BM25/Semantic)
├── populate_database.py        # PDF ingestion, chunking (800/80), and ChromaDB indexing
├── query_data.py               # CLI two-stage RAG + Reranking query runner
├── get_embedding_function.py   # Embedding provider config (OpenAI text-embedding-3-small / Ollama)
├── app.py                      # Streamlit evaluation client
├── test_rag.py                 # Pytest unit & integration suite for reranker, citations, and FastAPI
├── requirements.txt            # Python backend dependencies
├── .env.example                # Environment variable template
├── LICENSE                     # MIT License
└── rag-chat/                   # React + Tailwind CSS Editorial RAG & Reranking Workbench
    ├── public/
    │   ├── assets/icon.png
    │   ├── index.html
    │   └── manifest.json
    └── src/
        ├── App.js              # 3-Column Editorial Workbench (Corpus + Q&A Stream + Rerank Inspector)
        ├── MarkdownRenderer.jsx
        ├── data/
        │   └── corpusChunks.json   # 135 verbatim ChromaDB textbook chunks for offline/Vercel execution
        └── utils/
            └── localRagEngine.js   # Client-side Stage-1 + Stage-2 BM25/Semantic Reranker & synthesis
```

---

## Getting Started

### 1. Backend Setup (`FastAPI + ChromaDB + Stage-2 Reranker`)

```bash
# 1. Copy environment template and configure keys
cp .env.example .env

# 2. Install Python dependencies
pip install -r requirements.txt

# 3. (Optional) Populate or update ChromaDB from PDF textbooks in data/
python populate_database.py

# 4. Start the FastAPI server on http://127.0.0.1:8000
python server.py
```

#### Run Backend Tests (`pytest`)
```bash
pytest -v test_rag.py
```

### 2. Frontend Workbench (`rag-chat/`)

```bash
cd rag-chat
npm install --legacy-peer-deps
npm start
```

To build for production deployment (Vercel):
```bash
cd rag-chat
npm run build
```

---

## API Reference

### `POST /chat`

Executes Stage-1 ChromaDB retrieval (`top_k=15`), Stage-2 reranking (`top_n=5`), and grounded LLM generation.

**Request Body:**
```json
{
  "query_text": "How does the TCP three-way handshake establish a connection?",
  "top_k": 15,
  "top_n": 5
}
```

**Response Payload:**
```json
{
  "response": "## TCP Connection Management...",
  "sources": [
    "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf:256:1"
  ],
  "citations": [
    {
      "chunk_id": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf:256:1",
      "book_title": "Computer Networking: A Top-Down Approach (8th Ed.)",
      "authors": "James F. Kurose & Keith W. Ross",
      "domain": "Networking",
      "page": 256,
      "vector_score": 0.79,
      "rerank_score": 0.94,
      "initial_rank": 3,
      "final_rank": 1,
      "rank_delta": 2,
      "formatted_citation": "Computer Networking: A Top-Down Approach (8th Ed.) — Page 256"
    }
  ],
  "telemetry": {
    "k_retrieved": 15,
    "top_n": 5,
    "reranker_model": "hybrid-bm25-semantic-v2",
    "retrieval_ms": 12.4,
    "rerank_ms": 2.1,
    "generation_ms": 420.5,
    "top1_rank_gain": 2
  }
}
```
