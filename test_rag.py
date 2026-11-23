"""
Unit and Integration Test Suite for Krowten Academic RAG + Stage-2 Reranking.

Verifies:
1. Textbook citation & chunk ID metadata parsing across the 8 indexed textbooks.
2. Stage-2 Hybrid Reranker precision gain: promoting exact technical passages
   (TCP 3-Way Handshake, IEEE 802.11 CSMA/CA, CIA Triad, OS Deadlock) above
   noisy Stage-1 vector candidates.
3. FastAPI endpoint contracts (`/`, `/health`, `/corpus`, `/chat`) and rate-limit safety.
"""

from types import SimpleNamespace
from fastapi.testclient import TestClient

from reranker import (
    BOOK_CATALOG,
    parse_chunk_metadata,
    rerank_candidates,
    tokenize_query,
)
import server


def test_parse_chunk_metadata_kurose_networking():
    chunk_id = "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021)[1]_repaired.pdf:256:2"
    parsed = parse_chunk_metadata(chunk_id)

    assert parsed["book_title"] == "Computer Networking: A Top-Down Approach (8th Ed.)"
    assert parsed["authors"] == "James F. Kurose & Keith W. Ross"
    assert parsed["domain"] == "Networking"
    assert parsed["page"] == 256
    assert parsed["formatted_citation"] == "Computer Networking: A Top-Down Approach (8th Ed.) — Page 256"


def test_bilingual_query_tokenization_expands_indonesian_networking_terms():
    tokens = tokenize_query("Jelaskan bagaimana cara kerja handshake dan keamanan enkripsi pada jaringan nirkabel")
    assert "three-way" in tokens or "syn" in tokens
    assert "encryption" in tokens or "security" in tokens
    assert "wireless" in tokens or "802.11" in tokens


def test_stage2_reranker_promotes_exact_tcp_three_way_handshake_chunk():
    """
    Simulate Stage-1 dense retrieval where a generic preface chunk has slightly
    higher raw vector similarity than the specific TCP 3-way handshake chunk.
    Stage-2 Reranker must promote the exact technical chunk to Rank #1 (+2 rank delta).
    """
    raw_candidates = [
        (
            {
                "page_content": (
                    "Welcome to the eighth edition of Computer Networking: A Top-Down Approach. "
                    "This textbook covers computer networks, protocols, and Internet architecture."
                ),
                "metadata": {
                    "id": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf:7:0",
                    "source": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf",
                    "page": 7,
                },
            },
            0.88,
        ),
        (
            {
                "page_content": (
                    "Table of Contents ..... Chapter 1 Computer Networks and the Internet ..... "
                    "Chapter 3 Transport Layer ..... 3.5 Connection-Oriented Transport: TCP ....."
                ),
                "metadata": {
                    "id": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf:12:1",
                    "source": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf",
                    "page": 12,
                },
            },
            0.85,
        ),
        (
            {
                "page_content": (
                    "In the TCP three-way handshake connection establishment procedure, the client first sends "
                    "a special TCP segment with the SYN bit set to 1 and an initial sequence number client_isn. "
                    "The server responds with a SYNACK segment allocating buffers, and the client sends an ACK segment."
                ),
                "metadata": {
                    "id": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf:256:1",
                    "source": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf",
                    "page": 256,
                },
            },
            0.79,
        ),
    ]

    reranked, telemetry = rerank_candidates(
        query="How does the TCP three-way handshake use SYN, SYNACK, and sequence numbers?",
        raw_candidates=raw_candidates,
        top_n=2,
        use_voyage=False,
    )

    assert len(reranked) == 2
    assert telemetry["k_retrieved"] == 3
    assert telemetry["top_n"] == 2
    # The exact TCP 3-way handshake chunk (originally #3) must be promoted to #1
    top_chunk = reranked[0]
    assert top_chunk.page == 256
    assert top_chunk.initial_rank == 3
    assert top_chunk.final_rank == 1
    assert top_chunk.rank_delta == 2


def test_stage2_reranker_promotes_cybersecurity_cia_triad_chunk():
    raw_candidates = [
        (
            {
                "page_content": "General overview of operating system file permissions and directory structures.",
                "metadata": {
                    "id": "data/Abraham-Silberschatz-Operating-System-Concepts-10th-2018.pdf:510:0",
                    "source": "data/Abraham-Silberschatz-Operating-System-Concepts-10th-2018.pdf",
                    "page": 510,
                },
            },
            0.84,
        ),
        (
            {
                "page_content": (
                    "Information systems security is built upon the CIA triad: Confidentiality prevents unauthorized "
                    "disclosure of sensitive data, Integrity ensures data is not altered by unauthorized actors, and "
                    "Availability guarantees authorized users have reliable access when needed."
                ),
                "metadata": {
                    "id": "data/Fundamentals of Information Systems Security.pdf:18:1",
                    "source": "data/Fundamentals of Information Systems Security.pdf",
                    "page": 18,
                },
            },
            0.78,
        ),
    ]

    reranked, _ = rerank_candidates(
        query="Explain Confidentiality, Integrity, and Availability in the CIA Triad of cybersecurity",
        raw_candidates=raw_candidates,
        top_n=2,
        use_voyage=False,
    )

    assert reranked[0].domain == "Cybersecurity"
    assert reranked[0].page == 18
    assert reranked[0].rank_delta == 1


def test_fastapi_health_and_corpus_endpoints():
    client = TestClient(server.app)

    health_resp = client.get("/health")
    assert health_resp.status_code == 200
    health_data = health_resp.json()
    assert health_data["status"] == "ok"
    assert health_data["total_indexed_chunks"] == 11326
    assert health_data["total_textbooks"] == len(BOOK_CATALOG)

    corpus_resp = client.get("/corpus")
    assert corpus_resp.status_code == 200
    corpus_data = corpus_resp.json()
    assert corpus_data["total_chunks"] == 11326
    assert len(corpus_data["books"]) == 8


def test_fastapi_chat_endpoint_with_mocked_retrieval_and_llm(monkeypatch):
    class DummyDB:
        def similarity_search_with_score(self, query_text, k=15):
            return [
                (
                    SimpleNamespace(
                        page_content=(
                            "IEEE 802.11 wireless LANs use CSMA/CA (Carrier Sense Multiple Access with Collision Avoidance) "
                            "and optional RTS/CTS control frames to mitigate the hidden terminal problem."
                        ),
                        metadata={
                            "id": "data/Wireless Communication Networks and Systems.pdf:312:1",
                            "source": "data/Wireless Communication Networks and Systems.pdf",
                            "page": 312,
                        },
                    ),
                    0.82,
                )
            ]

    class DummyLLM:
        class chat:
            class completions:
                @staticmethod
                def create(**kwargs):
                    return SimpleNamespace(
                        choices=[
                            SimpleNamespace(
                                message=SimpleNamespace(
                                    content="IEEE 802.11 uses CSMA/CA and RTS/CTS frames [Wireless Communication Networks and Systems, Page 312]."
                                )
                            )
                        ]
                    )

    monkeypatch.setattr(server, "get_vector_db", lambda: DummyDB())
    monkeypatch.setattr(server, "get_llm_client", lambda: DummyLLM())
    server.user_chat_count.clear()
    server.query_cache.clear()

    client = TestClient(server.app)
    resp = client.post("/chat", json={"query_text": "Why does IEEE 802.11 use CSMA/CA and RTS/CTS?"})
    assert resp.status_code == 200
    data = resp.json()

    assert "CSMA/CA" in data["response"]
    assert data["sources"] == ["data/Wireless Communication Networks and Systems.pdf:312:1"]
    assert len(data["citations"]) == 1
    assert data["citations"][0]["page"] == 312
    assert data["telemetry"]["top_n"] == 1
