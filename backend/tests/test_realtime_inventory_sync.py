"""End-to-end verification tests for Real-Time Admin <-> CRM Inventory Synchronization."""

from decimal import Decimal
from typing import Any, cast
import uuid

import pytest
from fastapi import HTTPException, WebSocket
from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import (
    QuickOrderItemPayload,
    QuickOrderPayload,
    UpdateCrmOrderStagePayload,
    list_admin_products,
    place_crm_quick_order,
    update_crm_order_stage,
)
from app.core.websocket_manager import ConnectionManager
from app.database.dependencies import AuthContext
from app.models import (
    Branch,
    Customer,
    Organization,
    Product,
    ProductVariant,
    StockBalance,
    UnitOfMeasure,
    Warehouse,
)


def _seed_org_two_branches(db: Session) -> dict[str, str]:
    org_id = str(uuid.uuid4())
    b1_id = str(uuid.uuid4())
    b2_id = str(uuid.uuid4())
    w1_id = str(uuid.uuid4())
    w2_id = str(uuid.uuid4())
    uom_id = str(uuid.uuid4())
    prod_id = str(uuid.uuid4())
    var_id = str(uuid.uuid4())
    cust_id = str(uuid.uuid4())

    db.add(
        Organization(
            id=org_id,
            name="Test Org",
            legal_name="Test Org Pvt Ltd",
            organization_code=f"ORG-{org_id[:6]}",
            email=f"org_{org_id[:6]}@test.in",
            phone="9999990000",
            is_active=True,
        )
    )
    db.flush()
    db.add(Branch(id=b1_id, organization_id=org_id, branch_name="Main Branch", branch_code="B1", phone="9999990010", email="b1@test.in", is_active=True))
    db.add(Branch(id=b2_id, organization_id=org_id, branch_name="North Branch", branch_code="B2", phone="9999990011", email="b2@test.in", is_active=True))
    db.flush()
    db.add(Warehouse(id=w1_id, organization_id=org_id, branch_id=b1_id, name="Main WH", code="W1", is_active=True))
    db.add(Warehouse(id=w2_id, organization_id=org_id, branch_id=b2_id, name="North WH", code="W2", is_active=True))
    db.add(UnitOfMeasure(id=uom_id, organization_id=org_id, name="Piece", code="PCS", symbol="pcs"))
    db.flush()
    db.add(
        Product(
            id=prod_id,
            organization_id=org_id,
            name="Aramane Detergent Powder 10Rs 120Pcs Bag",
            code="SKU-14862293",
            display_name="Aramane Detergent Powder 10Rs 120Pcs Bag",
            uom_id=uom_id,
            is_active=True,
        )
    )
    db.flush()
    db.add(
        ProductVariant(
            id=var_id,
            product_id=prod_id,
            variant_name="Default",
            sku="SKU-14862293",
            cost_price=Decimal("80.00"),
            selling_price=Decimal("100.00"),
            mrp=Decimal("120.00"),
        )
    )
    db.add(
        StockBalance(
            id=str(uuid.uuid4()),
            organization_id=org_id,
            branch_id=b1_id,
            warehouse_id=w1_id,
            product_variant_id=var_id,
            quantity_on_hand=Decimal("29.0000"),
            quantity_reserved=Decimal("0.0000"),
            quantity_available=Decimal("29.0000"),
            average_unit_cost=Decimal("80.00"),
            total_value=Decimal("2320.00"),
        )
    )
    db.add(
        StockBalance(
            id=str(uuid.uuid4()),
            organization_id=org_id,
            branch_id=b2_id,
            warehouse_id=w2_id,
            product_variant_id=var_id,
            quantity_on_hand=Decimal("12.0000"),
            quantity_reserved=Decimal("0.0000"),
            quantity_available=Decimal("12.0000"),
            average_unit_cost=Decimal("80.00"),
            total_value=Decimal("960.00"),
        )
    )
    db.add(
        Customer(
            id=cust_id,
            organization_id=org_id,
            customer_code="CUST-001",
            customer_type="RETAIL",
            company_name="Test Kirana",
            first_name="Test",
            display_name="Test Kirana",
            phone="9876543210",
            is_active=True,
        )
    )
    db.commit()
    return {
        "org_id": org_id,
        "b1_id": b1_id,
        "b2_id": b2_id,
        "prod_id": prod_id,
        "var_id": var_id,
        "cust_id": cust_id,
    }


def _make_user(org_id: str, branch_id: str, is_org_admin: bool = True) -> AuthContext:
    return AuthContext(
        user_id=str(uuid.uuid4()),
        email="tester@example.com",
        role="super_admin" if is_org_admin else "telecaller",
        organization_id=org_id,
        allowed_branch_ids=[branch_id],
        permissions=["*"] if is_org_admin else ["orders.create"],
        active_branch_id=branch_id,
    )


def test_list_admin_products_branch_isolation(db_session: Session) -> None:
    ids = _seed_org_two_branches(db_session)
    admin = _make_user(ids["org_id"], ids["b1_id"], is_org_admin=True)

    b1_prods = list_admin_products(branch_id=ids["b1_id"], x_branch_id=None, current_user=admin, db=db_session)
    assert len(b1_prods) == 1
    assert b1_prods[0]["closing_stock"] == 29.0
    assert b1_prods[0]["available_stock"] == 29.0

    b2_prods = list_admin_products(branch_id=ids["b2_id"], x_branch_id=None, current_user=admin, db=db_session)
    assert b2_prods[0]["closing_stock"] == 12.0
    assert b2_prods[0]["available_stock"] == 12.0

    staff = _make_user(ids["org_id"], ids["b1_id"], is_org_admin=False)
    with pytest.raises(HTTPException) as exc:
        list_admin_products(branch_id=ids["b2_id"], x_branch_id=None, current_user=staff, db=db_session)
    assert exc.value.status_code == 403


def test_crm_order_reserve_cancel_and_oversell_guard(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ids = _seed_org_two_branches(db_session)
    admin = _make_user(ids["org_id"], ids["b1_id"], is_org_admin=True)

    published: list[dict[str, Any]] = []

    def fake_broadcast(**kwargs: Any) -> None:
        published.append(kwargs)
        return None

    from app.core.websocket_manager import ws_manager

    monkeypatch.setattr(ws_manager, "broadcast_event_sync", fake_broadcast)

    # 1. Place order for 1 unit -> closing stays 29, reserved becomes 1, available becomes 28
    res = place_crm_quick_order(
        payload=QuickOrderPayload(
            customer_id=ids["cust_id"],
            items=[
                QuickOrderItemPayload(
                    variant_id=ids["var_id"],
                    product_name="Aramane Detergent Powder 10Rs 120Pcs Bag",
                    quantity=Decimal("1"),
                    unit_price=Decimal("100.00"),
                )
            ],
        ),
        idempotency_key_header=None,
        current_user=admin,
        db=db_session,
    )
    assert res["success"] is True
    inv_events = [e for e in published if e["event_type"] == "INVENTORY_RESERVED"]
    assert len(inv_events) == 1
    assert any(e["event_type"] == "ORDER_CREATED" for e in published)
    assert inv_events[0]["branch_id"] == ids["b1_id"]
    item_snap = inv_events[0]["data"]["items"][0]
    assert item_snap["closing_stock"] == 29.0
    assert item_snap["reserved_stock"] == 1.0
    assert item_snap["available_stock"] == 28.0

    # 2. Attempt oversell (29 > 28 available) -> HTTP 400 and NO event emitted
    published.clear()
    with pytest.raises(HTTPException) as exc:
        place_crm_quick_order(
            payload=QuickOrderPayload(
                customer_id=ids["cust_id"],
                items=[
                    QuickOrderItemPayload(
                        variant_id=ids["var_id"],
                        product_name="Aramane Detergent Powder 10Rs 120Pcs Bag",
                        quantity=Decimal("29"),
                        unit_price=Decimal("100.00"),
                    )
                ],
            ),
            idempotency_key_header=None,
            current_user=admin,
            db=db_session,
        )
    assert exc.value.status_code == 400
    assert "Insufficient Stock" in exc.value.detail
    assert len(published) == 0

    # 3. Cancel order -> reserved returns to 0, available returns to 29, INVENTORY_UPDATED emitted
    update_crm_order_stage(
        order_id=res["id"],
        payload=UpdateCrmOrderStagePayload(stage="cancelled", cancel_reason="Test cancel"),
        idempotency_key_header=None,
        current_user=admin,
        db=db_session,
    )
    inv_updates = [e for e in published if e["event_type"] == "INVENTORY_UPDATED"]
    assert len(inv_updates) == 1
    assert any(e["event_type"] == "ORDER_CANCELLED" for e in published)
    item_snap = inv_updates[0]["data"]["items"][0]
    assert item_snap["closing_stock"] == 29.0
    assert item_snap["reserved_stock"] == 0.0
    assert item_snap["available_stock"] == 29.0


@pytest.mark.asyncio
async def test_websocket_manager_branch_isolation() -> None:
    mgr = ConnectionManager()
    sent_b1: list[dict[str, Any]] = []
    sent_b2: list[dict[str, Any]] = []

    class DummyWS:
        def __init__(self, sink: list[dict[str, Any]]) -> None:
            self.sink = sink

        async def accept(self) -> None:
            return None

        async def send_json(self, payload: dict[str, Any]) -> None:
            self.sink.append(payload)

    ws1 = cast(WebSocket, DummyWS(sent_b1))
    ws2 = cast(WebSocket, DummyWS(sent_b2))
    await mgr.connect(ws1, {"user_id": "u1", "organization_id": "org-1", "role": "Telecaller"}, "branch-1")
    await mgr.connect(ws2, {"user_id": "u2", "organization_id": "org-1", "role": "Telecaller"}, "branch-2")

    await mgr.broadcast_event(
        event_type="INVENTORY_UPDATED",
        organization_id="org-1",
        branch_id="branch-1",
        summary="Branch 1 update",
        data={"items": [{"product_variant_id": "v1", "available_stock": 28.0}]},
    )

    assert len(sent_b1) == 1
    assert sent_b1[0]["event_type"] == "INVENTORY_UPDATED"
    assert len(sent_b2) == 0
