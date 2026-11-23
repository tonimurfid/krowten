"""
Stage-2 Reranking Module for Krowten Academic RAG System.

Pairs Stage-1 dense retrieval from ChromaDB (Top-K candidates) with a Stage-2
reranking step (Top-N precision context) to improve citation accuracy on
computer networking, wireless communications, cybersecurity, and operating
systems coursework queries.

Supported Reranking Engines:
1. Voyage AI Reranker (`rerank-2-lite` / `rerank-2`) when VOYAGE_API_KEY is set.
2. Hybrid Lexical-Semantic Reranker (BM25Okapi + technical n-gram phrase boost
   + Stage-1 dense similarity fusion) as a deterministic zero-key fallback.
"""

from __future__ import annotations

from dataclasses import dataclass, asdict
import math
import os
import re
import time
from typing import Any, Dict, List, Optional, Sequence, Tuple
import urllib.request
import urllib.error
import json

BOOK_CATALOG: Dict[str, Dict[str, Any]] = {
    "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf": {
        "short_title": "Computer Networking: A Top-Down Approach (8th Ed.)",
        "authors": "James F. Kurose & Keith W. Ross",
        "domain": "Networking",
        "chunks": 2871,
    },
    "data/Abraham-Silberschatz-Operating-System-Concepts-10th-2018.pdf": {
        "short_title": "Operating System Concepts (10th Ed.)",
        "authors": "A. Silberschatz, P. B. Galvin & G. Gagne",
        "domain": "OS & Architecture",
        "chunks": 4981,
    },
    "data/Computer Organization and Architecture 10th - William Stallings.pdf": {
        "short_title": "Computer Organization and Architecture (10th Ed.)",
        "authors": "William Stallings",
        "domain": "OS & Architecture",
        "chunks": 2985,
    },
    "data/Wireless Communication Networks and Systems.pdf": {
        "short_title": "Wireless Communication Networks and Systems",
        "authors": "Cory Beard & William Stallings",
        "domain": "Wireless",
        "chunks": 189,
    },
    "data/Cable and Wireless Networks_ Theory and Practice.pdf": {
        "short_title": "Cable and Wireless Networks: Theory and Practice",
        "authors": "F. L. Lewis & E. Kranakis",
        "domain": "Wireless",
        "chunks": 168,
    },
    "data/Wireless Networking_ Understanding Internetworking Challenges.pdf": {
        "short_title": "Wireless Networking: Understanding Internetworking Challenges",
        "authors": "Jack L. Burbank et al.",
        "domain": "Wireless",
        "chunks": 65,
    },
    "data/Fundamentals of Information Systems Security.pdf": {
        "short_title": "Fundamentals of Information Systems Security",
        "authors": "David Kim & Michael G. Solomon",
        "domain": "Cybersecurity",
        "chunks": 53,
    },
    "data/Principal of Information Systems Security.pdf": {
        "short_title": "Principles of Information Systems Security",
        "authors": "Gurpreet Dhillon",
        "domain": "Cybersecurity",
        "chunks": 14,
    },
}

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "how",
    "in", "is", "it", "of", "on", "or", "that", "the", "to", "was", "what",
    "when", "where", "which", "who", "why", "with", "apa", "bagaimana",
    "dalam", "dan", "dari", "di", "itu", "jelaskan", "ke", "mengapa",
    "pada", "perbedaan", "untuk", "yang",
}

# Bilingual technical term expansion (Indonesian <-> English networking & security terms)
BILINGUAL_SYNONYMS: Dict[str, List[str]] = {
    "jaringan": ["network", "networking", "hosts", "links", "packet"],
    "keamanan": ["security", "cybersecurity", "confidentiality", "integrity", "availability"],
    "enkripsi": ["encryption", "cipher", "cryptography", "public", "key", "tls", "rsa"],
    "routing": ["routing", "ospf", "bgp", "dijkstra", "link-state", "autonomous", "forwarding"],
    "nirkabel": ["wireless", "802.11", "csma", "wifi", "multipath", "fading", "rts", "cts"],
    "memori": ["memory", "virtual", "paging", "page", "fault", "tlb", "cache"],
    "deadlock": ["deadlock", "mutual", "exclusion", "hold", "circular", "preemption"],
    "handshake": ["three-way", "handshake", "syn", "synack", "ack", "sequence", "tcp"],
    "kemacetan": ["congestion", "cwnd", "aimd", "slow", "start", "retransmission"],
    "firewall": ["firewall", "intrusion", "ids", "packet", "filter", "ipsec"],
}


@dataclass
class RerankedChunk:
    chunk_id: str
    source: str
    book_title: str
    authors: str
    domain: str
    page: int
    content: str
    excerpt: str
    vector_score: float
    rerank_score: float
    initial_rank: int
    final_rank: int
    rank_delta: int
    formatted_citation: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def parse_chunk_metadata(chunk_id: Optional[str], metadata: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Parse a Chroma chunk ID (`data/Book.pdf:page:chunk`) into structured citation fields."""
    metadata = metadata or {}
    raw_id = chunk_id or metadata.get("id") or "unknown:1:0"
    raw_id_clean = raw_id.replace("[1]_repaired", "").replace("_repaired", "")

    source_path = metadata.get("source")
    page_num = metadata.get("page")

    parts = raw_id_clean.split(":")
    if not source_path and len(parts) >= 1:
        source_path = parts[0]
    if page_num is None and len(parts) >= 2:
        try:
            page_num = int(parts[1])
        except ValueError:
            page_num = 1

    page_int = int(page_num) if isinstance(page_num, (int, float)) or (isinstance(page_num, str) and page_num.isdigit()) else 1
    source_str = str(source_path or "data/Unknown.pdf").replace("[1]_repaired", "").replace("_repaired", "")

    book_info = BOOK_CATALOG.get(source_str)
    if not book_info:
        base_name = os.path.basename(source_str).replace(".pdf", "").replace("_", " ")
        book_info = {
            "short_title": base_name,
            "authors": "Academic Reference",
            "domain": "Networking",
        }

    formatted_citation = f"{book_info['short_title']} — Page {page_int}"
    return {
        "chunk_id": raw_id_clean,
        "source": source_str,
        "book_title": book_info["short_title"],
        "authors": book_info["authors"],
        "domain": book_info["domain"],
        "page": page_int,
        "formatted_citation": formatted_citation,
    }


def tokenize_query(text: str) -> List[str]:
    """Tokenize and expand bilingual technical terms for lexical/BM25 scoring."""
    raw_tokens = re.findall(r"[a-z0-9_./-]+", text.lower())
    filtered = [t for t in raw_tokens if len(t) > 1 and t not in STOPWORDS]
    expanded = list(filtered)
    for token in filtered:
        if token in BILINGUAL_SYNONYMS:
            for syn in BILINGUAL_SYNONYMS[token]:
                if syn not in expanded:
                    expanded.append(syn)
    return expanded or raw_tokens or ["network"]


def normalize_distance_to_similarity(raw_score: float) -> float:
    """
    Convert Chroma distance/score into a bounded [0.0, 1.0] similarity value.
    If raw_score is already a similarity in [0, 1], preserves ordering.
    """
    if raw_score < 0:
        return round(max(0.05, min(0.99, 1.0 / (1.0 + abs(raw_score)))), 4)
    if raw_score <= 1.0:
        # Chroma L2 / cosine distance in [0, 1]: smaller distance -> higher similarity
        # or explicit similarity if passed in tests
        return round(max(0.05, min(0.99, float(raw_score))), 4)
    return round(max(0.05, min(0.99, 1.0 / (1.0 + float(raw_score)))), 4)


def compute_hybrid_rerank_scores(
    query: str,
    candidates: Sequence[Tuple[str, Dict[str, Any], float]],
    k1: float = 1.5,
    b: float = 0.75,
) -> List[float]:
    """
    Compute Stage-2 Hybrid Lexical-Semantic Rerank scores in [0.0, 1.0].

    Combines:
    - BM25Okapi term specificity across the candidate pool (45%)
    - Technical term coverage & exact bigram phrase match bonus (30%)
    - Stage-1 dense vector similarity prior (25%)
    """
    if not candidates:
        return []

    query_tokens = tokenize_query(query)
    query_lower = query.lower().strip()

    # Build query bigrams for exact technical phrase promotion (e.g., "three-way handshake", "link state")
    bigrams = [
        f"{query_tokens[i]} {query_tokens[i + 1]}"
        for i in range(len(query_tokens) - 1)
    ]

    doc_tokens_list: List[List[str]] = []
    doc_freq: Dict[str, int] = {t: 0 for t in set(query_tokens)}

    for content, _meta, _vec_score in candidates:
        d_tokens = re.findall(r"[a-z0-9_./-]+", (content or "").lower())
        doc_tokens_list.append(d_tokens)
        unique_d = set(d_tokens)
        for qt in doc_freq:
            if qt in unique_d:
                doc_freq[qt] += 1

    n_docs = len(candidates)
    avg_dl = sum(len(dt) for dt in doc_tokens_list) / max(n_docs, 1)

    bm25_raw: List[float] = []
    coverage_scores: List[float] = []
    vec_priors: List[float] = []

    for idx, (content, _meta, vec_score) in enumerate(candidates):
        d_tokens = doc_tokens_list[idx]
        dl = max(len(d_tokens), 1)
        tf_map: Dict[str, int] = {}
        for tok in d_tokens:
            tf_map[tok] = tf_map.get(tok, 0) + 1

        score_bm25 = 0.0
        matched_unique = 0
        for qt in set(query_tokens):
            tf = tf_map.get(qt, 0)
            if tf > 0:
                matched_unique += 1
                df = doc_freq.get(qt, 0)
                idf = math.log(1.0 + (n_docs - df + 0.5) / (df + 0.5))
                denom = tf + k1 * (1.0 - b + b * (dl / max(avg_dl, 1.0)))
                score_bm25 += idf * ((tf * (k1 + 1.0)) / max(denom, 1e-6))

        bm25_raw.append(score_bm25)

        content_lower = (content or "").lower()
        term_cov = matched_unique / max(len(set(query_tokens)), 1)
        bigram_hits = sum(1 for bg in bigrams if bg in content_lower)
        bigram_cov = min(1.0, bigram_hits / max(len(bigrams), 1)) if bigrams else 0.0
        exact_sub = 0.25 if (len(query_lower) >= 5 and query_lower in content_lower) else 0.0

        # Penalize table-of-contents or index chunks with excessive dot leaders
        toc_penalty = 0.25 if ("....." in content_lower or content_lower.count(".") > len(content_lower) * 0.14) else 0.0

        coverage_scores.append(max(0.0, min(1.0, 0.65 * term_cov + 0.35 * bigram_cov + exact_sub - toc_penalty)))
        vec_priors.append(normalize_distance_to_similarity(vec_score))

    max_bm25 = max(bm25_raw) if bm25_raw and max(bm25_raw) > 0 else 1.0
    final_scores: List[float] = []
    for i in range(n_docs):
        norm_bm25 = bm25_raw[i] / max_bm25
        combined = 0.45 * norm_bm25 + 0.30 * coverage_scores[i] + 0.25 * vec_priors[i]
        final_scores.append(round(max(0.05, min(0.99, combined)), 4))

    return final_scores


def try_voyage_rerank(
    query: str,
    documents: Sequence[str],
    api_key: str,
    model: str = "rerank-2-lite",
    timeout_sec: float = 4.0,
) -> Optional[List[Tuple[int, float]]]:
    """
    Call Voyage AI Rerank endpoint if VOYAGE_API_KEY is available.
    Returns list of (original_index, relevance_score) or None on network/API failure.
    """
    if not api_key or not documents:
        return None
    try:
        req_body = json.dumps({
            "query": query,
            "documents": list(documents),
            "model": model,
        }).encode("utf-8")
        req = urllib.request.Request(
            "https://api.voyageai.com/v1/rerank",
            data=req_body,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            data = payload.get("data", [])
            if not data:
                return None
            return [(int(item["index"]), float(item["relevance_score"])) for item in data]
    except Exception:
        return None


def rerank_candidates(
    query: str,
    raw_candidates: Sequence[Tuple[Any, float]],
    top_n: int = 5,
    use_voyage: bool = True,
) -> Tuple[List[RerankedChunk], Dict[str, Any]]:
    """
    Execute Stage-2 Reranking over Stage-1 retrieved candidates.

    Parameters
    ----------
    query : str
        Student or user query string.
    raw_candidates : Sequence[Tuple[Document | dict, float]]
        List of (doc, stage1_score) pairs from ChromaDB similarity search.
    top_n : int
        Number of top reranked chunks to retain for LLM synthesis.
    use_voyage : bool
        Whether to attempt Voyage AI reranker before falling back to Hybrid BM25+Semantic.

    Returns
    -------
    Tuple[List[RerankedChunk], Dict[str, Any]]
        Reranked top_n chunks and telemetry dictionary.
    """
    t0 = time.perf_counter()
    normalized_pool: List[Tuple[str, Dict[str, Any], float]] = []

    for doc_obj, raw_score in raw_candidates:
        if hasattr(doc_obj, "page_content"):
            content = doc_obj.page_content or ""
            meta = dict(getattr(doc_obj, "metadata", {}) or {})
        elif isinstance(doc_obj, dict):
            content = doc_obj.get("page_content") or doc_obj.get("text") or doc_obj.get("content") or ""
            meta = dict(doc_obj.get("metadata") or doc_obj)
        else:
            content = str(doc_obj)
            meta = {}

        vec_sim = normalize_distance_to_similarity(float(raw_score))
        normalized_pool.append((content, meta, vec_sim))

    if not normalized_pool:
        return [], {
            "k_retrieved": 0,
            "top_n": 0,
            "reranker_model": "hybrid-bm25-semantic-v2",
            "rerank_ms": 0.0,
            "top1_rank_gain": 0,
        }

    voyage_key = os.getenv("VOYAGE_API_KEY", "").strip() if use_voyage else ""
    voyage_results = (
        try_voyage_rerank(query, [c[0] for c in normalized_pool], voyage_key)
        if voyage_key
        else None
    )

    if voyage_results:
        reranker_model = "voyage-rerank-2-lite"
        score_map = {idx: round(score, 4) for idx, score in voyage_results}
        rerank_scores = [score_map.get(i, 0.0) for i in range(len(normalized_pool))]
    else:
        reranker_model = "hybrid-bm25-semantic-v2"
        rerank_scores = compute_hybrid_rerank_scores(query, normalized_pool)

    indexed_items = []
    for idx, (content, meta, vec_sim) in enumerate(normalized_pool):
        parsed = parse_chunk_metadata(meta.get("id"), meta)
        clean_excerpt = re.sub(r"\s+", " ", content).strip()
        if len(clean_excerpt) > 360:
            clean_excerpt = clean_excerpt[:357].rstrip() + "..."
        indexed_items.append({
            "initial_rank": idx + 1,
            "vector_score": vec_sim,
            "rerank_score": rerank_scores[idx],
            "content": content,
            "excerpt": clean_excerpt,
            **parsed,
        })

    # Sort descending by Stage-2 rerank_score (break ties by initial vector_score)
    indexed_items.sort(key=lambda x: (x["rerank_score"], x["vector_score"]), reverse=True)

    selected: List[RerankedChunk] = []
    for final_idx, item in enumerate(indexed_items[:top_n]):
        final_rank = final_idx + 1
        initial_rank = item["initial_rank"]
        rank_delta = initial_rank - final_rank  # Positive means promoted upward by Stage-2 reranker
        selected.append(
            RerankedChunk(
                chunk_id=item["chunk_id"],
                source=item["source"],
                book_title=item["book_title"],
                authors=item["authors"],
                domain=item["domain"],
                page=item["page"],
                content=item["content"],
                excerpt=item["excerpt"],
                vector_score=item["vector_score"],
                rerank_score=item["rerank_score"],
                initial_rank=initial_rank,
                final_rank=final_rank,
                rank_delta=rank_delta,
                formatted_citation=item["formatted_citation"],
            )
        )

    rerank_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    top1_gain = selected[0].rank_delta if selected else 0

    telemetry = {
        "k_retrieved": len(normalized_pool),
        "top_n": len(selected),
        "reranker_model": reranker_model,
        "rerank_ms": rerank_ms,
        "top1_rank_gain": top1_gain,
    }
    return selected, telemetry
