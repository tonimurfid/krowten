# Panduan Persiapan Interview Krowten V3 (`docs/INTERVIEW_PREPARATION.md`)

Disusun untuk technical interview pada **9 Desember 2026 (13:30 WIB)** dengan cakupan: fullstack development, integrasi AI/LLM, pemeliharaan sistem eksisting, keamanan aplikasi, dan pengembangan berbantuan AI.

> **Prinsip Kejujuran (Honesty Guardrail):** Krowten V3 adalah pipeline RAG deterministik bertahap (Stage-0 LLM Query Router -> Stage-1 3-Tier Retrieval -> Stage-2 Reranking & Relevance Gate -> Stage-3 Grounded LLM Streaming), **bukan** autonomous multi-tool agent. Jika ditanya soal workflow agentic, ceritakan pengalaman pipeline FSD di PT. DOT Indonesia secara terpisah dan jelaskan kapabilitas Krowten secara akurat apa adanya.

---

## 1. Ceritakan proyek saat kamu membangun sistem berbasis AI atau mengintegrasikan LLM ke dalam aplikasi.
- **Jawaban 30-60 detik:**
  "Saya membangun **Krowten**, aplikasi fullstack Academic RAG untuk mata kuliah Jaringan Komputer, Jaringan Nirkabel, Keamanan Informasi, Sistem Operasi, dan Arsitektur Komputer. Alih-alih langsung melempar prompt user ke LLM, saya memasangkan backend FastAPI + SQLite dengan indeks 11.326 potongan (chunks) dari 8 buku teks, lalu merancang pipeline 4 tahap: Stage-0 LLM Query Router untuk klasifikasi intent dan penulisan ulang follow-up, Stage-1 Retrieval 3-tier, Stage-2 Reranking (`Top-15 -> Top-5`) + Relevance Gate, dan Stage-3 Grounded LLM dengan streaming token SSE. Setiap jawaban memiliki sitasi halaman buku teks yang bisa diverifikasi dan tersimpan permanen di database."
- **Penjelasan Teknis Mendalam:**
  React ([client.js](file:///home/tonii/My_Folder/Developer/Project/chatbot_matkul_network/rag-chat/src/api/client.js)) mengirim `POST /conversations/{id}/messages/stream` dengan header `Authorization: Bearer <jwt>` atau `X-Session-Id`. Router [conversations.py](file:///home/tonii/My_Folder/Developer/Project/chatbot_matkul_network/backend/routers/conversations.py) memvalidasi payload lewat Pydantic ([schemas.py](file:///home/tonii/My_Folder/Developer/Project/chatbot_matkul_network/backend/schemas.py)), memuat 6 pesan terakhir dari SQLite ([models.py](file:///home/tonii/My_Folder/Developer/Project/chatbot_matkul_network/backend/models.py)), lalu memanggil [rag_service.py](file:///home/tonii/My_Folder/Developer/Project/chatbot_matkul_network/backend/services/rag_service.py). Token di-stream secara real-time lewat Server-Sent Events (`meta` -> `token` -> `done`), dan saat selesai, pesan user + assistant + sitasi JSON + telemetry disimpan secara atomik ke SQLite.
- **Referensi Kode:** `backend/services/rag_service.py`, `reranker.py`, `backend/routers/conversations.py`.
- **Kemungkinan Pertanyaan Lanjutan:** Bagaimana cara mencegah halusinasi? Apa yang terjadi jika ChromaDB atau API LLM timeout/down?

## 2. Bagaimana kamu memilih model, dan bagaimana prompt engineering serta retrieval-nya bekerja?
- **Jawaban 30-60 detik:**
  "Saya memisahkan model berdasarkan peran dan efisiensi biaya: `text-embedding-3-small` untuk dense vector recall di 11.326 chunks, serta `deepseek-flash` (model live paling hemat biaya dari DeepSeek yang kompatibel dengan SDK OpenAI via `LLM_BASE_URL`) untuk Stage-0 query routing (`temperature=0`, JSON output) dan Stage-3 sintesis jawaban (`temperature=0.2`). Di tengahnya saya sisipkan Stage-2 reranker (`reranker.py`) karena pencarian vektor murni sering mengangkat halaman daftar isi atau indeks buku di atas penjelasan protokol inti."
- **Penjelasan Teknis Mendalam:**
  - **Stage-0 (Query Router & Condenser):** Mengklasifikasikan query menjadi `rag_query`, `meta_conversation` (misalnya *"jelaskan dalam bahasa Indonesia"* atau *"ringkas jadi 3 poin"*), atau `out_of_domain` (langsung ditolak dengan 0 sitasi tanpa membuang biaya retrieval), sekaligus menulis ulang follow-up santai berbahasa Indonesia (misalnya *"emmm tapi kekurangannya apa deh?"*) menjadi query pencarian bahasa Inggris yang mandiri.
  - **Stage-1 (3-Tier Retrieval):** Tier 1 menggunakan dense vector ChromaDB (`full_rag`); jika embedding API/dependensi tidak tersedia, otomatis turun ke Tier 2 SQLite FTS5 BM25 langsung terhadap seluruh 11.326 chunks di `chroma/chroma.sqlite3` (`full_corpus_fts`) tanpa dependensi eksternal; Tier 3 memakai subset 135 passages (`fallback_corpus`) hanya jika file ChromaDB absen.
  - **Stage-2 (Reranking & Gate):** Memakai Voyage `rerank-2-lite` (jika `VOYAGE_API_KEY` ada) atau Hybrid BM25 + ekspansi sinonim bilingual + bigram matching + penalti halaman TOC/indeks (`Top-15 -> Top-5`).
  - **Prompt Engineering & Keamanan:** Konteks buku teks dibungkus tag `<retrieved_context>` dengan instruksi sistem tegas bahwa isi di dalamnya adalah data referensi tidak tepercaya (mencegah indirect prompt injection) dan wajib menyertakan sitasi inline `[1]..[5]`.
- **Referensi Kode:** `backend/services/rag_service.py`, `reranker.py`, `get_embedding_function.py`.
- **Kemungkinan Pertanyaan Lanjutan:** Kenapa `chunk_size=800` dengan overlap `80`? Bagaimana cara mengukur kualitas retrieval secara kuantitatif?

## 3. Apa masalah teknis tersulit yang kamu hadapi dan bagaimana solusinya?
- **Jawaban 30-60 detik:**
  "Ada tiga masalah nyata yang paling menantang: pertama, pencarian vektor murni sering memunculkan halaman indeks atau soal latihan di atas materi inti; kedua, saat pengguna bertanya follow-up santai berbahasa Indonesia seperti *'tapi kekurangannya apa deh?'*, heuristic regex gagal menangkap konteks sehingga ditolak Relevance Gate; ketiga, saat environment server tidak memasang `langchain_community`, retrieval diam-diam jatuh ke 135 passages saja."
- **Penjelasan Teknis Mendalam:**
  1. Presisi retrieval diselesaikan dengan Stage-2 reranking + telemetry `initial_rank - final_rank` dan penalti halaman indeks/kata pengantar.
  2. Masalah memori percakapan dan follow-up bahasa Indonesia diselesaikan dengan mengganti regex menjadi Stage-0 LLM Query Router yang menulis ulang pertanyaan menjadi query Inggris mandiri + memisahkan intent `meta_conversation`.
  3. Masalah akses korpus penuh diselesaikan dengan memanfaatkan tabel FTS5 bawaan `chroma/chroma.sqlite3` (`embedding_fulltext_search`) via Python `sqlite3` standar sehingga seluruh 11.326 chunks tetap dapat dicari secara instan bahkan tanpa `langchain_community`. Status mode retrieval (`full_rag`, `full_corpus_fts`, `fallback_corpus`, `no_relevant_context`) selalu ditampilkan jujur di UI.
- **Referensi Kode:** `backend/services/rag_service.py`, `reranker.py`, `rag-chat/src/App.js`.

## 4. Bagaimana kamu menggunakan AI coding tools terakhir kali saat ngoding?
- **Jawaban 30-60 detik:**
  "Saya memakai AI coding agent dengan alur terstruktur: audit baseline dulu -> susun rencana arsitektur -> implementasi bertahap -> verifikasi otomatis dan visual. Saya tidak pernah menerima kode hasil generate secara mentah. Semua perubahan harus melewati 20 test `pytest` backend, 5 test `Jest` frontend, audit keamanan, pemeriksaan kontras WCAG, dan smoke test live di browser serta API."
- **Penjelasan Teknis Mendalam:**
  Tunjukkan artefak nyata di repo: `docs/AUDIT.md` (audit baseline sebelum coding), `DESIGN.md` (spesifikasi sistem desain + verifikasi kontras), `SECURITY.md` (ringkasan keamanan), `tests/test_api_and_db.py` (20 test otomatis), `rag-chat/src/App.test.js` (5 test Jest), `.github/workflows/ci.yml` (CI otomatis), dan `docs/AI_ASSISTED_DEVELOPMENT_LOG.md`.
- **Catatan Persiapan:** Pastikan kamu membaca ulang `backend/models.py`, `backend/services/rag_service.py`, `backend/services/auth_service.py`, dan `rag-chat/src/api/client.js` sebelum interview supaya bisa menjelaskan alurnya dari luar kepala.

## 5. Berikan contoh kode hasil AI yang keliru, bagaimana kamu menemukannya, dan cara memperbaikinya.
- **Jawaban 30-60 detik:**
  "Selama mengaudit dan menguji Krowten, kami menemukan beberapa bug nyata dari kode yang di-generate sebelumnya: konfigurasi CORS wildcard (`allow_origins=['*']` digabung `allow_credentials=True`, yang ditolak browser), test Jest `App.test.js` yang langsung crash karena import ESM `react-markdown`, badge UI yang keliru melabeli pertanyaan di luar topik (`no_relevant_context`) sebagai *'Backend fallback corpus'*, serta kontras border input yang di bawah standar WCAG (`1.31:1` vs minimal `3.0:1`)."
- **Penjelasan Teknis Mendalam:**
  Semua ditemukan lewat kombinasi `pytest`, `CI=true npm test`, script audit kontras, inspeksi browser, dan pengujian live end-to-end. Perbaikannya: membatasi `CORS_ORIGINS` secara eksplisit, mocking `MarkdownRenderer` di Jest, membuat helper `formatModeBadge()` yang membedakan setiap `retrieval_mode` secara jujur, serta menaikkan kontras border dan ukuran tap target mobile menjadi minimal `44x44px`.
- **Referensi Kode:** `docs/AUDIT.md`, `server.py`, `rag-chat/src/App.js`, `rag-chat/src/App.test.js`.

## 6. Jelaskan sistem yang kamu bangun secara end-to-end dari frontend sampai backend.
- **Jawaban 30-60 detik:**
  "Krowten V3 terdiri dari frontend React modular (`Sidebar`, `SourcesDrawer`, `SettingsModal`, `AuthModal`, `MarkdownRenderer`, `api/client.js`) yang berkomunikasi lewat REST + SSE streaming ke backend FastAPI berpola modular monolith (`routers/`, `services/`, `schemas.py`, `models.py`). Data menggunakan dual persistence: SQLite + SQLAlchemy (`users`, `conversations`, `messages`, `feedback` dengan FK + `ON DELETE CASCADE`) untuk data relasional dan auth (Google OAuth + PBKDF2/JWT HS256), serta ChromaDB untuk 11.326 chunks buku teks. Seluruh stack dikemas dengan multi-stage Docker Compose (non-root backend + Nginx frontend) dan dilengkapi GitHub Actions CI."
- **Referensi Kode:** `docs/ARCHITECTURE.md`, `docker-compose.yml`, `SECURITY.md`, `.github/workflows/ci.yml`.

## 7. Di mana kami bisa melihat hasil kerjamu?
- **Jawaban 30-60 detik:**
  "Repository Krowten bisa dilihat langsung di `github.com/tonimurfid/krowten` (Krowten V3 di branch `feat/krowten-v3`), portofolio saya di `fatoni.dev`, dan demo publik di `bit.ly/krowten`. Kalau berkenan, saya juga bisa langsung menjalankan Krowten V3 secara lokal sekarang (FastAPI + SQLite + React atau via `docker compose up`) untuk menunjukkan streaming SSE, multi-turn memory, sitasi buku teks, dan login Google secara live."

## 8. AI tools atau model terbaru apa saja yang pernah kamu coba sendiri?
- **Catatan Persiapan (Sesuaikan dengan pengalaman pribadimu):**
  Sebutkan hanya tools/model yang benar-benar kamu pakai langsung (misalnya Antigravity, Claude Code, Codex CLI, DeepSeek `deepseek-flash`, OpenAI `text-embedding-3-small`, Voyage reranker, serta model PyTorch/Hugging Face yang ada di CV kamu). Siapkan 1 kelebihan konkret dan 1 keterbatasan nyata untuk masing-masing (contoh: `deepseek-flash` sangat murah dan cepat untuk routing JSON & streaming, tetapi tetap butuh grounding RAG dan relevance gate agar tidak berhalusinasi pada detail halaman buku teks).

## 9. Bagaimana pendekatanmu saat masuk ke codebase lama yang ditulis developer lain?
- **Jawaban 30-60 detik:**
  "Saya selalu mulai dengan membaca entrypoint, konfigurasi environment, dependensi, dan riwayat git, lalu menjalankan test baseline serta aplikasinya secara lokal untuk membedakan mana yang benar-benar jalan dan mana yang cuma klaim di README. Setelah itu saya petakan temuan berdasarkan prioritas P0/P1/P2 (seperti di `docs/AUDIT.md`), tulis characterization test dulu sebagai jaring pengaman, baru refactor secara bertahap tanpa rewrite besar-besaran yang berisiko."
- **Referensi Kode:** `docs/AUDIT.md`.

## 10. Apa saja keterbatasan aplikasi kamu saat ini?
- **Jawaban 30-60 detik:**
  "Ada empat keterbatasan yang saya akui secara terbuka: (1) SQLite sangat cocok untuk single-node lokal/demo, tetapi untuk trafik multi-user produksi yang tinggi perlu migrasi ke PostgreSQL; (2) rate limiter dan query cache saat ini masih in-memory per proses, jadi perlu dipindah ke Redis jika menjalankan banyak worker/replica; (3) akses korpus 11.326 chunks saat tanpa OpenAI API key mengandalkan FTS5 lexical BM25 + Stage-2 hybrid rerank, bukan dense semantic embedding murni; dan (4) saya belum menjalankan benchmark akademik berlabel (Recall@K / MRR / faithfulness) di seluruh 8 buku teks."
- **Cara Menjawab dengan Percaya Diri:** Akui keterbatasan ini secara lugas, lalu jelaskan jalur upgrade yang sudah disiapkan arsitekturnya (misalnya migrasi SQLite -> PostgreSQL cukup mengganti `DATABASE_URL` karena sudah memakai SQLAlchemy ORM; in-memory rate limiter/cache sudah terisolasi di layer service sehingga mudah diganti Redis).
