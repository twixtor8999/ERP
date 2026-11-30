"""Persistent cross-worker real-time event store backed by PostgreSQL."""

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import BigInteger, DateTime, Index, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class RealtimeEventRecord(Base):
    """Durable real-time event row enabling cross-worker WebSocket delivery and catch-up."""

    __tablename__ = "realtime_events"
    __table_args__ = (
        Index("ix_realtime_events_org_seq", "organization_id", "seq"),
        Index("ix_realtime_events_org_ts", "organization_id", "timestamp"),
    )

    seq: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"),
        primary_key=True,
        autoincrement=True,
    )
    event_id: Mapped[str] = mapped_column(String(36), unique=True, nullable=False, index=True)
    event_type: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    organization_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    branch_id: Mapped[str] = mapped_column(String(36), nullable=False, default="", index=True)
    branch_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    source_user_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    source_user_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    event_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    timestamp: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        index=True,
    )
