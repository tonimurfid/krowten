"""Business logic for Conversation, Message, and Feedback CRUD operations."""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from backend.models import Conversation, Feedback, Message, utc_now
from backend.schemas import (
    ConversationDetailOut,
    ConversationSummaryOut,
    FeedbackOut,
    MessageOut,
)


def _auto_title(content: str) -> str:
    clean = " ".join(content.strip().split())
    if len(clean) <= 52:
        return clean
    return clean[:49].rstrip() + "..."


def _serialize_message(msg: Message) -> MessageOut:
    citations: List[Dict[str, Any]] = []
    if msg.citations_json:
        try:
            citations = json.loads(msg.citations_json)
        except json.JSONDecodeError:
            citations = []

    telemetry: Optional[Dict[str, Any]] = None
    if msg.telemetry_json:
        try:
            telemetry = json.loads(msg.telemetry_json)
        except json.JSONDecodeError:
            telemetry = None

    latest_feedback = (
        FeedbackOut.model_validate(msg.feedback_items[-1]) if msg.feedback_items else None
    )

    return MessageOut(
        id=msg.id,
        conversation_id=msg.conversation_id,
        role=msg.role,
        content=msg.content,
        model=msg.model,
        retrieval_mode=msg.retrieval_mode,
        response_time=msg.response_time,
        citations=citations,
        telemetry=telemetry,
        feedback=latest_feedback,
        created_at=msg.created_at,
    )


def list_conversations(db: Session, session_id: str) -> List[ConversationSummaryOut]:
    rows = db.execute(
        select(Conversation, func.count(Message.id).label("msg_count"))
        .outerjoin(Message, Message.conversation_id == Conversation.id)
        .where(Conversation.session_id == session_id)
        .group_by(Conversation.id)
        .order_by(Conversation.updated_at.desc())
    ).all()

    return [
        ConversationSummaryOut(
            id=conv.id,
            title=conv.title,
            message_count=int(msg_count or 0),
            created_at=conv.created_at,
            updated_at=conv.updated_at,
        )
        for conv, msg_count in rows
    ]


def create_conversation(
    db: Session,
    session_id: str,
    title: str = "New conversation",
    user_id: Optional[str] = None,
) -> ConversationSummaryOut:
    conv = Conversation(session_id=session_id, user_id=user_id, title=title)
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return ConversationSummaryOut(
        id=conv.id,
        title=conv.title,
        message_count=0,
        created_at=conv.created_at,
        updated_at=conv.updated_at,
    )


def get_conversation_orm(db: Session, conversation_id: str, session_id: str) -> Optional[Conversation]:
    return db.execute(
        select(Conversation)
        .options(selectinload(Conversation.messages).selectinload(Message.feedback_items))
        .where(
            Conversation.id == conversation_id,
            Conversation.session_id == session_id,
        )
    ).scalar_one_or_none()


def get_conversation_detail(
    db: Session, conversation_id: str, session_id: str
) -> Optional[ConversationDetailOut]:
    conv = get_conversation_orm(db, conversation_id, session_id)
    if not conv:
        return None
    return ConversationDetailOut(
        id=conv.id,
        title=conv.title,
        created_at=conv.created_at,
        updated_at=conv.updated_at,
        messages=[_serialize_message(m) for m in conv.messages],
    )


def rename_conversation(
    db: Session, conversation_id: str, session_id: str, new_title: str
) -> Optional[ConversationSummaryOut]:
    conv = get_conversation_orm(db, conversation_id, session_id)
    if not conv:
        return None
    conv.title = new_title
    conv.updated_at = utc_now()
    db.commit()
    db.refresh(conv)
    return ConversationSummaryOut(
        id=conv.id,
        title=conv.title,
        message_count=len(conv.messages),
        created_at=conv.created_at,
        updated_at=conv.updated_at,
    )


def delete_conversation(db: Session, conversation_id: str, session_id: str) -> bool:
    conv = get_conversation_orm(db, conversation_id, session_id)
    if not conv:
        return False
    db.delete(conv)
    db.commit()
    return True


def list_messages(db: Session, conversation_id: str, session_id: str) -> Optional[List[MessageOut]]:
    conv = get_conversation_orm(db, conversation_id, session_id)
    if not conv:
        return None
    return [_serialize_message(m) for m in conv.messages]


def append_exchange(
    db: Session,
    conv: Conversation,
    user_content: str,
    rag_result: Dict[str, Any],
) -> tuple[ConversationSummaryOut, MessageOut, MessageOut]:
    """Persist user prompt + assistant RAG answer in a single atomic transaction."""
    user_msg = Message(
        conversation_id=conv.id,
        role="user",
        content=user_content,
    )
    assistant_msg = Message(
        conversation_id=conv.id,
        role="assistant",
        content=rag_result["response"],
        model=rag_result.get("model"),
        retrieval_mode=rag_result.get("retrieval_mode"),
        response_time=rag_result.get("response_time"),
        citations_json=json.dumps(rag_result.get("citations", []), ensure_ascii=False),
        telemetry_json=json.dumps(rag_result.get("telemetry", {}), ensure_ascii=False),
    )

    if conv.title == "New conversation":
        conv.title = _auto_title(user_content)
    conv.updated_at = utc_now()

    db.add(user_msg)
    db.add(assistant_msg)
    db.commit()
    db.refresh(conv)
    db.refresh(user_msg)
    db.refresh(assistant_msg)

    msg_count = db.scalar(
        select(func.count(Message.id)).where(Message.conversation_id == conv.id)
    ) or 0

    summary = ConversationSummaryOut(
        id=conv.id,
        title=conv.title,
        message_count=int(msg_count),
        created_at=conv.created_at,
        updated_at=conv.updated_at,
    )
    return summary, _serialize_message(user_msg), _serialize_message(assistant_msg)


def upsert_message_feedback(
    db: Session,
    message_id: str,
    session_id: str,
    rating: str,
    comment: Optional[str] = None,
) -> Optional[FeedbackOut]:
    msg = db.execute(
        select(Message)
        .join(Conversation, Conversation.id == Message.conversation_id)
        .where(Message.id == message_id, Conversation.session_id == session_id)
    ).scalar_one_or_none()
    if not msg:
        return None

    existing = db.execute(
        select(Feedback).where(
            Feedback.message_id == message_id,
            Feedback.session_id == session_id,
        )
    ).scalar_one_or_none()

    if existing:
        existing.rating = rating
        existing.comment = comment
        db.commit()
        db.refresh(existing)
        return FeedbackOut.model_validate(existing)

    fb = Feedback(
        message_id=message_id,
        session_id=session_id,
        rating=rating,
        comment=comment,
    )
    db.add(fb)
    db.commit()
    db.refresh(fb)
    return FeedbackOut.model_validate(fb)


def list_message_feedback(db: Session, message_id: str, session_id: str) -> Optional[List[FeedbackOut]]:
    msg = db.execute(
        select(Message)
        .join(Conversation, Conversation.id == Message.conversation_id)
        .where(Message.id == message_id, Conversation.session_id == session_id)
    ).scalar_one_or_none()
    if not msg:
        return None

    rows = db.execute(
        select(Feedback)
        .where(Feedback.message_id == message_id, Feedback.session_id == session_id)
        .order_by(Feedback.created_at.desc())
    ).scalars().all()
    return [FeedbackOut.model_validate(r) for r in rows]
