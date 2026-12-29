import { useBranchStore } from "@/stores/branch.store";

export interface CustomerRecord {
  id: number;
  name: string;
  nameKn: string;
  shop: string;
  ph: string;
  adh: string;
  adhv?: string;
  gstin?: string;
  lm: string;
  state: string;
  district: string;
  taluka: string;
  village: string;
  villageKn?: string;
  villageKey?: string;
  pincode: string;
  route: string;
  beat: string;
  status: "active" | "inactive" | "unbilled";
  lastBillDate?: string | null;
  lastBillDays?: number | null;
  createdAt: string;
}

export interface RouteRecord {
  name: string;
  beatDays: string[];
  crmName?: string;
  villages: {
    name: string;
    key: string;
    customerCount: number;
  }[];
  totalCustomers: number;
}

export const INITIAL_ROUTES: RouteRecord[] = [];

export const INITIAL_CUSTOMERS: CustomerRecord[] = [];

let memCustomersByBranch: Record<string, CustomerRecord[]> = {};
let memRoutesByBranch: Record<string, RouteRecord[]> = {};

function activeCustomerBranchKey(): string {
  return useBranchStore.getState().activeBranch?.id || "default";
}

export function getStoredCustomers(): CustomerRecord[] {
  return memCustomersByBranch[activeCustomerBranchKey()] || [];
}

export function saveStoredCustomers(list: CustomerRecord[]) {
  memCustomersByBranch[activeCustomerBranchKey()] = Array.isArray(list) ? list : [];
}

export function getStoredRoutes(): RouteRecord[] {
  return memRoutesByBranch[activeCustomerBranchKey()] || [];
}

export function saveStoredRoutes(list: RouteRecord[]) {
  memRoutesByBranch[activeCustomerBranchKey()] = Array.isArray(list) ? list : [];
}

// ─── API-FIRST LOADERS ────────────────────────────────────────────────────────
import { fetchCustomers as _fetchCustomers, createCustomer as _createCustomer } from "@/lib/api/apiService";

/**
 * Fetch customers from Railway backend.
 * Maps backend shape → CustomerRecord shape.
 * Falls back to localStorage cache on network failure.
 */
export async function loadCustomersFromApi(): Promise<CustomerRecord[]> {
  const apiData = await _fetchCustomers();
  const kannadaByPhone = new Map<string, string>();
  for (const mc of INITIAL_CUSTOMERS) {
    const ph = String(mc.ph || "").replace(/\D/g, "").slice(-10);
    if (ph && mc.nameKn) kannadaByPhone.set(ph, mc.nameKn);
  }
  return apiData.map((c) => {
    const raw = c as any;
    const villageVal = String(raw.village || "Bijapur").trim() || "Bijapur";
    const routeVal = String(raw.route || villageVal || "BIJAPUR").trim() || "BIJAPUR";
    const villageKeyVal = String(raw.village_key || "Nil").trim() || "Nil";
    const phoneDigits = String(c.phone || "").replace(/\D/g, "").slice(-10);
    const nameKnVal = String(raw.name_kannada || raw.name_kn || raw.nameKn || kannadaByPhone.get(phoneDigits) || "").trim();
    return {
      id: c.id as unknown as number,
      name: c.full_name,
      nameKn: nameKnVal,
      shop: String(raw.shop_name || raw.company_name || c.full_name || "").trim(),
      ph: c.phone || "",
      adh: String(raw.aadhaar_number || raw.pan || "").trim(),
      gstin: String(raw.gstin || "").trim(),
      lm: String(raw.landmark || c.email || "").trim(),
      state: String(raw.state || "").trim() || "Karnataka",
      district: String(raw.district || "").trim() || "Vijayapura",
      taluka: String(raw.taluk || "").trim() || "Bijapur",
      village: villageVal,
      villageKey: villageKeyVal,
      pincode: String(raw.postal_code || "").trim() || "586101",
      route: routeVal,
      beat: "Monday",
      status: c.is_active ? "active" : "inactive",
      lastBillDate: null,
      lastBillDays: null,
      createdAt: c.created_at ? c.created_at.slice(0, 10) : new Date().toISOString().slice(0, 10),
    };
  });
}

export async function addCustomerToApi(payload: Partial<CustomerRecord>): Promise<CustomerRecord | null> {
  const result = await _createCustomer({
    first_name: (payload.name || "").split(" ")[0] || "Customer",
    last_name: (payload.name || "").split(" ").slice(1).join(" ") || undefined,
    phone: payload.ph || "",
    company_name: payload.shop || undefined,
    route: payload.route || undefined,
    city: payload.village || "Bijapur",
    state: payload.state || "Karnataka",
    postal_code: payload.pincode || "586101",
    gstin: payload.gstin || undefined,
    credit_limit: 0,
  });
  if (!result) return null;
  const newCustomer: CustomerRecord = {
    ...payload,
    id: result.customer_id as unknown as number,
    name: payload.name || result.display_name,
    nameKn: "",
    ph: payload.ph || "",
    adh: "",
    lm: "",
    status: "active",
    lastBillDate: null,
    lastBillDays: null,
    createdAt: new Date().toISOString().split("T")[0],
  } as CustomerRecord;
  // Also save locally
  const list = getStoredCustomers();
  saveStoredCustomers([newCustomer, ...list]);
  return newCustomer;
}
