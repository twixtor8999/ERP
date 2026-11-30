"""Automatic Stock Movement == Realtime Inventory reconciliation & performance tests."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
import time
import uuid
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import (
    AdjustInventoryPayload,
    adjust_inventory_stock,
    get_realtime_inventory,
    get_stock_movements,
)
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
    StockMovement,
    UnitOfMeasure,
    Warehouse,
)
from app.modules.inventory.service import invalidate_inventory_caches


def _make_admin(org_id: str, branch_id: str) -> AuthContext:
    return AuthContext(
        user_id=str(uuid.uuid4()),
        email="admin@test.in",
        role="super_admin",
        organization_id=org_id,
        allowed_branch_ids=[branch_id],
        permissions=["*"],
        active_branch_id=branch_id,
    )


def _seed_multi_branch_data(db: Session) -> dict[str, str]:
    org_id = str(uuid.uuid4())
    b1_id = str(uuid.uuid4())
    b2_id = str(uuid.uuid4())
    w1_id = str(uuid.uuid4())
    w2_id = str(uuid.uuid4())
    uom_id = str(uuid.uuid4())
    cust_id = str(uuid.uuid4())
    p_id = str(uuid.uuid4())
    v_id = str(uuid.uuid4())
    child_p_id = str(uuid.uuid4())
    child_v_id = str(uuid.uuid4())

    db.add(
        Organization(
            id=org_id,
            name="Recon Org",
            legal_name="Recon Org Pvt Ltd",
            organization_code=f"REC-{org_id[:6]}",
            email=f"rec_{org_id[:6]}@test.in",
            phone="9999990000",
            is_active=True,
        )
    )
    db.flush()
    db.add(Branch(id=b1_id, organization_id=org_id, branch_name="Main", branch_code="B1", phone="9999990001", email="b1@test.in", is_active=True))
    db.add(Branch(id=b2_id, organization_id=org_id, branch_name="North", branch_code="B2", phone="9999990002", email="b2@test.in", is_active=True))
    db.flush()
    db.add(Warehouse(id=w1_id, organization_id=org_id, branch_id=b1_id, name="W1", code="W1", is_active=True))
    db.add(Warehouse(id=w2_id, organization_id=org_id, branch_id=b2_id, name="W2", code="W2", is_active=True))
    db.add(UnitOfMeasure(id=uom_id, organization_id=org_id, name="Piece", code="PCS", symbol="pcs"))
    db.flush()
    db.add(
        Customer(
            id=cust_id,
            organization_id=org_id,
            customer_code="C-1",
            customer_type="RETAIL",
            company_name="Shop 1",
            first_name="Shop",
            display_name="Shop 1",
            phone="9876543210",
            is_active=True,
        )
    )
    db.add(Product(id=p_id, organization_id=org_id, name="Parent Detergent", code="SKU-P", uom_id=uom_id, is_active=True))
    db.add(Product(id=child_p_id, organization_id=org_id, name="Child Pack", code="SKU-C", uom_id=uom_id, is_active=True))
    db.flush()
    db.add(ProductVariant(id=v_id, product_id=p_id, variant_name="Default", sku="SKU-P", cost_price=Decimal("50"), selling_price=Decimal("70")))
    db.add(ProductVariant(id=child_v_id, product_id=child_p_id, variant_name="Default", sku="SKU-C", cost_price=Decimal("10"), selling_price=Decimal("15")))
    db.flush()

    # Branch 1: Physical closing 40, Reserved 3 -> Available 37
    db.add(
        StockBalance(
            id=str(uuid.uuid4()),
            organization_id=org_id,
            branch_id=b1_id,
            warehouse_id=w1_id,
            product_variant_id=v_id,
            quantity_on_hand=Decimal("40.0000"),
            quantity_reserved=Decimal("3.0000"),
            quantity_available=Decimal("37.0000"),
            average_unit_cost=Decimal("50.00"),
            total_value=Decimal("2000.00"),
        )
    )
    # Branch 2: Physical closing 15, Reserved 0 -> Available 15
    db.add(
        StockBalance(
            id=str(uuid.uuid4()),
            organization_id=org_id,
            branch_id=b2_id,
            warehouse_id=w2_id,
            product_variant_id=v_id,
            quantity_on_hand=Decimal("15.0000"),
            quantity_reserved=Decimal("0.0000"),
            quantity_available=Decimal("15.0000"),
            average_unit_cost=Decimal("50.00"),
            total_value=Decimal("750.00"),
        )
    )
    db.commit()
    return {
        "org_id": org_id,
        "b1_id": b1_id,
        "b2_id": b2_id,
        "w1_id": w1_id,
        "w2_id": w2_id,
        "cust_id": cust_id,
        "v_id": v_id,
        "child_v_id": child_v_id,
    }


def test_stock_movement_reconciles_with_realtime_inventory_all_tx_types(db_session: Session) -> None:
    invalidate_inventory_caches()
    ids = _seed_multi_branch_data(db_session)
    admin = _make_admin(ids["org_id"], ids["b1_id"])

    ist = ZoneInfo("Asia/Kolkata")
    now_ist = datetime.now(ist)
    today_d = now_ist.date()
    today_iso = today_d.isoformat()
    yesterday_d = today_d - timedelta(days=1)

    # IST boundary: 23:50 IST yesterday vs 00:10 IST today
    yesterday_late_utc = datetime(yesterday_d.year, yesterday_d.month, yesterday_d.day, 23, 50, tzinfo=ist).astimezone(UTC)
    today_early_utc = datetime(today_d.year, today_d.month, today_d.day, 0, 10, tzinfo=ist).astimezone(UTC)

    # Yesterday movement in Branch 1: Purchase +20
    db_session.add(
        StockMovement(
            id=str(uuid.uuid4()),
            organization_id=ids["org_id"],
            branch_id=ids["b1_id"],
            warehouse_id=ids["w1_id"],
            product_variant_id=ids["v_id"],
            movement_type="PURCHASE",
            reference_type="PURCHASE_INVOICE",
            reference_id=str(uuid.uuid4()),
            quantity=Decimal("20"),
            unit_cost=Decimal("50"),
            created_at=yesterday_late_utc,
        )
    )

    # Today movements in Branch 1: Purchase +10, Purchase Return -2, Split Out -4, Transfer In +5, Transfer Out -1, Sales Return +2
    for mtype, qty, rtype in [
        ("PURCHASE", Decimal("10"), "PURCHASE_INVOICE"),
        ("PURCHASE_RETURN", Decimal("-2"), "DEBIT_NOTE"),
        ("SPLIT", Decimal("-4"), "STOCK_SPLIT"),
        ("TRANSFER_IN", Decimal("5"), "STOCK_TRANSFER"),
        ("TRANSFER_OUT", Decimal("-1"), "STOCK_TRANSFER"),
        ("RETURN", Decimal("2"), "ORDER_RETURN"),
    ]:
        db_session.add(
            StockMovement(
                id=str(uuid.uuid4()),
                organization_id=ids["org_id"],
                branch_id=ids["b1_id"],
                warehouse_id=ids["w1_id"],
                product_variant_id=ids["v_id"],
                movement_type=mtype,
                reference_type=rtype,
                reference_id=str(uuid.uuid4()),
                quantity=qty,
                unit_cost=Decimal("50"),
                created_at=today_early_utc,
            )
        )

    # Today Orders in Branch 1:
    # - 1 Delivered (5 qty)
    # - 1 Returned (2 qty, matching the RETURN movement above — must NOT double-count!)
    # - 1 Confirmed pending (3 qty)
    # - 1 Cancelled (4 qty)
    for idx, (st, qty) in enumerate([("DELIVERED", 5), ("RETURNED", 2), ("CONFIRMED", 3), ("CANCELLED", 4)]):
        oid = str(uuid.uuid4())
        db_session.add(
            Order(
                id=oid,
                organization_id=ids["org_id"],
                branch_id=ids["b1_id"],
                customer_id=ids["cust_id"],
                order_number=f"ORD-REC-{idx}",
                order_date=today_d,
                status=st,
                subtotal=Decimal("100"),
                total_amount=Decimal("100"),
            )
        )
        db_session.flush()
        db_session.add(
            OrderItem(
                id=str(uuid.uuid4()),
                order_id=oid,
                product_variant_id=ids["v_id"],
                product_name="Parent Detergent",
                sku="SKU-P",
                quantity=Decimal(str(qty)),
                unit_price=Decimal("70"),
                total_amount=Decimal("70") * qty,
            )
        )

    db_session.commit()

    # Manual adjustment on Branch 1: 40 -> 42 (+2)
    adjust_inventory_stock(
        payload=AdjustInventoryPayload(variant_id=ids["v_id"], new_closing=Decimal("42"), reason="Audit"),
        x_branch_id=ids["b1_id"],
        current_user=admin,
        db=db_session,
    )

    # Compare Realtime Inventory vs Stock Movement for Branch 1
    rt_b1 = get_realtime_inventory(branch_id=ids["b1_id"], x_branch_id=None, current_user=admin, db=db_session)
    sm_b1 = get_stock_movements(
        from_date=yesterday_d.isoformat(),
        to_date=today_iso,
        variant_id=ids["v_id"],
        branch_id=ids["b1_id"],
        limit=100,
        offset=0,
        x_branch_id=None,
        current_user=admin,
        db=db_session,
    )

    rt_row = next(r for r in rt_b1 if r["variantId"] == ids["v_id"])
    sm_today = next(r for r in sm_b1 if r["date"] == today_iso and r["variantId"] == ids["v_id"])
    sm_yest = next(r for r in sm_b1 if r["date"] == yesterday_d.isoformat() and r["variantId"] == ids["v_id"])

    # Exact reconciliation assertions
    assert rt_row["closing"] == 42.0
    assert sm_today["closing"] == rt_row["closing"]
    assert sm_today["opening"] == rt_row["opening"]
    assert sm_today["punchOrders"] == rt_row["punchOrders"] == 3.0
    assert sm_today["available"] == rt_row["available"] == 39.0
    assert sm_today["salesReturn"] == 2.0  # Not double-counted to 4.0!
    assert sm_yest["closing"] == sm_today["opening"]

    # Branch 2 must remain isolated (closing 15, available 15)
    rt_b2 = get_realtime_inventory(branch_id=ids["b2_id"], x_branch_id=None, current_user=admin, db=db_session)
    sm_b2 = get_stock_movements(
        from_date=today_iso,
        to_date=today_iso,
        variant_id=ids["v_id"],
        branch_id=ids["b2_id"],
        limit=100,
        offset=0,
        x_branch_id=None,
        current_user=admin,
        db=db_session,
    )
    rt_b2_row = next(r for r in rt_b2 if r["variantId"] == ids["v_id"])
    sm_b2_row = next(r for r in sm_b2 if r["variantId"] == ids["v_id"])
    assert rt_b2_row["closing"] == sm_b2_row["closing"] == 15.0
    assert rt_b2_row["available"] == sm_b2_row["available"] == 15.0


def test_stock_movement_first_page_performance(db_session: Session) -> None:
    invalidate_inventory_caches()
    ids = _seed_multi_branch_data(db_session)
    admin = _make_admin(ids["org_id"], ids["b1_id"])
    uom = db_session.query(UnitOfMeasure).first()
    assert uom is not None

    # Seed 250 SKUs with StockBalance & movements
    for i in range(250):
        pid = str(uuid.uuid4())
        vid = str(uuid.uuid4())
        db_session.add(Product(id=pid, organization_id=ids["org_id"], name=f"Perf SKU {i:03d}", code=f"PSK-{i:03d}", uom_id=uom.id, is_active=True))
        db_session.flush()
        db_session.add(ProductVariant(id=vid, product_id=pid, variant_name="Default", sku=f"PSK-{i:03d}", cost_price=Decimal("10"), selling_price=Decimal("15")))
        db_session.flush()
        db_session.add(
            StockBalance(
                id=str(uuid.uuid4()),
                organization_id=ids["org_id"],
                branch_id=ids["b1_id"],
                warehouse_id=ids["w1_id"],
                product_variant_id=vid,
                quantity_on_hand=Decimal("50"),
                quantity_reserved=Decimal("2"),
                quantity_available=Decimal("48"),
                average_unit_cost=Decimal("10"),
                total_value=Decimal("500"),
            )
        )
    db_session.commit()

    today_d = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    from_d = (today_d - timedelta(days=6)).isoformat()
    to_d = today_d.isoformat()

    t0 = time.perf_counter()
    rows_cold = get_stock_movements(
        from_date=from_d,
        to_date=to_d,
        branch_id=ids["b1_id"],
        limit=100,
        offset=0,
        x_branch_id=None,
        current_user=admin,
        db=db_session,
    )
    cold_sec = time.perf_counter() - t0

    t1 = time.perf_counter()
    rows_warm = get_stock_movements(
        from_date=from_d,
        to_date=to_d,
        branch_id=ids["b1_id"],
        limit=100,
        offset=0,
        x_branch_id=None,
        current_user=admin,
        db=db_session,
    )
    warm_sec = time.perf_counter() - t1

    assert len(rows_cold) == 100
    assert len(rows_warm) == 100
    print(f"\n[PERF] Stock Movement (250 SKUs x 7d, page=100): cold={cold_sec:.4f}s, warm={warm_sec:.6f}s")
    assert cold_sec < 2.0, f"Cold stock-movements load took {cold_sec:.3f}s (>= 2.0s)"
    assert warm_sec < 0.05, f"Warm cached stock-movements load took {warm_sec:.4f}s"
