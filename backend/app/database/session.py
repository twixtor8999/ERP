"""Database engine and session factory configuration using SQLAlchemy 2.x."""

from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.core.logging import logger

# Initialize SQLAlchemy 2.x engine with pooling
_connect_args = {"connect_timeout": 5} if settings.DATABASE_URL.startswith("postgresql") else {}
engine = create_engine(
    settings.DATABASE_URL,
    pool_size=10,
    max_overflow=15,
    pool_timeout=10,
    pool_recycle=180,
    echo=settings.DB_ECHO,
    pool_pre_ping=True,  # Proactively test connection liveliness
    connect_args=_connect_args,
)

# Thread-safe session factory
SessionLocal = sessionmaker(
    bind=engine,
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding an isolated database session."""
    session: Session = SessionLocal()
    try:
        yield session
    except Exception as exc:
        logger.error(f"Database session rolled back due to error: {exc}", exc_info=True)
        session.rollback()
        raise
    finally:
        session.close()
