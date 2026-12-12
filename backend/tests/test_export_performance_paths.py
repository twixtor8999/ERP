"""Issue 15 (exports): HSN report only loads the requested window; product export has no per-product queries."""

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import event
from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import _build_hsn_gst_order_report_rows, export_product_catalog
from app.models import Order, OrderItem
from tests.test_crm_admin_order_sync import _make_user, _seed_crm_order_env


def _order(db: Session, ids: dict, no: str, created: datetime, delivered: datetime | None = None) -> None:
    oid = str(uuid.uuid4())
    db.add(Order(
        id=oid, organization_id=ids["org_id"], branch_id=ids["b1_id"], customer_id=ids["cust1_id"], order_number=no,
        order_date=created.date(), status="DELIVERED", order_type="TELECALLER_CRM", subtotal=Decimal("60"),
        total_amount=Decimal("60"), created_at=created, delivered_at=delivered,
    ))
    db.add(OrderItem(id=str(uuid.uuid4()), order_id=oid, product_variant_id=ids["var_id"], product_name="Test Soap",
                     sku="SKU-SOAP", quantity=Decimal("2"), unit_price=Decimal("30"), total_amount=Decimal("60")))


def test_hsn_report_window_uses_effective_ist_date(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    _order(db_session, ids, "IN-RANGE", datetime(2026, 12, 5, 6, 0, tzinfo=UTC))
    _order(db_session, ids, "OLD-CREATED-DELIVERED-IN-RANGE", datetime(2026, 10, 1, 6, 0, tzinfo=UTC), datetime(2026, 12, 6, 6, 0, tzinfo=UTC))
    _order(db_session, ids, "BEFORE", datetime(2026, 11, 20, 6, 0, tzinfo=UTC))
    # 2026-12-10 20:00 UTC is 2026-12-11 01:30 IST -> outside a range ending 2026-12-10
    _order(db_session, ids, "AFTER-IN-IST", datetime(2026, 12, 10, 20, 0, tzinfo=UTC))
    db_session.commit()

    rows = _build_hsn_gst_order_report_rows(db_session, ids["org_id"], date(2026, 12, 1), date(2026, 12, 10))
    assert sorted({r["Order No."] for r in rows}) == ["IN-RANGE", "OLD-CREATED-DELIVERED-IN-RANGE"]


def test_product_export_query_count_does_not_grow_with_products(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    statements: list[str] = []
    engine = db_session.get_bind()

    def _count(conn, cursor, statement, *a):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", _count)
    try:
        resp = export_product_catalog(current_user=_make_user(ids["org_id"], ids["b1_id"]), db=db_session)
    finally:
        event.remove(engine, "before_cursor_execute", _count)
    variant_queries = [s for s in statements if "FROM product_variants" in s]
    assert len(variant_queries) == 1, variant_queries
    assert resp.media_type.startswith("text/csv")
