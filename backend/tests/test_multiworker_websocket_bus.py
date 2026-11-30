"""Cross-worker WebSocket event bus, restart recovery, and branch isolation tests."""

from typing import Any, cast
import uuid

import pytest
from fastapi import WebSocket
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.websocket_manager import ConnectionManager
from app.database.base import Base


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
