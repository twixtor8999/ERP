"""Idempotent, collision-safe sync of PK-Smart-Bazar-FULL-backup-2026-11-26.json into Railway PostgreSQL."""

from __future__ import annotations

import json
import sys
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine, func, select, text
from sqlalchemy.orm import Session

from app.models import (
    Branch,
    Customer,
    CustomerAddress,
    DeliveryTrip,
    Employee,
    Expense,
    Invoice,
    Order,
    OrderItem,
    Product,
    ProductCategory,
    ProductVariant,
    PurchaseOrder,
    StockBalance,
    Supplier,
    UnitOfMeasure,
    Vehicle,
    Warehouse,
)

DB_URL = "postgresql+psycopg://postgres:TZXznyoTXjmtZcoiAyIdjoLUDxIyEhvg@crossover.proxy.rlwy.net:23275/railway"
BACKUP_PATH = Path(__file__).resolve().parents[2] / "PK-Smart-Bazar-FULL-backup-2026-11-26.json"


def clean_phone(raw: str | None) -> str:
    digits = "".join(ch for ch in str(raw or "") if ch.isdigit())
    return digits[-10:] if digits else ""


def parse_date(raw: str | None, fallback: date) -> date:
    if not raw:
        return fallback
    s = str(raw).strip()[:10]
    try:
        return date.fromisoformat(s)
    except ValueError:
        # Handle DD-MM-YYYY
        parts = s.split("-")
        if len(parts) == 3 and len(parts[2]) == 4:
            try:
                return date(int(parts[2]), int(parts[1]), int(parts[0]))
            except ValueError:
                pass
    return fallback


def main() -> None:
    with BACKUP_PATH.open(encoding="utf-8") as f:
        raw = json.load(f)
    owner = raw["keys"]["pk3d_owner0"]
    if isinstance(owner, str):
        owner = json.loads(owner)

    engine = create_engine(DB_URL)
    with Session(engine) as db:
        branch = db.scalar(select(Branch))
        warehouse = db.scalar(select(Warehouse))
        uom = db.scalar(select(UnitOfMeasure))
        if not branch or not warehouse or not uom:
            raise RuntimeError("Missing base Organization/Branch/Warehouse/UOM in Railway DB")
        org_id = branch.organization_id
        branch_id = branch.id
        wh_id = warehouse.id
        uom_id = uom.id

        # ── 1. Categories & SKUs ──────────────────────────────────────────────
        cats_by_name = {
            c.name.strip().lower(): c
            for c in db.scalars(select(ProductCategory).where(ProductCategory.organization_id == org_id)).all()
        }
        prods_by_name = {
            p.name.strip().lower(): p
            for p in db.scalars(select(Product).where(Product.organization_id == org_id)).all()
        }
        variants_by_prod = {
            v.product_id: v
            for v in db.scalars(
                select(ProductVariant)
                .join(Product, ProductVariant.product_id == Product.id)
                .where(Product.organization_id == org_id)
            ).all()
        }
        variants_by_sku = {v.sku: v for v in variants_by_prod.values()}

        bak_sku_by_id: dict[str, dict] = {}
        variant_by_bak_id: dict[str, ProductVariant] = {}
        skus_added = 0

        for s in owner.get("skus", []):
            sid = str(s.get("id", ""))
            sname = str(s.get("name", "")).strip()
            if not sid or not sname:
                continue
            bak_sku_by_id[sid] = s
            existing_p = prods_by_name.get(sname.lower())
            if existing_p and existing_p.id in variants_by_prod:
                variant_by_bak_id[sid] = variants_by_prod[existing_p.id]
                continue

            cat_name = str(s.get("cat") or "General FMCG").strip() or "General FMCG"
            cat = cats_by_name.get(cat_name.lower())
            if not cat:
                cat = ProductCategory(
                    id=str(uuid.uuid4()),
                    organization_id=org_id,
                    name=cat_name[:100],
                    code=cat_name.upper().replace(" ", "_")[:30],
                    is_active=True,
                )
                db.add(cat)
                db.flush()
                cats_by_name[cat_name.lower()] = cat

            sku_code = f"SKU-{sid[-6:]}"
            if sku_code in variants_by_sku:
                sku_code = f"SKU-{sid[-8:]}"
            if sku_code in variants_by_sku:
                sku_code = f"SKU-{sid}"[:50]

            prod = Product(
                id=str(uuid.uuid4()),
                organization_id=org_id,
                category_id=cat.id,
                uom_id=uom_id,
                code=sku_code,
                name=sname[:200],
                display_name=sname[:200],
                is_active=True,
            )
            db.add(prod)
            db.flush()

            cost_val = Decimal(str(s.get("cost") or 0))
            price_val = Decimal(str(s.get("price") or 0))
            mrp_val = Decimal(str(s.get("mrp") or price_val or 0))
            var = ProductVariant(
                id=str(uuid.uuid4()),
                product_id=prod.id,
                sku=sku_code,
                barcode=sku_code,
                variant_name=sname[:120],
                cost_price=cost_val,
                selling_price=price_val,
                mrp=mrp_val,
                is_active=True,
            )
            db.add(var)
            db.flush()

            qty = Decimal(str(s.get("stock") or 0))
            db.add(
                StockBalance(
                    id=str(uuid.uuid4()),
                    organization_id=org_id,
                    branch_id=branch_id,
                    warehouse_id=wh_id,
                    product_variant_id=var.id,
                    quantity_on_hand=qty,
                    quantity_reserved=Decimal("0.00"),
                    quantity_available=qty,
                    average_unit_cost=cost_val,
                    total_value=qty * cost_val,
                )
            )
            prods_by_name[sname.lower()] = prod
            variants_by_prod[prod.id] = var
            variants_by_sku[sku_code] = var
            variant_by_bak_id[sid] = var
            skus_added += 1

        db.commit()
        print(f"1. SKUs added: {skus_added}")

        # ── 2. Customers ──────────────────────────────────────────────────────
        custs_all = db.scalars(select(Customer).where(Customer.organization_id == org_id)).all()
        cust_by_phone = {clean_phone(c.phone): c for c in custs_all if clean_phone(c.phone)}
        cust_by_name = {c.display_name.strip().lower(): c for c in custs_all if c.display_name}
        cust_added = 0
        seq_cust = len(custs_all) + 1

        for c in owner.get("cust", []) if isinstance(owner.get("cust"), list) else []:
            ph = clean_phone(c.get("ph"))
            cname = str(c.get("name") or c.get("shop") or "Customer").strip()
            if (ph and ph in cust_by_phone) or cname.lower() in cust_by_name:
                continue
            if not ph:
                ph = f"90000{seq_cust:05d}"[-10:]
            cust_obj = Customer(
                id=str(uuid.uuid4()),
                organization_id=org_id,
                customer_code=f"CUST-{seq_cust:04d}",
                customer_type="RETAIL",
                company_name=str(c.get("shop") or cname)[:150],
                first_name=cname[:80],
                display_name=cname[:150],
                phone=ph,
                email=f"cust_{ph}@siddeshwar.in",
                credit_limit=Decimal("50000.00"),
                current_balance=Decimal("0.00"),
                is_active=True,
            )
            db.add(cust_obj)
            db.flush()
            db.add(
                CustomerAddress(
                    id=str(uuid.uuid4()),
                    customer_id=cust_obj.id,
                    address_type="shipping",
                    address_line1=str(c.get("vil") or "Bijapur")[:200],
                    city=str(c.get("route") or "Bijapur")[:100],
                    state="Karnataka",
                    postal_code="586101",
                    country="India",
                    is_default=True,
                    recipient_name=cname[:150],
                    phone=ph,
                )
            )
            cust_by_phone[ph] = cust_obj
            cust_by_name[cname.lower()] = cust_obj
            cust_added += 1
            seq_cust += 1
        db.commit()
        print(f"2. Customers added: {cust_added}")

        # ── 3. Suppliers / Vendors ────────────────────────────────────────────
        sups_all = db.scalars(select(Supplier).where(Supplier.organization_id == org_id)).all()
        sup_by_name = {s.company_name.strip().lower(): s for s in sups_all}
        sup_added = 0
        seq_sup = len(sups_all) + 1
        for v in owner.get("ven", []) if isinstance(owner.get("ven"), list) else []:
            vname = str(v.get("name") or "").strip()
            if not vname or vname.lower() in sup_by_name:
                continue
            sup = Supplier(
                id=str(uuid.uuid4()),
                organization_id=org_id,
                supplier_code=f"SUP-{seq_sup:04d}",
                company_name=vname[:150],
                contact_person=vname[:100],
                phone=clean_phone(v.get("ph")) or "9999999999",
                gstin=str(v.get("gstin") or "")[:20] or None,
                is_active=True,
            )
            db.add(sup)
            sup_by_name[vname.lower()] = sup
            sup_added += 1
            seq_sup += 1
        db.commit()
        print(f"3. Suppliers added: {sup_added}")

        # ── 4. Orders (Skip existing order_number, insert missing only) ───────
        existing_ord_nos = set(db.scalars(select(Order.order_number).where(Order.organization_id == org_id)).all())
        existing_inv_nos = set(db.scalars(select(Invoice.invoice_number).where(Invoice.organization_id == org_id)).all())
        fallback_cust = custs_all[0] if custs_all else next(iter(cust_by_name.values()))
        fallback_var = next(iter(variants_by_prod.values()))
        orders_added = 0
        now_utc = datetime.now(UTC)

        for o in owner.get("orders", []):
            ono = str(o.get("no") or "").strip()
            if not ono or ono in existing_ord_nos:
                continue
            o_date = parse_date(o.get("date"), date(2026, 11, 25))
            c_ph = clean_phone(o.get("ph"))
            c_name = str(o.get("cust") or "").strip()
            cust_obj = cust_by_phone.get(c_ph) or cust_by_name.get(c_name.lower()) or fallback_cust

            st_raw = str(o.get("st") or "delivered").strip().lower()
            if st_raw in ("delivered", "completed"):
                st = "DELIVERED"
            elif st_raw in ("return", "returned"):
                st = "RETURNED"
            elif st_raw == "cancelled":
                st = "CANCELLED"
            elif st_raw == "dispatch":
                st = "DISPATCHED"
            elif st_raw == "delivery":
                st = "OUT_FOR_DELIVERY"
            elif st_raw == "invoice":
                st = "PACKED"
            else:
                st = "CONFIRMED"

            tot = Decimal(str(o.get("tot") or 0))
            veh_tag = f" [VEH:{o['veh']}]" if o.get("veh") else ""
            ord_obj = Order(
                id=str(uuid.uuid4()),
                organization_id=org_id,
                branch_id=branch_id,
                customer_id=cust_obj.id,
                order_number=ono,
                order_date=o_date,
                placed_at=now_utc,
                status=st,
                order_type="TELECALLER_CRM",
                subtotal=tot,
                total_amount=tot,
                shipping_recipient_name=(c_name or cust_obj.display_name)[:150],
                shipping_phone=c_ph or cust_obj.phone,
                payment_method="CASH",
                payment_status="PAID" if st == "DELIVERED" else "UNPAID",
                delivery_notes=f"Synced from 2026-11-26 backup{veh_tag}",
                notes=f"Created by {o.get('by') or 'Staff'}",
            )
            db.add(ord_obj)
            db.flush()

            for it in o.get("items", []):
                sid = str(it.get("s") or "")
                var = variant_by_bak_id.get(sid)
                bak_s = bak_sku_by_id.get(sid, {})
                pname = (
                    (var.product.name if var and var.product else None)
                    or bak_s.get("name")
                    or it.get("name")
                    or f"SKU #{sid}"
                )
                if not var:
                    var = prods_by_name.get(str(pname).strip().lower()) and variants_by_prod.get(
                        prods_by_name[str(pname).strip().lower()].id
                    )
                use_var = var or fallback_var
                q_val = Decimal(str(it.get("q") or 1))
                r_val = Decimal(str(it.get("r") or bak_s.get("price") or 0))
                db.add(
                    OrderItem(
                        id=str(uuid.uuid4()),
                        order_id=ord_obj.id,
                        product_variant_id=use_var.id,
                        product_name=str(pname)[:200],
                        sku=use_var.sku,
                        quantity=q_val,
                        picked_quantity=q_val,
                        picking_status="PICKED",
                        unit_price=r_val,
                        total_amount=q_val * r_val,
                    )
                )

            inv_no = str(o.get("inv") or ono.replace("ORD-", "INV-")).strip()
            if inv_no in existing_inv_nos:
                inv_no = f"{inv_no}-B"
            if inv_no not in existing_inv_nos:
                db.add(
                    Invoice(
                        id=str(uuid.uuid4()),
                        organization_id=org_id,
                        branch_id=branch_id,
                        customer_id=cust_obj.id,
                        order_id=ord_obj.id,
                        invoice_number=inv_no,
                        invoice_date=o_date,
                        due_date=o_date,
                        financial_year="2026-2027",
                        subtotal=tot,
                        total_amount=tot,
                        paid_amount=tot if st == "DELIVERED" else Decimal("0.00"),
                        balance_amount=Decimal("0.00") if st == "DELIVERED" else tot,
                        payment_status="PAID" if st == "DELIVERED" else "UNPAID",
                        status="ISSUED",
                    )
                )
                existing_inv_nos.add(inv_no)

            existing_ord_nos.add(ono)
            orders_added += 1
        db.commit()
        print(f"4. Orders added: {orders_added}")

        # ── 5. Purchases ──────────────────────────────────────────────────────
        existing_pos = set(db.scalars(select(PurchaseOrder.po_number).where(PurchaseOrder.organization_id == org_id)).all())
        fallback_sup = next(iter(sup_by_name.values()))
        pur_added = 0
        for p in owner.get("pur", []) if isinstance(owner.get("pur"), list) else []:
            po_no = str(p.get("inv") or p.get("id") or "").strip()
            if not po_no or po_no in existing_pos:
                continue
            vname = str(p.get("ven") or p.get("vendorName") or "").strip().lower()
            sup_obj = sup_by_name.get(vname) or fallback_sup
            p_date = parse_date(p.get("date"), date(2026, 11, 25))
            tot = Decimal(str(p.get("tot") or p.get("totalAmount") or 0))
            db.add(
                PurchaseOrder(
                    id=str(uuid.uuid4()),
                    organization_id=org_id,
                    branch_id=branch_id,
                    supplier_id=sup_obj.id,
                    po_number=po_no[:50],
                    po_date=p_date,
                    status="APPROVED" if str(p.get("st", "")).lower() == "approved" else "DRAFT",
                    subtotal=tot,
                    total_amount=tot,
                )
            )
            existing_pos.add(po_no)
            pur_added += 1
        db.commit()
        print(f"5. Purchases added: {pur_added}")

        # ── 6. Vehicles ───────────────────────────────────────────────────────
        existing_vehs = {
            v.vehicle_number.upper().replace(" ", "")
            for v in db.scalars(select(Vehicle).where(Vehicle.organization_id == org_id)).all()
        }
        veh_added = 0
        for v in owner.get("veh", []) if isinstance(owner.get("veh"), list) else []:
            vno = str(v.get("no") or "").strip()
            if not vno or vno.upper().replace(" ", "") in existing_vehs:
                continue
            db.add(
                Vehicle(
                    id=str(uuid.uuid4()),
                    organization_id=org_id,
                    branch_id=branch_id,
                    vehicle_number=vno[:30],
                    make=str(v.get("brand") or "Mahindra")[:50],
                    model=str(v.get("model") or "Pickup")[:80],
                    vehicle_type="MINI_TRUCK",
                    status="AVAILABLE",
                    is_active=True,
                )
            )
            existing_vehs.add(vno.upper().replace(" ", ""))
            veh_added += 1
        db.commit()
        print(f"6. Vehicles added: {veh_added}")

        # ── 7. Expenses ───────────────────────────────────────────────────────
        exp_cats_by_name = {
            r[1].strip().lower(): r[0]
            for r in db.execute(
                text("SELECT id, name FROM expense_categories WHERE organization_id = :org"),
                {"org": org_id},
            ).all()
        }
        all_exps = db.scalars(select(Expense).where(Expense.organization_id == org_id)).all()
        existing_exp = {
            (e.expense_date.isoformat(), float(e.amount or 0), (e.paid_to or "").lower())
            for e in all_exps
        }
        exp_added = 0
        seq_exp = len(all_exps) + 1
        now_ts = datetime.now(UTC)
        for e in owner.get("exp", []) if isinstance(owner.get("exp"), list) else []:
            ed = parse_date(e.get("date"), date(2026, 11, 25))
            cat = str(e.get("cat") or "Office Expenses").strip()
            cat_id = exp_cats_by_name.get(cat.lower())
            if not cat_id:
                cat_id = str(uuid.uuid4())
                cat_code = "".join(ch for ch in cat.upper() if ch.isalnum())[:20] or f"EXP{len(exp_cats_by_name)+1}"
                if cat_code in {v[:20] for v in exp_cats_by_name}:
                    cat_code = f"{cat_code[:14]}_{len(exp_cats_by_name)+1}"
                db.execute(
                    text(
                        "INSERT INTO expense_categories (id, organization_id, name, code, created_at, updated_at) "
                        "VALUES (:id, :org, :name, :code, :ts, :ts)"
                    ),
                    {"id": cat_id, "org": org_id, "name": cat[:100], "code": cat_code, "ts": now_ts},
                )
                exp_cats_by_name[cat.lower()] = cat_id
            amt = Decimal(str(e.get("amt") or 0))
            paid_to = str(e.get("paidTo") or cat)[:150]
            sig = (ed.isoformat(), float(amt), paid_to.lower())
            if sig in existing_exp:
                continue
            pm = str(e.get("paymentType") or "Cash")
            sub = str(e.get("sub") or "")
            rem = str(e.get("remarks") or "")
            desc = f"[{pm}] {cat}" + (f" - {sub}" if sub else "") + (f" ({rem})" if rem else "")
            db.add(
                Expense(
                    id=str(uuid.uuid4()),
                    organization_id=org_id,
                    branch_id=branch_id,
                    category_id=cat_id,
                    expense_number=f"EXP-{seq_exp:04d}",
                    expense_date=ed,
                    amount=amt,
                    tax_amount=Decimal("0.00"),
                    total_amount=amt,
                    paid_to=paid_to,
                    description=desc[:450],
                    status="APPROVED",
                )
            )
            existing_exp.add(sig)
            exp_added += 1
            seq_exp += 1
        db.commit()
        print(f"7. Expenses added: {exp_added}")

        # ── 8. Employees ──────────────────────────────────────────────────────
        emps_all = db.scalars(select(Employee).where(Employee.organization_id == org_id)).all()
        emp_by_phone = {clean_phone(e.phone): e for e in emps_all if clean_phone(e.phone)}
        existing_emp_codes = {e.employee_code for e in emps_all if e.employee_code}
        emp_added = 0
        seq_emp = len(emps_all) + 1
        for e in owner.get("emp", []) if isinstance(owner.get("emp"), list) else []:
            ph = clean_phone(e.get("ph"))
            if ph and ph in emp_by_phone:
                continue
            name = str(e.get("name") or "Staff").strip()
            parts = name.split(" ", 1)
            emp_code = str(e.get("code") or f"EMP-{seq_emp:04d}")[:30]
            while emp_code in existing_emp_codes:
                seq_emp += 1
                emp_code = f"EMP-{seq_emp:04d}"
            existing_emp_codes.add(emp_code)
            db.add(
                Employee(
                    id=str(uuid.uuid4()),
                    organization_id=org_id,
                    branch_id=branch_id,
                    employee_code=emp_code,
                    first_name=parts[0][:80],
                    last_name=(parts[1] if len(parts) > 1 else "")[:80],
                    phone=ph or f"80000{seq_emp:05d}"[-10:],
                    status="ACTIVE",
                    salary_type="MONTHLY",
                    base_salary=Decimal(str(e.get("sal") or 0)),
                    joining_date=parse_date(e.get("jd"), date(2026, 11, 1)),
                    is_active=True,
                )
            )
            if ph:
                emp_by_phone[ph] = True  # type: ignore
            emp_added += 1
            seq_emp += 1
        db.commit()
        print(f"8. Employees added: {emp_added}")

        # ── Summary Counts ────────────────────────────────────────────────────
        print("\n=== FINAL RAILWAY DB COUNTS ===")
        print("Products:", db.scalar(select(func.count(Product.id))))
        print("Customers:", db.scalar(select(func.count(Customer.id))))
        print("Suppliers:", db.scalar(select(func.count(Supplier.id))))
        print("Orders:", db.scalar(select(func.count(Order.id))))
        print("PurchaseOrders:", db.scalar(select(func.count(PurchaseOrder.id))))
        print("Vehicles:", db.scalar(select(func.count(Vehicle.id))))
        print("Expenses:", db.scalar(select(func.count(Expense.id))))
        print("Employees:", db.scalar(select(func.count(Employee.id))))


if __name__ == "__main__":
    main()
