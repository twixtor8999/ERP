"""Deterministic In-Code ERP AI Assistant (Zero External LLM / Zero Cloud Calls).

Parses natural-language admin queries (dates, GST flags, vehicle/order numbers, intents)
and executes exact, read-only PostgreSQL queries scoped by organization_id and X-Branch-ID.
"""

from __future__ import annotations

import re
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import (
    _extract_delivery_note_tag,
    _resolve_inventory_branch_scope,
    require_admin_user,
)
from app.database.dependencies import AuthContext, get_current_user
from app.database.session import get_db
from app.models import (
    Customer,
    DeliveryTrip,
    Expense,
    Invoice,
    Order,
    OrderItem,
    Product,
    ProductTaxConfiguration,
    ProductVariant,
    SalesReturn,
    StockBalance,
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

    # ISO: YYYY-MM-DD
    m_iso = re.search(r"\b(20\d{2})-(\d{1,2})-(\d{1,2})\b", t)
    if m_iso:
        try:
            return date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
        except ValueError:
            pass

    # DD/MM/YYYY or DD-MM-YYYY
    m_dmy = re.search(r"\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b", t)
    if m_dmy:
        try:
            return date(int(m_dmy.group(3)), int(m_dmy.group(2)), int(m_dmy.group(1)))
        except ValueError:
            pass

    # "nov 5", "nov 5th", "november 5 2026"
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

    # "5 nov", "5th november 2026"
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


def _parse_date_range(question: str, today: date) -> tuple[date, date, str]:
    q = question.lower()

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
    if "all time" in q or "overall" in q or "total till now" in q:
        d_from = date(2026, 10, 1)
        return d_from, today, f"Overall ({d_from.strftime('%d %b %Y')} – {today.strftime('%d %b %Y')})"

    # Explicit range: "<date1> to <date2>" or "between <date1> and <date2>"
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

    return today, today, f"Today ({today.strftime('%d %b %Y')})"


def _detect_intent(question: str) -> str:
    q = question.lower()
    if re.search(r"\bord-\d+\b", q):
        return "order_lookup"
    if re.search(r"\bka\d{2}[a-z]{1,2}\d{3,4}\b", q) or any(
        w in q for w in ("vehicle", "trip", "fuel", "diesel", "toll", "driver", "allowance", "gaadi")
    ):
        return "vehicle_trip"
    if any(w in q for w in ("return", "loss", "lost", "cancel", "damage", "shortage")):
        return "returns_loss"
    if any(w in q for w in ("cash", "qr", "upi", "collection", "collected", "denomination", "short", "excess")):
        return "collection"
    if any(w in q for w in ("stock", "inventory", "low stock", "out of stock", "top sku", "best selling", "top product")):
        return "stock_skus"
    if any(w in q for w in ("profit", "margin", "earning", "munafa", "fayda", "sales", "revenue", "turnover", "gst", "billed")):
        return "profit_sales"
    return "help"


def _query_profit_and_sales(
    db: Session,
    org_id: str,
    eff_branch_id: str | None,
    allowed_branches: list[str] | None,
    d_from: date,
    d_to: date,
    include_gst: bool,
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

    matched_orders: list[Order] = []
    for o in orders:
        del_day = _to_ist_date(o.delivered_at or o.dispatched_at, o.order_date)
        if del_day and d_from <= del_day <= d_to:
            matched_orders.append(o)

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
        o_items = items_by_order.get(o.id, [])
        o_sales_excl = 0.0
        o_tax = 0.0
        o_cogs_excl = 0.0
        for oi in o_items:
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

    # Trip & other expenses in range
    trip_stmt = select(DeliveryTrip).where(
        DeliveryTrip.organization_id == org_id,
        DeliveryTrip.trip_date >= d_from,
        DeliveryTrip.trip_date <= d_to,
    )
    if eff_branch_id:
        trip_stmt = trip_stmt.where(DeliveryTrip.branch_id == eff_branch_id)
    trips = db.scalars(trip_stmt).all()
    trip_exp = sum(
        float(t.fuel_expense or 0) + float(t.toll_expense or 0) + float(t.driver_allowance or 0)
        for t in trips
    )

    exp_stmt = select(Expense).where(
        Expense.organization_id == org_id,
        Expense.expense_date >= d_from,
        Expense.expense_date <= d_to,
    )
    if eff_branch_id:
        exp_stmt = exp_stmt.where(Expense.branch_id == eff_branch_id)
    other_exp = sum(float(e.total_amount or e.amount or 0) for e in db.scalars(exp_stmt).all())

    total_exp = trip_exp + other_exp
    gross_profit = sales_excl_gst - cogs_excl_gst
    net_profit = gross_profit - total_exp
    sales_incl_gst = sales_excl_gst + gst_total
    profit_with_gst = net_profit + gst_total
    margin_pct = round((net_profit / sales_excl_gst) * 100, 2) if sales_excl_gst > 0 else 0.0

    return {
        "orders": delivered_count,
        "sales_excl_gst": round(sales_excl_gst, 2),
        "gst": round(gst_total, 2),
        "sales_incl_gst": round(sales_incl_gst, 2),
        "cogs_excl_gst": round(cogs_excl_gst, 2),
        "gross_profit": round(gross_profit, 2),
        "trip_expenses": round(trip_exp, 2),
        "other_expenses": round(other_exp, 2),
        "net_profit": round(net_profit, 2),
        "profit_with_gst": round(profit_with_gst, 2),
        "margin_pct": margin_pct,
        "include_gst": include_gst,
    }


def _query_vehicle_trips(
    db: Session,
    org_id: str,
    eff_branch_id: str | None,
    d_from: date,
    d_to: date,
    vehicle_filter: str | None,
) -> dict[str, Any]:
    vehs = {
        v.id: v.vehicle_number
        for v in db.scalars(select(Vehicle).where(Vehicle.organization_id == org_id)).all()
    }
    trip_stmt = select(DeliveryTrip).where(
        DeliveryTrip.organization_id == org_id,
        DeliveryTrip.trip_date >= d_from,
        DeliveryTrip.trip_date <= d_to,
    )
    if eff_branch_id:
        trip_stmt = trip_stmt.where(DeliveryTrip.branch_id == eff_branch_id)
    trips = db.scalars(trip_stmt).all()

    exp_stmt = select(Expense).where(
        Expense.organization_id == org_id,
        Expense.expense_date >= d_from,
        Expense.expense_date <= d_to,
    )
    if eff_branch_id:
        exp_stmt = exp_stmt.where(Expense.branch_id == eff_branch_id)
    exps = db.scalars(exp_stmt).all()

    by_veh: dict[str, dict[str, Any]] = {}
    for t in trips:
        vno = (vehs.get(t.vehicle_id) or "UNASSIGNED").upper()
        if vehicle_filter and vno != vehicle_filter.upper():
            continue
        row = by_veh.setdefault(vno, {"vehicle": vno, "trips": 0, "fuel": 0.0, "toll": 0.0, "allowance": 0.0, "veh_exp": 0.0, "invoice_amt": 0.0})
        row["trips"] += 1
        row["fuel"] += float(t.fuel_expense or 0)
        row["toll"] += float(t.toll_expense or 0)
        row["allowance"] += float(t.driver_allowance or 0)
        row["invoice_amt"] += float(t.total_invoice_amount or 0)

    for e in exps:
        v_tag = _extract_delivery_note_tag(e.description, "VEH")
        if not v_tag:
            continue
        vno = v_tag.strip().upper()
        if vehicle_filter and vno != vehicle_filter.upper():
            continue
        row = by_veh.setdefault(vno, {"vehicle": vno, "trips": 0, "fuel": 0.0, "toll": 0.0, "allowance": 0.0, "veh_exp": 0.0, "invoice_amt": 0.0})
        row["veh_exp"] += float(e.total_amount or e.amount or 0)

    rows = []
    for vno, r in sorted(by_veh.items()):
        total_paid = r["fuel"] + r["toll"] + r["allowance"] + r["veh_exp"]
        rows.append({**r, "total_paid": round(total_paid, 2)})

    return {
        "rows": rows,
        "total_trips": sum(r["trips"] for r in rows),
        "total_trip_cost": round(sum(r["fuel"] + r["toll"] + r["allowance"] for r in rows), 2),
        "total_veh_exp": round(sum(r["veh_exp"] for r in rows), 2),
        "total_paid": round(sum(r["total_paid"] for r in rows), 2),
    }


def _query_returns_and_loss(
    db: Session,
    org_id: str,
    eff_branch_id: str | None,
    d_from: date,
    d_to: date,
) -> dict[str, Any]:
    rets = db.execute(
        select(SalesReturn.total_amount, SalesReturn.return_date, Order.order_number, Order.order_date, Order.dispatched_at)
        .join(Order, SalesReturn.order_id == Order.id)
        .where(
            SalesReturn.organization_id == org_id,
            SalesReturn.return_date >= d_from,
            SalesReturn.return_date <= d_to,
        )
    ).all()

    same_day_ret = 0.0
    old_ret = 0.0
    for r_amt, r_date, _ono, o_date, dsp_at in rets:
        amt = float(r_amt or 0)
        dsp_d = _to_ist_date(dsp_at, o_date)
        if dsp_d == r_date:
            same_day_ret += amt
        else:
            old_ret += amt

    canc_stmt = select(Order).where(
        Order.organization_id == org_id,
        Order.status.in_(["CANCELLED", "cancelled"]),
        Order.order_date >= d_from,
        Order.order_date <= d_to,
    )
    if eff_branch_id:
        canc_stmt = canc_stmt.where(Order.branch_id == eff_branch_id)
    cancelled_orders = db.scalars(canc_stmt).all()
    cancelled_amt = sum(float(o.total_amount or 0) for o in cancelled_orders)

    return {
        "return_count": len(rets),
        "same_day_return": round(same_day_ret, 2),
        "old_return": round(old_ret, 2),
        "total_return": round(same_day_ret + old_ret, 2),
        "cancelled_count": len(cancelled_orders),
        "cancelled_amount": round(cancelled_amt, 2),
    }


def _query_collection(db: Session, org_id: str, d_from: date, d_to: date) -> dict[str, Any]:
    denoms = db.scalars(
        select(VehicleSettlementDenomination).where(
            VehicleSettlementDenomination.organization_id == org_id,
            VehicleSettlementDenomination.settlement_date >= d_from,
            VehicleSettlementDenomination.settlement_date <= d_to,
        )
    ).all()
    return {
        "entries": len(denoms),
        "cash_counted": round(sum(float(d.counted_cash or 0) for d in denoms), 2),
        "qr_collected": round(sum(float(d.qr_payment or 0) for d in denoms), 2),
        "bank_collected": round(sum(float(d.bank_payment or 0) for d in denoms), 2),
        "net_expected": round(sum(float(d.net_amount or 0) for d in denoms), 2),
        "short_excess": round(sum(float(d.difference or 0) for d in denoms), 2),
    }


def _query_stock_summary(db: Session, org_id: str, eff_branch_id: str | None) -> dict[str, Any]:
    stmt = select(StockBalance).where(StockBalance.organization_id == org_id)
    if eff_branch_id:
        stmt = stmt.where(StockBalance.branch_id == eff_branch_id)
    balances = db.scalars(stmt).all()
    total_val = sum(float(b.total_value or 0) for b in balances)
    out_of_stock = sum(1 for b in balances if float(b.quantity_available or 0) <= 0)
    low_stock = sum(1 for b in balances if 0 < float(b.quantity_available or 0) < 10)
    return {
        "sku_count": len(balances),
        "out_of_stock": out_of_stock,
        "low_stock": low_stock,
        "total_stock_value": round(total_val, 2),
    }


def _query_order_lookup(db: Session, org_id: str, order_no: str) -> dict[str, Any] | None:
    o = db.scalar(
        select(Order).where(
            Order.organization_id == org_id,
            or_(Order.order_number == order_no, Order.order_number == f"{order_no}-B"),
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


@router.post("/query", dependencies=[Depends(require_admin_user)])
def ask_erp_ai_assistant(
    payload: AiQueryPayload,
    x_branch_id: str | None = Header(None, alias="X-Branch-ID"),
    current_user: AuthContext = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Answer admin ERP questions deterministically from live PostgreSQL data."""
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
    ord_match = re.search(r"\b(ORD-\d+)\b", question, re.IGNORECASE)

    if intent == "order_lookup" and ord_match:
        info = _query_order_lookup(db, org_id, ord_match.group(1).upper())
        if not info:
            return {
                "intent": intent,
                "period": period_label,
                "answer": f"No order found matching **{ord_match.group(1).upper()}** in PostgreSQL.",
                "metrics": [],
                "suggestions": ["What is today's profit?", "Show Nov 5 profit", "Returns on Nov 5"],
            }
        return {
            "intent": intent,
            "period": info["order_date"],
            "answer": f"Order **{info['order_no']}** ({info['invoice_no']}) for **{info['customer']}** is **{info['status']}**.",
            "metrics": [
                {"label": "Order Amount", "value": _fmt_inr(info["total_amount"])},
                {"label": "Returned", "value": _fmt_inr(info["return_amount"])},
                {"label": "Vehicle", "value": info["vehicle"]},
                {"label": "Order Date", "value": info["order_date"]},
            ],
            "suggestions": ["What is Nov 5 profit?", "Returns on Nov 5", "Vehicle trips on Nov 5"],
        }

    if intent == "profit_sales":
        data = _query_profit_and_sales(db, org_id, eff_branch_id, allowed_branches, d_from, d_to, include_gst)
        headline_profit = data["profit_with_gst"] if include_gst else data["net_profit"]
        gst_tag = "with GST" if include_gst else "excl. GST"
        answer = (
            f"For **{period_label}** ({data['orders']} delivered orders): "
            f"Net Profit ({gst_tag}) is **{_fmt_inr(headline_profit)}** "
            f"(Sales {_fmt_inr(data['sales_incl_gst'] if include_gst else data['sales_excl_gst'])}, "
            f"COGS {_fmt_inr(data['cogs_excl_gst'])}, Expenses {_fmt_inr(data['trip_expenses'] + data['other_expenses'])})."
        )
        return {
            "intent": intent,
            "period": period_label,
            "answer": answer,
            "metrics": [
                {"label": f"Net Profit ({gst_tag})", "value": _fmt_inr(headline_profit)},
                {"label": "Sales (excl. GST)", "value": _fmt_inr(data["sales_excl_gst"])},
                {"label": "GST Collected", "value": _fmt_inr(data["gst"])},
                {"label": "Sales (incl. GST)", "value": _fmt_inr(data["sales_incl_gst"])},
                {"label": "COGS (excl. GST)", "value": _fmt_inr(data["cogs_excl_gst"])},
                {"label": "Gross Profit", "value": _fmt_inr(data["gross_profit"])},
                {"label": "Trip & Vehicle Exp", "value": _fmt_inr(data["trip_expenses"])},
                {"label": "Other Expenses", "value": _fmt_inr(data["other_expenses"])},
            ],
            "suggestions": [
                f"Profit with GST on {d_from.strftime('%d %b %Y')}" if not include_gst else f"Profit excl GST on {d_from.strftime('%d %b %Y')}",
                f"Vehicle trip cost on {d_from.strftime('%d %b %Y')}",
                f"Returns on {d_from.strftime('%d %b %Y')}",
            ],
        }

    if intent == "vehicle_trip":
        v_filter = veh_match.group(1).upper() if veh_match else None
        data = _query_vehicle_trips(db, org_id, eff_branch_id, d_from, d_to, v_filter)
        scope = f" for **{v_filter}**" if v_filter else ""
        answer = (
            f"For **{period_label}**{scope}: **{data['total_trips']}** trip(s), "
            f"Total Trip & Vehicle Cost paid = **{_fmt_inr(data['total_paid'])}** "
            f"(Trip Cost {_fmt_inr(data['total_trip_cost'])}, Vehicle Expenses {_fmt_inr(data['total_veh_exp'])})."
        )
        metrics = [
            {"label": "Total Paid", "value": _fmt_inr(data["total_paid"])},
            {"label": "Trips", "value": str(data["total_trips"])},
            {"label": "Trip Cost (Fuel/Toll/Driver)", "value": _fmt_inr(data["total_trip_cost"])},
            {"label": "Vehicle Expenses", "value": _fmt_inr(data["total_veh_exp"])},
        ]
        for r in data["rows"]:
            metrics.append({"label": f"{r['vehicle']} ({r['trips']} trips)", "value": _fmt_inr(r["total_paid"])})
        return {
            "intent": intent,
            "period": period_label,
            "answer": answer,
            "metrics": metrics,
            "suggestions": [f"Profit on {d_from.strftime('%d %b %Y')}", f"Returns on {d_from.strftime('%d %b %Y')}", "This month vehicle trips"],
        }

    if intent == "returns_loss":
        data = _query_returns_and_loss(db, org_id, eff_branch_id, d_from, d_to)
        answer = (
            f"For **{period_label}**: **{data['return_count']}** sales return(s) totaling **{_fmt_inr(data['total_return'])}** "
            f"(Same-day {_fmt_inr(data['same_day_return'])}, Old Returns {_fmt_inr(data['old_return'])}) "
            f"and **{data['cancelled_count']}** cancelled order(s) totaling **{_fmt_inr(data['cancelled_amount'])}**."
        )
        return {
            "intent": intent,
            "period": period_label,
            "answer": answer,
            "metrics": [
                {"label": "Total Returns", "value": _fmt_inr(data["total_return"])},
                {"label": "Same-Day Returns", "value": _fmt_inr(data["same_day_return"])},
                {"label": "Old Returns", "value": _fmt_inr(data["old_return"])},
                {"label": "Cancelled Orders", "value": f"{data['cancelled_count']} ({_fmt_inr(data['cancelled_amount'])})"},
            ],
            "suggestions": [f"Profit on {d_from.strftime('%d %b %Y')}", f"Vehicle trips on {d_from.strftime('%d %b %Y')}"],
        }

    if intent == "collection":
        data = _query_collection(db, org_id, d_from, d_to)
        answer = (
            f"For **{period_label}** ({data['entries']} settlement entry/entries): "
            f"Counted Cash **{_fmt_inr(data['cash_counted'])}**, QR **{_fmt_inr(data['qr_collected'])}**, "
            f"Bank **{_fmt_inr(data['bank_collected'])}**, Short/Excess **{_fmt_inr(data['short_excess'])}**."
        )
        return {
            "intent": intent,
            "period": period_label,
            "answer": answer,
            "metrics": [
                {"label": "Cash Counted", "value": _fmt_inr(data["cash_counted"])},
                {"label": "QR Collected", "value": _fmt_inr(data["qr_collected"])},
                {"label": "Bank Collected", "value": _fmt_inr(data["bank_collected"])},
                {"label": "Short / Excess", "value": _fmt_inr(data["short_excess"])},
            ],
            "suggestions": ["What is today's profit?", "Returns this month"],
        }

    if intent == "stock_skus":
        data = _query_stock_summary(db, org_id, eff_branch_id)
        answer = (
            f"Current Stock Summary: **{data['sku_count']}** SKU stock rows, "
            f"Total Stock Value **{_fmt_inr(data['total_stock_value'])}**, "
            f"**{data['out_of_stock']}** out of stock, **{data['low_stock']}** low stock (< 10 units)."
        )
        return {
            "intent": intent,
            "period": "Live Stock",
            "answer": answer,
            "metrics": [
                {"label": "Total Stock Value", "value": _fmt_inr(data["total_stock_value"])},
                {"label": "Tracked SKUs", "value": str(data["sku_count"])},
                {"label": "Out of Stock", "value": str(data["out_of_stock"])},
                {"label": "Low Stock (<10)", "value": str(data["low_stock"])},
            ],
            "suggestions": ["What is today's profit?", "This month vehicle trips"],
        }

    return {
        "intent": "help",
        "period": period_label,
        "answer": (
            "I can answer live ERP questions directly from PostgreSQL — try asking about **Profit** (with/excl GST), "
            "**Sales**, **Vehicle Trip Costs**, **Returns & Cancellations**, **Cash/QR Collection**, **Stock**, or an **Order No (`ORD-1040`)**."
        ),
        "metrics": [],
        "suggestions": [
            "What is today's profit?",
            "What is Nov 5 profit with GST?",
            "How much did we pay for vehicle trips on Nov 5?",
            "What is our return loss on Nov 5?",
            "Check ORD-1040",
        ],
    }
