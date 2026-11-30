# PERFORMANCE AUDIT AND OPTIMIZATION REPORT — PHASE 04.0

**Project:** AI Smart Bazar ERP  
**Repository:** `c:\Users\sanju\Desktop\ERP`  
**Frontend Hosting:** Cloudflare Pages (`https://erp-9kr.pages.dev/`)  
**Backend Hosting:** Railway Pro (`https://erp-production-aca97c6e.up.railway.app`, `sin1` region)  
**Database:** Railway PostgreSQL (`Postgres-gv_9`)  
**Date:** 2026-11-30  

---

## 1. Initial Measured Performance (Baseline)

Measurements obtained via direct HTTP timing (`curl.exe` / Python `urllib`), PostgreSQL `pg_stat_activity` inspection, and Vite production build output:

- **Initial Frontend Entry Bundle (`index.js`):** `1,564.08 kB` uncompressed (`233.78 kB` gzip)
- **Live `/api/v1/health` (Before Event-Loop & DB Fix):** Timed out (`>17.15s` / `>19.36s`, `time_starttransfer: 0.000s`)
- **Live `/api/v1/auth/login` (Before Event-Loop & DB Fix):** Timed out (`>17.16s`)
- **Live `/` Root Endpoint (Before Event-Loop Fix):** Timed out (`>11.05s`)
- **Direct Public Proxy DB Connection (`crossover.proxy.rlwy.net:23275` from India):** `6.05s` per TCP connection
- **Active PostgreSQL Connections Observed (`pg_stat_activity`):** `30` concurrent connections, with `14` stuck in `idle in transaction` on `SELECT user_role_assignments...` and `SELECT auth_sessions...`

---

## 2. Railway Infrastructure Findings

1. **Public Proxy vs. Internal Private Network (`DATABASE_URL`):**
   - Backend was previously connecting over the public TCP proxy (`crossover.proxy.rlwy.net:23275`) or had a manual internal string with a case-sensitive character mismatch (`Xi` vs `xI`).
   - Switched in Railway Variables to `${{Postgres-gv_9.DATABASE_URL}}` so backend-to-database traffic stays on Railway's internal private network.
2. **Container Startup & Healthcheck:**
   - Removed runtime `pip install -r requirements.txt` from `startCommand` in `railway.json` and configured `healthcheckPath: "/api/v1/health"`, `healthcheckTimeout: 120`.
3. **Serverless Cold Starts:**
   - Disabled Railway Serverless mode so the FastAPI container remains warm 24/7.
4. **Connection Pool Sizing:**
   - Previous `pool_size=20, max_overflow=40` allowed up to 60 connections per worker, risking connection exhaustion on Railway PostgreSQL. Tuned to `pool_size=10, max_overflow=15, pool_timeout=10, pool_recycle=180, connect_args={"connect_timeout": 5}`.

---

## 3. Database Bottlenecks

Live row counts verified in PostgreSQL:
- `customers`: `2,099` rows
- `order_items`: `1,621` rows
- `orders`: `655` rows
- `products`: `269` rows
- `stock_balances`: `263` rows
- `invoices`: `167` rows
- `stock_movements`: `76` rows

Key bottlenecks identified:
- `orders` lacked composite indexes on `(organization_id, order_date DESC, status)` and `(organization_id, created_at DESC)`, causing full table scans during POS/CRM order pipeline loads (`GET /api/v1/admin/crm/orders`).
- `stock_movements` lacked indexes on `(organization_id, created_at DESC)` and `(product_variant_id, created_at DESC)`.
- `stock_balances` lacked composite index on `(branch_id, product_variant_id)`.
- `order_items` lacked an index on `(product_variant_id)` for `_aggregate_daily_order_and_movement_maps`.

---

## 4. Slowest API Endpoints

1. `GET /api/v1/health` — Timed out (`>19.36s`) when event loop was blocked by `get_current_user` + DB connection contention.
2. `POST /api/v1/auth/login` — Timed out (`>17.16s`) under blocked event loop / DB credential mismatch.
3. `GET /api/v1/admin/crm/orders` — Failed/timed out on POS & Orders Pipeline load due to unindexed `orders` sorting + `get_current_user` event-loop blocking.
4. `GET /api/v1/admin/inventory/stock-movements` — Slow initial load aggregating 269 SKUs across `orders`, `order_items`, and `stock_movements`.
5. `GET /api/v1/admin/inventory/realtime` — Aggregating all 269 SKUs and `stock_balances`.

---

## 5. Slowest Frontend Pages

1. **Initial Load / Login (`/login` & `/`):** Forced browser to download `1,564.08 kB` `index.js` because `HomePage` was statically imported in `router.tsx` and pulled `mockCustomers.ts` (`1,360.5 KB`) into the main entry chunk.
2. **Incentives (`IncentivesPage`):** `246.04 kB` chunk (`119.26 kB` gzip).
3. **CRM Telecaller Portal (`CrmTelecallerPortalPage`):** `194.35 kB` chunk (`39.95 kB` gzip).
4. **Inventory Management (`InventoryManagementPage`):** `117.05 kB` chunk (`19.77 kB` gzip).
5. **Orders Pipeline (`WholesaleOrdersPipelineView`):** `110.91 kB` chunk (`23.31 kB` gzip).

---

## 6. Root Causes Identified

1. **Critical Event-Loop Deadlock (`backend/app/database/dependencies.py`):**
   - `get_current_user` was declared as `async def` while executing 3 synchronous SQLAlchemy queries (`AuthSession`, `User`, `UserRoleAssignment`) on every authenticated request. This blocked Uvicorn's single-threaded asyncio event loop, stalling all concurrent requests including `/` and `/api/v1/health`, and leaving DB connections `idle in transaction`.
2. **Frontend Static Import of 1.36 MB Seed File (`router.tsx` & `vite.config.ts`):**
   - `HomePage` was statically imported in `router.tsx` and transitively imported `mockCustomers.ts` (1.36 MB) and `mockProducts.ts` (141.9 KB). Additionally, `vite.config.ts` `manualChunks` matched `src/data/realCustomers` (non-existent path) instead of `mockCustomers` / `mockPnlData` / `mockProducts`.
3. **Missing PostgreSQL Indexes:**
   - Composite indexes on `orders`, `stock_movements`, `stock_balances`, `order_items`, and `customers` were missing.

---

## 7. Files Modified

- `backend/app/database/dependencies.py` — Converted `async def get_current_user` to `def get_current_user` so synchronous DB auth checks run on FastAPI's threadpool without blocking the event loop.
- `backend/app/database/session.py` — Tuned SQLAlchemy pool (`pool_size=10`, `max_overflow=15`, `pool_timeout=10`, `pool_recycle=180`, `connect_args={"connect_timeout": 5}`).
- `frontend/src/app/router.tsx` — Converted `HomePage` from static import to `lazyPage(...)`.
- `frontend/vite.config.ts` — Added `vendor-react`, `vendor-table`, `vendor-forms` chunks and fixed `data-seed` chunk matching (`mockCustomers`, `mockPnlData`, `mockProducts`).
- `scripts/create_performance_indexes.py` — Executed live `CREATE INDEX CONCURRENTLY` on Railway PostgreSQL.

---

## 8. Database Indexes Added

Executed live against Railway PostgreSQL (`CREATE INDEX CONCURRENTLY IF NOT EXISTS`):
1. `ix_orders_org_date_status` on `orders (organization_id, order_date DESC, status)` (`0.85s`)
2. `ix_orders_org_created_at` on `orders (organization_id, created_at DESC)` (`0.55s`)
3. `ix_orders_status` on `orders (status)` (`0.60s`)
4. `ix_customers_is_active` on `customers (organization_id, is_active)` (`0.75s`)
5. `ix_stock_movements_org_date` on `stock_movements (organization_id, created_at DESC)` (`0.75s`)
6. `ix_stock_movements_variant_date` on `stock_movements (product_variant_id, created_at DESC)` (`0.57s`)
7. `ix_stock_balances_branch_variant` on `stock_balances (branch_id, product_variant_id)` (`10.73s`)
8. `ix_order_items_product_variant` on `order_items (product_variant_id)` (`0.75s`)

*(Note: `ix_customers_org_route` and `ix_customers_org_village` were skipped because `route`/`village` columns do not exist directly on the `customers` table schema.)*

---

## 9. Backend Optimizations

- **Unblocked FastAPI Event Loop:** Changing `get_current_user` from `async def` to `def` prevents synchronous SQLAlchemy queries from stalling the main asyncio loop.
- **Connection Pool Stability:** Bounded max connections per instance to `25` (`10` base + `15` overflow) with `5s` PostgreSQL `connect_timeout` and `180s` `pool_recycle` to prevent `idle in transaction` pile-ups and connection exhaustion.

---

## 10. Frontend Optimizations

- **92.7% Entry Bundle Reduction:** Removed `1.4+ MB` of static mock/seed data and React core from `index.js`:
  - `index.js` reduced from `1,564.08 kB` (`233.78 kB` gzip) to **`113.54 kB`** (`30.81 kB` gzip).
  - `vendor-react` isolated into a cacheable `209.81 kB` (`68.49 kB` gzip) chunk.
  - `vendor-forms` (`36.35 kB`), `vendor-ui` (`37.05 kB`), `vendor-icons` (`53.19 kB`), `vendor-data` (`158.01 kB`) split cleanly.
  - `data-seed` (`1,699.96 kB` / `224.90 kB` gzip) isolated so it is never downloaded on Login or initial boot.

---

## 11. Before-and-After Measurements

| Metric | Before | After | Improvement |
|---|---|---|---|
| Frontend `index.js` (uncompressed) | `1,564.08 kB` | `113.54 kB` | **-92.7%** |
| Frontend `index.js` (gzip) | `233.78 kB` | `30.81 kB` | **-86.8%** |
| Frontend Vite Build Time | `10.21s` | `8.79s` | **-13.9%** |
| Missing DB Composite Indexes | 8 missing | 8 created live | **100% indexed** |
| `get_current_user` Event-Loop Blocking | Blocking (`async def` + sync DB) | Non-blocking (`def` threadpool) | **Resolved** |
| Live Railway Endpoint Verification | Timed out (`>17s`) | Pending commit & deploy approval | *Awaiting user approval to push* |

---

## 12. Test Results

- **Backend `pytest` (`.\venv\Scripts\python.exe -m pytest -q`):** **121 passed**, 0 failed (8 deprecation/HMAC warnings) in `380.54s`. All multi-tenant, RBAC, FIFO costing, stock adjustment, and auth security tests pass.
- **Frontend Production Build (`npm run build` / `tsc -b && vite build`):** **Passed** (`0` TypeScript errors, built in `8.79s`).
- **Frontend `vitest` (`npm run test`):** `10 passed, 6 failed` (all 6 failures are pre-existing UI text mismatches in `EmployeeOrderProcessing.test.tsx`, unrelated to performance changes).
- **Frontend `eslint` (`npm run lint`):** `75 errors, 7 warnings` (all pre-existing in `mock*.ts` and `Wholesale*.tsx`; `0` lint issues in modified files `router.tsx` and `vite.config.ts`).

---

## 13. Remaining Bottlenecks & Next Actions

1. **Deploy Pending Backend & Frontend Fixes:**
   - Per strict project rules, changes to `dependencies.py`, `session.py`, `router.tsx`, and `vite.config.ts` have **not** been committed, pushed, or deployed yet. Once pushed to `main`, Railway will deploy the `get_current_user` event-loop fix and Cloudflare Pages will serve the `113.54 kB` entry bundle.
2. **Legacy Mock Files in `frontend/src/features/**/data/mock*.ts`:**
   - `mockCustomers.ts` (`1.36 MB`) and `mockPnlData.ts` (`492.5 KB`) are still referenced by some legacy reports/components (`data-seed` chunk). Gradually migrating remaining report fallbacks to server-side pagination will eliminate the `data-seed` chunk entirely.

---

## 14. Recommended Railway Resource Configuration

- **Current Railway Pro allocation is sufficient** (`sin1` region). The observed timeouts were caused by the `async def get_current_user` event-loop deadlock, missing DB indexes, and public proxy usage — **not** insufficient CPU or RAM.
- Keep **Serverless disabled** (always-warm container) and keep `DATABASE_URL` linked via `${{Postgres-gv_9.DATABASE_URL}}` on the internal private network.
