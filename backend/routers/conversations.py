"""Conversation and message CRUD REST endpoints with session isolation."""

from __future__ import annotations

import json
import re
from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from backend.config import settings
from backend.database import get_db
from backend.models import User
from backend.routers.auth import get_optional_current_user
from backend.schemas import (
    ConversationCreate,
    ConversationDetailOut,
    ConversationSummaryOut,
    ConversationUpdate,
    MessageCreate,
    MessageOut,
    SendMessageResponse,
)
from backend.services import conversation_service
from backend.services.rag_service import check_rate_limit, execute_rag_pipeline, stream_rag_pipeline

router = APIRouter(prefix="/conversations", tags=["conversations"])

_SESSION_RE = re.compile(r"^[a-zA-Z0-9_-]{4,128}$")


def resolve_session_id(
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-Id"),
    current_user: Optional[User] = Depends(get_optional_current_user),
) -> str:
    """Scope ownership to authenticated user (`user:<id>`) or fallback to validated X-Session-Id."""
    if current_user is not None:
        return f"user:{current_user.id}"
    if not x_session_id:
        return settings.default_session_id
    cleaned = x_session_id.strip()
    if not _SESSION_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid X-Session-Id header format.",
        )
    return cleaned


@router.get("", response_model=List[ConversationSummaryOut])
def get_conversations(
    db: Session = Depends(get_db),
    session_id: str = Depends(resolve_session_id),
):
    return conversation_service.list_conversations(db, session_id)


@router.post("", response_model=ConversationSummaryOut, status_code=status.HTTP_201_CREATED)
def post_conversation(
    payload: ConversationCreate,
    db: Session = Depends(get_db),
    session_id: str = Depends(resolve_session_id),
    current_user: Optional[User] = Depends(get_optional_current_user),
):
    return conversation_service.create_conversation(
        db,
        session_id,
        title=payload.title or "New conversation",
        user_id=current_user.id if current_user else None,
    )


@router.get("/{conversation_id}", response_model=ConversationDetailOut)
def get_conversation(
    conversation_id: str,
    db: Session = Depends(get_db),
    session_id: str = Depends(resolve_session_id),
):
    detail = conversation_service.get_conversation_detail(db, conversation_id, session_id)
    if not detail:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return detail


@router.patch("/{conversation_id}", response_model=ConversationSummaryOut)
def patch_conversation(
    conversation_id: str,
    payload: ConversationUpdate,
    db: Session = Depends(get_db),
    session_id: str = Depends(resolve_session_id),
):
    updated = conversation_service.rename_conversation(db, conversation_id, session_id, payload.title)
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return updated


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(
    conversation_id: str,
    db: Session = Depends(get_db),
    session_id: str = Depends(resolve_session_id),
):
    deleted = conversation_service.delete_conversation(db, conversation_id, session_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{conversation_id}/messages", response_model=List[MessageOut])
def get_conversation_messages(
    conversation_id: str,
    db: Session = Depends(get_db),
    session_id: str = Depends(resolve_session_id),
):
    messages = conversation_service.list_messages(db, conversation_id, session_id)
    if messages is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return messages


@router.post("/{conversation_id}/messages", response_model=SendMessageResponse, status_code=status.HTTP_201_CREATED)
async def post_conversation_message(
    conversation_id: str,
    payload: MessageCreate,
    request: Request,
    db: Session = Depends(get_db),
    session_id: str = Depends(resolve_session_id),
):
    client_ip = request.client.host if request.client else "127.0.0.1"
    if not check_rate_limit(client_ip):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit reached for this session. Please wait before sending more queries.",
        )

    conv = conversation_service.get_conversation_orm(db, conversation_id, session_id)
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    history = [{"role": m.role, "content": m.content} for m in conv.messages]

    rag_result = await execute_rag_pipeline(
        query_text=payload.content,
        history=history,
        top_k=payload.top_k,
        top_n=payload.top_n,
    )

    summary, user_msg, assistant_msg = conversation_service.append_exchange(
        db=db,
        conv=conv,
        user_content=payload.content,
        rag_result=rag_result,
    )
    return SendMessageResponse(
        conversation=summary,
        user_message=user_msg,
        assistant_message=assistant_msg,
    )


@router.post("/{conversation_id}/messages/stream")
async def post_conversation_message_stream(
    conversation_id: str,
    payload: MessageCreate,
    request: Request,
    db: Session = Depends(get_db),
    session_id: str = Depends(resolve_session_id),
):
    """Stream assistant tokens over Server-Sent Events (SSE) and persist the final exchange to SQLite."""
    client_ip = request.client.host if request.client else "127.0.0.1"
    if not check_rate_limit(client_ip):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit reached for this session. Please wait before sending more queries.",
        )

    conv = conversation_service.get_conversation_orm(db, conversation_id, session_id)
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    history = [{"role": m.role, "content": m.content} for m in conv.messages]

    async def event_generator():
        async for event in stream_rag_pipeline(
            query_text=payload.content,
            history=history,
            top_k=payload.top_k,
            top_n=payload.top_n,
        ):
            if event["type"] in ("meta", "token"):
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
            elif event["type"] == "complete":
                summary, user_msg, assistant_msg = conversation_service.append_exchange(
                    db=db,
                    conv=conv,
                    user_content=payload.content,
                    rag_result=event["result"],
                )
                done_payload = {
                    "type": "done",
                    "conversation": summary.model_dump(mode="json"),
                    "user_message": user_msg.model_dump(mode="json"),
                    "assistant_message": assistant_msg.model_dump(mode="json"),
                }
                yield f"data: {json.dumps(done_payload, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
