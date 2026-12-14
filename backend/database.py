"""SQLite + SQLAlchemy database engine, session factory, and initialization."""

from __future__ import annotations

from typing import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from backend.config import settings


class Base(DeclarativeBase):
    """Declarative base for all relational application models."""


def _build_engine(database_url: str):
    connect_args = {"check_same_thread": False} if database_url.startswith("sqlite") else {}
    eng = create_engine(database_url, connect_args=connect_args, future=True)

    if database_url.startswith("sqlite"):
        @event.listens_for(eng, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return eng


engine = _build_engine(settings.database_url)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


def init_db(target_engine=None) -> None:
    """Create all relational tables and apply lightweight additive SQLite migrations."""
    import backend.models  # noqa: F401 - register ORM models before create_all
    from sqlalchemy import inspect, text

    eng = target_engine or engine
    Base.metadata.create_all(bind=eng)

    # Add user_id column cleanly if an existing local SQLite DB was created before auth was added
    if str(eng.url).startswith("sqlite"):
        inspector = inspect(eng)
        if "conversations" in inspector.get_table_names():
            col_names = {c["name"] for c in inspector.get_columns("conversations")}
            if "user_id" not in col_names:
                with eng.begin() as conn:
                    conn.execute(text("ALTER TABLE conversations ADD COLUMN user_id VARCHAR(36)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_conversations_user_id ON conversations (user_id)"))


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a transactional SQLAlchemy session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
