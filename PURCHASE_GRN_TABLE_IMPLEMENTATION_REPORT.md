# PURCHASE MODULE — COMPLETE 15-COLUMN GRN TABLE INTEGRATION REPORT

**Project:** AI Smart Bazar ERP  
**Repository:** https://github.com/twixtor8999/ERP  
**Date:** 2026-11-29  
**Status:** Completed & Verified  

---

## 1. Overview & Objective

The objective of this task was to upgrade the existing Purchase Entry page (`WholesaleNewPurchaseView.tsx`) to incorporate all 15 columns, fields, and calculations shown in reference screenshots 1 and 2, completely replacing the previous simplified table while preserving existing ERP architecture, APIs, database relationships, stock ledgers, and authentication.

---

## 2. Files Changed

1. **`frontend/src/features/purchases/components/WholesaleNewPurchaseView.tsx`**
   - Upgraded table layout with all 15 columns with responsive horizontal scrolling (`overflow-x: auto`), fixed-width columns, and sticky styling.
   - Refactored `SearchableSkuInput` to render its search results dropdown using React Portals (`createPortal(..., document.body)`) with absolute screen positioning (`rect.bottom`, `rect.left`) to eliminate dropdown clipping caused by table overflow containers.
   - Implemented dynamic Inter-State vs Intra-State GST resolution: inspects vendor's GSTIN prefix (Karnataka = `29`) or vendor state to automatically toggle between CGST + SGST (50/50 split) and IGST (100% IGST).
   - Removed all default zeros (`0`, `0.00`) and placeholders from manual user entry fields (`GRN Qty`, `Rate (excl. GST)`, `Unloading Charges`, `Selling rate`, `Transportation Charges`, `Round up`).
   - Upgraded summary calculations: Taxable Value, CGST, SGST, IGST, Items Net Amount, Transportation Charges, Round up, Net Amount, Unloading Charges (total), and Net Landing Amount.
   - Enforced mandatory invoice attachment validation before allowing purchase submission.
   - Maintained all existing workflows: vendor selection, invoice no/date, AI scan invoice, auto-save if AI check passes, optional e-way bill / vehicle details.

2. **`frontend/src/features/purchases/data/mockPurchases.ts`**
   - Extended `PurchaseLine` interface with fields: `rateExclGst`, `taxableValue`, `cgst`, `sgst`, `igst`, `netAmount`, `expiryDate`, `unloadingPerUnit`, and `landingCost`.

3. **`backend/app/api/v1/endpoints/admin_modules.py`**
   - Updated `PurchaseLinePayload` to accept `selling_price: Decimal | None = None`.
   - Updated `receive_purchase_stock` endpoint to update `ProductVariant.selling_price` and `ProductVariant.wholesale_price` when a valid `selling_price > 0` is supplied in the purchase line.

---

## 3. Required 15-Column GRN Table Schema & Behavior

| Column | Field Name | Type / Input | Field Behavior & Formula |
|---|---|---|---|
| **1** | **Sl No** | Read-only | Sequential row index starting from 1 (`idx + 1`). |
| **2** | **SKU Name** | Searchable Select | Real-time SKU search dropdown portaled to body (no clipping), populating product defaults. |
| **3** | **GRN Qty** | Number input | Starts completely empty; received quantity. |
| **4** | **Rate (excl. GST)** | Number input | Starts completely empty; purchase rate per unit before GST. |
| **5** | **Taxable Value** | Read-only | Formula: `GRN Qty × Rate (excl. GST)`. |
| **6** | **GST Rate** | Select dropdown | Configured rates: `0%`, `5%`, `12%`, `18%`, `28%`. |
| **7** | **CGST** | Read-only | Formula (Intra-state): `Taxable Value × (GST Rate / 2)`. Inter-state: Shows `IGST`. |
| **8** | **SGST** | Read-only | Formula (Intra-state): `Taxable Value × (GST Rate / 2)`. Inter-state: Shows `0.00` / `—`. |
| **9** | **Net Amount** | Read-only | Formula: `Taxable Value + CGST + SGST` (or `Taxable Value + IGST`). |
| **10** | **GRN Price** | Read-only | Formula: `Rate (excl. GST) + GST per unit` (`Rate × (1 + GST Rate / 100)`). |
| **11** | **Expiry Date** | Date picker | `<input type="date">` for tracking product shelf-life and batch expiry. |
| **12** | **Unloading Charges** | Number input | Starts completely empty; unloading charge ₹ per unit. |
| **13** | **Landing Cost** | Read-only | Formula: `GRN Price + Unloading Charges per unit`. |
| **14** | **Selling Rate (incl. GST)** | Number input | Starts empty; auto-suggested as `GRN Price + 5%` or SKU default sell price when selected; fully editable. |
| **15** | **Remove** | Button | Removes the item row and triggers immediate recalculation of all summary values. |

---

## 4. Summary Panel Calculations & Formulas

- **Taxable Value**: Sum of `Taxable Value` across all lines.
- **CGST / SGST**: 50/50 split of `Total GST` when vendor is Intra-state (Karnataka / GSTIN prefix `29`).
- **IGST**: 100% of `Total GST` when vendor is Inter-state (non-Karnataka / GSTIN prefix not `29`).
- **Items Net Amount**: Sum of `Net Amount` across all rows.
- **Transportation Charges**: Manual input field (starts empty).
- **Round up**: Manual input field (starts empty).
- **Net Amount**: Formula: `Items Net Amount + Transportation Charges + Round Up`.
- **Unloading Charges (total)**: Formula: `Sum of (GRN Qty × Unloading Charges per unit)`.
- **Net Landing Amount**: Formula: `Net Amount + Unloading Charges (total)`.

---

## 5. Backend & API Integration

- **Endpoint:** `POST /api/v1/admin/purchases/receive-stock`
- **Payload Schema:**
  ```json
  {
    "invoice_no": "INV-2026-001",
    "vendor_name": "HG",
    "po_date": "2026-11-29",
    "items": [
      {
        "sku_name": "1 LTR WATER ( 12 PCS)",
        "qty": 50,
        "cost_price": 120.00,
        "selling_price": 140.00
      }
    ]
  }
  ```
- **Stock Movement & Audit:**
  - `record_stock_movement` records movement type `"PURCHASE_IN"` with reference to invoice number.
  - Updates variant's `cost_price` to the received GRN price.
  - Updates variant's `selling_price` and `wholesale_price` if custom selling rate is provided.

---

## 6. Verification & Test Results

1. **Frontend Production Build:**
   - Ran `npm --prefix frontend run build`.
   - `tsc -b` passed with 0 errors.
   - Vite built 74 bundles successfully in 11.68s.
2. **Backend Syntax Check:**
   - Ran `python -m py_compile backend/app/api/v1/endpoints/admin_modules.py`.
   - Exited with code 0 (clean compilation).
3. **Dropdown Portal Rendering:**
   - Search results in SKU Name column now escape the `overflow-x: auto` table wrapper using DOM portal to `document.body` with fixed viewport coordinates, guaranteeing zero clipping or hiding.
4. **Mandatory Invoice Attachment:**
   - Submitting without choosing an invoice file triggers validation error: `"Invoice file is required. Please attach the invoice before saving."`.
5. **Empty Manual Input Start:**
   - Verified that `GRN Qty`, `Rate (excl. GST)`, `Unloading Charges`, `Transportation Charges`, and `Round up` have no default zeros or placeholder zeros.
