"""Issue 3 (Edit SKU saves every Create-SKU field) and Issue 4 (Aging uses last stock receipt date)."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

import pytest

from app.api.v1.endpoints import admin_modules
from app.api.v1.endpoints.admin_modules import UpdateProductPayload, list_admin_products, update_admin_product
from app.models import BranchProductSetting, Product, ProductCategory, ProductVariant, StockBalance, StockMovement
from tests.test_crm_admin_order_sync import _make_user, _seed_crm_order_env


@pytest.fixture(autouse=True)
def _fresh_deleted_vault_flag(monkeypatch: pytest.MonkeyPatch) -> None:
    # Each test uses a new in-memory DB, so the "vault table created" cache must not leak between tests
    monkeypatch.setattr(admin_modules, "_DELETED_RECORDS_TABLE_READY", False)


def _product_row(db: Session, ids: dict[str, str]) -> dict:
    user = _make_user(ids["org_id"], ids["b1_id"])
    rows = list_admin_products(
        category_id=None, search=None, status_filter="ALL", branch_id=None, x_branch_id=None, current_user=user, db=db
    )
    return rows[0]


def test_edit_sku_saves_category_mrp_min_stock_image_and_stock(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    user = _make_user(ids["org_id"], ids["b1_id"])
    product_id = db_session.scalar(select(ProductVariant.product_id).where(ProductVariant.id == ids["var_id"]))
    before = _product_row(db_session, ids)["stock_on_hand"]

    update_admin_product(
        product_id=product_id,
        payload=UpdateProductPayload(
            category_name="Oil And Ghee",
            mrp=Decimal("40"),
            selling_price=Decimal("32"),
            cost_price=Decimal("21"),
            min_stock=Decimal("12"),
            stock_adjustment=Decimal("5"),
            image_url="data:image/jpeg;base64,/9j/AAAA",
        ),
        current_user=user,
        db=db_session,
    )
    db_session.expire_all()

    product = db_session.get(Product, product_id)
    cat = db_session.get(ProductCategory, product.category_id)
    assert cat.name == "Oil And Ghee"
    assert product.image_url.startswith("data:image/jpeg")
    variant = db_session.get(ProductVariant, ids["var_id"])
    assert variant.mrp == Decimal("40") and variant.selling_price == Decimal("32")

    row = _product_row(db_session, ids)
    assert row["min_stock"] == 12.0
    assert row["stock_on_hand"] == before + 5
    # available stock must move with on-hand (was left stale before the fix)
    for sb in db_session.scalars(select(StockBalance).where(StockBalance.product_variant_id == ids["var_id"])):
        assert sb.quantity_available == sb.quantity_on_hand - sb.quantity_reserved
    assert db_session.scalar(
        select(BranchProductSetting.branch_min_stock).where(BranchProductSetting.product_variant_id == ids["var_id"])
    ) == Decimal("12")


def test_edit_sku_reuses_existing_category_case_insensitive(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    user = _make_user(ids["org_id"], ids["b1_id"])
    product_id = db_session.scalar(select(ProductVariant.product_id).where(ProductVariant.id == ids["var_id"]))
    for name in ("Rice", "RICE ", "rice"):
        update_admin_product(product_id=product_id, payload=UpdateProductPayload(category_name=name), current_user=user, db=db_session)
    assert db_session.scalar(
        select(ProductCategory.id).where(ProductCategory.organization_id == ids["org_id"]).limit(2)
    )
    names = db_session.scalars(select(ProductCategory.name).where(ProductCategory.organization_id == ids["org_id"])).all()
    assert len([n for n in names if n.lower().strip() == "rice"]) == 1


def test_aging_uses_last_receipt_date_not_today(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    received = datetime.now(UTC) - timedelta(days=45)
    db_session.add(
        StockMovement(
            id=str(uuid.uuid4()),
            organization_id=ids["org_id"],
            branch_id=ids["b1_id"],
            warehouse_id=db_session.scalar(
                select(StockBalance.warehouse_id).where(StockBalance.product_variant_id == ids["var_id"]).limit(1)
            ),
            product_variant_id=ids["var_id"],
            movement_type="PURCHASE",
            quantity=Decimal("10"),
            reference_type="PURCHASE_INVOICE",
            reference_id=str(uuid.uuid4()),
            created_at=received,
        )
    )
    db_session.commit()
    from app.api.v1.endpoints.admin_modules import list_product_last_received

    got = list_product_last_received(current_user=_make_user(ids["org_id"], ids["b1_id"]), db=db_session)
    assert got[ids["var_id"]][:10] == received.date().isoformat()


def test_product_list_is_lean_and_org_scoped(db_session: Session):
    """GET /products is loaded by most screens: it must not scan stock_movements or read other orgs' barcodes."""
    from sqlalchemy import event

    from app.models import ProductBarcode

    ids = _seed_crm_order_env(db_session)
    other = _seed_crm_order_env(db_session)
    db_session.add(ProductBarcode(id=str(uuid.uuid4()), product_variant_id=other["var_id"], barcode="OTHER-ORG-1", barcode_type="CODE128"))
    db_session.add(ProductBarcode(id=str(uuid.uuid4()), product_variant_id=ids["var_id"], barcode="MINE-1", barcode_type="CODE128"))
    db_session.commit()

    statements: list[str] = []
    engine = db_session.get_bind()
    listener = lambda conn, cur, stmt, *a: statements.append(stmt)  # noqa: E731
    event.listen(engine, "before_cursor_execute", listener)
    try:
        row = _product_row(db_session, ids)
    finally:
        event.remove(engine, "before_cursor_execute", listener)
    assert not any("stock_movements" in st for st in statements)
    flat = str(row)
    assert "MINE-1" in flat and "OTHER-ORG-1" not in flat
    assert row["created_at"]


def test_batch_margins_fifo_consumes_old_batches_before_start(db_session: Session):
    """Issue 5: batch-wise margin — sales before the period start use up the oldest purchase batch first."""
    from app.api.v1.endpoints.admin_modules import list_product_batch_margins

    ids = _seed_crm_order_env(db_session)
    wh = db_session.scalar(select(StockBalance.warehouse_id).where(StockBalance.product_variant_id == ids["var_id"]).limit(1))
    now = datetime.now(UTC)

    def mv(mtype: str, qty: str, cost: str, days_ago: int, ref: str) -> None:
        db_session.add(StockMovement(
            id=str(uuid.uuid4()), organization_id=ids["org_id"], branch_id=ids["b1_id"], warehouse_id=wh,
            product_variant_id=ids["var_id"], movement_type=mtype, quantity=Decimal(qty), unit_cost=Decimal(cost),
            reference_type="PURCHASE_INVOICE", reference_id=ref, created_at=now - timedelta(days=days_ago),
        ))

    mv("PURCHASE", "10", "20", 30, "INV-A")
    mv("PURCHASE", "10", "25", 10, "INV-B")
    mv("SALES_FINALIZATION", "-12", "0", 5, "ORD-1")  # before period start
    mv("SALES_FINALIZATION", "-3", "0", 0, "ORD-2")   # inside period: must not be pre-consumed
    db_session.commit()

    rows = list_product_batch_margins(
        start_date=(now - timedelta(days=2)).date(), current_user=_make_user(ids["org_id"], ids["b1_id"]), db=db_session
    )
    mine = sorted((r for r in rows if r["variant_id"] == ids["var_id"]), key=lambda r: r["batch_no"])
    assert [(r["reference"], r["unit_cost"], r["remaining_at_start"]) for r in mine] == [("INV-A", 20.0, 0.0), ("INV-B", 25.0, 8.0)]

    all_time = list_product_batch_margins(start_date=None, current_user=_make_user(ids["org_id"], ids["b1_id"]), db=db_session)
    assert all(r["remaining_at_start"] == r["received_qty"] for r in all_time)
