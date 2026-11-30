"""Cross-worker WebSocket event bus, restart recovery, and branch isolation tests."""

from datetime import UTC, datetime, timedelta
from typing import Any, cast
import uuid

import pytest
from fastapi import WebSocket
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.realtime_models import RealtimeEventRecord
from app.core.websocket_manager import ConnectionManager
from app.database.base import Base
from app.modules.inventory.service import (
    get_cached_crm_orders,
    get_cached_stock_movements,
    invalidate_crm_orders_cache,
    invalidate_inventory_caches,
    set_cached_crm_orders,
    set_cached_stock_movements,
)


class DummyWS:
    """Typed in-memory WebSocket stub for multi-worker delivery tests."""

    def __init__(self, sink: list[dict[str, Any]]) -> None:
        self.sink = sink

    async def accept(self) -> None:
        return None

    async def send_json(self, payload: dict[str, Any]) -> None:
        self.sink.append(payload)


def _make_shared_session_factory() -> sessionmaker[Session]:
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    return sessionmaker(autocommit=False, autoflush=False, bind=engine)


@pytest.mark.asyncio
async def test_cross_worker_order_inventory_isolation_and_restart_recovery() -> None:
    session_factory = _make_shared_session_factory()
    worker1 = ConnectionManager(session_factory=session_factory)
    worker2 = ConnectionManager(session_factory=session_factory)

    # Initialize both relay cursors at seq=0 (as on startup)
    await worker1.relay_once()
    await worker2.relay_once()

    w1_b1_msgs: list[dict[str, Any]] = []
    w2_b1_msgs: list[dict[str, Any]] = []
    w2_b2_msgs: list[dict[str, Any]] = []
    w2_all_msgs: list[dict[str, Any]] = []

    await worker1.connect(cast(WebSocket, DummyWS(w1_b1_msgs)), {"user_id": "u1", "organization_id": "org-1", "role": "branch_manager"}, "branch-1")
    await worker2.connect(cast(WebSocket, DummyWS(w2_b1_msgs)), {"user_id": "u2", "organization_id": "org-1", "role": "branch_manager"}, "branch-1")
    await worker2.connect(cast(WebSocket, DummyWS(w2_b2_msgs)), {"user_id": "u3", "organization_id": "org-1", "role": "branch_manager"}, "branch-2")
    await worker2.connect(cast(WebSocket, DummyWS(w2_all_msgs)), {"user_id": "u4", "organization_id": "org-1", "role": "super_admin"}, "all")

    # 1. CRM order created on Worker 1 -> Admin on Worker 2 (branch-1 & all) receives it; branch-2 does NOT
    evt1 = await worker1.broadcast_event(
        event_type="ORDER_CREATED",
        organization_id="org-1",
        branch_id="branch-1",
        summary="New CRM order ORD-1001",
        data={"order_id": str(uuid.uuid4()), "order_number": "ORD-1001", "order_status": "CONFIRMED"},
    )
    assert len(w1_b1_msgs) == 1
    relayed_w2 = await worker2.relay_once()
    assert relayed_w2 == 1
    assert len(w2_b1_msgs) == 1
    assert w2_b1_msgs[0]["event_id"] == evt1.event_id
    assert len(w2_all_msgs) == 1
    assert len(w2_b2_msgs) == 0

    # 5. Duplicate prevention: running relay_once again on both workers must NOT re-deliver
    assert await worker1.relay_once() == 0
    assert await worker2.relay_once() == 0
    assert len(w1_b1_msgs) == 1
    assert len(w2_b1_msgs) == 1

    # 2. CRM order created on Worker 2 -> Admin on Worker 1 receives it
    evt2 = await worker2.broadcast_event(
        event_type="ORDER_STAGE_CHANGED",
        organization_id="org-1",
        branch_id="branch-1",
        summary="Order ORD-1001 moved to invoice",
        data={"order_id": evt1.data["order_id"], "order_number": "ORD-1001", "order_status": "PACKED"},
    )
    assert len(w2_b1_msgs) == 2
    relayed_w1 = await worker1.relay_once()
    assert relayed_w1 == 1
    assert len(w1_b1_msgs) == 2
    assert w1_b1_msgs[1]["event_id"] == evt2.event_id

    # 3. Inventory update across workers (branch-2 on Worker 1 -> Worker 2 branch-2 & all)
    await worker1.broadcast_event(
        event_type="INVENTORY_UPDATED",
        organization_id="org-1",
        branch_id="branch-2",
        summary="Stock updated on branch-2",
        data={"items": [{"product_variant_id": "v1", "available_stock": 28.0}]},
    )
    await worker2.relay_once()
    assert len(w2_b2_msgs) == 1
    assert len(w2_b1_msgs) == 2  # branch-1 unaffected
    assert len(w2_all_msgs) == 3  # super admin sees all

    # 4 & 7. Worker restart + missed-event recovery via shared DB
    restarted_worker1 = ConnectionManager(session_factory=session_factory)
    assert len(restarted_worker1.event_history) == 0  # fresh memory after restart
    recovered = restarted_worker1.get_events(
        organization_id="org-1",
        branch_id="branch-1",
        limit=50,
        since_iso=evt1.timestamp,
    )
    assert len(recovered) == 1
    assert recovered[0].event_id == evt2.event_id


@pytest.mark.asyncio
async def test_cross_worker_cache_invalidation_on_relay() -> None:
    invalidate_inventory_caches()
    invalidate_crm_orders_cache()
    session_factory = _make_shared_session_factory()
    worker1 = ConnectionManager(session_factory=session_factory)
    worker2 = ConnectionManager(session_factory=session_factory)

    await worker1.relay_once()
    await worker2.relay_once()

    k_org1_ord = ("org-1", "all", "", "", "", "", 250, 0)
    k_org2_ord = ("org-2", "all", "", "", "", "", 250, 0)
    k_org1_sm = ("org-1", "all", "2026-11-25", "2026-12-01", "all", "", 100, 0)
    k_org2_sm = ("org-2", "all", "2026-11-25", "2026-12-01", "all", "", 100, 0)

    set_cached_crm_orders(k_org1_ord, [{"id": "old"}])
    set_cached_crm_orders(k_org2_ord, [{"id": "org2"}])
    set_cached_stock_movements(k_org1_sm, [{"variantId": "v1"}])
    set_cached_stock_movements(k_org2_sm, [{"variantId": "v2"}])

    # Worker 1 commits an ORDER_CREATED event for org-1
    await worker1.broadcast_event(
        event_type="ORDER_CREATED",
        organization_id="org-1",
        branch_id="b1",
        summary="Order placed on Worker 1",
        data={"order_id": "o1"},
    )

    relayed = await worker2.relay_once()
    assert relayed == 1
    # org-1 caches invalidated; org-2 caches preserved
    assert get_cached_crm_orders(k_org1_ord) is None
    assert get_cached_stock_movements(k_org1_sm) is None
    assert get_cached_crm_orders(k_org2_ord) == [{"id": "org2"}]
    assert get_cached_stock_movements(k_org2_sm) == [{"variantId": "v2"}]


def test_realtime_event_retention_prune() -> None:
    session_factory = _make_shared_session_factory()
    mgr = ConnectionManager(session_factory=session_factory)
    db = session_factory()
    now = datetime.now(UTC)
    old_ts = now - timedelta(hours=72)
    fresh_ts = now - timedelta(hours=1)
    try:
        for idx, ts in enumerate([old_ts, old_ts, fresh_ts]):
            db.add(
                RealtimeEventRecord(
                    event_id=f"evt-ret-{idx}",
                    event_type="ORDER_CREATED",
                    organization_id="org-1",
                    branch_id="b1",
                    summary="Test retention",
                    event_version=idx + 1,
                    data={},
                    timestamp=ts.isoformat(),
                    created_at=ts,
                )
            )
        db.commit()

        deleted = mgr.prune_old_events_sync(retention_hours=48, batch_size=500)
        assert deleted == 2
        remaining = db.scalars(select(RealtimeEventRecord.event_id)).all()
        assert remaining == ["evt-ret-2"]
    finally:
        db.close()
