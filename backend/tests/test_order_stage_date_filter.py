"""Issue 2: Invoice / Dispatch / Delivery / Settlement are dated by the stage date, not order_date.

An order placed YESTERDAY and moved to its next stage TODAY must be listed under TODAY only.
"""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import get_crm_orders_status
from app.models import Invoice, Order
from app.modules.inventory.service import invalidate_crm_orders_cache
from tests.test_crm_admin_order_sync import _make_user, _seed_crm_order_env

TODAY = datetime.now(UTC).date()
YESTERDAY = TODAY - timedelta(days=1)
NOON_TODAY = datetime.now(UTC).replace(hour=6, minute=30, second=0, microsecond=0)  # 12:00 IST


def _order(db: Session, ids: dict[str, str], status: str, **ts) -> Order:
    o = Order(
        id=str(uuid.uuid4()),
        organization_id=ids["org_id"],
        branch_id=ids["b1_id"],
        customer_id=ids["cust1_id"],
        order_number=f"ORD-{uuid.uuid4().hex[:6]}",
        order_date=YESTERDAY,
        status=status,
        order_type="TELECALLER_CRM",
        subtotal=Decimal("100"),
        total_amount=Decimal("100"),
        **ts,
    )
    db.add(o)
    db.flush()
    return o


def _numbers(db: Session, ids: dict[str, str], day, stage: str | None = None) -> set[str]:
    invalidate_crm_orders_cache()
    rows = get_crm_orders_status(
        limit=500,
        offset=0,
        search=None,
        start_date=day.isoformat(),
        end_date=day.isoformat(),
        stage=stage,
        branch_id=None,
        x_branch_id=None,
        current_user=_make_user(ids["org_id"], ids["b1_id"]),
        db=db,
    )
    return {r["order_number"] for r in rows}


@pytest.fixture
def env(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    packing = _order(db_session, ids, "PACKING")
    invoiced = _order(db_session, ids, "PACKED")
    db_session.add(
        Invoice(
            id=str(uuid.uuid4()),
            organization_id=ids["org_id"],
            branch_id=ids["b1_id"],
            customer_id=ids["cust1_id"],
            order_id=invoiced.id,
            invoice_number=f"INV-{uuid.uuid4().hex[:6]}",
            invoice_date=TODAY,
            due_date=TODAY,
            financial_year="2026-27",
            subtotal=Decimal("100"),
            total_amount=Decimal("100"),
            status="ISSUED",
        )
    )
    dispatched = _order(db_session, ids, "DISPATCHED", dispatched_at=NOON_TODAY)
    out_for_delivery = _order(
        db_session, ids, "OUT_FOR_DELIVERY", dispatched_at=NOON_TODAY - timedelta(days=1), delivery_started_at=NOON_TODAY
    )
    delivered = _order(
        db_session, ids, "DELIVERED", dispatched_at=NOON_TODAY - timedelta(days=1), delivered_at=NOON_TODAY
    )
    db_session.commit()
    return ids, {
        "packing": packing.order_number,
        "invoiced": invoiced.order_number,
        "dispatched": dispatched.order_number,
        "out_for_delivery": out_for_delivery.order_number,
        "delivered": delivered.order_number,
    }


def test_moved_orders_are_listed_under_today_only(db_session: Session, env):
    ids, n = env
    today = _numbers(db_session, ids, TODAY)
    yesterday = _numbers(db_session, ids, YESTERDAY)
    for key in ("invoiced", "dispatched", "out_for_delivery", "delivered"):
        assert n[key] in today, key
        assert n[key] not in yesterday, key
    # Still in Packing -> stays on its order date
    assert n["packing"] in yesterday
    assert n["packing"] not in today


def test_settlement_uses_delivered_date(db_session: Session, env):
    ids, n = env
    assert n["delivered"] in _numbers(db_session, ids, TODAY, stage="settled")
    assert n["delivered"] not in _numbers(db_session, ids, YESTERDAY, stage="settled")


def test_stage_tabs_filter_by_stage_date(db_session: Session, env):
    ids, n = env
    assert _numbers(db_session, ids, TODAY, stage="invoice") == {n["invoiced"]}
    assert _numbers(db_session, ids, TODAY, stage="dispatch") == {n["dispatched"]}
    assert _numbers(db_session, ids, TODAY, stage="delivery") == {n["out_for_delivery"]}
    assert _numbers(db_session, ids, TODAY, stage="completed") == {n["delivered"]}
    assert _numbers(db_session, ids, YESTERDAY, stage="packing") == {n["packing"]}
