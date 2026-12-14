"""Pydantic v2 request and response schemas for Krowten REST APIs."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class CitationOut(BaseModel):
    chunk_id: str
    source: str
    book_title: str
    authors: str
    domain: str
    page: int
    excerpt: str
    vector_score: float
    rerank_score: float
    initial_rank: int
    final_rank: int
    rank_delta: int
    formatted_citation: str


class TelemetryOut(BaseModel):
    k_retrieved: int = 0
    top_n: int = 0
    reranker_model: str = "hybrid-bm25-semantic-v2"
    retrieval_mode: str = "full_rag"
    generation_mode: str = "live_llm"
    retrieval_ms: float = 0.0
    rerank_ms: float = 0.0
    generation_ms: float = 0.0
    total_ms: float = 0.0
    top1_rank_gain: int = 0
    llm_model: Optional[str] = None
    cached: bool = False


class ConversationCreate(BaseModel):
    title: Optional[str] = Field(default="New conversation", max_length=200)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: Optional[str]) -> str:
        cleaned = (value or "").strip()
        return cleaned or "New conversation"


class ConversationUpdate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Conversation title cannot be empty.")
        return cleaned


class FeedbackCreate(BaseModel):
    rating: Literal["up", "down"]
    comment: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("comment")
    @classmethod
    def clean_comment(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class FeedbackOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    message_id: str
    rating: str
    comment: Optional[str] = None
    created_at: datetime


class MessageCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=4000)
    top_k: Optional[int] = Field(default=None, ge=3, le=30)
    top_n: Optional[int] = Field(default=None, ge=1, le=10)

    @field_validator("content")
    @classmethod
    def clean_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Message content cannot be empty.")
        return cleaned


class MessageOut(BaseModel):
    id: str
    conversation_id: str
    role: str
    content: str
    model: Optional[str] = None
    retrieval_mode: Optional[str] = None
    response_time: Optional[float] = None
    citations: List[Dict[str, Any]] = Field(default_factory=list)
    telemetry: Optional[Dict[str, Any]] = None
    feedback: Optional[FeedbackOut] = None
    created_at: datetime


class ConversationSummaryOut(BaseModel):
    id: str
    title: str
    message_count: int = 0
    created_at: datetime
    updated_at: datetime


class ConversationDetailOut(BaseModel):
    id: str
    title: str
    created_at: datetime
    updated_at: datetime
    messages: List[MessageOut] = Field(default_factory=list)


class SendMessageResponse(BaseModel):
    conversation: ConversationSummaryOut
    user_message: MessageOut
    assistant_message: MessageOut


class QueryRequest(BaseModel):
    """Legacy /chat request contract preserved for backward compatibility."""

    query_text: str = Field(..., min_length=1, max_length=4000)
    top_k: Optional[int] = Field(default=None, ge=3, le=30)
    top_n: Optional[int] = Field(default=None, ge=1, le=10)

    @field_validator("query_text")
    @classmethod
    def clean_query(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("query_text cannot be empty.")
        return cleaned


class UserRegister(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Name must be at least 2 characters.")
        return cleaned

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if "@" not in cleaned or "." not in cleaned.split("@")[-1]:
            raise ValueError("Please enter a valid email address (for example, name@gmail.com).")
        return cleaned


class UserLogin(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        return value.strip().lower()


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    email: str
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class GoogleAuthRequest(BaseModel):
    credential: str = Field(..., min_length=20)


class AuthConfigOut(BaseModel):
    google_enabled: bool
    google_client_id: str = ""
