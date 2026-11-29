import json
from pathlib import Path

backup_path = Path("PK-Smart-Bazar-FULL-backup-2026-11-26.json")
with backup_path.open(encoding="utf-8") as f:
    raw = json.load(f)

owner = raw["keys"]["pk3d_owner0"]
if isinstance(owner, str):
    owner = json.loads(owner)

vendors = {v["id"]: v for v in owner.get("ven", [])}
skus = {s["id"]: s for s in owner.get("skus", [])}

purchases_formatted = []

for p in owner.get("pur", []):
    v = vendors.get(p.get("ven"), {})
    vname = v.get("name") or "Vendor Partner"
    vstate = v.get("state") or "Karnataka"
    is_interstate = (vstate.strip().lower() != "karnataka") if vstate else False
    
    inv_no = str(p.get("inv") or p.get("invoiceNo") or "—").strip()
    p_date = str(p.get("date") or "2026-11-23").strip()[:10]
    
    lines_mapped = []
    tot_taxable = 0.0
    tot_cgst = 0.0
    tot_sgst = 0.0
    tot_igst = 0.0
    tot_unloading = 0.0
    
    for idx, l in enumerate(p.get("lines", [])):
        sku_id = l.get("s") or l.get("skuId") or 0
        sku_obj = skus.get(sku_id, {})
        sku_name = sku_obj.get("name") or l.get("skuName") or f"SKU #{sku_id}"
        
        qty = float(l.get("q") or l.get("qty") or 0)
        gst_percent = float(l.get("gst") or l.get("gstPercent") or 0)
        grn_price = float(l.get("grn") or l.get("grnPrice") or 0)
        sell_price = float(l.get("sell") or l.get("sellPrice") or 0)
        
        # Rate excl gst
        if "rate" in l and float(l["rate"]) > 0:
            rate_excl_gst = float(l["rate"])
        elif gst_percent > 0:
            rate_excl_gst = round(grn_price / (1 + gst_percent / 100), 2)
        else:
            rate_excl_gst = grn_price
            
        taxable_value = round(qty * rate_excl_gst, 2)
        total_gst = round(taxable_value * (gst_percent / 100), 2)
        
        if is_interstate:
            cgst = 0.0
            sgst = 0.0
            igst = total_gst
        else:
            cgst = round(total_gst / 2, 2)
            sgst = round(total_gst - cgst, 2)
            igst = 0.0
            
        net_amount = round(taxable_value + total_gst, 2)
        unloading_per_unit = float(l.get("unloading") or l.get("unloadingPerUnit") or 0)
        landing_cost = round(grn_price + unloading_per_unit, 2)
        expiry_date = l.get("exp") or l.get("expiryDate") or ""
        
        tot_taxable += taxable_value
        tot_cgst += cgst
        tot_sgst += sgst
        tot_igst += igst
        tot_unloading += qty * unloading_per_unit
        
        lines_mapped.append({
            "skuId": sku_id,
            "skuName": sku_name,
            "qty": qty,
            "rateExclGst": rate_excl_gst,
            "taxableValue": taxable_value,
            "gstPercent": gst_percent,
            "cgst": cgst,
            "sgst": sgst,
            "igst": igst,
            "netAmount": net_amount,
            "grnPrice": grn_price,
            "expiryDate": expiry_date,
            "unloadingPerUnit": unloading_per_unit,
            "landingCost": landing_cost,
            "sellPrice": sell_price,
            "lineTotal": net_amount
        })
    
    tc = float(p.get("tc") or 0)
    ro = float(p.get("ro") or 0)
    items_net = round(sum(l["netAmount"] for l in lines_mapped), 2)
    net_amount = float(p.get("na") or (items_net + tc + ro))
    unloading_total = round(tot_unloading, 2)
    net_landing = float(p.get("nla") or (net_amount + unloading_total))
    
    att_name = ""
    att_obj = p.get("att")
    if isinstance(att_obj, dict):
        att_name = att_obj.get("name") or ""
    elif isinstance(att_obj, str):
        att_name = att_obj
        
    purchases_formatted.append({
        "id": p.get("id"),
        "date": p_date,
        "vendorId": p.get("ven") or 0,
        "vendorName": vname,
        "invoiceNo": inv_no,
        "totalItems": len(lines_mapped),
        "totalAmount": round(net_amount, 2),
        "status": "approved",
        "att": att_name,
        "lines": lines_mapped,
        "createdAt": p_date,
        "taxableValue": round(tot_taxable, 2),
        "cgst": round(tot_cgst, 2),
        "sgst": round(tot_sgst, 2),
        "igst": round(tot_igst, 2),
        "itemsNetAmount": items_net,
        "transportCharges": tc,
        "roundUp": ro,
        "unloadingTotal": unloading_total,
        "netLandingAmount": round(net_landing, 2),
        "isInterState": is_interstate,
    })

print(f"Formatted {len(purchases_formatted)} purchases.")
with open("backend/scripts/formatted_purchases_45.json", "w", encoding="utf-8") as out:
    json.dump(purchases_formatted, out, indent=2)
print("Saved to backend/scripts/formatted_purchases_45.json")
