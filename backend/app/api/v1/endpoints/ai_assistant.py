"""Deterministic In-Code ERP Personal Assistant (Zero External LLM / Zero Cloud Calls).

Supports all-time queries by default (no forced 'today' filter unless requested),
dynamic Metric x Dimension queries across Orders, Profit, Customers, SKUs, CRMs,
Vehicles, Trips, Expenses, Returns, Collection, Stock, plus universal DB search.
"""

from __future__ import annotations

import json
import re
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.api.v1.endpoints.admin_modules import (
    _extract_delivery_note_tag,
    _resolve_inventory_branch_scope,
    require_admin_user,
)
from app.database.dependencies import AuthContext, get_current_user
from app.database.session import get_db
from app.models import (
    Customer,
    CustomerAddress,
    DeliveryTrip,
    Expense,
    Invoice,
    Order,
    OrderItem,
    Product,
    ProductTaxConfiguration,
    ProductVariant,
    PurchaseOrder,
    SalesReturn,
    StockBalance,
    StockMovement,
    Supplier,
    Vehicle,
    VehicleSettlementDenomination,
)

router = APIRouter(prefix="/admin/ai-assistant", tags=["AI Assistant"])
IST = ZoneInfo("Asia/Kolkata")

MONTH_MAP = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}

STOP_WORDS = {
    "what", "is", "the", "are", "was", "were", "how", "much", "many", "show", "me",
    "tell", "find", "search", "get", "give", "list", "all", "total", "our", "my",
    "for", "of", "in", "on", "at", "by", "to", "from", "with", "without", "and",
    "or", "a", "an", "please", "can", "you", "do", "we", "have", "has", "did",
    "about", "detail", "details", "info", "information", "check", "who", "which",
}


class AiQueryPayload(BaseModel):
    question: str = Field(..., min_length=1, max_length=500)


def _to_ist_date(dt_val: datetime | None, fallback: date | None) -> date | None:
    if dt_val is None:
        return fallback
    dt_ist = dt_val.astimezone(IST) if dt_val.tzinfo else dt_val.replace(tzinfo=UTC).astimezone(IST)
    return dt_ist.date()


def _fmt_inr(val: float) -> str:
    sign = "-" if val < 0 else ""
    v = round(abs(val), 2)
    return f"{sign}₹{v:,.2f}" if v % 1 else f"{sign}₹{int(v):,}"


def _parse_single_date(text: str, today: date) -> date | None:
    t = text.strip().lower()
    if t == "today":
        return today
    if t == "yesterday":
        return today - timedelta(days=1)

    m_iso = re.search(r"\b(20\d{2})-(\d{1,2})-(\d{1,2})\b", t)
    if m_iso:
        try:
            return date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
        except ValueError:
            pass

    m_dmy = re.search(r"\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b", t)
    if m_dmy:
        try:
            return date(int(m_dmy.group(3)), int(m_dmy.group(2)), int(m_dmy.group(1)))
        except ValueError:
            pass

    m_md = re.search(
        r"\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(20\d{2}))?\b",
        t,
    )
    if m_md:
        mon = MONTH_MAP[m_md.group(1)]
        day = int(m_md.group(2))
        yr = int(m_md.group(3)) if m_md.group(3) else today.year
        try:
            return date(yr, mon, day)
        except ValueError:
            pass

    m_dm = re.search(
        r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s*,?\s*(20\d{2}))?\b",
        t,
    )
    if m_dm:
        day = int(m_dm.group(1))
        mon = MONTH_MAP[m_dm.group(2)]
        yr = int(m_dm.group(3)) if m_dm.group(3) else today.year
        try:
            return date(yr, mon, day)
        except ValueError:
            pass

    return None


def _parse_date_range(question: str, today: date) -> tuple[date | None, date | None, str]:
    """Return (d_from, d_to, label). Only filters by date if user explicitly mentions a date."""
    q = question.lower()

    if "today" in q:
        return today, today, f"Today ({today.strftime('%d %b %Y')})"
    if "yesterday" in q and "to" not in q:
        y = today - timedelta(days=1)
        return y, y, f"Yesterday ({y.strftime('%d %b %Y')})"
    if "last 7 days" in q or "past 7 days" in q or "this week" in q:
        d_from = today - timedelta(days=6)
        return d_from, today, f"Last 7 Days ({d_from.strftime('%d %b')} – {today.strftime('%d %b %Y')})"
    if "this month" in q:
        d_from = today.replace(day=1)
        return d_from, today, f"This Month ({d_from.strftime('%d %b')} – {today.strftime('%d %b %Y')})"
    if "last month" in q:
        first_this = today.replace(day=1)
        last_prev = first_this - timedelta(days=1)
        first_prev = last_prev.replace(day=1)
        return first_prev, last_prev, f"Last Month ({first_prev.strftime('%d %b')} – {last_prev.strftime('%d %b %Y')})"

    m_range = re.split(r"\b(?:to|and|-)\b", q, maxsplit=1)
    if len(m_range) == 2:
        d1 = _parse_single_date(m_range[0], today)
        d2 = _parse_single_date(m_range[1], today)
        if d1 and d2:
            if d1 > d2:
                d1, d2 = d2, d1
            return d1, d2, f"{d1.strftime('%d %b %Y')} – {d2.strftime('%d %b %Y')}"

    single = _parse_single_date(q, today)
    if single:
        return single, single, single.strftime("%d %b %Y")

    return None, None, "All Data (Database)"


def _in_date_range(d_val: date | None, d_from: date | None, d_to: date | None) -> bool:
    if d_from is None or d_to is None:
        return True
    return bool(d_val and d_from <= d_val <= d_to)


def _extract_search_terms(question: str) -> list[str]:
    cleaned = re.sub(r"[^a-zA-Z0-9\s-]", " ", question).lower()
    tokens = [t.strip("-") for t in cleaned.split() if len(t.strip("-")) >= 2]
    return [t for t in tokens if t not in STOP_WORDS and t not in MONTH_MAP]


def _detect_intent(question: str) -> str:
    q = question.lower().strip()
    if re.fullmatch(r"(hi+|hello+|hey+|hlo|namaste|good\s+(morning|afternoon|evening)|thanks?|thank\s+you|ok|okay|who\s+are\s+you|what\s+can\s+you\s+do)[!?. ]*", q):
        return "greeting"
    if re.search(r"\b(ord|inv)-\d+\b", q):
        return "order_or_invoice_lookup"
    if any(w in q for w in ("settlement", "settlements")):
        return "settlement"
    if any(w in q for w in ("purchase", "purchases", "bought", "vendor", "supplier", "grn", "purchase order")):
        return "purchases"
    if re.search(r"\bka\d{2}[a-z]{1,2}\d{3,4}\b", q) or any(
        w in q for w in ("vehicle", "trip", "fuel", "diesel", "toll", "driver", "allowance", "gaadi")
    ):
        return "vehicle_trip"
    if any(w in q for w in ("return", "loss", "lost", "damage", "shortage")):
        return "returns_loss"
    if any(w in q for w in ("expense", "expenses", "spent", "spend", "rent", "repair", "salary")):
        return "expenses"
    if any(w in q for w in ("cash", "qr", "upi", "collection", "collected", "denomination", "short", "excess")):
        return "collection"
    if any(w in q for w in ("crm", "staff", "telecaller", "dhruthi", "pushpa", "arun", "shilpa", "prashant", "mahalaxmi", "vijaykumar")):
        return "crm_performance"
    if any(w in q for w in ("top sku", "top product", "top item", "best selling", "most sold", "selling sku", "selling product")):
        return "top_skus"
    if any(w in q for w in ("stock", "inventory", "low stock", "out of stock", "opening")):
        return "stock_skus"
    if any(w in q for w in ("top customer", "best customer", "customer", "customers", "shop", "shops", "route", "village")):
        return "customers_query"
    if any(w in q for w in ("pending", "packed", "dispatched", "cancelled", "order count", "how many order", "orders status")):
        return "orders_status"
    if any(w in q for w in ("profit", "p&l", "pnl", "margin", "earning", "munafa", "fayda", "sales", "revenue", "turnover", "gst", "billed")):
        return "profit_sales"
    return "universal_search"


def _query_profit_and_sales(
    db: Session,
    org_id: str,
    eff_branch_id: str | None,
    allowed_branches: list[str] | None,
    d_from: date | None,
    d_to: date | None,
) -> dict[str, Any]:
    stmt = select(Order).where(
        Order.organization_id == org_id,
        Order.status.in_(["DELIVERED", "COMPLETED", "delivered", "completed"]),
    )
    if eff_branch_id:
        stmt = stmt.where(Order.branch_id == eff_branch_id)
    elif allowed_branches:
        stmt = stmt.where(Order.branch_id.in_(allowed_branches))
    orders = db.scalars(stmt).all()

    matched_orders = [
        o for o in orders
        if _in_date_range(_to_ist_date(o.delivered_at or o.dispatched_at, o.order_date), d_from, d_to)
    ]

    order_ids = [o.id for o in matched_orders]
    ret_by_order: dict[str, float] = {}
    items_by_order: dict[str, list[OrderItem]] = {}
    variant_ids: set[str] = set()

    if order_ids:
        for oid, r_amt in db.execute(
            select(SalesReturn.order_id, SalesReturn.total_amount).where(
                SalesReturn.organization_id == org_id,
                SalesReturn.order_id.in_(order_ids),
            )
        ).all():
            if oid and r_amt:
                ret_by_order[oid] = ret_by_order.get(oid, 0.0) + float(r_amt)

        for oi in db.scalars(select(OrderItem).where(OrderItem.order_id.in_(order_ids))).all():
            items_by_order.setdefault(oi.order_id, []).append(oi)
            if oi.product_variant_id:
                variant_ids.add(oi.product_variant_id)

    variant_map: dict[str, ProductVariant] = {}
    tax_by_prod: dict[str, float] = {}
    if variant_ids:
        for v in db.scalars(select(ProductVariant).where(ProductVariant.id.in_(list(variant_ids)))).all():
            variant_map[v.id] = v
        prod_ids = list({v.product_id for v in variant_map.values() if v.product_id})
        if prod_ids:
            prods = db.scalars(select(Product).where(Product.id.in_(prod_ids))).all()
            tc_ids = list({p.tax_config_id for p in prods if p.tax_config_id})
            tc_map: dict[str, float] = {}
            if tc_ids:
                for tc in db.scalars(select(ProductTaxConfiguration).where(ProductTaxConfiguration.id.in_(tc_ids))).all():
                    raw_r = float(tc.tax_rate or 0)
                    tc_map[tc.id] = raw_r / 100.0 if raw_r > 100 else raw_r
            for p in prods:
                if p.tax_config_id and p.tax_config_id in tc_map:
                    tax_by_prod[p.id] = tc_map[p.tax_config_id]

    sales_excl_gst = 0.0
    gst_total = 0.0
    cogs_excl_gst = 0.0
    delivered_count = 0

    for o in matched_orders:
        o_sales_excl = 0.0
        o_tax = 0.0
        o_cogs_excl = 0.0
        for oi in items_by_order.get(o.id, []):
            var = variant_map.get(oi.product_variant_id) if oi.product_variant_id else None
            raw_gst = tax_by_prod.get(var.product_id, float(oi.tax_rate or 0)) if var else float(oi.tax_rate or 0)
            gst_r = raw_gst / 100.0 if raw_gst > 100 else raw_gst
            qty = float(oi.quantity or 0)
            price = float(oi.unit_price or 0)
            cost = float(var.cost_price or 0) if var and var.cost_price is not None else round(price * 0.85, 2)
            line_incl = float(oi.total_amount or (qty * price))
            base = line_incl / (1.0 + gst_r / 100.0) if gst_r > 0 else line_incl
            o_sales_excl += base
            o_tax += line_incl - base
            o_cogs_excl += (qty * cost) / (1.0 + gst_r / 100.0) if gst_r > 0 else (qty * cost)

        ret_amt = ret_by_order.get(o.id, 0.0)
        gross_incl = o_sales_excl + o_tax
        if ret_amt > 0 and gross_incl > 0:
            keep = max(0.0, 1.0 - min(1.0, ret_amt / gross_incl))
            o_sales_excl *= keep
            o_tax *= keep
            o_cogs_excl *= keep
        if o_sales_excl > 0 or ret_amt == 0:
            delivered_count += 1
        sales_excl_gst += o_sales_excl
        gst_total += o_tax
        cogs_excl_gst += o_cogs_excl

    trip_stmt = select(DeliveryTrip).where(DeliveryTrip.organization_id == org_id)
    if eff_branch_id:
        trip_stmt = trip_stmt.where(DeliveryTrip.branch_id == eff_branch_id)
    if d_from and d_to:
        trip_stmt = trip_stmt.where(DeliveryTrip.trip_date >= d_from, DeliveryTrip.trip_date <= d_to)
    trip_exp = sum(
        float(t.fuel_expense or 0) + float(t.toll_expense or 0) + float(t.driver_allowance or 0)
        for t in db.scalars(trip_stmt).all()
    )

    exp_stmt = select(Expense).where(Expense.organization_id == org_id)
    if eff_branch_id:
        exp_stmt = exp_stmt.where(Expense.branch_id == eff_branch_id)
    if d_from and d_to:
        exp_stmt = exp_stmt.where(Expense.expense_date >= d_from, Expense.expense_date <= d_to)
    other_exp = sum(float(e.total_amount or e.amount or 0) for e in db.scalars(exp_stmt).all())

    gross_profit = sales_excl_gst - cogs_excl_gst
    net_profit = gross_profit - (trip_exp + other_exp)
    return {
        "orders": delivered_count,
        "sales_excl_gst": round(sales_excl_gst, 2),
        "gst": round(gst_total, 2),
        "sales_incl_gst": round(sales_excl_gst + gst_total, 2),
        "cogs_excl_gst": round(cogs_excl_gst, 2),
        "gross_profit": round(gross_profit, 2),
        "trip_expenses": round(trip_exp, 2),
        "other_expenses": round(other_exp, 2),
        "net_profit": round(net_profit, 2),
        "profit_with_gst": round(net_profit + gst_total, 2),
    }


def _query_vehicle_trips(
    db: Session, org_id: str, eff_branch_id: str | None, d_from: date | None, d_to: date | None, vehicle_filter: str | None
) -> dict[str, Any]:
    vehs = {v.id: v.vehicle_number for v in db.scalars(select(Vehicle).where(Vehicle.organization_id == org_id)).all()}
    trip_stmt = select(DeliveryTrip).where(DeliveryTrip.organization_id == org_id)
    if eff_branch_id:
        trip_stmt = trip_stmt.where(DeliveryTrip.branch_id == eff_branch_id)
    if d_from and d_to:
        trip_stmt = trip_stmt.where(DeliveryTrip.trip_date >= d_from, DeliveryTrip.trip_date <= d_to)
    trips = db.scalars(trip_stmt).all()

    exp_stmt = select(Expense).where(Expense.organization_id == org_id)
    if eff_branch_id:
        exp_stmt = exp_stmt.where(Expense.branch_id == eff_branch_id)
    if d_from and d_to:
        exp_stmt = exp_stmt.where(Expense.expense_date >= d_from, Expense.expense_date <= d_to)
    exps = db.scalars(exp_stmt).all()

    by_veh: dict[str, dict[str, Any]] = {}
    for t in trips:
        vno = (vehs.get(t.vehicle_id) or "UNASSIGNED").upper()
        if vehicle_filter and vno != vehicle_filter.upper():
            continue
        row = by_veh.setdefault(vno, {"vehicle": vno, "trips": 0, "fuel": 0.0, "toll": 0.0, "allowance": 0.0, "veh_exp": 0.0})
        row["trips"] += 1
        row["fuel"] += float(t.fuel_expense or 0)
        row["toll"] += float(t.toll_expense or 0)
        row["allowance"] += float(t.driver_allowance or 0)

    for e in exps:
        v_tag = _extract_delivery_note_tag(e.description, "VEH")
        if not v_tag:
            continue
        vno = v_tag.strip().upper()
        if vehicle_filter and vno != vehicle_filter.upper():
            continue
        row = by_veh.setdefault(vno, {"vehicle": vno, "trips": 0, "fuel": 0.0, "toll": 0.0, "allowance": 0.0, "veh_exp": 0.0})
        row["veh_exp"] += float(e.total_amount or e.amount or 0)

    rows = [{**r, "total_paid": round(r["fuel"] + r["toll"] + r["allowance"] + r["veh_exp"], 2)} for _, r in sorted(by_veh.items())]
    return {
        "rows": rows,
        "total_trips": sum(r["trips"] for r in rows),
        "total_trip_cost": round(sum(r["fuel"] + r["toll"] + r["allowance"] for r in rows), 2),
        "total_veh_exp": round(sum(r["veh_exp"] for r in rows), 2),
        "total_paid": round(sum(r["total_paid"] for r in rows), 2),
    }


def _query_returns_and_loss(
    db: Session, org_id: str, eff_branch_id: str | None, d_from: date | None, d_to: date | None
) -> dict[str, Any]:
    stmt = (
        select(SalesReturn.total_amount, SalesReturn.return_date, Order.order_date, Order.dispatched_at)
        .join(Order, SalesReturn.order_id == Order.id)
        .where(SalesReturn.organization_id == org_id)
    )
    if d_from and d_to:
        stmt = stmt.where(SalesReturn.return_date >= d_from, SalesReturn.return_date <= d_to)
    rets = db.execute(stmt).all()

    same_day_ret = 0.0
    old_ret = 0.0
    for r_amt, r_date, o_date, dsp_at in rets:
        amt = float(r_amt or 0)
        if _to_ist_date(dsp_at, o_date) == r_date:
            same_day_ret += amt
        else:
            old_ret += amt

    canc_stmt = select(Order).where(Order.organization_id == org_id, Order.status.in_(["CANCELLED", "cancelled"]))
    if eff_branch_id:
        canc_stmt = canc_stmt.where(Order.branch_id == eff_branch_id)
    if d_from and d_to:
        canc_stmt = canc_stmt.where(Order.order_date >= d_from, Order.order_date <= d_to)
    cancelled_orders = db.scalars(canc_stmt).all()
    return {
        "return_count": len(rets),
        "same_day_return": round(same_day_ret, 2),
        "old_return": round(old_ret, 2),
        "total_return": round(same_day_ret + old_ret, 2),
        "cancelled_count": len(cancelled_orders),
        "cancelled_amount": round(sum(float(o.total_amount or 0) for o in cancelled_orders), 2),
    }


def _query_expenses(
    db: Session, org_id: str, eff_branch_id: str | None, d_from: date | None, d_to: date | None
) -> dict[str, Any]:
    stmt = select(Expense).where(Expense.organization_id == org_id)
    if eff_branch_id:
        stmt = stmt.where(Expense.branch_id == eff_branch_id)
    if d_from and d_to:
        stmt = stmt.where(Expense.expense_date >= d_from, Expense.expense_date <= d_to)
    exps = db.scalars(stmt).all()
    by_cat: dict[str, float] = {}
    for e in exps:
        cat = _extract_delivery_note_tag(e.description, "CAT") or "General"
        by_cat[cat] = by_cat.get(cat, 0.0) + float(e.total_amount or e.amount or 0)
    top_cats = sorted(by_cat.items(), key=lambda x: x[1], reverse=True)
    return {"count": len(exps), "total": round(sum(by_cat.values()), 2), "categories": top_cats[:6]}


def _query_top_skus(
    db: Session, org_id: str, eff_branch_id: str | None, d_from: date | None, d_to: date | None
) -> list[dict[str, Any]]:
    stmt = select(Order).where(
        Order.organization_id == org_id,
        Order.status.in_(["DELIVERED", "COMPLETED", "delivered", "completed"]),
    )
    if eff_branch_id:
        stmt = stmt.where(Order.branch_id == eff_branch_id)
    orders = [
        o for o in db.scalars(stmt).all()
        if _in_date_range(_to_ist_date(o.delivered_at or o.dispatched_at, o.order_date), d_from, d_to)
    ]
    if not orders:
        return []
    oids = [o.id for o in orders]
    sku_map: dict[str, dict[str, Any]] = {}
    for oi in db.scalars(select(OrderItem).where(OrderItem.order_id.in_(oids))).all():
        name = oi.product_name or oi.sku or "Item"
        entry = sku_map.setdefault(name, {"name": name, "qty": 0.0, "sales": 0.0})
        entry["qty"] += float(oi.quantity or 0)
        entry["sales"] += float(oi.total_amount or (float(oi.quantity or 0) * float(oi.unit_price or 0)))
    return sorted(sku_map.values(), key=lambda x: x["sales"], reverse=True)[:6]


def _query_crm_performance(
    db: Session, org_id: str, eff_branch_id: str | None, d_from: date | None, d_to: date | None, question: str
) -> list[dict[str, Any]]:
    stmt = select(Order).where(
        Order.organization_id == org_id,
        Order.status.notin_(["CANCELLED", "cancelled"]),
    )
    if eff_branch_id:
        stmt = stmt.where(Order.branch_id == eff_branch_id)
    orders = [o for o in db.scalars(stmt).all() if _in_date_range(o.order_date, d_from, d_to)]
    by_crm: dict[str, dict[str, Any]] = {}
    for o in orders:
        crm = "Staff"
        if o.notes:
            try:
                parsed = json.loads(o.notes)
                if isinstance(parsed, dict) and parsed.get("by"):
                    crm = str(parsed["by"]).strip()
            except Exception:
                pass
        row = by_crm.setdefault(crm, {"crm": crm, "orders": 0, "sales": 0.0})
        row["orders"] += 1
        row["sales"] += float(o.total_amount or 0)
    rows = sorted(by_crm.values(), key=lambda x: x["sales"], reverse=True)
    q_low = question.lower()
    matched = [r for r in rows if r["crm"].lower().split()[0] in q_low]
    return matched if matched else rows[:6]


def _query_customers(
    db: Session, org_id: str, eff_branch_id: str | None, d_from: date | None, d_to: date | None, question: str
) -> dict[str, Any]:
    c_stmt = select(Customer).options(joinedload(Customer.addresses)).where(Customer.organization_id == org_id, Customer.is_active == True)
    if eff_branch_id:
        c_stmt = c_stmt.where(or_(Customer.branch_id.is_(None), Customer.branch_id == eff_branch_id))
    total_custs = db.scalars(c_stmt).unique().all()

    o_stmt = select(Order).where(Order.organization_id == org_id, Order.status.in_(["DELIVERED", "COMPLETED", "delivered", "completed"]))
    if eff_branch_id:
        o_stmt = o_stmt.where(Order.branch_id == eff_branch_id)
    orders = [o for o in db.scalars(o_stmt).all() if _in_date_range(_to_ist_date(o.delivered_at or o.dispatched_at, o.order_date), d_from, d_to)]

    sales_by_cid: dict[str, float] = {}
    cnt_by_cid: dict[str, int] = {}
    for o in orders:
        if o.customer_id:
            sales_by_cid[o.customer_id] = sales_by_cid.get(o.customer_id, 0.0) + float(o.total_amount or 0)
            cnt_by_cid[o.customer_id] = cnt_by_cid.get(o.customer_id, 0) + 1

    cname = {c.id: (c.company_name or c.display_name) for c in total_custs}
    top_custs = [
        {"name": cname.get(cid, "Customer"), "orders": cnt_by_cid[cid], "sales": round(amt, 2)}
        for cid, amt in sorted(sales_by_cid.items(), key=lambda x: x[1], reverse=True)[:5]
    ]
    return {"total_customers": len(total_custs), "top_customers": top_custs}


def _query_orders_status(
    db: Session, org_id: str, eff_branch_id: str | None, d_from: date | None, d_to: date | None
) -> dict[str, Any]:
    stmt = select(Order).where(Order.organization_id == org_id)
    if eff_branch_id:
        stmt = stmt.where(Order.branch_id == eff_branch_id)
    orders = [o for o in db.scalars(stmt).all() if _in_date_range(o.order_date, d_from, d_to)]
    by_st: dict[str, tuple[int, float]] = {}
    for o in orders:
        st = (o.status or "unknown").lower()
        cnt, tot = by_st.get(st, (0, 0.0))
        by_st[st] = (cnt + 1, tot + float(o.total_amount or 0))
    return {"total": len(orders), "by_status": by_st}


def _query_order_or_invoice_lookup(db: Session, org_id: str, token: str) -> dict[str, Any] | None:
    o: Order | None = None
    if token.startswith("INV-"):
        inv = db.scalar(select(Invoice).where(Invoice.organization_id == org_id, Invoice.invoice_number == token))
        if inv and inv.order_id:
            o = db.scalar(select(Order).where(Order.id == inv.order_id))
    else:
        o = db.scalar(
            select(Order).where(
                Order.organization_id == org_id,
                or_(Order.order_number == token, Order.order_number == f"{token}-B"),
            )
        )
    if not o:
        return None
    cust = db.scalar(select(Customer).where(Customer.id == o.customer_id)) if o.customer_id else None
    inv = db.scalar(select(Invoice).where(Invoice.order_id == o.id))
    ret_amt = db.scalar(select(func.coalesce(func.sum(SalesReturn.total_amount), 0)).where(SalesReturn.order_id == o.id)) or 0
    return {
        "order_no": (o.order_number or "").replace("-B", ""),
        "invoice_no": inv.invoice_number if inv else "—",
        "status": o.status,
        "order_date": o.order_date.isoformat() if o.order_date else "—",
        "customer": (cust.company_name or cust.display_name) if cust else (o.shipping_recipient_name or "—"),
        "vehicle": _extract_delivery_note_tag(o.delivery_notes, "VEH") or "—",
        "total_amount": round(float(o.total_amount or 0), 2),
        "return_amount": round(float(ret_amt), 2),
    }


def _universal_db_search(db: Session, org_id: str, terms: list[str]) -> dict[str, Any]:
    """Search Customers, Villages/Routes, Products, Orders, and Vehicles for any keyword."""
    if not terms:
        return {"hits": [], "metrics": []}
    pat = f"%{terms[0]}%"
    metrics: list[dict[str, str]] = []
    summaries: list[str] = []

    custs = db.scalars(
        select(Customer)
        .options(joinedload(Customer.addresses))
        .where(
            Customer.organization_id == org_id,
            or_(Customer.display_name.ilike(pat), Customer.company_name.ilike(pat), Customer.first_name.ilike(pat), Customer.phone.ilike(pat)),
        )
        .limit(5)
    ).unique().all()
    if custs:
        summaries.append(f"**{len(custs)}+ customer(s)** matching `{terms[0]}`")
        for c in custs[:3]:
            v = c.addresses[0].city if c.addresses else "—"
            metrics.append({"label": f"Customer ({v})", "value": c.company_name or c.display_name})

    addrs = db.scalars(
        select(CustomerAddress).where(or_(CustomerAddress.city.ilike(pat), CustomerAddress.address_line2.ilike(pat))).limit(50)
    ).all()
    if addrs:
        summaries.append(f"**{len(addrs)}** customer address(es) in `{terms[0]}`")
        metrics.append({"label": f"Locations matching {terms[0]}", "value": f"{len(addrs)} customers"})

    prods = db.scalars(
        select(Product).where(Product.organization_id == org_id, or_(Product.name.ilike(pat), Product.code.ilike(pat))).limit(5)
    ).all()
    if prods:
        summaries.append(f"**{len(prods)}+ SKU(s)** matching `{terms[0]}`")
        for p in prods[:3]:
            var = db.scalar(select(ProductVariant).where(ProductVariant.product_id == p.id))
            price_str = _fmt_inr(float(var.selling_price or 0)) if var else "—"
            metrics.append({"label": p.name[:24], "value": f"Sell {price_str}"})

    return {"summaries": summaries, "metrics": metrics[:8]}


@router.post("/query", dependencies=[Depends(require_admin_user)])
def ask_erp_ai_assistant(
    payload: AiQueryPayload,
    x_branch_id: str | None = Header(None, alias="X-Branch-ID"),
    current_user: AuthContext = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Answer any admin ERP question directly from live PostgreSQL data."""
    question = payload.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty")

    org_id = current_user.organization_id
    eff_branch_id, allowed_branches = _resolve_inventory_branch_scope(current_user, None, x_branch_id)
    today = datetime.now(IST).date()
    d_from, d_to, period_label = _parse_date_range(question, today)
    intent = _detect_intent(question)

    q_low = question.lower()
    include_gst = any(w in q_low for w in ("with gst", "incl gst", "including gst"))
    veh_match = re.search(r"\b(KA\d{2}[A-Z]{1,2}\d{3,4})\b", question, re.IGNORECASE)
    ord_inv_match = re.search(r"\b((?:ORD|INV)-\d+)\b", question, re.IGNORECASE)

    if intent == "greeting":
        return {
            "intent": intent,
            "period": "PK AI ERP Brain",
            "answer": "Hi! I'm your **in-house PostgreSQL ERP Assistant**. Ask me anything — today's profit, today's purchase, opening/out-of-stock SKUs, vehicle settlement, top customers, CRM sales, vehicle trips, expenses, or search any customer/SKU/order.",
            "metrics": [],
            "suggestions": ["What is our total profit?", "What is today's purchase?", "Out of stock products", "Vehicle settlement summary", "Top 5 selling SKUs"],
        }

    if intent == "purchases":
        stmt = (
            select(PurchaseOrder, Supplier.company_name)
            .outerjoin(Supplier, PurchaseOrder.supplier_id == Supplier.id)
            .where(
                PurchaseOrder.organization_id == org_id,
                func.upper(PurchaseOrder.status) != "DELETED",
            )
            .order_by(PurchaseOrder.po_date.desc(), PurchaseOrder.created_at.desc())
        )
        if eff_branch_id:
            stmt = stmt.where(PurchaseOrder.branch_id == eff_branch_id)
        if d_from and d_to:
            stmt = stmt.where(PurchaseOrder.po_date >= d_from, PurchaseOrder.po_date <= d_to)
        rows = db.execute(stmt).all()
        terms = [t for t in _extract_search_terms(question) if t not in {"purchase", "purchases", "bought", "vendor", "supplier", "grn", "today", "todays", "yesterday"}]
        if terms:
            filtered = [(po, sname) for po, sname in rows if any(t in (sname or "").lower() or t in (po.po_number or "").lower() for t in terms)]
            if filtered:
                rows = filtered
        tot_amt = round(sum(float(po.total_amount or 0) for po, _ in rows), 2)
        tot_sub = round(sum(float(po.subtotal or 0) for po, _ in rows), 2)
        tot_tax = round(sum(float(po.tax_amount or 0) for po, _ in rows), 2)
        metrics = [
            {"label": "Purchase Total", "value": _fmt_inr(tot_amt)},
            {"label": "Invoices", "value": str(len(rows))},
            {"label": "Taxable", "value": _fmt_inr(tot_sub)},
            {"label": "GST", "value": _fmt_inr(tot_tax)},
        ]
        for po, sname in rows[:5]:
            metrics.append({"label": f"{po.po_number} ({(sname or 'Vendor')[:16]})", "value": _fmt_inr(float(po.total_amount or 0))})
        return {
            "intent": intent,
            "period": period_label,
            "answer": f"For **{period_label}**: **{len(rows)}** purchase invoice(s) totaling **{_fmt_inr(tot_amt)}** (Taxable **{_fmt_inr(tot_sub)}**, GST **{_fmt_inr(tot_tax)}**).",
            "metrics": metrics,
            "suggestions": ["What is our total profit?", "Out of stock products", "Vehicle settlement summary"],
        }

    if intent == "settlement":
        stmt = select(Order).where(
            Order.organization_id == org_id,
            func.upper(Order.status).in_(["DELIVERED", "COMPLETED", "RETURNED", "RETURN"]),
        )
        if eff_branch_id:
            stmt = stmt.where(Order.branch_id == eff_branch_id)
        elif allowed_branches:
            stmt = stmt.where(Order.branch_id.in_(allowed_branches))
        orders_all = db.scalars(stmt).all()
        matched_orders = []
        for o in orders_all:
            d_day = _to_ist_date(o.delivered_at or o.updated_at, o.order_date)
            if _in_date_range(d_day, d_from, d_to):
                matched_orders.append(o)
        order_ids = [o.id for o in matched_orders]
        ret_by_oid: dict[str, float] = {}
        if order_ids:
            for oid, r_sum in db.execute(
                select(SalesReturn.order_id, func.coalesce(func.sum(SalesReturn.total_amount), 0))
                .where(SalesReturn.organization_id == org_id, SalesReturn.order_id.in_(order_ids))
                .group_by(SalesReturn.order_id)
            ).all():
                if oid:
                    ret_by_oid[oid] = float(r_sum or 0)
        by_veh: dict[str, dict[str, float]] = {}
        tot_inv = 0.0
        tot_ret = 0.0
        for o in matched_orders:
            v_no = _extract_delivery_note_tag(o.delivery_notes, "VEH") or "Unassigned"
            amt = float(o.total_amount or 0)
            ret = amt if (o.status or "").upper() in ("RETURNED", "RETURN") else ret_by_oid.get(o.id, 0.0)
            tot_inv += amt
            tot_ret += ret
            ent = by_veh.setdefault(v_no, {"orders": 0.0, "net": 0.0})
            ent["orders"] += 1
            ent["net"] += max(0.0, amt - ret)
        denom_stmt = select(VehicleSettlementDenomination).where(VehicleSettlementDenomination.organization_id == org_id)
        if d_from and d_to:
            denom_stmt = denom_stmt.where(VehicleSettlementDenomination.settlement_date >= d_from, VehicleSettlementDenomination.settlement_date <= d_to)
        denoms = db.scalars(denom_stmt).all()
        cash_counted = round(sum(float(d.cash_total or 0) for d in denoms), 2)
        qr_collected = round(sum(float(d.qr_total or 0) for d in denoms), 2)
        net_due = round(max(0.0, tot_inv - tot_ret), 2)
        metrics = [
            {"label": "Net Settlement", "value": _fmt_inr(net_due)},
            {"label": "Invoice Amt", "value": _fmt_inr(tot_inv)},
            {"label": "Returns", "value": _fmt_inr(tot_ret)},
            {"label": "Cash + QR Counted", "value": _fmt_inr(cash_counted + qr_collected)},
        ]
        for v_no, v_info in sorted(by_veh.items(), key=lambda x: x[1]["net"], reverse=True)[:5]:
            metrics.append({"label": f"{v_no} ({int(v_info['orders'])} ord)", "value": _fmt_inr(v_info["net"])})
        return {
            "intent": intent,
            "period": period_label,
            "answer": f"Vehicle Settlement for **{period_label}** ({len(matched_orders)} orders): Net **{_fmt_inr(net_due)}** (Invoice **{_fmt_inr(tot_inv)}** − Returns **{_fmt_inr(tot_ret)}**).",
            "metrics": metrics,
            "suggestions": ["What is our total profit?", "What is today's purchase?", "Returns summary"],
        }

    if intent == "order_or_invoice_lookup" and ord_inv_match:
        tok = ord_inv_match.group(1).upper()
        info = _query_order_or_invoice_lookup(db, org_id, tok)
        if not info:
            return {"intent": intent, "period": period_label, "answer": f"No order or invoice found for **{tok}**.", "metrics": [], "suggestions": ["Orders status summary", "What is our total profit?"]}
        return {
            "intent": intent,
            "period": info["order_date"],
            "answer": f"**{info['order_no']}** ({info['invoice_no']}) for **{info['customer']}** is **{info['status']}**.",
            "metrics": [
                {"label": "Order Amount", "value": _fmt_inr(info["total_amount"])},
                {"label": "Returned", "value": _fmt_inr(info["return_amount"])},
                {"label": "Vehicle", "value": info["vehicle"]},
                {"label": "Order Date", "value": info["order_date"]},
            ],
            "suggestions": ["What is our total profit?", "Returns summary", "Orders status summary"],
        }

    if intent == "profit_sales":
        data = _query_profit_and_sales(db, org_id, eff_branch_id, allowed_branches, d_from, d_to)
        headline = data["profit_with_gst"] if include_gst else data["net_profit"]
        gst_tag = "with GST" if include_gst else "excl. GST"
        return {
            "intent": intent,
            "period": period_label,
            "answer": (
                f"For **{period_label}** ({data['orders']} delivered orders): Net Profit ({gst_tag}) is **{_fmt_inr(headline)}** "
                f"(Sales {_fmt_inr(data['sales_incl_gst'] if include_gst else data['sales_excl_gst'])}, "
                f"COGS {_fmt_inr(data['cogs_excl_gst'])}, Expenses {_fmt_inr(data['trip_expenses'] + data['other_expenses'])})."
            ),
            "metrics": [
                {"label": f"Net Profit ({gst_tag})", "value": _fmt_inr(headline)},
                {"label": "Sales (excl. GST)", "value": _fmt_inr(data["sales_excl_gst"])},
                {"label": "GST", "value": _fmt_inr(data["gst"])},
                {"label": "Sales (incl. GST)", "value": _fmt_inr(data["sales_incl_gst"])},
                {"label": "COGS (excl. GST)", "value": _fmt_inr(data["cogs_excl_gst"])},
                {"label": "Gross Profit", "value": _fmt_inr(data["gross_profit"])},
                {"label": "Trip Exp", "value": _fmt_inr(data["trip_expenses"])},
                {"label": "Other Exp", "value": _fmt_inr(data["other_expenses"])},
            ],
            "suggestions": ["Profit with GST", "Top 5 selling SKUs", "CRM wise sales", "Vehicle trip expenses"],
        }

    if intent == "vehicle_trip":
        v_filter = veh_match.group(1).upper() if veh_match else None
        data = _query_vehicle_trips(db, org_id, eff_branch_id, d_from, d_to, v_filter)
        scope = f" for **{v_filter}**" if v_filter else ""
        metrics = [
            {"label": "Total Paid", "value": _fmt_inr(data["total_paid"])},
            {"label": "Trips", "value": str(data["total_trips"])},
            {"label": "Trip Cost (Fuel/Toll/Driver)", "value": _fmt_inr(data["total_trip_cost"])},
            {"label": "Vehicle Expenses", "value": _fmt_inr(data["total_veh_exp"])},
        ] + [{"label": f"{r['vehicle']} ({r['trips']} trips)", "value": _fmt_inr(r["total_paid"])} for r in data["rows"]]
        return {
            "intent": intent,
            "period": period_label,
            "answer": f"For **{period_label}**{scope}: **{data['total_trips']}** trip(s), Total Paid = **{_fmt_inr(data['total_paid'])}**.",
            "metrics": metrics,
            "suggestions": ["What is our total profit?", "Returns summary", "Total expenses"],
        }

    if intent == "returns_loss":
        data = _query_returns_and_loss(db, org_id, eff_branch_id, d_from, d_to)
        return {
            "intent": intent,
            "period": period_label,
            "answer": (
                f"For **{period_label}**: **{data['return_count']}** sales return(s) totaling **{_fmt_inr(data['total_return'])}** "
                f"(Same-day {_fmt_inr(data['same_day_return'])}, Old Returns {_fmt_inr(data['old_return'])}) and "
                f"**{data['cancelled_count']}** cancelled order(s) ({_fmt_inr(data['cancelled_amount'])})."
            ),
            "metrics": [
                {"label": "Total Returns", "value": _fmt_inr(data["total_return"])},
                {"label": "Same-Day Returns", "value": _fmt_inr(data["same_day_return"])},
                {"label": "Old Returns", "value": _fmt_inr(data["old_return"])},
                {"label": "Cancelled", "value": f"{data['cancelled_count']} ({_fmt_inr(data['cancelled_amount'])})"},
            ],
            "suggestions": ["What is our total profit?", "Vehicle trip expenses"],
        }

    if intent == "expenses":
        data = _query_expenses(db, org_id, eff_branch_id, d_from, d_to)
        metrics = [{"label": "Total Expenses", "value": _fmt_inr(data["total"])}, {"label": "Entries", "value": str(data["count"])}]
        metrics.extend({"label": cat, "value": _fmt_inr(amt)} for cat, amt in data["categories"])
        return {
            "intent": intent,
            "period": period_label,
            "answer": f"For **{period_label}**: **{data['count']}** expense entries totaling **{_fmt_inr(data['total'])}**.",
            "metrics": metrics,
            "suggestions": ["Vehicle trip expenses", "What is our total profit?"],
        }

    if intent == "collection":
        stmt = select(VehicleSettlementDenomination).where(VehicleSettlementDenomination.organization_id == org_id)
        if d_from and d_to:
            stmt = stmt.where(VehicleSettlementDenomination.settlement_date >= d_from, VehicleSettlementDenomination.settlement_date <= d_to)
        denoms = db.scalars(stmt).all()
        cash = round(sum(float(d.cash_total or 0) for d in denoms), 2)
        qr = round(sum(float(d.qr_total or 0) for d in denoms), 2)
        diff = round(sum(float(d.difference or 0) for d in denoms), 2)
        return {
            "intent": intent,
            "period": period_label,
            "answer": f"For **{period_label}** ({len(denoms)} denomination entries): Cash **{_fmt_inr(cash)}**, QR **{_fmt_inr(qr)}**, Short/Excess **{_fmt_inr(diff)}**.",
            "metrics": [
                {"label": "Cash Counted", "value": _fmt_inr(cash)},
                {"label": "QR Collected", "value": _fmt_inr(qr)},
                {"label": "Short / Excess", "value": _fmt_inr(diff)},
            ],
            "suggestions": ["What is our total profit?", "Returns summary"],
        }

    if intent == "crm_performance":
        rows = _query_crm_performance(db, org_id, eff_branch_id, d_from, d_to, question)
        return {
            "intent": intent,
            "period": period_label,
            "answer": f"CRM performance for **{period_label}** (top {len(rows)} by sales):",
            "metrics": [{"label": f"{r['crm']} ({r['orders']} ord)", "value": _fmt_inr(r["sales"])} for r in rows],
            "suggestions": ["What is our total profit?", "Top 5 customers", "Top 5 selling SKUs"],
        }

    if intent == "top_skus":
        rows = _query_top_skus(db, org_id, eff_branch_id, d_from, d_to)
        return {
            "intent": intent,
            "period": period_label,
            "answer": f"Top selling SKUs for **{period_label}**:",
            "metrics": [{"label": f"{r['name'][:22]} ({int(r['qty'])})", "value": _fmt_inr(r["sales"])} for r in rows],
            "suggestions": ["Current stock summary", "What is our total profit?", "Top 5 customers"],
        }

    if intent == "stock_skus":
        stmt = (
            select(StockBalance, Product.name, ProductVariant.sku)
            .join(ProductVariant, StockBalance.product_variant_id == ProductVariant.id)
            .join(Product, ProductVariant.product_id == Product.id)
            .where(StockBalance.organization_id == org_id)
        )
        if eff_branch_id:
            stmt = stmt.where(StockBalance.branch_id == eff_branch_id)
        rows = db.execute(stmt).all()

        stock_noise = {"stock", "inventory", "opening", "closing", "available", "reserved", "today", "todays", "yesterday", "product", "products", "sku", "skus", "item", "items", "out", "low", "now", "current", "live"}
        prod_terms = [t for t in _extract_search_terms(question) if t not in stock_noise]
        if prod_terms:
            matched = [(sb, pname, sku) for sb, pname, sku in rows if any(t in (pname or "").lower() or t in (sku or "").lower() for t in prod_terms)]
            if matched:
                ref_day = d_from or today_ist
                day_start_utc = datetime.combine(ref_day, datetime.min.time(), tzinfo=IST).astimezone(UTC)
                day_end_utc = day_start_utc + timedelta(days=1)
                metrics = []
                summaries = []
                for sb, pname, sku in matched[:5]:
                    first_mv = db.scalar(
                        select(StockMovement)
                        .where(
                            StockMovement.organization_id == org_id,
                            StockMovement.product_variant_id == sb.product_variant_id,
                            StockMovement.created_at >= day_start_utc,
                            StockMovement.created_at < day_end_utc,
                        )
                        .order_by(StockMovement.created_at.asc())
                        .limit(1)
                    )
                    on_hand = float(sb.quantity_on_hand or 0)
                    reserved = float(sb.quantity_reserved or 0)
                    avail = float(sb.quantity_available or 0)
                    opening_val = float(first_mv.opening_quantity) if (first_mv and first_mv.opening_quantity is not None) else on_hand
                    summaries.append(f"**{pname}**: Opening **{opening_val:g}**, On Hand **{on_hand:g}**, Reserved **{reserved:g}**, Available **{avail:g}**")
                    metrics.extend([
                        {"label": f"{pname[:22]} (Opening)", "value": f"{opening_val:g}"},
                        {"label": f"{pname[:22]} (Available)", "value": f"{avail:g}"},
                    ])
                return {
                    "intent": intent,
                    "period": ref_day.strftime("%d %b %Y"),
                    "answer": " · ".join(summaries),
                    "metrics": metrics[:8],
                    "suggestions": ["Out of stock products", "Current stock summary", "What is today's purchase?"],
                }

        out_items = [(pname, float(sb.quantity_available or 0)) for sb, pname, _ in rows if float(sb.quantity_available or 0) <= 0]
        low_items = [(pname, float(sb.quantity_available or 0)) for sb, pname, _ in rows if 0 < float(sb.quantity_available or 0) < 10]
        if "out of stock" in q_low or "out-of-stock" in q_low:
            metrics = [{"label": "Out of Stock SKUs", "value": str(len(out_items))}]
            metrics.extend({"label": pname[:26], "value": "0"} for pname, _ in sorted(out_items)[:10])
            return {
                "intent": intent,
                "period": "Live Stock",
                "answer": f"**{len(out_items)}** product(s) are currently out of stock" + (f" (showing first {min(10, len(out_items))})." if out_items else "."),
                "metrics": metrics,
                "suggestions": ["Low stock products", "Current stock summary", "What is today's purchase?"],
            }
        if "low stock" in q_low:
            metrics = [{"label": "Low Stock (<10)", "value": str(len(low_items))}]
            metrics.extend({"label": pname[:26], "value": f"{qty:g}"} for pname, qty in sorted(low_items, key=lambda x: x[1])[:10])
            return {
                "intent": intent,
                "period": "Live Stock",
                "answer": f"**{len(low_items)}** product(s) have low stock (<10 available).",
                "metrics": metrics,
                "suggestions": ["Out of stock products", "Current stock summary", "What is today's purchase?"],
            }

        total_val = round(sum(float(sb.total_value or 0) for sb, _, _ in rows), 2)
        return {
            "intent": intent,
            "period": "Live Stock",
            "answer": f"Live Stock: **{len(rows)}** SKU rows, Value **{_fmt_inr(total_val)}**, **{len(out_items)}** out of stock, **{len(low_items)}** low stock (<10).",
            "metrics": [
                {"label": "Stock Value", "value": _fmt_inr(total_val)},
                {"label": "Tracked SKUs", "value": str(len(rows))},
                {"label": "Out of Stock", "value": str(len(out_items))},
                {"label": "Low Stock (<10)", "value": str(len(low_items))},
            ],
            "suggestions": ["Out of stock products", "What is today's purchase?", "What is our total profit?"],
        }

    if intent == "customers_query":
        data = _query_customers(db, org_id, eff_branch_id, d_from, d_to, question)
        metrics = [{"label": "Active Customers", "value": str(data["total_customers"])}]
        metrics.extend({"label": f"{c['name'][:22]} ({c['orders']} ord)", "value": _fmt_inr(c["sales"])} for c in data["top_customers"])
        return {
            "intent": intent,
            "period": period_label,
            "answer": f"You have **{data['total_customers']}** active customers. Top customers by delivered sales ({period_label}):",
            "metrics": metrics,
            "suggestions": ["CRM wise sales", "Orders status summary", "What is our total profit?"],
        }

    if intent == "orders_status":
        data = _query_orders_status(db, org_id, eff_branch_id, d_from, d_to)
        return {
            "intent": intent,
            "period": period_label,
            "answer": f"Orders breakdown for **{period_label}** (**{data['total']}** total orders):",
            "metrics": [
                {"label": f"{st.title()} ({cnt})", "value": _fmt_inr(tot)}
                for st, (cnt, tot) in sorted(data["by_status"].items(), key=lambda x: x[1][0], reverse=True)
            ],
            "suggestions": ["What is our total profit?", "Returns summary", "Check ORD-1040"],
        }

    # Universal DB search for any arbitrary name/SKU/village/keyword
    terms = _extract_search_terms(question)
    found = _universal_db_search(db, org_id, terms)
    if found["summaries"]:
        return {
            "intent": "universal_search",
            "period": "Database Search",
            "answer": "Here is what I found in PostgreSQL: " + ", ".join(found["summaries"]) + ".",
            "metrics": found["metrics"],
            "suggestions": ["What is our total profit?", "Top 5 customers", "Orders status summary"],
        }

    return {
        "intent": "help",
        "period": period_label,
        "answer": (
            f"I searched the database for **{question}** but didn't find a direct match. "
            "Try asking about **total profit**, **today's purchase**, **opening stock of Sugar**, **out of stock products**, "
            "**vehicle settlement**, **top customers**, **top SKUs**, **CRM sales**, **vehicle trips**, **expenses**, or **orders status**."
        ),
        "metrics": [],
        "suggestions": ["What is our total profit?", "What is today's purchase?", "Out of stock products", "Vehicle settlement summary", "Top 5 selling SKUs"],
    }
