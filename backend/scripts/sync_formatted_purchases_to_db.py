import json
import uuid
from decimal import Decimal
from datetime import date
from sqlalchemy import create_engine, select, text, func
from sqlalchemy.orm import Session
from app.core.config import settings
from app.models import (
    Branch,
    Organization,
    Product,
    ProductVariant,
    PurchaseOrder,
    PurchaseOrderItem,
    Supplier,
    Warehouse,
)

with open("backend/scripts/formatted_purchases_45.json", "r", encoding="utf-8") as f:
    pos_data = json.load(f)

engine = create_engine(settings.DATABASE_URL)

with Session(engine) as db:
    branch = db.scalar(select(Branch))
    warehouse = db.scalar(select(Warehouse))
    if not branch or not warehouse:
        raise RuntimeError("Branch/Warehouse not found")
    org_id = branch.organization_id
    branch_id = branch.id
    
    # Cache suppliers by lowercase company_name
    suppliers = db.scalars(select(Supplier).where(Supplier.organization_id == org_id)).all()
    supplier_map = {s.company_name.strip().lower(): s for s in suppliers}
    default_supplier = suppliers[0] if suppliers else None
    
    # Cache product variants
    variants = db.scalars(select(ProductVariant)).all()
    variant_by_id = {v.id: v for v in variants}
    products = db.scalars(select(Product).where(Product.organization_id == org_id)).all()
    product_by_name = {p.name.strip().lower(): p for p in products}
    variant_by_prod_id = {v.product_id: v for v in variants}
    
    print(f"Loaded {len(pos_data)} purchases to sync.")
    
    po_synced = 0
    items_synced = 0
    
    for p in pos_data:
        inv_no = p["invoiceNo"].strip()
        vname = p["vendorName"].strip()
        
        # Match supplier
        sup = supplier_map.get(vname.lower())
        if not sup:
            # Create supplier if missing
            sup_code = f"SUP-{abs(hash(vname)) % 100000:05d}"
            sup = Supplier(
                id=str(uuid.uuid4()),
                organization_id=org_id,
                supplier_code=sup_code,
                company_name=vname,
                contact_person="Manager",
                phone="9876543210",
                state="Karnataka",
                is_active=True,
            )
            db.add(sup)
            db.flush()
            supplier_map[vname.lower()] = sup
            
        po_date = date.fromisoformat(p["date"][:10])
        total_amt = Decimal(str(p["totalAmount"]))
        subtotal = Decimal(str(p["taxableValue"]))
        tax_amt = Decimal(str(round(p["cgst"] + p["sgst"] + p["igst"], 2)))
        
        # Find or create PurchaseOrder
        db_po = db.scalar(
            select(PurchaseOrder).where(
                PurchaseOrder.organization_id == org_id,
                PurchaseOrder.po_number == inv_no,
            )
        )
        if not db_po:
            db_po = PurchaseOrder(
                id=str(uuid.uuid4()),
                organization_id=org_id,
                branch_id=branch_id,
                supplier_id=sup.id,
                po_number=inv_no,
                po_date=po_date,
                status="APPROVED",
                subtotal=subtotal,
                tax_amount=tax_amt,
                total_amount=total_amt,
                notes=f"Synced from backup ({vname})",
            )
            db.add(db_po)
            db.flush()
        else:
            db_po.supplier_id = sup.id
            db_po.po_date = po_date
            db_po.status = "APPROVED"
            db_po.subtotal = subtotal
            db_po.tax_amount = tax_amt
            db_po.total_amount = total_amt
            db.flush()
            
        # Delete old items if any
        db.execute(text("DELETE FROM purchase_order_items WHERE purchase_order_id = :poid"), {"poid": db_po.id})
        
        # Insert line items
        for line in p.get("lines", []):
            sku_name = line["skuName"].strip()
            # Match variant
            var = None
            prod = product_by_name.get(sku_name.lower())
            if prod:
                var = variant_by_prod_id.get(prod.id)
            if not var and variants:
                var = variants[0]
                
            if var:
                qty = Decimal(str(line["qty"]))
                rate_excl = Decimal(str(line["rateExclGst"]))
                gst_pct = Decimal(str(line["gstPercent"]))
                line_tax = Decimal(str(round(line["cgst"] + line["sgst"] + line["igst"], 2)))
                line_net = Decimal(str(line["netAmount"]))
                
                db.add(
                    PurchaseOrderItem(
                        id=str(uuid.uuid4()),
                        purchase_order_id=db_po.id,
                        product_variant_id=var.id,
                        quantity=qty,
                        unit_price=rate_excl,
                        tax_rate=gst_pct,
                        tax_amount=line_tax,
                        total_amount=line_net,
                    )
                )
                items_synced += 1
                
        po_synced += 1
        
    db.commit()
    print(f"Successfully synced {po_synced} POs and {items_synced} PO items to Railway PostgreSQL!")
