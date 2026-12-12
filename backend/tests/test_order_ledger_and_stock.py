"""Customer balance on cancel/return/delivery, server-side quick-order prices, order stock stays in its warehouse."""

from decimal import Decimal

import pytest
from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.api.v1.endpoints.admin_modules as am
from app.api.v1.endpoints.admin_modules import (
    QuickOrderItemPayload,
    QuickOrderPayload,
    ReturnedItemPayload,
    UpdateCrmOrderStagePayload,
    place_crm_quick_order,
    update_crm_order_stage,
)
from app.models import Customer, Invoice, Order, StockBalance
from app.modules.inventory.service import invalidate_crm_orders_cache, invalidate_inventory_caches
from tests.test_crm_admin_order_sync import _make_user, _seed_crm_order_env


@pytest.fixture(autouse=True)
def _quiet(monkeypatch: pytest.MonkeyPatch):
    invalidate_inventory_caches()
    invalidate_crm_orders_cache()
    monkeypatch.setattr(am, "_bg_broadcast_order_updates", lambda **kw: None)


def _place(db: Session, ids: dict, *, qty="2", price="1", paid="0", method="CREDIT") -> dict:
    return place_crm_quick_order(
        payload=QuickOrderPayload(
            customer_id=ids["cust1_id"],
            items=[QuickOrderItemPayload(variant_id=ids["var_id"], product_name="Test Soap", quantity=Decimal(qty), unit_price=Decimal(price))],
            payment_method=method,
            paid_amount=Decimal(paid),
            allow_new_order=True,
        ),
        background_tasks=BackgroundTasks(),
        x_branch_id=ids["b1_id"],
        idempotency_key_header=None,
        current_user=_make_user(ids["org_id"], ids["b1_id"]),
        db=db,
    )


def _stage(db: Session, ids: dict, order_id: str, **kw) -> dict:
    return update_crm_order_stage(
        order_id=order_id,
        payload=UpdateCrmOrderStagePayload(**kw),
        background_tasks=BackgroundTasks(),
        idempotency_key_header=None,
        current_user=_make_user(ids["org_id"], ids["b1_id"]),
        db=db,
    )


def _balance(db: Session, ids: dict) -> Decimal:
    db.expire_all()
    return db.get(Customer, ids["cust1_id"]).current_balance


def test_quick_order_uses_catalogue_price_not_browser_price(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    res = _place(db_session, ids, qty="2", price="1")  # catalogue selling_price is 30
    assert Decimal(str(res["total_amount"])) == Decimal("60")
    assert _balance(db_session, ids) == Decimal("60.00")


def test_cancel_reverses_customer_balance_once(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    res = _place(db_session, ids)
    assert _balance(db_session, ids) == Decimal("60.00")
    _stage(db_session, ids, res["id"], stage="cancelled", cancel_reason="test")
    assert _balance(db_session, ids) == Decimal("0.00")
    _stage(db_session, ids, res["id"], stage="cancelled", cancel_reason="again")
    assert _balance(db_session, ids) == Decimal("0.00")
    inv = db_session.scalar(select(Invoice).where(Invoice.order_id == res["id"]))
    assert inv.status == "CANCELLED" and inv.balance_amount == Decimal("0.00")


def test_full_return_clears_balance(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    res = _place(db_session, ids)
    _stage(db_session, ids, res["id"], stage="delivery")
    _stage(db_session, ids, res["id"], stage="return", cash_paid=0, qr_paid=0)
    assert _balance(db_session, ids) == Decimal("0.00")


def test_delivery_credit_stays_unpaid_and_partial_collection(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    res = _place(db_session, ids)  # 60 on credit
    _stage(db_session, ids, res["id"], stage="delivery")
    # 1 of 2 returned (30), 10 collected in cash -> 20 still owed
    _stage(
        db_session, ids, res["id"], stage="completed", payment_mode="Cash", cash_paid=10, qr_paid=0,
        returned_items=[ReturnedItemPayload(name="Test Soap", qty=1, reason="Damaged")],
    )
    db_session.expire_all()
    order = db_session.get(Order, res["id"])
    assert order.payment_status == "PARTIAL"
    assert _balance(db_session, ids) == Decimal("20.00")
    # repeating "completed" must not apply the payment twice
    _stage(db_session, ids, res["id"], stage="completed", payment_mode="Cash", cash_paid=10, qr_paid=0)
    assert _balance(db_session, ids) == Decimal("20.00")


def test_delivery_with_nothing_collected_is_not_paid(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    res = _place(db_session, ids)
    _stage(db_session, ids, res["id"], stage="completed", cash_paid=0, qr_paid=0)
    db_session.expire_all()
    assert db_session.get(Order, res["id"]).payment_status == "UNPAID"
    assert _balance(db_session, ids) == Decimal("60.00")


def test_prepaid_order_is_not_charged_again_at_delivery(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    res = _place(db_session, ids, paid="60", method="CASH")
    _stage(db_session, ids, res["id"], stage="completed", payment_mode="Cash", cash_paid=60, qr_paid=0)
    db_session.expire_all()
    assert db_session.get(Order, res["id"]).payment_status == "PAID"
    assert _balance(db_session, ids) == Decimal("0.00")


def test_delivery_deducts_from_the_reserved_warehouse(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    rows = db_session.scalars(select(StockBalance).where(StockBalance.product_variant_id == ids["var_id"])).all()
    w2 = next(r for r in rows if r.quantity_on_hand == Decimal("30"))
    w1 = next(r for r in rows if r is not w2)
    w2.quantity_on_hand = Decimal("80")  # reservation now comes from the second row
    am._recompute_available(w2)
    db_session.commit()

    res = _place(db_session, ids, qty="5")
    _stage(db_session, ids, res["id"], stage="delivery")
    db_session.expire_all()
    w1, w2 = db_session.get(StockBalance, w1.id), db_session.get(StockBalance, w2.id)
    assert w2.quantity_on_hand == Decimal("75") and w2.quantity_reserved == Decimal("0")
    assert w1.quantity_on_hand == Decimal("50") and w1.quantity_reserved == Decimal("0")


def test_quick_order_rejects_another_orgs_product(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    other = _seed_crm_order_env(db_session)
    with pytest.raises(HTTPException) as exc:
        place_crm_quick_order(
            payload=QuickOrderPayload(
                customer_id=ids["cust1_id"],
                items=[QuickOrderItemPayload(variant_id=other["var_id"], quantity=Decimal("1"), unit_price=Decimal("1"))],
                allow_new_order=True,
            ),
            background_tasks=BackgroundTasks(),
            x_branch_id=ids["b1_id"],
            idempotency_key_header=None,
            current_user=_make_user(ids["org_id"], ids["b1_id"]),
            db=db_session,
        )
    assert exc.value.status_code == 400
