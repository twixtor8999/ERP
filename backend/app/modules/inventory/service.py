"""Centralized atomic inventory reservation, sales finalization, split, and ledger service."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
import threading
import time
from typing import Any
import uuid
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.audit_logs.models import AuditLog
from app.modules.billing.models import Invoice
from app.modules.inventory.models import (
    InventoryReservation,
    StockBalance,
    StockMovement,
    StockSplitBatch,
    StockSplitItem,
)
from app.modules.orders.models import Order, OrderItem
from app.modules.products.models import Product, ProductVariant
from app.utils.ledger import set_invoice_outstanding


_STOCK_MOVEMENT_CACHE_LOCK = threading.Lock()
_STOCK_MOVEMENT_CACHE: dict[tuple[Any, ...], tuple[float, list[dict[str, Any]]]] = {}
_STOCK_MOVEMENT_CACHE_TTL_SEC = 15.0


def get_cached_stock_movements(cache_key: tuple[Any, ...]) -> list[dict[str, Any]] | None:
    """Return cached stock movement rows if fresh."""
    now = time.monotonic()
    with _STOCK_MOVEMENT_CACHE_LOCK:
        entry = _STOCK_MOVEMENT_CACHE.get(cache_key)
        if not entry:
            return None
        expires_at, rows = entry
        if now > expires_at:
            _STOCK_MOVEMENT_CACHE.pop(cache_key, None)
            return None
        return rows


def set_cached_stock_movements(cache_key: tuple[Any, ...], rows: list[dict[str, Any]]) -> None:
    """Store stock movement rows with short TTL."""
    expires_at = time.monotonic() + _STOCK_MOVEMENT_CACHE_TTL_SEC
    with _STOCK_MOVEMENT_CACHE_LOCK:
        if len(_STOCK_MOVEMENT_CACHE) > 200:
            _STOCK_MOVEMENT_CACHE.clear()
        _STOCK_MOVEMENT_CACHE[cache_key] = (expires_at, rows)


def invalidate_inventory_caches(org_id: str | None = None) -> None:
    """Immediately invalidate short-lived stock movement caches after committed stock mutations."""
    with _STOCK_MOVEMENT_CACHE_LOCK:
        if not org_id:
            _STOCK_MOVEMENT_CACHE.clear()
            return
        stale_keys = [
            k
            for k in _STOCK_MOVEMENT_CACHE
            if k and (k[0] == org_id or (len(k) > 1 and k[0] == "rt" and k[1] == org_id))
        ]
        for k in stale_keys:
            _STOCK_MOVEMENT_CACHE.pop(k, None)


_CRM_ORDERS_CACHE_LOCK = threading.Lock()
_CRM_ORDERS_CACHE: dict[tuple[Any, ...], tuple[float, list[dict[str, Any]]]] = {}
_CRM_ORDERS_CACHE_TTL_SEC = 10.0


def get_cached_crm_orders(cache_key: tuple[Any, ...]) -> list[dict[str, Any]] | None:
    """Return cached CRM order list if fresh."""
    now = time.monotonic()
    with _CRM_ORDERS_CACHE_LOCK:
        entry = _CRM_ORDERS_CACHE.get(cache_key)
        if not entry:
            return None
        expires_at, rows = entry
        if now > expires_at:
            _CRM_ORDERS_CACHE.pop(cache_key, None)
            return None
        return rows


def set_cached_crm_orders(cache_key: tuple[Any, ...], rows: list[dict[str, Any]]) -> None:
    """Store CRM order list with short TTL."""
    expires_at = time.monotonic() + _CRM_ORDERS_CACHE_TTL_SEC
    with _CRM_ORDERS_CACHE_LOCK:
        if len(_CRM_ORDERS_CACHE) > 200:
            _CRM_ORDERS_CACHE.clear()
        _CRM_ORDERS_CACHE[cache_key] = (expires_at, rows)


def invalidate_crm_orders_cache(org_id: str | None = None) -> None:
    """Immediately invalidate short-lived CRM orders cache after committed order mutations."""
    with _CRM_ORDERS_CACHE_LOCK:
        if not org_id:
            _CRM_ORDERS_CACHE.clear()
            return
        stale_keys = [k for k in _CRM_ORDERS_CACHE if k and k[0] == org_id]
        for k in stale_keys:
            _CRM_ORDERS_CACHE.pop(k, None)


def _recompute_available(sb: StockBalance) -> None:
    on_hand = Decimal(str(sb.quantity_on_hand or 0))
    reserved = Decimal(str(sb.quantity_reserved or 0))
    sb.quantity_available = max(Decimal("0.0000"), on_hand - reserved)
    unit_cost = Decimal(str(sb.average_unit_cost or 0))
    sb.total_value = on_hand * unit_cost


def record_stock_movement(
    db: Session,
    *,
    org_id: str,
    branch_id: str,
    warehouse_id: str,
    variant_id: str,
    movement_type: str,
    quantity: Decimal,
    opening_qty: Decimal,
    closing_qty: Decimal,
    unit_cost: Decimal,
    reference_type: str,
    reference_id: str,
    notes: str | None = None,
    created_by: str | None = None,
) -> StockMovement:
    """Append an immutable StockMovement ledger entry with opening/closing snapshots."""
    mv = StockMovement(
        id=str(uuid.uuid4()),
        organization_id=org_id,
        branch_id=branch_id,
        warehouse_id=warehouse_id,
        product_variant_id=variant_id,
        movement_type=movement_type,
        quantity=quantity,
        opening_quantity=opening_qty,
        closing_quantity=closing_qty,
        unit_cost=unit_cost,
        total_cost=(abs(quantity) * unit_cost).quantize(Decimal("0.01")),
        reference_type=reference_type,
        reference_id=reference_id,
        notes=notes,
        created_by=created_by,
    )
    db.add(mv)
    return mv


def lock_order_stock_balance(
    db: Session,
    org_id: str,
    variant_id: str,
    warehouse_id: str | None = None,
) -> StockBalance | None:
    """Row-lock the StockBalance an order's stock actually sits in.

    An order reserves from one warehouse row (InventoryReservation.warehouse_id); finalising,
    releasing, editing and restocking must use that same row, otherwise the reserved quantity stays
    stuck on one row while on-hand is deducted from another. Falls back to the fullest row only for
    legacy records with no warehouse.
    """
    base = select(StockBalance).where(
        StockBalance.organization_id == org_id,
        StockBalance.product_variant_id == variant_id,
    )
    if warehouse_id:
        sb = db.scalar(base.where(StockBalance.warehouse_id == warehouse_id).with_for_update().limit(1))
        if sb is not None:
            return sb
    return db.scalar(
        base.order_by(StockBalance.quantity_on_hand.desc(), StockBalance.id).with_for_update().limit(1)
    )


def order_sale_warehouses(db: Session, org_id: str, order_id: str) -> dict[str, str]:
    """variant id -> warehouse its sale was deducted from (ORDER_SALE movements), for restocking."""
    return {
        vid: wh
        for vid, wh in db.execute(
            select(StockMovement.product_variant_id, StockMovement.warehouse_id).where(
                StockMovement.organization_id == org_id,
                StockMovement.reference_id == order_id,
                StockMovement.reference_type == "ORDER_SALE",
            )
        ).all()
        if wh
    }


def reserve_order_item_stock(
    db: Session,
    org_id: str,
    order_id: str,
    variant_id: str,
    qty: Decimal,
    order_number: str | None = None,
    actor_id: str | None = None,
    branch_id: str | None = None,
) -> InventoryReservation:
    """Row-lock StockBalance, validate Available Quantity, and reserve stock for a pending/packing order."""
    if qty <= Decimal("0"):
        raise HTTPException(status_code=400, detail="Order item quantity must be greater than zero.")

    stmt = (
        select(StockBalance)
        .where(
            StockBalance.organization_id == org_id,
            StockBalance.product_variant_id == variant_id,
        )
        .order_by(StockBalance.quantity_available.desc(), StockBalance.quantity_on_hand.desc())
    )
    sb = db.scalar(stmt.with_for_update().limit(1))
    avail_qty = Decimal(str(sb.quantity_available if sb and sb.quantity_available is not None else 0))
    if not sb or avail_qty < qty:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient Stock. Available Quantity: {avail_qty}. Requested Quantity: {qty}.",
        )

    on_hand = Decimal(str(sb.quantity_on_hand or 0))
    sb.quantity_reserved = Decimal(str(sb.quantity_reserved or 0)) + qty
    _recompute_available(sb)

    resv = InventoryReservation(
        id=str(uuid.uuid4()),
        organization_id=org_id,
        branch_id=sb.branch_id,
        warehouse_id=sb.warehouse_id,
        product_variant_id=variant_id,
        reference_type="ORDER",
        reference_id=order_id,
        quantity=qty,
        expires_at=datetime.now(UTC) + timedelta(days=30),
        is_released=False,
    )
    db.add(resv)
    record_stock_movement(
        db,
        org_id=org_id,
        branch_id=sb.branch_id,
        warehouse_id=sb.warehouse_id,
        variant_id=variant_id,
        movement_type="ORDER_RESERVATION",
        quantity=qty,
        opening_qty=avail_qty,
        closing_qty=Decimal(str(sb.quantity_available or 0)),
        unit_cost=Decimal(str(sb.average_unit_cost or 0)),
        reference_type="ORDER_RESERVATION",
        reference_id=order_id,
        notes=f"Reserved {qty} for {order_number or order_id} (on_hand={on_hand})",
        created_by=actor_id,
    )
    return resv


def finalize_order_reservations_to_sales(
    db: Session,
    org_id: str,
    order: Order,
    actor_id: str | None = None,
) -> float:
    """Convert active order reservations into actual Sales deductions once (idempotent)."""
    already_finalized = db.scalar(
        select(StockMovement.id).where(
            StockMovement.organization_id == org_id,
            StockMovement.reference_id == order.id,
            StockMovement.reference_type == "ORDER_SALE",
        )
    )
    if already_finalized:
        return 0.0

    active_reservations = db.scalars(
        select(InventoryReservation)
        .where(
            InventoryReservation.organization_id == org_id,
            InventoryReservation.reference_type == "ORDER",
            InventoryReservation.reference_id == order.id,
            InventoryReservation.is_released.is_(False),
        )
        .with_for_update()
    ).all()

    if not active_reservations:
        # Legacy pre-Phase-2 orders already deducted quantity_on_hand at placement.
        return 0.0

    total_finalized = Decimal("0.0000")
    for resv in active_reservations:
        resv.is_released = True
        sb = lock_order_stock_balance(db, org_id, resv.product_variant_id, resv.warehouse_id)
        if not sb:
            continue

        deduct_qty = Decimal(str(resv.quantity or 0))
        opening_on_hand = Decimal(str(sb.quantity_on_hand or 0))
        sb.quantity_reserved = max(Decimal("0.0000"), Decimal(str(sb.quantity_reserved or 0)) - deduct_qty)
        sb.quantity_on_hand = max(Decimal("0.0000"), opening_on_hand - deduct_qty)
        _recompute_available(sb)

        record_stock_movement(
            db,
            org_id=org_id,
            branch_id=sb.branch_id,
            warehouse_id=sb.warehouse_id,
            variant_id=resv.product_variant_id,
            movement_type="SALES_FINALIZATION",
            quantity=-deduct_qty,
            opening_qty=opening_on_hand,
            closing_qty=Decimal(str(sb.quantity_on_hand or 0)),
            unit_cost=Decimal(str(sb.average_unit_cost or 0)),
            reference_type="ORDER_SALE",
            reference_id=order.id,
            notes=f"Sales finalization for {order.order_number}",
            created_by=actor_id,
        )
        total_finalized += deduct_qty

    return float(total_finalized)


def release_order_reservations_on_cancel(
    db: Session,
    org_id: str,
    order: Order,
    reason: str,
    actor_id: str | None = None,
) -> float:
    """Release reserved stock on cancellation if unfinalized; otherwise restore on-hand stock once."""
    active_reservations = db.scalars(
        select(InventoryReservation)
        .where(
            InventoryReservation.organization_id == org_id,
            InventoryReservation.reference_type == "ORDER",
            InventoryReservation.reference_id == order.id,
            InventoryReservation.is_released.is_(False),
        )
        .with_for_update()
    ).all()

    if active_reservations:
        total_released = Decimal("0.0000")
        for resv in active_reservations:
            resv.is_released = True
            sb = lock_order_stock_balance(db, org_id, resv.product_variant_id, resv.warehouse_id)
            if not sb:
                continue
            rel_qty = Decimal(str(resv.quantity or 0))
            opening_avail = Decimal(str(sb.quantity_available or 0))
            sb.quantity_reserved = max(Decimal("0.0000"), Decimal(str(sb.quantity_reserved or 0)) - rel_qty)
            _recompute_available(sb)

            record_stock_movement(
                db,
                org_id=org_id,
                branch_id=sb.branch_id,
                warehouse_id=sb.warehouse_id,
                variant_id=resv.product_variant_id,
                movement_type="RESERVATION_RELEASE",
                quantity=rel_qty,
                opening_qty=opening_avail,
                closing_qty=Decimal(str(sb.quantity_available or 0)),
                unit_cost=Decimal(str(sb.average_unit_cost or 0)),
                reference_type="ORDER_CANCEL",
                reference_id=order.id,
                notes=f"{order.order_number}: {reason}",
                created_by=actor_id,
            )
            total_released += rel_qty
        return float(total_released)

    # Only restore on-hand stock once if this order was actually finalized to Sales (ORDER_SALE movement exists)
    already_cancelled = db.scalar(
        select(StockMovement.id).where(
            StockMovement.organization_id == org_id,
            StockMovement.reference_id == order.id,
            StockMovement.reference_type == "ORDER_CANCEL",
        )
    )
    if already_cancelled:
        return 0.0

    was_finalized_to_sales = db.scalar(
        select(StockMovement.id).where(
            StockMovement.organization_id == org_id,
            StockMovement.reference_id == order.id,
            StockMovement.reference_type == "ORDER_SALE",
        )
    )
    if not was_finalized_to_sales:
        return 0.0

    # Order was already finalized to Sales: restore on-hand stock once
    order_items = db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)).all()
    sale_wh = order_sale_warehouses(db, org_id, order.id)
    total_restored = Decimal("0.0000")
    for oi in order_items:
        qty = Decimal(str(oi.quantity or 0))
        if qty <= Decimal("0"):
            continue
        sb = lock_order_stock_balance(db, org_id, oi.product_variant_id, sale_wh.get(oi.product_variant_id))
        if not sb:
            continue
        opening_on_hand = Decimal(str(sb.quantity_on_hand or 0))
        sb.quantity_on_hand = opening_on_hand + qty
        _recompute_available(sb)
        record_stock_movement(
            db,
            org_id=org_id,
            branch_id=sb.branch_id,
            warehouse_id=sb.warehouse_id,
            variant_id=oi.product_variant_id,
            movement_type="RETURN",
            quantity=qty,
            opening_qty=opening_on_hand,
            closing_qty=Decimal(str(sb.quantity_on_hand or 0)),
            unit_cost=Decimal(str(sb.average_unit_cost or 0)),
            reference_type="ORDER_CANCEL",
            reference_id=order.id,
            notes=f"{order.order_number}: {reason}",
            created_by=actor_id,
        )
        total_restored += qty

    return float(total_restored)


def adjust_order_item_quantity(
    db: Session,
    org_id: str,
    order: Order,
    product_name: str,
    new_qty: Decimal,
    actor_id: str | None = None,
) -> dict[str, float]:
    """Validate and adjust an unfinalized order item's reserved quantity atomically."""
    if new_qty < Decimal("0"):
        raise HTTPException(status_code=400, detail="Quantity cannot be negative.")
    if (order.status or "").upper() in ("DISPATCHED", "OUT_FOR_DELIVERY", "DELIVERED", "RETURNED", "CANCELLED"):
        raise HTTPException(status_code=400, detail=f"Cannot edit item quantities after order is {order.status}.")

    items = db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)).all()
    target_name = product_name.strip().lower()
    oi = next((it for it in items if (it.product_name or "").strip().lower() == target_name), None)
    if not oi:
        oi = next(
            (it for it in items if target_name and target_name in (it.product_name or "").strip().lower()),
            None,
        )
    if not oi:
        raise HTTPException(status_code=404, detail=f"Order item '{product_name}' not found on {order.order_number}.")

    old_qty = Decimal(str(oi.quantity or 0))
    delta = new_qty - old_qty
    if delta == Decimal("0"):
        return {"old_qty": float(old_qty), "new_qty": float(new_qty), "total_amount": float(order.total_amount or 0)}

    resv = db.scalar(
        select(InventoryReservation)
        .where(
            InventoryReservation.organization_id == org_id,
            InventoryReservation.reference_type == "ORDER",
            InventoryReservation.reference_id == order.id,
            InventoryReservation.product_variant_id == oi.product_variant_id,
            InventoryReservation.is_released.is_(False),
        )
        .with_for_update()
        .limit(1)
    )
    sb = lock_order_stock_balance(db, org_id, oi.product_variant_id, resv.warehouse_id if resv else None)
    if sb:
        avail = Decimal(str(sb.quantity_available or 0))
        if delta > Decimal("0") and avail < delta:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient Stock. Available Quantity: {avail}. Requested Quantity: {delta}.",
            )
        sb.quantity_reserved = max(Decimal("0.0000"), Decimal(str(sb.quantity_reserved or 0)) + delta)
        _recompute_available(sb)

    if resv:
        if new_qty <= Decimal("0"):
            resv.quantity = Decimal("0.0000")
            resv.is_released = True
        else:
            resv.quantity = new_qty

    if new_qty <= Decimal("0"):
        db.delete(oi)
    else:
        oi.quantity = new_qty
        oi.picked_quantity = new_qty
        oi.total_amount = (Decimal(str(oi.unit_price or 0)) * new_qty).quantize(Decimal("0.01"))

    db.flush()
    remaining_items = db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)).all()
    if not remaining_items:
        raise HTTPException(status_code=400, detail="Order must have at least one item.")

    new_subtotal = sum((Decimal(str(it.total_amount or 0)) for it in remaining_items), Decimal("0.00"))
    order.subtotal = new_subtotal
    order.total_amount = new_subtotal + Decimal(str(order.tax_amount or 0)) + Decimal(str(order.delivery_charge or 0))

    inv = db.scalar(select(Invoice).where(Invoice.order_id == order.id))
    if inv:
        inv.subtotal = new_subtotal
        inv.total_amount = order.total_amount
        set_invoice_outstanding(db, inv, inv.total_amount - Decimal(str(inv.paid_amount or 0)))

    return {"old_qty": float(old_qty), "new_qty": float(new_qty), "total_amount": float(order.total_amount)}


def execute_stock_split(
    db: Session,
    *,
    org_id: str,
    branch_id: str,
    warehouse_id: str,
    split_no: str,
    src_variant_id: str,
    src_default_cost: Decimal,
    out_qty: Decimal,
    targets: list[dict],
    actor_id: str | None = None,
) -> StockSplitBatch:
    """Atomically execute Split Out + Split In, persist StockSplitBatch/Items, and log StockMovement snapshots."""
    existing_batch = db.scalar(
        select(StockSplitBatch).where(
            StockSplitBatch.organization_id == org_id,
            StockSplitBatch.batch_number == split_no,
        )
    )
    if existing_batch:
        return existing_batch

    src_sb = db.scalar(
        select(StockBalance)
        .where(
            StockBalance.organization_id == org_id,
            StockBalance.product_variant_id == src_variant_id,
        )
        .with_for_update()
        .limit(1)
    )
    src_avail = Decimal(str(src_sb.quantity_available if src_sb and src_sb.quantity_available is not None else 0))
    if not src_sb or src_avail < out_qty:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient Stock. Available Quantity: {src_avail}. Requested Quantity: {out_qty}.",
        )

    src_opening = Decimal(str(src_sb.quantity_on_hand or 0))
    src_sb.quantity_on_hand = max(Decimal("0.0000"), src_opening - out_qty)
    _recompute_available(src_sb)
    src_cost = Decimal(str(src_sb.average_unit_cost or src_default_cost or 0))

    record_stock_movement(
        db,
        org_id=org_id,
        branch_id=src_sb.branch_id or branch_id,
        warehouse_id=src_sb.warehouse_id or warehouse_id,
        variant_id=src_variant_id,
        movement_type="SPLIT",
        quantity=-out_qty,
        opening_qty=src_opening,
        closing_qty=Decimal(str(src_sb.quantity_on_hand or 0)),
        unit_cost=src_cost,
        reference_type="STOCK_SPLIT",
        reference_id=split_no,
        notes=f"Split Out {split_no}",
        created_by=actor_id,
    )

    batch = StockSplitBatch(
        id=str(uuid.uuid4()),
        organization_id=org_id,
        branch_id=src_sb.branch_id or branch_id,
        warehouse_id=src_sb.warehouse_id or warehouse_id,
        batch_number=split_no,
        source_variant_id=src_variant_id,
        source_quantity=out_qty,
        split_date=datetime.now(ZoneInfo("Asia/Kolkata")).date(),
        status="COMPLETED",
    )
    db.add(batch)
    db.flush()

    for tgt in targets:
        tgt_qty = Decimal(str(tgt["qty"]))
        if tgt_qty <= Decimal("0"):
            continue
        tgt_variant_id = tgt["variant_id"]
        eff_cost = Decimal(str(tgt.get("cost_price") or 0))

        tgt_sb = db.scalar(
            select(StockBalance)
            .where(
                StockBalance.organization_id == org_id,
                StockBalance.product_variant_id == tgt_variant_id,
            )
            .with_for_update()
            .limit(1)
        )
        if tgt_sb:
            tgt_opening = Decimal(str(tgt_sb.quantity_on_hand or 0))
            tgt_sb.quantity_on_hand = tgt_opening + tgt_qty
            _recompute_available(tgt_sb)
            tgt_branch = tgt_sb.branch_id or branch_id
            tgt_wh = tgt_sb.warehouse_id or warehouse_id
            tgt_cost = eff_cost if eff_cost > Decimal("0") else Decimal(str(tgt_sb.average_unit_cost or 0))
            if tgt_cost > Decimal("0"):
                tgt_sb.average_unit_cost = tgt_cost
                tgt_sb.total_value = tgt_sb.quantity_on_hand * tgt_cost
        else:
            tgt_opening = Decimal("0.0000")
            tgt_branch = branch_id
            tgt_wh = warehouse_id
            tgt_cost = eff_cost
            db.add(
                StockBalance(
                    id=str(uuid.uuid4()),
                    organization_id=org_id,
                    branch_id=tgt_branch,
                    warehouse_id=tgt_wh,
                    product_variant_id=tgt_variant_id,
                    quantity_on_hand=tgt_qty,
                    quantity_reserved=Decimal("0.0000"),
                    quantity_available=tgt_qty,
                    average_unit_cost=tgt_cost,
                    total_value=tgt_qty * tgt_cost,
                )
            )
        if tgt_cost > Decimal("0"):
            tgt_var = db.get(ProductVariant, tgt_variant_id)
            if tgt_var:
                tgt_var.cost_price = tgt_cost

        db.add(
            StockSplitItem(
                id=str(uuid.uuid4()),
                split_batch_id=batch.id,
                target_variant_id=tgt_variant_id,
                target_quantity=tgt_qty,
            )
        )
        record_stock_movement(
            db,
            org_id=org_id,
            branch_id=tgt_branch,
            warehouse_id=tgt_wh,
            variant_id=tgt_variant_id,
            movement_type="SPLIT",
            quantity=tgt_qty,
            opening_qty=tgt_opening,
            closing_qty=tgt_opening + tgt_qty,
            unit_cost=tgt_cost,
            reference_type="STOCK_SPLIT",
            reference_id=split_no,
            notes=f"Split In {split_no}",
            created_by=actor_id,
        )

    return batch


def compute_closing_stock(
    *,
    opening: Decimal | float | int,
    purchase: Decimal | float | int = 0,
    purchase_return: Decimal | float | int = 0,
    sales: Decimal | float | int = 0,
    sales_return: Decimal | float | int = 0,
    split_in: Decimal | float | int = 0,
    split_out: Decimal | float | int = 0,
) -> Decimal:
    """Exact Closing Stock formula: Opening + Purchase - PurchaseReturn - Sales + SalesReturn + SplitIn - SplitOut."""
    return (
        Decimal(str(opening))
        + Decimal(str(purchase))
        - Decimal(str(purchase_return))
        - Decimal(str(sales))
        + Decimal(str(sales_return))
        + Decimal(str(split_in))
        - Decimal(str(split_out))
    )


def reconcile_organization_inventory(
    db: Session,
    org_id: str,
    actor_id: str | None = None,
) -> dict:
    """Read-only inventory reconciliation checking Closing - Pending = Available, reservation sums, and ledger integrity.

    Never silently overwrites stock quantities; records AuditLog entries for any detected mismatch.
    """
    balances = db.scalars(
        select(StockBalance).where(StockBalance.organization_id == org_id)
    ).all()

    variant_skus = {
        vid: sku
        for vid, sku in db.execute(
            select(ProductVariant.id, ProductVariant.sku)
            .join(Product, ProductVariant.product_id == Product.id)
            .where(Product.organization_id == org_id)
        ).all()
    }

    active_resv_by_variant: dict[str, Decimal] = {}
    for resv in db.scalars(
        select(InventoryReservation).where(
            InventoryReservation.organization_id == org_id,
            InventoryReservation.is_released.is_(False),
        )
    ).all():
        active_resv_by_variant[resv.product_variant_id] = (
            active_resv_by_variant.get(resv.product_variant_id, Decimal("0.0000"))
            + Decimal(str(resv.quantity or 0))
        )

    mismatches: list[dict] = []
    for sb in balances:
        sku = variant_skus.get(sb.product_variant_id, sb.product_variant_id)
        on_hand = Decimal(str(sb.quantity_on_hand or 0))
        reserved = Decimal(str(sb.quantity_reserved or 0))
        available = Decimal(str(sb.quantity_available or 0))

        if on_hand < 0 or reserved < 0 or available < 0:
            mismatches.append({
                "stock_balance_id": sb.id,
                "variant_id": sb.product_variant_id,
                "sku": sku,
                "mismatch_type": "NEGATIVE_BALANCE",
                "expected": ">= 0",
                "actual": f"on_hand={on_hand}, reserved={reserved}, available={available}",
            })

        expected_avail = max(Decimal("0.0000"), on_hand - reserved)
        if abs(expected_avail - available) > Decimal("0.001"):
            mismatches.append({
                "stock_balance_id": sb.id,
                "variant_id": sb.product_variant_id,
                "sku": sku,
                "mismatch_type": "AVAILABLE_FORMULA_MISMATCH",
                "expected": str(expected_avail),
                "actual": str(available),
            })

        expected_resv = active_resv_by_variant.get(sb.product_variant_id, Decimal("0.0000"))
        if abs(expected_resv - reserved) > Decimal("0.001"):
            mismatches.append({
                "stock_balance_id": sb.id,
                "variant_id": sb.product_variant_id,
                "sku": sku,
                "mismatch_type": "RESERVATION_SUM_MISMATCH",
                "expected": str(expected_resv),
                "actual": str(reserved),
            })

    # Verify snapshot math on physical ledger movements that carry opening_quantity & closing_quantity
    physical_types = {"IN", "PURCHASE", "PURCHASE_RETURN", "SALES_FINALIZATION", "RETURN", "SPLIT", "ADJUSTMENT"}
    for mv in db.scalars(
        select(StockMovement).where(
            StockMovement.organization_id == org_id,
            StockMovement.opening_quantity.is_not(None),
            StockMovement.closing_quantity.is_not(None),
        )
    ).all():
        if (mv.movement_type or "").upper() not in physical_types:
            continue
        expected_close = Decimal(str(mv.opening_quantity)) + Decimal(str(mv.quantity))
        actual_close = Decimal(str(mv.closing_quantity))
        if abs(expected_close - actual_close) > Decimal("0.001"):
            mismatches.append({
                "movement_id": mv.id,
                "variant_id": mv.product_variant_id,
                "sku": variant_skus.get(mv.product_variant_id, mv.product_variant_id),
                "mismatch_type": "LEDGER_SNAPSHOT_MISMATCH",
                "expected": str(expected_close),
                "actual": str(actual_close),
            })

    for mm in mismatches:
        db.add(
            AuditLog(
                id=str(uuid.uuid4()),
                organization_id=org_id,
                user_id=actor_id,
                action="INVENTORY_RECONCILIATION_MISMATCH",
                entity_type="StockBalance",
                entity_id=str(mm.get("stock_balance_id") or mm.get("movement_id") or org_id),
                new_values=mm,
            )
        )
    if mismatches:
        db.flush()

    return {
        "status": "MISMATCH_FOUND" if mismatches else "HEALTHY",
        "checked_skus": len(balances),
        "mismatch_count": len(mismatches),
        "mismatches": mismatches,
    }


def broadcast_inventory_updates_sync(
    db: Session,
    org_id: str,
    branch_id: str | None,
    event_type: str,
    variant_ids: list[str] | set[str],
    summary: str,
    actor_id: str | None = None,
    extra_data: dict[str, Any] | None = None,
) -> None:
    """Invalidate inventory caches, query committed StockBalance snapshots, and broadcast over WebSocket."""
    invalidate_inventory_caches(org_id)
    vids = [v for v in set(variant_ids) if v]
    if not vids:
        return
    try:
        from app.core.websocket_manager import ws_manager

        stmt = (
            select(StockBalance, ProductVariant.product_id, ProductVariant.sku)
            .join(ProductVariant, StockBalance.product_variant_id == ProductVariant.id)
            .where(
                StockBalance.organization_id == org_id,
                StockBalance.product_variant_id.in_(vids),
            )
        )
        if branch_id:
            stmt = stmt.where(StockBalance.branch_id == branch_id)

        rows = db.execute(stmt).all()
        agg: dict[str, dict[str, Any]] = {}
        for sb, product_id, sku in rows:
            vid = sb.product_variant_id
            entry = agg.setdefault(
                vid,
                {
                    "product_id": product_id,
                    "product_variant_id": vid,
                    "sku": sku,
                    "branch_id": branch_id or sb.branch_id,
                    "closing_stock": 0.0,
                    "reserved_stock": 0.0,
                    "available_stock": 0.0,
                },
            )
            on_hand = float(sb.quantity_on_hand or 0)
            reserved = float(sb.quantity_reserved or 0)
            entry["closing_stock"] = round(entry["closing_stock"] + on_hand, 4)
            entry["reserved_stock"] = round(entry["reserved_stock"] + reserved, 4)
            entry["available_stock"] = max(
                0.0, round(entry["closing_stock"] - entry["reserved_stock"], 4)
            )

        payload_data: dict[str, Any] = {"items": list(agg.values())}
        if extra_data:
            payload_data.update(extra_data)

        ws_manager.broadcast_event_sync(
            event_type=event_type,
            organization_id=org_id,
            branch_id=branch_id or "",
            summary=summary,
            data=payload_data,
            source_user_id=actor_id,
        )
    except Exception:
        pass
