"""
Comprehensive Backend API, SQLite Persistence, Session Isolation & RAG Tests for Krowten V3.
"""

from __future__ import annotations

from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from backend.database import Base, _build_engine, get_db, init_db
from backend.services import auth_service, rag_service
import server


@pytest.fixture()
def test_client(tmp_path, monkeypatch):
    """Create an isolated file-backed SQLite DB per test so persistence across restarts is verifiable."""
    db_file = tmp_path / "krowten_test.db"
    db_url = f"sqlite:///{db_file}"
    test_engine = _build_engine(db_url)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine, future=True)
    init_db(target_engine=test_engine)

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    server.app.dependency_overrides[get_db] = _override_get_db
    rag_service.reset_runtime_caches()
    auth_service.reset_auth_rate_limits()

    # Deterministic mocked vector DB and LLM for fast, reliable automated tests
    class MockVectorDB:
        def similarity_search_with_score(self, query_text, k=15):
            return [
                (
                    SimpleNamespace(
                        page_content=(
                            "TCP establishes a connection using a three-way handshake: "
                            "client sends SYN, server replies SYN-ACK, client sends ACK."
                        ),
                        metadata={
                            "id": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf:256:1",
                            "source": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf",
                            "page": 256,
                        },
                    ),
                    0.87,
                ),
                (
                    SimpleNamespace(
                        page_content=(
                            "OSPF is an intra-AS link-state routing protocol using Dijkstra's algorithm, "
                            "while BGP is an inter-AS path-vector protocol."
                        ),
                        metadata={
                            "id": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf:425:0",
                            "source": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf",
                            "page": 425,
                        },
                    ),
                    0.72,
                ),
            ]

    class MockLLM:
        class chat:
            class completions:
                @staticmethod
                def create(**kwargs):
                    return SimpleNamespace(
                        choices=[
                            SimpleNamespace(
                                message=SimpleNamespace(
                                    content=(
                                        "TCP establishes a connection through a three-way handshake "
                                        "(SYN, SYN-ACK, ACK) [1]."
                                    )
                                )
                            )
                        ]
                    )

    monkeypatch.setattr(rag_service, "get_vector_db", lambda: MockVectorDB())
    monkeypatch.setattr(rag_service, "get_llm_client", lambda: MockLLM())

    client = TestClient(server.app)
    yield client, db_url, test_engine

    server.app.dependency_overrides.clear()
    test_engine.dispose()


def test_health_and_corpus_endpoints(test_client):
    client, _, _ = test_client
    health = client.get("/health")
    assert health.status_code == 200
    body = health.json()
    assert body["status"] == "ok"
    assert body["database_connected"] is True
    assert body["total_indexed_chunks"] == 11326

    corpus = client.get("/corpus")
    assert corpus.status_code == 200
    assert len(corpus.json()["books"]) == 8


def test_conversation_full_crud_and_cascade_delete(test_client):
    client, _, _ = test_client
    headers = {"X-Session-Id": "session-alpha-01"}

    # Create
    create_resp = client.post("/conversations", json={"title": "New conversation"}, headers=headers)
    assert create_resp.status_code == 201
    conv_id = create_resp.json()["id"]
    assert create_resp.json()["title"] == "New conversation"

    # List
    list_resp = client.get("/conversations", headers=headers)
    assert list_resp.status_code == 200
    assert len(list_resp.json()) == 1

    # Send message (auto-titles conversation & persists user + assistant messages)
    msg_resp = client.post(
        f"/conversations/{conv_id}/messages",
        json={"content": "How does TCP establish a connection?"},
        headers=headers,
    )
    assert msg_resp.status_code == 201
    payload = msg_resp.json()
    assert payload["conversation"]["title"] == "How does TCP establish a connection?"
    assert payload["conversation"]["message_count"] == 2
    assert payload["user_message"]["role"] == "user"
    assert payload["assistant_message"]["role"] == "assistant"
    assert payload["assistant_message"]["retrieval_mode"] == "full_rag"
    assert len(payload["assistant_message"]["citations"]) >= 1
    assistant_msg_id = payload["assistant_message"]["id"]

    # Retrieve detail & messages
    detail_resp = client.get(f"/conversations/{conv_id}", headers=headers)
    assert detail_resp.status_code == 200
    assert len(detail_resp.json()["messages"]) == 2

    msgs_resp = client.get(f"/conversations/{conv_id}/messages", headers=headers)
    assert msgs_resp.status_code == 200
    assert len(msgs_resp.json()) == 2

    # Feedback persistence + update
    fb_resp = client.post(
        f"/messages/{assistant_msg_id}/feedback",
        json={"rating": "up", "comment": "Clear citation to Kurose p. 256"},
        headers=headers,
    )
    assert fb_resp.status_code == 201
    assert fb_resp.json()["rating"] == "up"

    fb_list = client.get(f"/messages/{assistant_msg_id}/feedback", headers=headers)
    assert fb_list.status_code == 200
    assert len(fb_list.json()) == 1

    # Rename
    rename_resp = client.patch(
        f"/conversations/{conv_id}",
        json={"title": "TCP handshake"},
        headers=headers,
    )
    assert rename_resp.status_code == 200
    assert rename_resp.json()["title"] == "TCP handshake"

    # Delete (cascades messages and feedback)
    del_resp = client.delete(f"/conversations/{conv_id}", headers=headers)
    assert del_resp.status_code == 204

    assert client.get(f"/conversations/{conv_id}", headers=headers).status_code == 404
    assert client.get(f"/messages/{assistant_msg_id}/feedback", headers=headers).status_code == 404


def test_session_isolation_prevents_cross_user_access(test_client):
    client, _, _ = test_client
    alice = {"X-Session-Id": "alice-session-01"}
    bob = {"X-Session-Id": "bob-session-02"}

    conv_id = client.post("/conversations", json={"title": "Alice private chat"}, headers=alice).json()["id"]

    # Bob cannot list, read, rename, post to, or delete Alice's conversation
    assert client.get("/conversations", headers=bob).json() == []
    assert client.get(f"/conversations/{conv_id}", headers=bob).status_code == 404
    assert client.patch(f"/conversations/{conv_id}", json={"title": "Hacked"}, headers=bob).status_code == 404
    assert client.delete(f"/conversations/{conv_id}", headers=bob).status_code == 404


def test_validation_and_invalid_ids(test_client):
    client, _, _ = test_client
    headers = {"X-Session-Id": "session-valid-01"}

    # Invalid session ID format
    assert client.get("/conversations", headers={"X-Session-Id": "bad; DROP TABLE"}).status_code == 400

    # Non-existent conversation
    assert client.get("/conversations/non-existent-id", headers=headers).status_code == 404

    # Empty message rejected by Pydantic validation
    conv_id = client.post("/conversations", json={"title": "Test"}, headers=headers).json()["id"]
    assert client.post(f"/conversations/{conv_id}/messages", json={"content": "   "}, headers=headers).status_code == 422

    # Empty rename rejected
    assert client.patch(f"/conversations/{conv_id}", json={"title": "   "}, headers=headers).status_code == 422

    # Invalid feedback rating rejected
    assert client.post("/messages/missing-id/feedback", json={"rating": "maybe"}, headers=headers).status_code == 422


def test_database_persists_across_engine_restart(test_client):
    client, db_url, first_engine = test_client
    headers = {"X-Session-Id": "persist-session-01"}

    conv_id = client.post("/conversations", json={"title": "Restart test"}, headers=headers).json()["id"]
    client.post(
        f"/conversations/{conv_id}/messages",
        json={"content": "Explain OSPF vs BGP"},
        headers=headers,
    )

    # Simulate backend restart by disposing engine and binding a fresh SQLAlchemy engine to the same SQLite file
    first_engine.dispose()
    restarted_engine = _build_engine(db_url)
    RestartedSession = sessionmaker(autocommit=False, autoflush=False, bind=restarted_engine, future=True)

    def _restarted_db():
        db = RestartedSession()
        try:
            yield db
        finally:
            db.close()

    server.app.dependency_overrides[get_db] = _restarted_db
    detail = client.get(f"/conversations/{conv_id}", headers=headers)
    assert detail.status_code == 200
    assert detail.json()["title"] == "Restart test"
    assert len(detail.json()["messages"]) == 2
    restarted_engine.dispose()


def test_llm_failure_gracefully_returns_deterministic_fallback(test_client, monkeypatch):
    client, _, _ = test_client
    headers = {"X-Session-Id": "fallback-session-01"}

    class FailingLLM:
        class chat:
            class completions:
                @staticmethod
                def create(**kwargs):
                    raise RuntimeError("Upstream LLM timeout")

    monkeypatch.setattr(rag_service, "get_llm_client", lambda: FailingLLM())
    monkeypatch.setattr(rag_service, "_call_free_llm_fallback", lambda messages: None)
    conv_id = client.post("/conversations", json={"title": "Fallback test"}, headers=headers).json()["id"]
    resp = client.post(
        f"/conversations/{conv_id}/messages",
        json={"content": "How does TCP handshake work?"},
        headers=headers,
    )
    assert resp.status_code == 201
    assistant_msg = resp.json()["assistant_message"]
    assert assistant_msg["telemetry"]["generation_mode"] == "deterministic_fallback"
    assert "Grounded textbook summary" in assistant_msg["content"]


def test_relevance_gate_rejects_out_of_domain_query_with_zero_citations(test_client, monkeypatch):
    client, _, _ = test_client
    headers = {"X-Session-Id": "relevance-session-01"}

    # Force server fallback corpus (no ChromaDB mock) to test real out-of-domain refusal
    def _fail_db():
        raise RuntimeError("No chroma")

    monkeypatch.setattr(rag_service, "get_vector_db", _fail_db)
    conv_id = client.post("/conversations", json={"title": "OOD test"}, headers=headers).json()["id"]
    resp = client.post(
        f"/conversations/{conv_id}/messages",
        json={"content": "apa resep nasi goreng kampung yang enak?"},
        headers=headers,
    )
    assert resp.status_code == 201
    assistant_msg = resp.json()["assistant_message"]
    assert assistant_msg["retrieval_mode"] == "no_relevant_context"
    assert assistant_msg["citations"] == []
    assert "tidak relevan" in assistant_msg["content"].lower()


def test_followup_query_anchors_to_previous_topic():
    history = [
        {"role": "user", "content": "How does TCP establish a connection using the three-way handshake?"},
        {"role": "assistant", "content": "TCP uses SYN, SYN-ACK, and ACK."},
    ]
    anchored = rag_service._build_retrieval_query("can u explain it in indonesia", history)
    assert "three-way handshake" in anchored.lower()
    assert "indonesia" in anchored.lower()

    history_wifi = [
        {"role": "user", "content": "Why does IEEE 802.11 Wi-Fi use CSMA/CA and RTS/CTS instead of CSMA/CD?"},
        {"role": "assistant", "content": "Wi-Fi uses CSMA/CA..."},
        {"role": "user", "content": "can u explain it in indonesia"},
        {"role": "assistant", "content": "Wi-Fi menggunakan CSMA/CA..."},
    ]
    anchored_id = rag_service._build_retrieval_query("emmm tapi kekurangannya apa deh?", history_wifi)
    assert "csma/ca" in anchored_id.lower()
    assert "overhead" in anchored_id.lower()


def test_auth_register_login_me_and_user_conversation_isolation(test_client):
    client, _, _ = test_client

    # Register user 1 (Gmail)
    reg1 = client.post(
        "/auth/register",
        json={"name": "Fatoni", "email": "fatoni@gmail.com", "password": "securepassword123"},
    )
    assert reg1.status_code == 201
    token1 = reg1.json()["access_token"]
    assert reg1.json()["user"]["email"] == "fatoni@gmail.com"

    # Duplicate email rejected with 409 Conflict
    dup = client.post(
        "/auth/register",
        json={"name": "Fatoni Duplicate", "email": "FATONI@gmail.com", "password": "securepassword123"},
    )
    assert dup.status_code == 409

    # Wrong password rejected with 401
    bad_login = client.post(
        "/auth/login",
        json={"email": "fatoni@gmail.com", "password": "wrongpassword"},
    )
    assert bad_login.status_code == 401

    # Valid login returns Bearer JWT
    good_login = client.post(
        "/auth/login",
        json={"email": "fatoni@gmail.com", "password": "securepassword123"},
    )
    assert good_login.status_code == 200
    assert good_login.json()["token_type"] == "bearer"

    # /auth/me requires valid JWT
    assert client.get("/auth/me").status_code == 401
    assert client.get("/auth/me", headers={"Authorization": "Bearer invalid.jwt.token"}).status_code == 401
    me_resp = client.get("/auth/me", headers={"Authorization": f"Bearer {token1}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "fatoni@gmail.com"

    # User 1 creates private conversation
    user1_headers = {"Authorization": f"Bearer {token1}"}
    conv_id = client.post(
        "/conversations",
        json={"title": "Fatoni private TCP notes"},
        headers=user1_headers,
    ).json()["id"]

    # Register user 2 and verify strict isolation
    reg2 = client.post(
        "/auth/register",
        json={"name": "Other Student", "email": "student2@gmail.com", "password": "otherpassword123"},
    )
    assert reg2.status_code == 201
    user2_headers = {"Authorization": f"Bearer {reg2.json()['access_token']}"}

    assert client.get("/conversations", headers=user2_headers).json() == []
    assert client.get(f"/conversations/{conv_id}", headers=user2_headers).status_code == 404
    assert client.delete(f"/conversations/{conv_id}", headers=user2_headers).status_code == 404


def test_google_auth_config_and_token_exchange(test_client, monkeypatch):
    from backend.config import settings
    from backend.services import auth_service

    client, _, _ = test_client

    # Without GOOGLE_CLIENT_ID configured -> 503 and google_enabled=False
    monkeypatch.setattr(settings, "google_client_id", "")
    cfg = client.get("/auth/config")
    assert cfg.status_code == 200
    assert cfg.json()["google_enabled"] is False
    assert client.post("/auth/google", json={"credential": "x" * 32}).status_code == 503

    # With GOOGLE_CLIENT_ID configured and valid verified Google token -> 200 + JWT + User
    monkeypatch.setattr(settings, "google_client_id", "mock-google-client-id.apps.googleusercontent.com")
    monkeypatch.setattr(
        auth_service,
        "verify_google_id_token",
        lambda cred, expected_client_id: (
            {"email": "tonii.google@gmail.com", "name": "Fatoni Google", "email_verified": "true"}
            if cred == "valid-google-id-token-payload"
            else None
        ),
    )

    assert client.post("/auth/google", json={"credential": "bad-google-token-value-12345"}).status_code == 401

    ok_resp = client.post("/auth/google", json={"credential": "valid-google-id-token-payload"})
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["user"]["email"] == "tonii.google@gmail.com"
    assert body["token_type"] == "bearer"

    me = client.get("/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    assert me.json()["email"] == "tonii.google@gmail.com"


def test_sse_token_streaming_endpoint_streams_and_persists(test_client, monkeypatch):
    import json
    from types import SimpleNamespace

    client, _, _ = test_client
    headers = {"X-Session-Id": "stream-session-01"}

    class MockStreamingLLM:
        class chat:
            class completions:
                @staticmethod
                def create(**kwargs):
                    assert kwargs.get("stream") is True
                    return iter([
                        SimpleNamespace(
                            choices=[SimpleNamespace(delta=SimpleNamespace(content="TCP uses "))],
                            usage=None,
                        ),
                        SimpleNamespace(
                            choices=[SimpleNamespace(delta=SimpleNamespace(content="SYN, SYN-ACK, and ACK [1]."))],
                            usage=SimpleNamespace(prompt_tokens=100, completion_tokens=12, prompt_cache_hit_tokens=0),
                        ),
                    ])

    monkeypatch.setattr(rag_service, "get_llm_client", lambda: MockStreamingLLM())
    conv_id = client.post("/conversations", json={"title": "New conversation"}, headers=headers).json()["id"]

    with client.stream(
        "POST",
        f"/conversations/{conv_id}/messages/stream",
        json={"content": "How does TCP handshake work?"},
        headers=headers,
    ) as resp:
        assert resp.status_code == 200
        assert "text/event-stream" in resp.headers.get("content-type", "")
        events = []
        for raw_line in resp.iter_lines():
            if raw_line.startswith("data:"):
                events.append(json.loads(raw_line[5:].strip()))

    event_types = [e["type"] for e in events]
    assert "meta" in event_types
    assert event_types.count("token") == 2
    assert event_types[-1] == "done"
    done_evt = events[-1]
    assert done_evt["assistant_message"]["content"] == "TCP uses SYN, SYN-ACK, and ACK [1]."
    assert done_evt["assistant_message"]["telemetry"]["streamed"] is True

    # Confirm persisted in SQLite
    saved = client.get(f"/conversations/{conv_id}", headers=headers).json()
    assert len(saved["messages"]) == 2
    assert saved["messages"][1]["content"] == "TCP uses SYN, SYN-ACK, and ACK [1]."


def test_stage0_llm_router_ood_followup_and_meta(test_client, monkeypatch):
    import json
    from types import SimpleNamespace

    client, _, _ = test_client
    headers = {"X-Session-Id": "router-session-01"}

    class RouterAwareLLM:
        class chat:
            class completions:
                @staticmethod
                def create(**kwargs):
                    msgs = kwargs.get("messages", [])
                    is_router = bool(msgs and "query router" in msgs[0].get("content", "").lower())
                    last_user = msgs[-1]["content"] if msgs else ""
                    latest_only = last_user.split("Latest student message:")[-1].lower()
                    if is_router:
                        if "nasi goreng" in latest_only:
                            payload = {
                                "intent": "out_of_domain",
                                "standalone_english_query": "",
                                "response_language": "id",
                            }
                        elif "explain it in indonesia" in latest_only:
                            payload = {
                                "intent": "meta_conversation",
                                "standalone_english_query": "quantum teleportation unrelated",
                                "response_language": "id",
                            }
                        else:
                            payload = {
                                "intent": "rag_query",
                                "standalone_english_query": "TCP three-way handshake SYN SYN-ACK ACK disadvantages",
                                "response_language": "id",
                            }
                        return SimpleNamespace(
                            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(payload)))]
                        )
                    return SimpleNamespace(
                        choices=[
                            SimpleNamespace(
                                message=SimpleNamespace(
                                    content="Penjelasan dalam bahasa Indonesia berdasarkan konteks [1]."
                                )
                            )
                        ]
                    )

    monkeypatch.setattr(rag_service, "get_llm_client", lambda: RouterAwareLLM())
    conv_id = client.post("/conversations", json={"title": "Router test"}, headers=headers).json()["id"]

    # 1. Out-of-domain rejected cleanly at Stage-0 without dumping citations
    ood = client.post(
        f"/conversations/{conv_id}/messages",
        json={"content": "apa resep nasi goreng spesial?"},
        headers=headers,
    )
    assert ood.status_code == 201
    ood_msg = ood.json()["assistant_message"]
    assert ood_msg["retrieval_mode"] == "no_relevant_context"
    assert ood_msg["citations"] == []
    assert ood_msg["telemetry"]["router_intent"] == "out_of_domain"
    assert "Maaf" in ood_msg["content"]

    # 2. Casual Indonesian follow-up rewritten into English query by Stage-0 router
    followup = client.post(
        f"/conversations/{conv_id}/messages",
        json={"content": "emmm tapi kekurangannya apa deh?"},
        headers=headers,
    )
    assert followup.status_code == 201
    fu_msg = followup.json()["assistant_message"]
    assert fu_msg["retrieval_mode"] == "full_rag"
    assert len(fu_msg["citations"]) >= 1
    assert fu_msg["telemetry"]["router_mode"] == "llm_router"
    assert fu_msg["telemetry"]["router_intent"] == "rag_query"

    # 3. Meta-conversation follow-up never falsely rejected even if retrieval returns 0 matching chunks
    meta = client.post(
        f"/conversations/{conv_id}/messages",
        json={"content": "can u explain it in indonesia"},
        headers=headers,
    )
    assert meta.status_code == 201
    meta_msg = meta.json()["assistant_message"]
    assert meta_msg["retrieval_mode"] == "meta_conversation"
    assert meta_msg["telemetry"]["router_intent"] == "meta_conversation"
    assert "bahasa Indonesia" in meta_msg["content"]


def test_full_corpus_sqlite_fts5_retrieval(tmp_path):
    import os
    import sqlite3

    # 1. Synthetic SQLite FTS5 test DB matching ChromaDB schema (2 docs for non-zero BM25 IDF)
    db_file = tmp_path / "chroma.sqlite3"
    conn = sqlite3.connect(str(db_file))
    conn.execute("CREATE VIRTUAL TABLE embedding_fulltext_search USING fts5(string_value)")
    conn.execute(
        "CREATE TABLE embedding_metadata (id INTEGER, key TEXT, string_value TEXT, int_value INTEGER)"
    )
    conn.executemany(
        "INSERT INTO embedding_fulltext_search (rowid, string_value) VALUES (?, ?)",
        [
            (
                1,
                "IEEE 802.11 uses CSMA/CA with RTS and CTS control frames to mitigate the hidden terminal problem.",
            ),
            (
                2,
                "OSPF is a link-state routing protocol using Dijkstra's shortest path algorithm.",
            ),
        ],
    )
    conn.executemany(
        "INSERT INTO embedding_metadata (id, key, string_value, int_value) VALUES (?, ?, ?, ?)",
        [
            (1, "id", "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf:578:0", None),
            (1, "source", "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf", None),
            (1, "page", None, 578),
            (2, "id", "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf:425:0", None),
            (2, "source", "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf", None),
            (2, "page", None, 425),
        ],
    )
    conn.commit()
    conn.close()

    hits = rag_service._retrieve_from_chroma_fts("CSMA/CA hidden terminal RTS CTS", top_k=5, sqlite_path=str(db_file))
    assert len(hits) == 1
    doc, score = hits[0]
    assert "CSMA/CA" in doc["page_content"]
    assert doc["metadata"]["page"] == 578
    assert score >= 0.35

    # 2. If real 11,326-chunk chroma/chroma.sqlite3 exists, verify Chapter 7.3 WiFi retrieval
    real_db = os.path.join("chroma", "chroma.sqlite3")
    if os.path.exists(real_db):
        real_hits = rag_service._retrieve_from_chroma_fts("IEEE 802.11 CSMA CA hidden terminal RTS CTS", top_k=10)
        assert len(real_hits) >= 5
        assert any("802.11" in d["page_content"] or "hidden terminal" in d["page_content"].lower() for d, _ in real_hits)


def test_security_headers_jwt_alg_guard_and_auth_rate_limit(test_client, monkeypatch):
    import base64
    import json

    client, _, _ = test_client

    # 1. Verify defense-in-depth HTTP security headers
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.headers.get("X-Content-Type-Options") == "nosniff"
    assert resp.headers.get("X-Frame-Options") == "DENY"
    assert resp.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
    assert "camera=()" in (resp.headers.get("Permissions-Policy") or "")

    # 2. Verify JWT rejects alg=none header confusion
    header = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(b"=").decode()
    payload = base64.urlsafe_b64encode(json.dumps({"sub": "u1", "exp": 9999999999}).encode()).rstrip(b"=").decode()
    assert auth_service.decode_access_token(f"{header}.{payload}.") is None

    # 3. Verify auth brute-force rate limiter triggers 429
    monkeypatch.setattr(auth_service, "_AUTH_RATE_LIMIT_MAX", 3)
    for _ in range(3):
        r = client.post("/auth/login", json={"email": "nobody@example.com", "password": "wrongpassword"})
        assert r.status_code == 401
    blocked = client.post("/auth/login", json={"email": "nobody@example.com", "password": "wrongpassword"})
    assert blocked.status_code == 429


def test_stage0_multi_query_decomposition_merges_balanced_passages(test_client, monkeypatch):
    import json
    from types import SimpleNamespace

    client, _, _ = test_client
    headers = {"X-Session-Id": "multi-query-session-01"}
    seen_queries = []

    class MultiTopicVectorDB:
        def similarity_search_with_score(self, query_text, k=12):
            seen_queries.append(query_text)
            q_low = query_text.lower()
            if "tcp" in q_low:
                return [
                    (
                        SimpleNamespace(
                            page_content="TCP establishes a connection using SYN, SYN-ACK, and ACK three-way handshake.",
                            metadata={"id": "kurose:277:0", "source": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf", "page": 277},
                        ),
                        0.91,
                    )
                ]
            if "ospf" in q_low or "bgp" in q_low:
                return [
                    (
                        SimpleNamespace(
                            page_content="OSPF is an intra-AS link-state routing protocol, while BGP is an inter-AS path-vector protocol.",
                            metadata={"id": "kurose:468:0", "source": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf", "page": 468},
                        ),
                        0.89,
                    )
                ]
            return [
                (
                    SimpleNamespace(
                        page_content="DNS iterative query queries root, TLD, and authoritative servers step by step.",
                        metadata={"id": "kurose:157:0", "source": "data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf", "page": 157},
                    ),
                    0.88,
                )
            ]

    class MultiQueryRouterLLM:
        class chat:
            class completions:
                @staticmethod
                def create(**kwargs):
                    msgs = kwargs.get("messages", [])
                    is_router = bool(msgs and "query router" in msgs[0].get("content", "").lower())
                    if is_router:
                        payload = {
                            "intent": "rag_query",
                            "standalone_english_query": "TCP handshake, OSPF vs BGP, and DNS iterative query",
                            "search_queries": [
                                "TCP three-way handshake SYN SYN-ACK ACK",
                                "OSPF intra-AS link-state vs BGP inter-AS path-vector",
                                "DNS iterative query root TLD authoritative",
                            ],
                            "response_language": "id",
                        }
                        return SimpleNamespace(
                            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(payload)))]
                        )
                    return SimpleNamespace(
                        choices=[
                            SimpleNamespace(
                                message=SimpleNamespace(
                                    content="Soal 1: B [1]. Soal 2: A [2]. Soal 3: B [3]."
                                )
                            )
                        ]
                    )

    monkeypatch.setattr(rag_service, "get_vector_db", lambda: MultiTopicVectorDB())
    monkeypatch.setattr(rag_service, "get_llm_client", lambda: MultiQueryRouterLLM())

    conv_id = client.post("/conversations", json={"title": "Multi-query test"}, headers=headers).json()["id"]
    resp = client.post(
        f"/conversations/{conv_id}/messages",
        json={"content": "1. TCP handshake? 2. OSPF vs BGP? 3. DNS iterative query?"},
        headers=headers,
    )
    assert resp.status_code == 201
    msg = resp.json()["assistant_message"]
    assert len(seen_queries) == 3
    assert len(msg["citations"]) == 3
    assert msg["telemetry"]["multi_query_count"] == 3
    pages = {c["page"] for c in msg["citations"]}
    assert pages == {277, 468, 157}






