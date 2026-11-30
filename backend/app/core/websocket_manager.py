"""Real-Time WebSocket Connection Manager and Event Bus for Multi-Branch Command Center."""

import asyncio
from collections.abc import Callable
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import WebSocket
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.realtime_models import RealtimeEventRecord
from app.core.security import decode_token


class RealtimeEvent(BaseModel):
    """Structured real-time business activity event."""

    event_id: str
    event_type: str
    organization_id: str
    branch_id: str
    branch_name: str | None = None
    timestamp: str
    source_user_id: str | None = None
    source_user_name: str | None = None
    summary: str
    event_version: int = 1
    data: dict[str, Any] = {}


class ConnectionManager:
    """Centralized WebSocket manager with PostgreSQL-backed cross-worker event bus."""

    def __init__(self, session_factory: Callable[[], Session] | None = None) -> None:
        # Map of connection -> metadata dict (user_id, organization_id, subscribed_branch_id, role)
        self.active_connections: dict[WebSocket, dict[str, Any]] = {}
        # Ring buffer for in-process fallback
        self.event_history: list[RealtimeEvent] = []
        self._org_versions: dict[str, int] = {}
        self._delivered_event_ids: set[str] = set()
        self._last_relayed_seq: int | None = None
        self._last_prune_at: float = 0.0
        self._relay_task: asyncio.Task[None] | None = None
        self._session_factory = session_factory
        self._max_history = 300
        self._lock = asyncio.Lock()

    def _open_session(self) -> Session:
        if self._session_factory is not None:
            return self._session_factory()
        from app.database.session import SessionLocal

        return SessionLocal()

    def _mark_delivered(self, event_id: str) -> None:
        self._delivered_event_ids.add(event_id)
        if len(self._delivered_event_ids) > 1000:
            oldest = next(iter(self._delivered_event_ids))
            self._delivered_event_ids.discard(oldest)

    def _persist_event_sync(self, evt: RealtimeEvent) -> int | None:
        db: Session | None = None
        try:
            db = self._open_session()
            rec = RealtimeEventRecord(
                event_id=evt.event_id,
                event_type=evt.event_type,
                organization_id=evt.organization_id,
                branch_id=evt.branch_id,
                branch_name=evt.branch_name,
                source_user_id=evt.source_user_id,
                source_user_name=evt.source_user_name,
                summary=evt.summary,
                event_version=evt.event_version,
                data=evt.data,
                timestamp=evt.timestamp,
            )
            db.add(rec)
            db.commit()
            db.refresh(rec)
            return int(rec.seq)
        except Exception:
            if db is not None:
                db.rollback()
            return None
        finally:
            if db is not None:
                db.close()

    def _invalidate_worker_caches_for_event(self, evt: RealtimeEvent) -> None:
        """Invalidate worker-local TTL caches scoped to evt.organization_id when another worker mutates data."""
        t = (evt.event_type or "").upper()
        try:
            from app.modules.inventory.service import (
                invalidate_crm_orders_cache,
                invalidate_inventory_caches,
            )

            if "ORDER" in t:
                invalidate_crm_orders_cache(evt.organization_id)
                invalidate_inventory_caches(evt.organization_id)
            elif "INVENTORY" in t or "POS_SALE" in t or "STOCK_TRANSFER" in t:
                invalidate_inventory_caches(evt.organization_id)
        except Exception:
            pass

    def prune_old_events_sync(self, retention_hours: int = 48, batch_size: int = 500) -> int:
        """Delete bounded batch of realtime_events older than retention_hours using indexed created_at."""
        cutoff = datetime.now(UTC) - timedelta(hours=retention_hours)
        db: Session | None = None
        try:
            db = self._open_session()
            seqs = db.scalars(
                select(RealtimeEventRecord.seq)
                .where(RealtimeEventRecord.created_at < cutoff)
                .order_by(RealtimeEventRecord.seq.asc())
                .limit(batch_size)
            ).all()
            if not seqs:
                return 0
            db.execute(delete(RealtimeEventRecord).where(RealtimeEventRecord.seq.in_(list(seqs))))
            db.commit()
            return len(seqs)
        except Exception:
            if db is not None:
                db.rollback()
            return 0
        finally:
            if db is not None:
                db.close()

    async def _deliver_to_local_sockets(self, evt: RealtimeEvent) -> None:
        payload = evt.model_dump()
        dead_sockets: list[WebSocket] = []

        for ws, meta in list(self.active_connections.items()):
            if meta.get("organization_id") != evt.organization_id:
                continue
            sub_branch = meta.get("subscribed_branch_id", "all")
            if sub_branch != "all" and sub_branch != evt.branch_id:
                continue
            try:
                await ws.send_json(payload)
            except Exception:
                dead_sockets.append(ws)

        for dead in dead_sockets:
            self.disconnect(dead)

    async def relay_once(self) -> int:
        """Poll shared DB event log for events published by other workers and deliver locally."""
        def _fetch() -> list[tuple[int, RealtimeEvent]]:
            db: Session | None = None
            try:
                db = self._open_session()
                if self._last_relayed_seq is None:
                    max_seq = db.scalar(select(func.max(RealtimeEventRecord.seq)))
                    self._last_relayed_seq = int(max_seq or 0)
                    return []
                rows = db.scalars(
                    select(RealtimeEventRecord)
                    .where(RealtimeEventRecord.seq > self._last_relayed_seq)
                    .order_by(RealtimeEventRecord.seq.asc())
                    .limit(100)
                ).all()
                out: list[tuple[int, RealtimeEvent]] = []
                for r in rows:
                    self._last_relayed_seq = max(self._last_relayed_seq, int(r.seq))
                    out.append(
                        (
                            int(r.seq),
                            RealtimeEvent(
                                event_id=r.event_id,
                                event_type=r.event_type,
                                organization_id=r.organization_id,
                                branch_id=r.branch_id,
                                branch_name=r.branch_name,
                                timestamp=r.timestamp,
                                source_user_id=r.source_user_id,
                                source_user_name=r.source_user_name,
                                summary=r.summary,
                                event_version=r.event_version,
                                data=r.data or {},
                            ),
                        )
                    )
                return out
            except Exception:
                return []
            finally:
                if db is not None:
                    db.close()

        new_items = await asyncio.to_thread(_fetch)
        relayed = 0
        for _seq, evt in new_items:
            if evt.event_id in self._delivered_event_ids:
                continue
            self._mark_delivered(evt.event_id)
            self._invalidate_worker_caches_for_event(evt)
            await self._deliver_to_local_sockets(evt)
            relayed += 1
        return relayed

    def start_relay_loop(self) -> None:
        """Start background cross-worker relay loop on the active Uvicorn event loop."""
        if self._relay_task is not None and not self._relay_task.done():
            return

        async def _runner() -> None:
            while True:
                try:
                    await self.relay_once()
                    now_m = time.monotonic()
                    if now_m - self._last_prune_at >= 3600.0:
                        self._last_prune_at = now_m
                        await asyncio.to_thread(self.prune_old_events_sync, 48, 500)
                except asyncio.CancelledError:
                    break
                except Exception:
                    pass
                await asyncio.sleep(0.5)

        self._relay_task = asyncio.create_task(_runner())

    async def stop_relay_loop(self) -> None:
        if self._relay_task is not None:
            self._relay_task.cancel()
            try:
                await self._relay_task
            except asyncio.CancelledError:
                pass
            self._relay_task = None

    async def connect(
        self,
        websocket: WebSocket,
        user_info: dict[str, Any],
        branch_subscription: str,
    ) -> None:
        """Accept connection and record metadata."""
        await websocket.accept()
        self.active_connections[websocket] = {
            "user_id": user_info.get("user_id"),
            "organization_id": user_info.get("organization_id"),
            "role": user_info.get("role"),
            "allowed_branches": user_info.get("allowed_branches", []),
            "subscribed_branch_id": branch_subscription,
            "connected_at": datetime.now(UTC).isoformat(),
        }

    def disconnect(self, websocket: WebSocket) -> None:
        """Remove connection upon disconnect."""
        self.active_connections.pop(websocket, None)

    async def broadcast_event(
        self,
        event_type: str,
        organization_id: str,
        branch_id: str,
        summary: str,
        data: dict[str, Any] | None = None,
        source_user_id: str | None = None,
        source_user_name: str | None = None,
        branch_name: str | None = None,
    ) -> RealtimeEvent:
        """
        Record event in ring buffer and broadcast to authorized subscribers.

        CRITICAL: All broadcast events originate from committed database operations.
        """
        now_iso = datetime.now(UTC).isoformat()
        next_ver = self._org_versions.get(organization_id, 0) + 1
        self._org_versions[organization_id] = next_ver
        evt = RealtimeEvent(
            event_id=str(uuid.uuid4()),
            event_type=event_type,
            organization_id=organization_id,
            branch_id=branch_id,
            branch_name=branch_name,
            timestamp=now_iso,
            source_user_id=source_user_id,
            source_user_name=source_user_name,
            summary=summary,
            event_version=next_ver,
            data=data or {},
        )

        # Append to bounded history
        async with self._lock:
            self.event_history.append(evt)
            if len(self.event_history) > self._max_history:
                self.event_history = self.event_history[-self._max_history:]

        self._mark_delivered(evt.event_id)
        await asyncio.to_thread(self._persist_event_sync, evt)
        await self._deliver_to_local_sockets(evt)

        return evt

    def broadcast_event_sync(self, **kwargs: Any) -> RealtimeEvent | None:
        """Thread-safe sync wrapper to broadcast an event from a sync FastAPI threadpool route."""
        import anyio

        try:
            return anyio.from_thread.run(lambda: self.broadcast_event(**kwargs))
        except RuntimeError:
            import asyncio

            try:
                loop = asyncio.get_running_loop()
                loop.create_task(self.broadcast_event(**kwargs))
                return None
            except RuntimeError:
                return asyncio.run(self.broadcast_event(**kwargs))

    def get_events(
        self,
        organization_id: str,
        branch_id: str | None = None,
        limit: int = 50,
        since_iso: str | None = None,
    ) -> list[RealtimeEvent]:
        """Query recent events from shared PostgreSQL event store (cross-worker catch-up) with in-memory fallback."""
        db: Session | None = None
        try:
            db = self._open_session()
            stmt = select(RealtimeEventRecord).where(
                RealtimeEventRecord.organization_id == organization_id
            )
            if branch_id and branch_id != "all":
                stmt = stmt.where(RealtimeEventRecord.branch_id == branch_id)
            if since_iso:
                stmt = stmt.where(RealtimeEventRecord.timestamp > since_iso)
            rows = db.scalars(stmt.order_by(RealtimeEventRecord.seq.desc()).limit(limit)).all()
            if rows:
                return [
                    RealtimeEvent(
                        event_id=r.event_id,
                        event_type=r.event_type,
                        organization_id=r.organization_id,
                        branch_id=r.branch_id,
                        branch_name=r.branch_name,
                        timestamp=r.timestamp,
                        source_user_id=r.source_user_id,
                        source_user_name=r.source_user_name,
                        summary=r.summary,
                        event_version=r.event_version,
                        data=r.data or {},
                    )
                    for r in reversed(rows)
                ]
        except Exception:
            pass
        finally:
            if db is not None:
                db.close()

        matched: list[RealtimeEvent] = []
        for evt in reversed(self.event_history):
            if evt.organization_id != organization_id:
                continue
            if branch_id and branch_id != "all" and evt.branch_id != branch_id:
                continue
            if since_iso and evt.timestamp <= since_iso:
                continue
            matched.append(evt)
            if len(matched) >= limit:
                break
        return list(reversed(matched))


# Global singleton manager
ws_manager = ConnectionManager()


async def authenticate_ws_token(token: str | None) -> dict[str, Any] | None:
    """Validate bearer token from WebSocket query or headers."""
    if not token:
        return None
    try:
        payload = decode_token(token)
        if payload.get("type") != "access":
            return None
        if payload.get("role") == "customer" or payload.get("token_scope") == "customer":
            return None
        return {
            "user_id": payload.get("sub"),
            "role": payload.get("role", "staff"),
            "organization_id": payload.get("organization_id"),
            "branch_id": payload.get("active_branch_id") or payload.get("branch_id"),
            "allowed_branches": payload.get("allowed_branches", []),
            "permissions": payload.get("permissions", []),
        }
    except Exception:
        return None
