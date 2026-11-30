"""End-to-end & regression tests for CRM -> Admin Orders real-time synchronization, branch isolation & performance."""

from datetime import UTC, date, datetime
from decimal import Decimal
import time
from typing import Any
import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import (
    AdjustOrderItemQtyPayload,
    QuickOrderItemPayload,
    QuickOrderPayload,
    UpdateCrmOrderStagePayload,
    get_crm_orders_status,
    place_crm_quick_order,
    update_crm_order_item_qty,
    update_crm_order_stage,
)
from app.api.v1.endpoints.analytics import get_activity_stream
from app.core.websocket_manager import ws_manager
from app.database.dependencies import AuthContext
from app.models import (
    Branch,
    Customer,
    Order,
    OrderItem,
    Organization,
    Product,
    ProductVariant,
    StockBalance,
    UnitOfMeasure,
    Warehouse,
)
from app.modules.inventory.service import invalidate_crm_orders_cache, invalidate_inventory_caches


def _make_user(org_id: str, branch_id: str, is_org_admin: bool = True) -> AuthContext:
    return AuthContext(
        user_id=str(uuid.uuid4()),
        email="tester@erp.in",
        role="super_admin" if is_org_admin else "branch_manager",
        organization_id=org_id,
        allowed_branch_ids=[branch_id],
        permissions=["*"],
        active_branch_id=branch_id,
    )


def _seed_crm_order_env(db: Session) -> dict[str, str]:
    org_id = str(uuid.uuid4())
    b1_id = str(uuid.uuid4())
    b2_id = str(uuid.uuid4())
    w1_id = str(uuid.uuid4())
    w2_id = str(uuid.uuid4())
    uom_id = str(uuid.uuid4())
    cust1_id = str(uuid.uuid4())
    cust2_id = str(uuid.uuid4())
    prod_id = str(uuid.uuid4())
    var_id = str(uuid.uuid4())

    db.add(
        Organization(
            id=org_id,
            name="Order Sync Org",
            legal_name="Order Sync Org Pvt Ltd",
            organization_code=f"OS-{org_id[:6]}",
            email=f"os_{org_id[:6]}@test.in",
            phone="9999990000",
            is_active=True,
        )
    )
    db.flush()
    db.add(Branch(id=b1_id, organization_id=org_id, branch_name="Branch 1", branch_code="B1", phone="9999990001", email="b1@test.in", is_active=True))
    db.add(Branch(id=b2_id, organization_id=org_id, branch_name="Branch 2", branch_code="B2", phone="9999990002", email="b2@test.in", is_active=True))
    db.flush()
    db.add(Warehouse(id=w1_id, organization_id=org_id, branch_id=b1_id, name="W1", code="W1", is_active=True))
    db.add(Warehouse(id=w2_id, organization_id=org_id, branch_id=b2_id, name="W2", code="W2", is_active=True))
    db.add(UnitOfMeasure(id=uom_id, organization_id=org_id, name="Piece", code="PCS", symbol="pcs"))
    db.flush()
    db.add(Customer(id=cust1_id, organization_id=org_id, customer_code="C1", customer_type="RETAIL", company_name="Shop One", first_name="Shop", display_name="Shop One", phone="9876500001", is_active=True))
    db.add(Customer(id=cust2_id, organization_id=org_id, customer_code="C2", customer_type="RETAIL", company_name="Shop Two", first_name="Shop", display_name="Shop Two", phone="9876500002", is_active=True))
    db.add(Product(id=prod_id, organization_id=org_id, name="Test Soap", code="SKU-SOAP", uom_id=uom_id, is_active=True))
    db.flush()
    db.add(ProductVariant(id=var_id, product_id=prod_id, variant_name="Default", sku="SKU-SOAP", cost_price=Decimal("20"), selling_price=Decimal("30")))
    db.flush()
    db.add(
        StockBalance(
            id=str(uuid.uuid4()),
            organization_id=org_id,
            branch_id=b1_id,
            warehouse_id=w1_id,
            product_variant_id=var_id,
            quantity_on_hand=Decimal("50"),
            quantity_reserved=Decimal("0"),
            quantity_available=Decimal("50"),
            average_unit_cost=Decimal("20"),
            total_value=Decimal("1000"),
        )
    )
    db.add(
        StockBalance(
            id=str(uuid.uuid4()),
            organization_id=org_id,
            branch_id=b2_id,
            warehouse_id=w2_id,
            product_variant_id=var_id,
            quantity_on_hand=Decimal("30"),
            quantity_reserved=Decimal("0"),
            quantity_available=Decimal("30"),
            average_unit_cost=Decimal("20"),
            total_value=Decimal("600"),
        )
    )
    db.commit()
    return {
        "org_id": org_id,
        "b1_id": b1_id,
        "b2_id": b2_id,
        "cust1_id": cust1_id,
        "cust2_id": cust2_id,
        "var_id": var_id,
    }


def test_crm_order_lifecycle_events_branch_isolation_and_recovery(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    invalidate_inventory_caches()
    invalidate_crm_orders_cache()
    ids = _seed_crm_order_env(db_session)
    b1_admin = _make_user(ids["org_id"], ids["b1_id"], is_org_admin=True)
    b1_mgr = _make_user(ids["org_id"], ids["b1_id"], is_org_admin=False)
    b2_mgr = _make_user(ids["org_id"], ids["b2_id"], is_org_admin=False)

    published: list[dict[str, Any]] = []
    orig_broadcast = ws_manager.broadcast_event_sync

    def spy_broadcast(**kwargs: Any) -> Any:
        published.append(kwargs)
        return orig_broadcast(**kwargs)

    monkeypatch.setattr(ws_manager, "broadcast_event_sync", spy_broadcast)

    # 1. Place CRM order on Branch 1 -> appears in Branch 1 Packing queue & emits ORDER_CREATED
    created = place_crm_quick_order(
        payload=QuickOrderPayload(
            customer_id=ids["cust1_id"],
            items=[QuickOrderItemPayload(variant_id=ids["var_id"], product_name="Test Soap", quantity=Decimal("4"), unit_price=Decimal("30"))],
        ),
        idempotency_key_header="idem-sync-1",
        current_user=b1_mgr,
        db=db_session,
    )
    assert created["success"] is True
    order_events = [e for e in published if e["event_type"] == "ORDER_CREATED"]
    assert len(order_events) == 1
    assert order_events[0]["branch_id"] == ids["b1_id"]
    assert order_events[0]["data"]["order_id"] == created["id"]
    assert order_events[0]["data"]["order_status"] == "CONFIRMED"

    # Branch 1 Packing queue sees the order; Branch 2 manager does NOT
    b1_packing = get_crm_orders_status(stage="packing", branch_id=ids["b1_id"], x_branch_id=None, current_user=b1_mgr, db=db_session)
    assert len(b1_packing) == 1
    assert b1_packing[0]["id"] == created["id"]
    assert b1_packing[0]["branch_id"] == ids["b1_id"]

    b2_packing = get_crm_orders_status(stage="packing", branch_id=None, x_branch_id=None, current_user=b2_mgr, db=db_session)
    assert len(b2_packing) == 0

    with pytest.raises(HTTPException) as exc:
        get_crm_orders_status(branch_id=ids["b1_id"], x_branch_id=None, current_user=b2_mgr, db=db_session)
    assert exc.value.status_code == 403

    # 2. Failed/rolled-back oversell order emits NO ORDER_CREATED event
    published.clear()
    with pytest.raises(HTTPException) as exc2:
        place_crm_quick_order(
            payload=QuickOrderPayload(
                customer_id=ids["cust1_id"],
                items=[QuickOrderItemPayload(variant_id=ids["var_id"], product_name="Test Soap", quantity=Decimal("999"), unit_price=Decimal("30"))],
            ),
            idempotency_key_header=None,
            current_user=b1_mgr,
            db=db_session,
        )
    assert exc2.value.status_code == 400
    assert len(published) == 0

    # 3. Adjust item qty -> emits ORDER_UPDATED
    update_crm_order_item_qty(
        order_id=created["id"],
        payload=AdjustOrderItemQtyPayload(product_name="Test Soap", new_qty=Decimal("6")),
        current_user=b1_admin,
        db=db_session,
    )
    assert any(e["event_type"] == "ORDER_UPDATED" for e in published)

    # 4. Stage progression: invoice (PACKED) -> dispatch -> delivery -> completed
    for stage, expected_status in [
        ("invoice", "PACKED"),
        ("dispatch", "DISPATCHED"),
        ("delivery", "OUT_FOR_DELIVERY"),
        ("completed", "DELIVERED"),
    ]:
        published.clear()
        res = update_crm_order_stage(
            order_id=created["id"],
            payload=UpdateCrmOrderStagePayload(stage=stage, vehicle_no="KA-28-A-1234" if stage == "dispatch" else None),
            idempotency_key_header=None,
            current_user=b1_admin,
            db=db_session,
        )
        assert res["db_status"] == expected_status
        stage_evts = [e for e in published if e["event_type"] == "ORDER_STAGE_CHANGED"]
        assert len(stage_evts) == 1
        assert stage_evts[0]["data"]["order_status"] == expected_status

    # 5. Place & cancel a second order -> disappears from active packing queue & emits ORDER_CANCELLED
    created2 = place_crm_quick_order(
        payload=QuickOrderPayload(
            customer_id=ids["cust1_id"],
            items=[QuickOrderItemPayload(variant_id=ids["var_id"], product_name="Test Soap", quantity=Decimal("2"), unit_price=Decimal("30"))],
        ),
        idempotency_key_header="idem-sync-2",
        current_user=b1_mgr,
        db=db_session,
    )
    published.clear()
    update_crm_order_stage(
        order_id=created2["id"],
        payload=UpdateCrmOrderStagePayload(stage="cancelled", cancel_reason="Customer cancelled"),
        idempotency_key_header=None,
        current_user=b1_admin,
        db=db_session,
    )
    assert any(e["event_type"] == "ORDER_CANCELLED" for e in published)
    active_packing = get_crm_orders_status(stage="packing", branch_id=ids["b1_id"], x_branch_id=None, current_user=b1_mgr, db=db_session)
    assert all(o["id"] != created2["id"] for o in active_packing)

    # 6. Missed-event recovery via get_activity_stream
    stream_b1 = get_activity_stream(branch_id=ids["b1_id"], since=None, limit=50, current_user=b1_mgr)
    assert any(ev.event_type == "ORDER_CREATED" for ev in stream_b1)
    stream_b2 = get_activity_stream(branch_id=ids["b2_id"], since=None, limit=50, current_user=b2_mgr)
    assert all(ev.branch_id != ids["b1_id"] for ev in stream_b2)


def test_admin_orders_initial_loading_performance(db_session: Session) -> None:
    invalidate_crm_orders_cache()
    ids = _seed_crm_order_env(db_session)
    admin = _make_user(ids["org_id"], ids["b1_id"], is_org_admin=True)
    today_d = date.today()

    # Seed 500 orders with items
    for i in range(500):
        oid = str(uuid.uuid4())
        db_session.add(
            Order(
                id=oid,
                organization_id=ids["org_id"],
                branch_id=ids["b1_id"],
                customer_id=ids["cust1_id"],
                order_number=f"ORD-P{i:04d}",
                order_date=today_d,
                status="CONFIRMED",
                order_type="TELECALLER_CRM",
                subtotal=Decimal("60"),
                total_amount=Decimal("60"),
            )
        )
        db_session.add(
            OrderItem(
                id=str(uuid.uuid4()),
                order_id=oid,
                product_variant_id=ids["var_id"],
                product_name="Test Soap",
                sku="SKU-SOAP",
                quantity=Decimal("2"),
                unit_price=Decimal("30"),
                total_amount=Decimal("60"),
            )
        )
    db_session.commit()

    t0 = time.perf_counter()
    cold_rows = get_crm_orders_status(
        limit=250,
        offset=0,
        branch_id=ids["b1_id"],
        x_branch_id=None,
        current_user=admin,
        db=db_session,
    )
    cold_sec = time.perf_counter() - t0

    t1 = time.perf_counter()
    warm_rows = get_crm_orders_status(
        limit=250,
        offset=0,
        branch_id=ids["b1_id"],
        x_branch_id=None,
        current_user=admin,
        db=db_session,
    )
    warm_sec = time.perf_counter() - t1

    print(f"\n[PERF] Admin Orders (500 orders, page=250): cold={cold_sec:.4f}s, warm={warm_sec:.6f}s")
    assert len(cold_rows) == 250
    assert len(warm_rows) == 250
    assert cold_sec < 2.0, f"Cold orders load took {cold_sec:.3f}s (>= 2.0s)"
    assert warm_sec < 0.05, f"Warm cached orders load took {warm_sec:.4f}s"
