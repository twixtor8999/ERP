/**
 * Central API Service Layer — 100% Railway PostgreSQL Backend
 * Zero localStorage caching or mock fallbacks.
 */

import { apiClient } from "@/lib/api/client";
import { tokenStorage } from "@/lib/auth/token-storage";
import { useAuthStore } from "@/stores/auth.store";

// ─── CUSTOMERS ───────────────────────────────────────────────────────────────
export interface ApiCustomer {
  id: string;
  customer_code: string;
  full_name: string;
  phone: string;
  email?: string;
  credit_limit: number;
  current_balance: number;
  is_active: boolean;
  created_at?: string;
}

export async function fetchCustomers(): Promise<ApiCustomer[]> {
  return retryIdempotentGet(async () => {
    const res = await apiClient.get<ApiCustomer[]>("/api/v1/admin/customers?limit=5000");
    return Array.isArray(res.data) ? res.data : [];
  });
}

export async function createCustomer(payload: {
  first_name: string;
  last_name?: string;
  phone: string;
  email?: string;
  company_name?: string;
  route?: string;
  city?: string;
  state?: string;
  address_line1?: string;
  address_line2?: string;
  postal_code?: string;
  gstin?: string;
  aadhaar_number?: string;
  credit_limit?: number;
}): Promise<{ customer_id: string; customer_code: string; display_name: string } | null> {
  const res = await apiClient.post("/api/v1/admin/customers", payload);
  return res.data;
}

// ─── EMPLOYEES ───────────────────────────────────────────────────────────────
export interface ApiEmployee {
  id: string;
  employee_code: string;
  full_name: string;
  phone: string;
  email?: string;
  branch_name: string;
  status: string;
  salary_type: string;
  base_salary: number;
  is_active: boolean;
  joining_date?: string;
  user_id?: string;
  has_login: boolean;
  role: string;
}

export async function fetchEmployees(): Promise<ApiEmployee[]> {
  const res = await apiClient.get<ApiEmployee[]>("/api/v1/admin/employees");
  return Array.isArray(res.data) ? res.data : [];
}

export async function createEmployee(payload: {
  first_name: string;
  last_name?: string;
  phone: string;
  email?: string;
  salary_type?: string;
  base_salary?: number;
  role?: string;
  branch_id?: string;
  create_login_account?: boolean;
  initial_password?: string;
}): Promise<{ employee_id: string; employee_code: string } | null> {
  const res = await apiClient.post("/api/v1/admin/employees", payload);
  return res.data;
}

// ─── ATTENDANCE ──────────────────────────────────────────────────────────────
export interface ApiAttendance {
  id: string;
  employee_id: string;
  employee_name: string;
  date: string;
  check_in?: string;
  check_out?: string;
  status: string;
}

export async function fetchAttendance(dateFrom?: string, dateTo?: string): Promise<ApiAttendance[]> {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  const res = await apiClient.get<ApiAttendance[]>(`/api/v1/admin/attendance?${params}`);
  return Array.isArray(res.data) ? res.data : [];
}

// ─── SALARY SLIPS ────────────────────────────────────────────────────────────
export interface ApiSalarySlip {
  id: string;
  employee_id: string;
  employee_name: string;
  month: string;
  gross_salary: number;
  net_salary: number;
  status: string;
  paid_on?: string;
}

export async function fetchSalarySlips(month?: string): Promise<ApiSalarySlip[]> {
  const params = month ? `?month=${month}` : "";
  const res = await apiClient.get<ApiSalarySlip[]>(`/api/v1/admin/salary-slips${params}`);
  return Array.isArray(res.data) ? res.data : [];
}

// ─── EXPENSES ────────────────────────────────────────────────────────────────
export interface ApiExpense {
  id: string;
  date: string;
  category: string;
  sub_category?: string;
  amount: number;
  payment_type: string;
  paid_to?: string;
  vehicle_no?: string;
  bill_no?: string;
  remarks?: string;
  approved_by?: string;
  approved_at?: string;
}

export async function fetchExpenses(dateFrom?: string, dateTo?: string): Promise<ApiExpense[]> {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  const res = await apiClient.get<ApiExpense[]>(`/api/v1/admin/expenses?${params}`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function createExpense(payload: {
  date: string;
  category: string;
  sub_category?: string;
  amount: number;
  payment_type: string;
  paid_to?: string;
  vehicle_no?: string;
  bill_no?: string;
  remarks?: string;
  allow_duplicate?: boolean;
}): Promise<{ expense_id: string } | null> {
  const res = await apiClient.post("/api/v1/admin/expenses", payload);
  return res.data;
}

export async function approveExpense(expenseId: string): Promise<{
  success: boolean;
  id: string;
  approved_by: string;
  approved_at: string;
}> {
  const res = await apiClient.post(`/api/v1/admin/expenses/${expenseId}/approve`);
  return res.data;
}

// ─── PURCHASES / SUPPLIERS ───────────────────────────────────────────────────
export interface ApiSupplier {
  id: string;
  name: string;
  company_name?: string;
  phone?: string;
  gstin?: string;
  email?: string;
  is_active?: boolean;
}

export interface ApiPurchase {
  id: string;
  date: string;
  invoice_number: string;
  supplier_name: string;
  supplier_id?: string;
  total_amount: number;
  status: string;
  items: Array<{
    product_name: string;
    quantity: number;
    unit_cost: number;
    total_cost: number;
  }>;
  created_at?: string;
}

export async function fetchSuppliers(): Promise<ApiSupplier[]> {
  const res = await apiClient.get<ApiSupplier[]>("/api/v1/admin/suppliers");
  return Array.isArray(res.data) ? res.data : [];
}

export interface ApiStockSplitPayload {
  parent_variant_id?: string;
  parent_sku_name?: string;
  out_qty: number;
  items: Array<{
    child_variant_id?: string;
    child_sku_name?: string;
    in_qty: number;
    selling_price?: number;
  }>;
  shrinkage_qty?: number;
  notes?: string;
  idempotency_key?: string;
}

export async function fetchStockSplits(): Promise<any[]> {
  const res = await apiClient.get<any[]>("/api/v1/admin/inventory/stock-splits");
  return Array.isArray(res.data) ? res.data : [];
}

export async function executeStockSplit(payload: ApiStockSplitPayload): Promise<{ success: boolean; voucher_id: string }> {
  const res = await apiClient.post<{ success: boolean; voucher_id: string }>("/api/v1/admin/inventory/stock-split", payload);
  return res.data;
}

export async function fetchPurchases(dateFrom?: string, dateTo?: string): Promise<ApiPurchase[]> {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  const res = await apiClient.get<ApiPurchase[]>(`/api/v1/admin/purchases?${params}`);
  return Array.isArray(res.data) ? res.data : [];
}

// ─── VEHICLES / TRIPS ────────────────────────────────────────────────────────
export interface ApiVehicle {
  id: string;
  registration_number: string;
  vehicle_type: string;
  model?: string;
  capacity_kg?: number;
  status: string;
}

export interface ApiTrip {
  id: string;
  trip_number: string;
  vehicle_id: string;
  vehicle_number?: string;
  driver_name?: string;
  date: string;
  status: string;
  total_amount?: number;
  orders_count?: number;
}

export async function fetchVehicles(): Promise<ApiVehicle[]> {
  const res = await apiClient.get<ApiVehicle[]>("/api/v1/admin/vehicles");
  return Array.isArray(res.data) ? res.data : [];
}

export async function fetchTrips(dateFrom?: string, dateTo?: string): Promise<any> {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  const res = await apiClient.get<any>(`/api/v1/admin/trips?${params}`);
  return res.data;
}

// ─── VEHICLE SETTLEMENTS & DENOMINATIONS (AISB-V0.1) ─────────────────────────
export interface ApiVehicleSettlementRow {
  vehicle_id: string;
  vehicle_number: string;
  orders_count: number;
  invoice_amount: number;
  full_return: number;
  partial_return: number;
  old_return: number;
  net_amount: number;
  qr_payment: number;
  cash_received: number;
  bank_payment: number;
  difference: number;
  has_denomination: boolean;
  denomination?: {
    note_500: number;
    note_200: number;
    note_100: number;
    note_50: number;
    note_20: number;
    note_10: number;
    coins: number;
    cash_total: number;
    qr_total: number;
    difference: number;
  } | null;
}

export interface ApiVehicleSettlementSummary {
  date_from: string;
  date_to: string;
  missing_denomination_count: number;
  missing_denomination_alert?: string | null;
  compulsory_alert?: string | null;
  rows: ApiVehicleSettlementRow[];
}

export async function fetchVehicleSettlementSummary(
  dateFrom?: string,
  dateTo?: string
): Promise<ApiVehicleSettlementSummary> {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  const res = await apiClient.get<ApiVehicleSettlementSummary>(`/api/v1/admin/vehicles/settlement-summary?${params}`);
  return res.data;
}

export async function fetchVehicleDenominations(): Promise<any[]> {
  const res = await apiClient.get<any[]>("/api/v1/admin/vehicles/denominations");
  return Array.isArray(res.data) ? res.data : [];
}

export async function saveVehicleDenomination(payload: {
  vehicle_number: string;
  settlement_date: string;
  net_amount: number;
  note_500?: number;
  note_200?: number;
  note_100?: number;
  note_50?: number;
  note_20?: number;
  note_10?: number;
  coins_amount?: number;
  qr_total?: number;
  notes?: string;
}): Promise<any> {
  const res = await apiClient.post("/api/v1/admin/vehicles/denomination", payload);
  return res.data;
}

export interface TripExpensesInput {
  fuel_expense?: number;
  toll_expense?: number;
  driver_allowance?: number; // fixed vehicle rent
  start_odometer?: number;
  end_odometer?: number;
}

export async function completeTrip(
  tripId: string | number,
  payload: TripExpensesInput & { cod_collected?: number; notes?: string }
): Promise<any> {
  const res = await apiClient.post(`/api/v1/admin/trips/${tripId}/complete`, payload);
  return res.data;
}

/** Save KM / rent / diesel / toll on a trip; the backend mirrors them into Expenses (once per trip). */
export async function saveTripExpenses(tripId: string | number, payload: TripExpensesInput): Promise<any> {
  const res = await apiClient.put(`/api/v1/admin/trips/${tripId}/expenses`, payload);
  return res.data;
}

export async function createTrip(payload: {
  vehicle_id: string;
  driver_id?: string;
  route_name: string;
  trip_date?: string;
  start_odometer?: number;
  notes?: string;
  stops: Array<{
    customer_name: string;
    customer_phone?: string;
    delivery_address?: string;
    invoice_number?: string;
    amount_to_collect: number;
  }>;
}): Promise<{ id?: string; trip_id?: string; trip_number: string } | null> {
  const res = await apiClient.post("/api/v1/admin/trips", payload);
  return res.data;
}

export async function deleteTrip(tripId: string): Promise<{ success: boolean; deleted_id?: string }> {
  const res = await apiClient.delete(`/api/v1/admin/trips/${encodeURIComponent(tripId)}`);
  return res.data;
}

// ─── SETTLEMENTS ─────────────────────────────────────────────────────────────
export interface ApiSettlement {
  id: string;
  settlement_date: string;
  opening_cash: number;
  cash_sales: number;
  card_sales: number;
  upi_sales: number;
  expected_total: number;
  actual_total: number;
  discrepancy: number;
  status: string;
  notes?: string;
}

export async function fetchSettlements(): Promise<ApiSettlement[]> {
  const res = await apiClient.get<ApiSettlement[]>("/api/v1/admin/settlements");
  return Array.isArray(res.data) ? res.data : [];
}

export async function saveSettlementToApi(payload: {
  settlement_date: string;
  cash_sales: number;
  card_sales: number;
  upi_sales: number;
  expected_total: number;
  actual_total: number;
  discrepancy: number;
  status?: string;
  notes?: string;
}): Promise<{ id: string; settlement_date: string; status: string } | null> {
  const res = await apiClient.post("/api/v1/admin/settlements", payload);
  return res.data;
}

// ─── LIVE INVENTORY (RAILWAY POSTGRESQL) ────────────────────────────────────
export interface ApiRealtimeSku {
  id: number;
  variantId: string;
  productId: string;
  name: string;
  code: string;
  category: string;
  opening: number;
  purchase: number;
  purchaseReturn: number;
  sales: number;
  salesReturn: number;
  splitIn: number;
  splitOut: number;
  adjustment?: number;
  closing: number;
  baseClosing: number;
  cost: number;
  price: number;
  minStock: number;
  punchOrders: number;
  orderCancel: number;
  available: number;
  stockValue: number;
}

export interface ApiStockMovementRow {
  date: string;
  skuId: number;
  variantId: string;
  skuName: string;
  skuCode?: string;
  opening: number;
  purchase: number;
  purchaseReturn: number;
  sales: number;
  salesReturn: number;
  splitIn: number;
  splitOut: number;
  adjustment?: number;
  closing: number;
  cost: number;
  stockValue: number;
  punchOrders: number;
  orderCancel: number;
  available: number;
}

export interface ApiSkuJourney {
  variantId: string;
  sku: string;
  name: string;
  closing: number;
  cost: number;
  price: number;
  stockValue: number;
  events: Array<{
    date: string;
    type: string;
    reference: string;
    party: string;
    quantity: number;
    qtyDelta: number;
    unitPrice: number;
    amount: number;
    status: string;
  }>;
}

let authSessionEpoch = 0;
let cachedRealtimeInventory: ApiRealtimeSku[] | null = null;
let cachedRealtimeInventoryScope: string | null = null;
let realtimeInventoryInFlight: Promise<ApiRealtimeSku[]> | null = null;
let lastInventoryWsEventAt = 0;

function getCurrentCacheScope(): string {
  const u = useAuthStore.getState().user as any;
  if (!u) return "anon";
  return `${u.id || ""}:${u.organization_id || ""}:${u.active_branch_id || u.branch_id || "all"}`;
}

export function clearAllApiCaches(): void {
  authSessionEpoch += 1;
  cachedRealtimeInventory = null;
  cachedRealtimeInventoryScope = null;
  realtimeInventoryInFlight = null;
  cachedCrmOrders = null;
  cachedCrmOrdersScope = null;
  crmOrdersInFlight = null;
}

export function markInventoryWsEventNow(): void {
  lastInventoryWsEventAt = Date.now();
}

async function retryIdempotentGet<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = err?.response?.status;
      const isTransient = !status || status === 429 || status === 502 || status === 503 || status === 504;
      if (!isTransient || attempt === retries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export function getCachedRealtimeInventory(): ApiRealtimeSku[] | null {
  if (!tokenStorage.getAccessToken()) return null;
  if (cachedRealtimeInventoryScope !== getCurrentCacheScope()) return null;
  return cachedRealtimeInventory;
}

export function invalidateRealtimeInventoryCache(): void {
  cachedRealtimeInventory = null;
  cachedRealtimeInventoryScope = null;
}

export function patchRealtimeInventoryCache(
  items: Array<{
    product_variant_id?: string;
    product_id?: string;
    sku?: string;
    closing_stock?: number;
    reserved_stock?: number;
    available_stock?: number;
  }>
): boolean {
  lastInventoryWsEventAt = Date.now();
  if (!cachedRealtimeInventory || cachedRealtimeInventoryScope !== getCurrentCacheScope() || !Array.isArray(items) || items.length === 0) {
    return false;
  }
  const byVariant = new Map<string, any>();
  const bySku = new Map<string, any>();
  for (const it of items) {
    if (it.product_variant_id) byVariant.set(String(it.product_variant_id), it);
    if (it.sku) bySku.set(String(it.sku).toLowerCase(), it);
  }
  let changed = false;
  cachedRealtimeInventory = cachedRealtimeInventory.map((row) => {
    const match = byVariant.get(row.variantId) || bySku.get((row.code || "").toLowerCase());
    if (!match) return row;
    changed = true;
    const closing = Number(match.closing_stock ?? row.closing);
    const reserved = Number(match.reserved_stock ?? row.punchOrders);
    const available = Math.max(0, Number(match.available_stock ?? closing - reserved));
    return {
      ...row,
      closing,
      baseClosing: closing,
      punchOrders: reserved,
      available,
      stockValue: Math.round(closing * row.cost * 100) / 100,
    };
  });
  return changed;
}

export async function fetchRealtimeInventory(): Promise<ApiRealtimeSku[]> {
  if (realtimeInventoryInFlight) {
    return realtimeInventoryInFlight;
  }
  const reqEpoch = authSessionEpoch;
  const reqScope = getCurrentCacheScope();
  const startedAt = Date.now();
  realtimeInventoryInFlight = retryIdempotentGet(async () => {
    const res = await apiClient.get<ApiRealtimeSku[]>("/api/v1/admin/inventory/realtime");
    const rows = Array.isArray(res.data) ? res.data : [];
    const stillValid =
      reqEpoch === authSessionEpoch &&
      reqScope === getCurrentCacheScope() &&
      Boolean(tokenStorage.getAccessToken()) &&
      startedAt >= lastInventoryWsEventAt;
    if (rows.length > 0 && stillValid) {
      cachedRealtimeInventory = rows;
      cachedRealtimeInventoryScope = reqScope;
    }
    return rows;
  }).finally(() => {
    realtimeInventoryInFlight = null;
  });
  return realtimeInventoryInFlight;
}

export async function fetchStockMovements(
  fromDate: string,
  toDate: string,
  variantId?: string,
  search?: string,
  limit = 100,
  offset = 0
): Promise<ApiStockMovementRow[]> {
  const params = new URLSearchParams();
  if (fromDate) params.set("from_date", fromDate);
  if (toDate) params.set("to_date", toDate);
  if (variantId && variantId !== "all") params.set("variant_id", variantId);
  if (search && search.trim()) params.set("search", search.trim());
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  return retryIdempotentGet(async () => {
    const res = await apiClient.get<ApiStockMovementRow[]>(`/api/v1/admin/inventory/stock-movements?${params}`);
    return Array.isArray(res.data) ? res.data : [];
  });
}

export async function fetchSkuJourney(variantId: string): Promise<ApiSkuJourney> {
  const res = await apiClient.get<ApiSkuJourney>(`/api/v1/admin/inventory/sku-journey/${variantId}`);
  return res.data;
}

export async function adjustInventoryStock(
  variantId: string,
  newClosing: number,
  reason?: string
): Promise<{ success: boolean; closing: number; reserved?: number; available?: number; delta: number }> {
  const res = await apiClient.post("/api/v1/admin/inventory/adjust", {
    variant_id: variantId,
    new_closing: newClosing,
    reason,
  });
  return res.data;
}

export async function fetchInventorySplits(limit = 100): Promise<any[]> {
  const res = await apiClient.get<any[]>(`/api/v1/admin/inventory/splits?limit=${limit}`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function fetchInventoryLedger(
  variantId?: string,
  movementType?: string,
  limit = 200
): Promise<any[]> {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  if (variantId && variantId !== "all") params.set("variant_id", variantId);
  if (movementType && movementType !== "all") params.set("movement_type", movementType);
  const res = await apiClient.get<any[]>(`/api/v1/admin/inventory/ledger?${params}`);
  return Array.isArray(res.data) ? res.data : [];
}

// ─── CRM ORDERS ──────────────────────────────────────────────────────────────
export interface ApiCrmOrder {
  id: string | number;
  order_number: string;
  customer_name: string;
  shop_name?: string;
  phone?: string;
  village?: string;
  route?: string;
  status: string;
  order_date: string;
  delivered?: string;
  total_amount: number;
  return_amount?: number;
  created_by?: string;
  source?: string;
  vehicle_no?: string;
  invoice_number?: string;
  items: Array<{
    product_name: string;
    quantity: number;
    unit_price: number;
    total_amount: number;
  }>;
}

let cachedCrmOrders: ApiCrmOrder[] | null = null;
let cachedCrmOrdersScope: string | null = null;
let crmOrdersInFlight: Promise<ApiCrmOrder[]> | null = null;
let lastOrdersWsEventAt = 0;

export function markOrdersWsEventNow(): void {
  lastOrdersWsEventAt = Date.now();
}

export function getCachedCrmOrders(): ApiCrmOrder[] | null {
  if (!tokenStorage.getAccessToken()) return null;
  if (cachedCrmOrdersScope !== getCurrentCacheScope()) return null;
  return cachedCrmOrders;
}

export function invalidateCrmOrdersCache(): void {
  cachedCrmOrders = null;
  cachedCrmOrdersScope = null;
}

export async function fetchCrmOrders(limit = 5000): Promise<ApiCrmOrder[]> {
  if (crmOrdersInFlight) {
    return crmOrdersInFlight;
  }
  const reqEpoch = authSessionEpoch;
  const reqScope = getCurrentCacheScope();
  const startedAt = Date.now();
  crmOrdersInFlight = retryIdempotentGet(async () => {
    const res = await apiClient.get<ApiCrmOrder[]>(`/api/v1/admin/crm/orders?limit=${limit}`);
    const rows = Array.isArray(res.data) ? res.data : [];
    if (
      reqEpoch === authSessionEpoch &&
      reqScope === getCurrentCacheScope() &&
      Boolean(tokenStorage.getAccessToken()) &&
      startedAt >= lastOrdersWsEventAt
    ) {
      cachedCrmOrders = rows;
      cachedCrmOrdersScope = reqScope;
    }
    return rows;
  }).finally(() => {
    crmOrdersInFlight = null;
  });
  return crmOrdersInFlight;
}

export async function updateCrmOrderStage(
  orderId: string | number,
  stage: string,
  extraData?: Record<string, unknown>
): Promise<boolean> {
  try {
    await apiClient.post(`/api/v1/admin/crm/orders/${orderId}/stage`, { stage, ...extraData });
    return true;
  } catch {
    return false;
  }
}

// ─── INCENTIVES ──────────────────────────────────────────────────────────────
export interface ApiIncentive {
  id: string;
  employee_id?: string;
  employee_name?: string;
  type: string;
  amount: number;
  month?: string;
  status?: string;
}

export async function fetchIncentives(month?: string): Promise<ApiIncentive[]> {
  const params = month ? `?month=${month}` : "";
  const res = await apiClient.get<ApiIncentive[]>(`/api/v1/admin/incentives${params}`);
  return Array.isArray(res.data) ? res.data : [];
}

// ─── ACCOUNTS & CUSTOMER RECEIPTS ────────────────────────────────────────────
export async function fetchAccounts(): Promise<any[]> {
  const res = await apiClient.get<any[]>("/api/v1/admin/accounts");
  return Array.isArray(res.data) ? res.data : [];
}

export async function receiveCustomerPayment(
  customerId: string,
  payload: {
    amount: number;
    payment_method: "CASH" | "UPI";
    reference_number?: string;
    notes?: string;
  }
): Promise<any> {
  const res = await apiClient.post(`/api/v1/admin/customers/${customerId}/receive-payment`, payload);
  return res.data;
}

// ─── ATTENDANCE & SALARY SLIPS WRITE ─────────────────────────────────────────
export async function punchAdminAttendance(payload: {
  employee_id: string;
  attendance_date?: string;
  status: "PRESENT" | "HALF_DAY" | "ABSENT";
  notes?: string;
}): Promise<any> {
  const res = await apiClient.post("/api/v1/admin/attendance", payload);
  return res.data;
}

export async function generateAdminSalarySlips(payload: {
  month: number;
  year: number;
  working_days?: number;
}): Promise<any> {
  const res = await apiClient.post("/api/v1/admin/salary-slips/generate", payload);
  return res.data;
}

// ─── ACCESS REQUESTS / CATALOG / TAX / RECONCILE / REPORTS ───────────────────
export async function fetchAccessRequests(): Promise<any[]> {
  const res = await apiClient.get<any[]>("/api/v1/admin/access-requests");
  return Array.isArray(res.data) ? res.data : [];
}

export async function approveAccessRequest(userId: string): Promise<any> {
  const res = await apiClient.post(`/api/v1/admin/access-requests/${userId}/approve`);
  return res.data;
}

export async function rejectAccessRequest(userId: string): Promise<any> {
  const res = await apiClient.post(`/api/v1/admin/access-requests/${userId}/reject`);
  return res.data;
}

export async function fetchCategories(): Promise<any[]> {
  const res = await apiClient.get<any[]>("/api/v1/admin/categories");
  return Array.isArray(res.data) ? res.data : [];
}

export async function fetchTaxes(): Promise<any[]> {
  const res = await apiClient.get<any[]>("/api/v1/admin/taxes");
  return Array.isArray(res.data) ? res.data : [];
}

export async function fetchUoms(): Promise<any[]> {
  const res = await apiClient.get<any[]>("/api/v1/admin/uoms");
  return Array.isArray(res.data) ? res.data : [];
}

export async function fetchInventoryReconcile(): Promise<any> {
  const res = await apiClient.get("/api/v1/admin/inventory/reconcile");
  return res.data;
}

export async function fetchSalesSummaryReport(dateFrom?: string, dateTo?: string): Promise<any> {
  const params = new URLSearchParams();
  if (dateFrom) params.set("start_date", dateFrom);
  if (dateTo) params.set("end_date", dateTo);
  const res = await apiClient.get(`/api/v1/reports/sales-summary?${params}`);
  return res.data;
}
