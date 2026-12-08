"""Message feedback REST endpoints."""

from __future__ import annotations

from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.routers.conversations import resolve_session_id
from backend.schemas import FeedbackCreate, FeedbackOut
from backend.services import conversation_service

router = APIRouter(prefix="/messages", tags=["feedback"])


@router.post("/{message_id}/feedback", response_model=FeedbackOut, status_code=status.HTTP_201_CREATED)
def post_message_feedback(
    message_id: str,
    payload: FeedbackCreate,
    db: Session = Depends(get_db),
    session_id: str = Depends(resolve_session_id),
):
    feedback = conversation_service.upsert_message_feedback(
        db=db,
        message_id=message_id,
        session_id=session_id,
        rating=payload.rating,
        comment=payload.comment,
    )
    if not feedback:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")
    return feedback


@router.get("/{message_id}/feedback", response_model=List[FeedbackOut])
def get_message_feedback(
    message_id: str,
    db: Session = Depends(get_db),
    session_id: str = Depends(resolve_session_id),
):
    items = conversation_service.list_message_feedback(db, message_id, session_id)
    if items is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")
    return items
