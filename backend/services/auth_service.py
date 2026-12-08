"""Password hashing (PBKDF2-HMAC-SHA256) and HS256 JWT token utilities."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
import urllib.parse
import urllib.request
from typing import Any, Dict, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import settings
from backend.models import User

_PBKDF2_ITERATIONS = 200_000
_AUTH_RATE_LIMIT_HITS: Dict[str, list] = {}
_AUTH_RATE_LIMIT_MAX = 25
_AUTH_RATE_LIMIT_WINDOW_SEC = 300


def reset_auth_rate_limits() -> None:
    """Clear auth rate-limit windows (used in automated tests)."""
    _AUTH_RATE_LIMIT_HITS.clear()


def check_auth_rate_limit(client_ip: str) -> bool:
    """Sliding-window brute-force guard for auth endpoints."""
    now = time.time()
    window_start = now - _AUTH_RATE_LIMIT_WINDOW_SEC
    hits = [ts for ts in _AUTH_RATE_LIMIT_HITS.get(client_ip, []) if ts >= window_start]
    if len(hits) >= _AUTH_RATE_LIMIT_MAX:
        _AUTH_RATE_LIMIT_HITS[client_ip] = hits
        return False
    hits.append(now)
    _AUTH_RATE_LIMIT_HITS[client_ip] = hits
    return True


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        _PBKDF2_ITERATIONS,
    ).hex()
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, iter_str, salt, expected_hex = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        actual_hex = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt.encode("utf-8"),
            iterations,
        ).hex()
        return hmac.compare_digest(actual_hex, expected_hex)
    except Exception:
        return False


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def create_access_token(user: User) -> str:
    now = int(time.time())
    exp = now + settings.jwt_expire_hours * 3600
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user.id,
        "email": user.email,
        "name": user.name,
        "iat": now,
        "exp": exp,
    }
    header_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    signature = hmac.new(
        settings.jwt_secret.encode("utf-8"),
        signing_input,
        hashlib.sha256,
    ).digest()
    return f"{header_b64}.{payload_b64}.{_b64url_encode(signature)}"


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        header_b64, payload_b64, sig_b64 = parts
        header = json.loads(_b64url_decode(header_b64).decode("utf-8"))
        if header.get("alg") != "HS256" or header.get("typ") != "JWT":
            return None

        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = hmac.new(
            settings.jwt_secret.encode("utf-8"),
            signing_input,
            hashlib.sha256,
        ).digest()
        actual_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(actual_sig, expected_sig):
            return None

        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def get_user_by_email(db: Session, email: str) -> Optional[User]:
    return db.execute(select(User).where(User.email == email.lower())).scalar_one_or_none()


def get_user_by_id(db: Session, user_id: str) -> Optional[User]:
    return db.execute(select(User).where(User.id == user_id)).scalar_one_or_none()


def register_user(db: Session, name: str, email: str, password: str) -> User:
    user = User(
        name=name,
        email=email.lower(),
        password_hash=hash_password(password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def authenticate_user(db: Session, email: str, password: str) -> Optional[User]:
    user = get_user_by_email(db, email)
    if not user:
        return None
    if not verify_password(password, user.password_hash):
        return None
    return user


def verify_google_id_token(credential: str, expected_client_id: str) -> Optional[Dict[str, Any]]:
    """Verify a Google Identity Services ID token against Google's tokeninfo endpoint."""
    if not expected_client_id or not credential:
        return None
    try:
        query = urllib.parse.urlencode({"id_token": credential})
        req = urllib.request.Request(
            f"https://oauth2.googleapis.com/tokeninfo?{query}",
            headers={"Accept": "application/json"},
            method="GET",
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            if resp.status != 200:
                return None
            info = json.loads(resp.read().decode("utf-8"))
        if info.get("aud") != expected_client_id:
            return None
        iss = info.get("iss")
        if iss and iss not in ("accounts.google.com", "https://accounts.google.com"):
            return None
        exp = info.get("exp")
        if exp is not None and int(exp) < int(time.time()):
            return None
        email_verified = info.get("email_verified")
        if email_verified not in (True, "true", "True"):
            return None
        if not info.get("email"):
            return None
        return info
    except Exception:
        return None


def upsert_google_user(db: Session, email: str, name: str) -> User:
    """Find an existing user by email or create one authenticated via Google OAuth."""
    existing = get_user_by_email(db, email)
    if existing:
        return existing
    user = User(
        name=(name or email.split("@")[0]).strip()[:120],
        email=email.lower(),
        password_hash=f"google_oauth${secrets.token_hex(24)}",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user
