"""Email + password registration, login, and current-user JWT endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from backend.config import settings
from backend.database import get_db
from backend.models import User
from backend.schemas import (
    AuthConfigOut,
    AuthResponse,
    GoogleAuthRequest,
    UserLogin,
    UserOut,
    UserRegister,
)
from backend.services import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


def get_optional_current_user(
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """Return authenticated User if Bearer JWT is sent; raise 401 if token is invalid."""
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Authorization header format. Expected Bearer token.",
        )
    payload = auth_service.decode_access_token(parts[1].strip())
    if not payload or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
        )
    user = auth_service.get_user_by_id(db, payload["sub"])
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account no longer exists.",
        )
    return user


def require_current_user(user: Optional[User] = Depends(get_optional_current_user)) -> User:
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    return user


def _enforce_auth_rate_limit(request: Request) -> None:
    client_ip = request.client.host if request.client else "127.0.0.1"
    if not auth_service.check_auth_rate_limit(client_ip):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many authentication attempts. Please wait a few minutes and try again.",
        )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def post_register(payload: UserRegister, request: Request, db: Session = Depends(get_db)):
    _enforce_auth_rate_limit(request)
    existing = auth_service.get_user_by_email(db, payload.email)
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = auth_service.register_user(
        db=db,
        name=payload.name,
        email=payload.email,
        password=payload.password,
    )
    token = auth_service.create_access_token(user)
    return AuthResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/login", response_model=AuthResponse)
def post_login(payload: UserLogin, request: Request, db: Session = Depends(get_db)):
    _enforce_auth_rate_limit(request)
    user = auth_service.authenticate_user(db, payload.email, payload.password)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
        )
    token = auth_service.create_access_token(user)
    return AuthResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/config", response_model=AuthConfigOut)
def get_auth_config():
    return AuthConfigOut(
        google_enabled=bool(settings.google_client_id),
        google_client_id=settings.google_client_id,
    )


@router.post("/google", response_model=AuthResponse)
def post_google_login(payload: GoogleAuthRequest, request: Request, db: Session = Depends(get_db)):
    _enforce_auth_rate_limit(request)
    if not settings.google_client_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google Sign-In is not configured on this server (missing GOOGLE_CLIENT_ID).",
        )
    token_info = auth_service.verify_google_id_token(
        payload.credential,
        expected_client_id=settings.google_client_id,
    )
    if not token_info:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or unverified Google ID token.",
        )
    user = auth_service.upsert_google_user(
        db=db,
        email=token_info["email"],
        name=token_info.get("name") or token_info["email"].split("@")[0],
    )
    token = auth_service.create_access_token(user)
    return AuthResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(require_current_user)):
    return UserOut.model_validate(current_user)
