# HSN & GST — Complete Excel Export Implementation Report

**Module:** Admin → HSN & GST (`/hsn-gst`)  
**Date:** 2026-12-04

---

## 1. Changed Files

1. **`backend/app/api/v1/endpoints/admin_modules.py`**
   - Extracted `HSN_ORDER_REPORT_HEADERS` and `_build_hsn_gst_order_report_rows(...)` so both `/api/v1/admin/hsn-gst/export-report` and `/api/v1/admin/hsn-gst/export-workbook` share the exact 49-column order GST/HSN report logic without duplication.
   - Added `GET /api/v1/admin/hsn-gst/export-workbook` (protected by `require_admin_user`) returning a styled 5-sheet `.xlsx` workbook via `openpyxl` and `StreamingResponse` with `Content-Disposition: attachment; filename="<Org_Name>_HSN_GST_<YYYY-MM-DD>.xlsx"`.
2. **`frontend/src/features/hsn-gst/pages/HsnGstMasterPage.tsx`**
   - Enhanced the existing **Export Excel** button (`handleExportExcel`) to request the `.xlsx` blob from `/api/v1/admin/hsn-gst/export-workbook` using the current `date_from`, `date_to`, and `search` filters.
   - Preserved the existing page layout, date pickers, search input, loading state (`isExporting`), and error toast handling (including parsing JSON error details from blob error responses).

---

## 2. Workbook Sheet Details

The downloaded `.xlsx` file contains **5 sheets**:

1. **`data` (49-Column Order GST & HSN Report)**
   - Exact 49 headings: `Sl No`, `Dc Name`, `Sku No`, `Order Created On`, `UUID`, `Date`, `Order No.`, `Invoice No.`, `E Way Bill Number`, `IRN Number`, `empID`, `Order Taken By`, `Order Taken Email`, `Main Category`, `Brand`, `Customer Name`, `Party GSTIN`, `HSN Code`, `Item Name`, `Local Name`, `UOM`, `Quantity`, `Move Back`, `Prime Qty`, `Total Prime Qty`, `GST Rate`, `CESS Rate`, `Tax Amount`, `Taxable Value`, `SGST Amount`, `CGST Amount`, `CESS`, `IGST Amount`, `Net Amount`, `Cash Received`, `Bank Name`, `Bank Paid`, `Partial Return Remarks`, `Reason for Partial Return Remarks`, `Full Return Remarks`, `Reason for Full Return Remarks`, `Route`, `Pincode`, `ShopName`, `Village`, `Taluk`, `R-V`, `R-V-C`, `Source`.
   - Filtered by `[date_from, date_to]` (IST), optional `branch_id` / `X-Branch-ID`, and optional `search`.

2. **`HSN & GST Master`**
   - Columns: `Serial Number`, `HSN Code`, `Description`, `GST Rate (%)`, `Number of SKUs Using It`, `Created Date`, `Last Updated Date`, `Record Status`.

3. **`SKU Mapping`**
   - Columns: `Serial Number`, `Product Name`, `SKU Code`, `Barcode`, `HSN Code`, `HSN Description`, `GST Rate (%)`, `Product Category`, `Product Status`.
   - Includes all non-deleted organization products/variants (no pagination limit). Products without an HSN mapping are exported with blank `HSN Code`, `HSN Description`, and `GST Rate (%)` without silently inventing an HSN.

4. **`GST Summary`**
   - Columns: `HSN Code`, `Description`, `GST Rate`, `Total Mapped SKUs`, `Product Count`.
   - Deduplicated per HSN code and computed directly from `Product` → `ProductVariant` and `Product.tax_config_id` relationships with no double counting.

5. **`Export Information`**
   - Includes Organization Name, Selected Branch / Permitted Scope, Export Date and Time (IST), Selected From Date, Selected To Date, Applied Search Filter, and exported row counts for each sheet.

---

## 3. Query Approach & Authorization

- **Tenant & Branch Isolation:** Scoped strictly to `current_user.organization_id`. Optional `branch_id` / `X-Branch-ID` is validated with `current_user.can_access_branch(...)` (returning HTTP 403 on unauthorized branch access).
- **Bulk Queries (No N+1, No Pagination Limit):** Loads `ProductTaxConfiguration`, `Product` (excluding soft-deleted IDs via `_active_deleted_ids`), `ProductVariant`, `ProductBarcode`, and `ProductCategory` in bulk queries using `.in_(...)` lookups.
- **No Side Effects:** Read-only export; no GST rates, product mappings, or financial records are modified.

---

## 4. Verification & Limitations

- **Verified:**
  - `python -m py_compile backend\app\api\v1\endpoints\admin_modules.py` passed with exit code 0.
  - `npx tsc --noEmit` in `frontend` passed with exit code 0.
- **Limitations in Local Environment:**
  - `openpyxl` (listed in `backend/requirements.txt` as `openpyxl>=3.1.5`) and `pytest` are not installed in the global Windows Python environment, so live end-to-end HTTP download and Excel opening were not executed locally and should be verified against the running backend environment.
