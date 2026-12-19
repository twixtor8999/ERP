export interface CrmStaffMember {
  id: string;
  name: string;
  phone: string;
  role: string;
  targetMonthly: number;
  ordersCount: number;
  customersCount: number;
  totalSales: number;
  incentive: number;
  lastOrderTime: string;
  callResults: {
    notReachable: number;
    shopClosed: number;
    callLater: number;
    stockAvailable: number;
    notInterested: number;
    orderPlaced: number;
  };
}

export interface CrmOrderItem {
  name: string;
  sku?: string;
  unit: string;
  qty: number;
  price: number;
  costPrice?: number;
  gstRate?: number;
  gst?: string;
  amount?: number;
}

export interface CrmOrderRecord {
  id: string;
  orderNo: string;
  vehicleNo?: string;
  customerName: string;
  customerPhone: string;
  shopName: string;
  village: string;
  route: string;
  staffName: string;
  source: "CRM" | "APP";
  orderDate: string;
  orderTime: string;
  placedTimestamp: string;
  packedTimestamp?: string;
  dispatchedTimestamp?: string;
  outForDeliveryTimestamp?: string;
  deliveredTimestamp?: string;
  completedTimestamp?: string;
  status: "placed" | "packed" | "dispatched" | "delivered" | "completed" | "cancelled";
  statusDisplay: string;
  total: number;
  returnAmount?: number;
  totalReturnAmount?: number;
  items: CrmOrderItem[];
}

export interface CancelledOrderRecord {
  id: string;
  orderNo: string;
  customerName: string;
  customerPhone: string;
  orderTakenDate: string;
  cancelledDate: string;
  stage: string;
  reason: string;
  cancelledBy: string;
  amount: number;
}

export const INITIAL_CRM_STAFF: CrmStaffMember[] = [
  {
    id: "staff-pushpa",
    name: "Pushpa Patil",
    phone: "9663447859",
    role: "CRM Staff / Telecaller",
    targetMonthly: 500000,
    ordersCount: 3,
    customersCount: 3,
    totalSales: 17077,
    incentive: 0,
    lastOrderTime: "22-11-2026 10:56 am",
    callResults: {
      notReachable: 0,
      shopClosed: 0,
      callLater: 0,
      stockAvailable: 0,
      notInterested: 0,
      orderPlaced: 3,
    },
  },
  {
    id: "staff-dhruthi",
    name: "Dhruthi A S",
    phone: "8861629653",
    role: "CRM Staff / Telecaller",
    targetMonthly: 400000,
    ordersCount: 2,
    customersCount: 2,
    totalSales: 11620,
    incentive: 0,
    lastOrderTime: "22-11-2026 05:39 pm",
    callResults: {
      notReachable: 0,
      shopClosed: 0,
      callLater: 0,
      stockAvailable: 0,
      notInterested: 0,
      orderPlaced: 2,
    },
  },
];

export const INITIAL_CRM_ORDERS: CrmOrderRecord[] = [
  {
    id: "ord-1505",
    orderNo: "ORD-1505",
    customerName: "SOUJANYA ENTERPRISES",
    customerPhone: "9663447859",
    shopName: "Soujanya Store",
    village: "Tadavajga",
    route: "Tadavalaga",
    staffName: "Pushpa Patil",
    source: "CRM",
    orderDate: "22-11-2026",
    orderTime: "10:56 am",
    placedTimestamp: "22-11-2026 10:56 am",
    status: "placed",
    statusDisplay: "Order Placed",
    total: 7140,
    items: [
      { name: "Aashirvaad Shudh Chakki Atta 10kg", unit: "Bag", qty: 6, price: 440 },
      { name: "Fortune Sunlite Refined Sunflower Oil 1L", unit: "Pouch", qty: 30, price: 128 },
      { name: "Tata Salt Vacuum Evaporated 1kg", unit: "Packet", qty: 25, price: 26 },
    ],
  },
  {
    id: "ord-1506",
    orderNo: "ORD-1506",
    customerName: "Ashok Hadagali",
    customerPhone: "8861629653",
    shopName: "Hadagali Traders",
    village: "Devara Hippargi",
    route: "DEVARHIPARAGI",
    staffName: "Pushpa Patil",
    source: "CRM",
    orderDate: "22-11-2026",
    orderTime: "11:20 am",
    placedTimestamp: "22-11-2026 11:20 am",
    status: "placed",
    statusDisplay: "Order Placed",
    total: 6247,
    items: [
      { name: "Aashirvaad Shudh Chakki Atta 10kg", unit: "Bag", qty: 5, price: 440 },
      { name: "Fortune Sunlite Refined Sunflower Oil 1L", unit: "Pouch", qty: 25, price: 128 },
      { name: "Tata Salt Vacuum Evaporated 1kg", unit: "Packet", qty: 32, price: 26 },
    ],
  },
  {
    id: "ord-1507",
    orderNo: "ORD-1507",
    customerName: "Chandrshekhar",
    customerPhone: "8197353836",
    shopName: "Chandrshekhar General Store",
    village: "Tadavajga",
    route: "Tadavalaga",
    staffName: "Pushpa Patil",
    source: "CRM",
    orderDate: "22-11-2026",
    orderTime: "01:15 pm",
    placedTimestamp: "22-11-2026 01:15 pm",
    status: "placed",
    statusDisplay: "Order Placed",
    total: 3690,
    items: [
      { name: "Fortune Sunlite Refined Sunflower Oil 1L", unit: "Pouch", qty: 20, price: 128 },
      { name: "Tur Dal Premium Desi 1kg", unit: "Packet", qty: 7, price: 165 },
    ],
  },
  {
    id: "ord-1508",
    orderNo: "ORD-1508",
    customerName: "M M TALAWAR",
    customerPhone: "7483168829",
    shopName: "Talawar Provisions",
    village: "Tadavajga",
    route: "Tadavalaga",
    staffName: "Dhruthi A S",
    source: "CRM",
    orderDate: "22-11-2026",
    orderTime: "05:39 pm",
    placedTimestamp: "22-11-2026 05:39 pm",
    status: "placed",
    statusDisplay: "Order Placed",
    total: 5960,
    items: [
      { name: "Aashirvaad Shudh Chakki Atta 10kg", unit: "Bag", qty: 10, price: 440 },
      { name: "Madhur Pure & Hygienic Sugar 5kg", unit: "Bag", qty: 6, price: 235 },
      { name: "Everest Turmeric Powder 500g", unit: "Box", qty: 1, price: 150 },
    ],
  },
  {
    id: "ord-1509",
    orderNo: "ORD-1509",
    customerName: "BASAVARAJ PATIL",
    customerPhone: "9035755672",
    shopName: "Patil Kirana",
    village: "Tadavajga",
    route: "Tamba",
    staffName: "Dhruthi A S",
    source: "CRM",
    orderDate: "22-11-2026",
    orderTime: "05:30 pm",
    placedTimestamp: "22-11-2026 05:30 pm",
    status: "placed",
    statusDisplay: "Order Placed",
    total: 5660,
    items: [
      { name: "Fortune Sunlite Refined Sunflower Oil 1L", unit: "Pouch", qty: 30, price: 128 },
      { name: "Tur Dal Premium Desi 1kg", unit: "Packet", qty: 11, price: 165 },
    ],
  },
];

export const INITIAL_CANCELLED_ORDERS: CancelledOrderRecord[] = [];

// Helper: Normalize any date string (YYYY-MM-DD, DD-MM-YYYY, or DD/MM/YYYY) to YYYY-MM-DD
export function normalizeDateToIso(dStr?: string): string {
  if (!dStr) return "";
  const s = dStr.trim().split(" ")[0] || "";
  if (s.includes("-")) {
    const parts = s.split("-");
    if (parts.length === 3) {
      if (parts[0] && parts[0].length === 4) {
        return `${parts[0]}-${parts[1]?.padStart(2, "0")}-${parts[2]?.padStart(2, "0")}`;
      } else if (parts[2] && parts[2].length === 4) {
        return `${parts[2]}-${parts[1]?.padStart(2, "0")}-${parts[0]?.padStart(2, "0")}`;
      }
    }
  } else if (s.includes("/")) {
    const parts = s.split("/");
    if (parts.length === 3) {
      if (parts[0] && parts[0].length === 4) {
        return `${parts[0]}-${parts[1]?.padStart(2, "0")}-${parts[2]?.padStart(2, "0")}`;
      } else if (parts[2] && parts[2].length === 4) {
        return `${parts[2]}-${parts[1]?.padStart(2, "0")}-${parts[0]?.padStart(2, "0")}`;
      }
    }
  }
  return s;
}

import { getStoredEmployees, type Employee } from "@/features/employees/data/mockEmployees";
import { apiClient } from "@/lib/api/client";
import { getIstDateString, isDateInRange } from "@/lib/utilities/istTime";

// Base telecallers list
export const INITIAL_CRM_STAFF_LIST = [
  { id: "staff-pushpa", name: "Pushpa Patil", phone: "9663447859", role: "Telecaller/CRM" },
  { id: "staff-dhruthi", name: "Dhruthi A S", phone: "8861629653", role: "Telecaller/CRM" },
];

let _memCrmStaff: Array<{ id: string; name: string; phone: string; role: string }> | null = null;
let _lastCrmStaffSyncAt = 0;
let _inflightCrmStaffSync: Promise<Array<{ id: string; name: string; phone: string; role: string }>> | null = null;

export async function syncBackendCrmStaff(
  force = false
): Promise<Array<{ id: string; name: string; phone: string; role: string }>> {
  if (typeof window === "undefined") return [];
  const now = Date.now();
  if (!force && _inflightCrmStaffSync) return _inflightCrmStaffSync;
  if (!force && _memCrmStaff && now - _lastCrmStaffSyncAt < 4000) {
    return _memCrmStaff;
  }
  _inflightCrmStaffSync = (async () => {
    try {
      const res = await apiClient.get<Array<{ id: string; name: string; phone: string; role: string }>>(
        "/api/v1/admin/crm/staff"
      );
      _lastCrmStaffSyncAt = Date.now();
      if (Array.isArray(res.data)) {
        _memCrmStaff = res.data;
        return res.data;
      }
    } catch {
      // Keep fallback on offline/auth error
    } finally {
      _inflightCrmStaffSync = null;
    }
    return _memCrmStaff || [];
  })();
  return _inflightCrmStaffSync;
}

// Helper: Dynamically get all active Telecallers from live CRM Staff / Employee database (excluding Admins and Owners)
export function getAllTelecallers(): Array<{ id: string; name: string; phone: string; role: string }> {
  if (_memCrmStaff && _memCrmStaff.length > 0) {
    return _memCrmStaff;
  }
  try {
    const employees: Employee[] = getStoredEmployees();
    const telecallers = employees.filter((e) => {
      const des = (e.des || "").toLowerCase();
      const role = (e.role || "").toLowerCase();
      // Exclude Admin, Owner, CA
      if (role.includes("admin") || role.includes("owner") || role.includes("ca") || des.includes("admin") || des.includes("owner") || des.includes("ca")) {
        return false;
      }
      return des.includes("telecaller") || des.includes("crm") || role.includes("telecaller") || role.includes("crm");
    });

    if (telecallers.length > 0) {
      return telecallers.map((e) => ({
        id: `staff-${e.id}`,
        name: e.name,
        phone: e.ph,
        role: "Telecaller/CRM",
      }));
    }
  } catch (err) {
    console.error("Failed to load telecallers from employees:", err);
  }
  return INITIAL_CRM_STAFF_LIST;
}

// All recognized CRM telecallers in Siddeshwar Enterprises (only telecallers)
export const ALL_CRM_STAFF_BASE = INITIAL_CRM_STAFF_LIST;

let _memMasterOrders: any[] = [];
let _memPipelineOrders: any[] = [];
let _crmOrdersCacheDirty = true;
let _crmOrdersCacheData: CrmOrderRecord[] = [];

// Helper: Get all orders from in-memory state synced from Railway PostgreSQL
export function getAllCrmOrders(): CrmOrderRecord[] {
  if (!_crmOrdersCacheDirty && _crmOrdersCacheData.length > 0) {
    return _crmOrdersCacheData;
  }

  const map = new Map<string, CrmOrderRecord>();

  // 1. Read from in-memory master orders
  for (const mo of _memMasterOrders) {
    const oNo = mo.order_number || mo.orderNo;
    if (!oNo) continue;
    map.set(oNo, {
      id: mo.id || `ord-${oNo}`,
      orderNo: oNo,
      customerName: mo.customer_name || mo.customerName || "Customer",
      customerPhone: mo.customer_phone || mo.phone || "",
      shopName: mo.shop_name || mo.shopName || "",
      village: mo.village || "Bijapur",
      route: mo.route || "Bijapur Route",
      staffName: cleanStaffName(mo.telecaller_name || mo.createdBy),
      source: "CRM",
      orderDate: mo.order_date || mo.orderDate || "24-11-2026",
      orderTime: mo.order_placed ? mo.order_placed.split(" ")[1] || "10:30 am" : mo.orderTime || "10:30 am",
      placedTimestamp: mo.order_placed || `${mo.order_date || "24-11-2026"} ${mo.orderTime || "10:30 am"}`,
      status: mo.status || "placed",
      statusDisplay: mo.status === "cancelled" ? "Cancelled" : "Order Placed",
      total: Number(mo.total_amount || mo.total) || 0,
      items: Array.isArray(mo.items)
        ? mo.items.map((it: any) => ({
            name: it.product_name || it.name,
            sku: it.sku,
            unit: it.unit || "Unit",
            qty: Number(it.quantity || it.qty) || 1,
            price: Number(it.unit_price || it.price) || 0,
            costPrice: it.costPrice ?? (it.cost_price != null ? Number(it.cost_price) : undefined),
            gstRate: it.gstRate ?? (it.gst_rate != null ? Number(it.gst_rate) : undefined),
            gst: it.gst,
            amount: it.amount ?? it.total_amount,
          }))
        : [{ name: "Grocery Package", unit: "Pkg", qty: 1, price: Number(mo.total_amount) || 140 }],
    });
  }

  // 2. Read from in-memory pipeline orders (has up-to-date stages & tracking)
  for (const po of _memPipelineOrders) {
          const existing = map.get(po.orderNo);
          map.set(po.orderNo, {
            id: po.id || `ord-${po.orderNo}`,
            orderNo: po.orderNo,
            customerName: po.customerName,
            customerPhone: po.phone || existing?.customerPhone || "",
            shopName: po.shopName,
            village: po.village,
            route: po.route,
            staffName: cleanStaffName(po.createdBy || existing?.staffName),
            source: po.source === "APP" || po.source === "B2B" ? "APP" : "CRM",
            orderDate: po.orderDate,
            orderTime: po.orderTime,
            vehicleNo: po.vehicleNo || (existing as any)?.vehicleNo || "",
            placedTimestamp: existing?.placedTimestamp || `${po.orderDate} ${po.orderTime}`,
            packedTimestamp: po.packedConfirmedAt,
            dispatchedTimestamp: po.dispatchedAt,
            outForDeliveryTimestamp: po.outForDeliveryAt,
            deliveredTimestamp: po.deliveredAt,
            completedTimestamp: po.stage === "completed" ? (po.deliveredAt || po.orderDate) : undefined,
            status: po.stage === "cancelled" ? "cancelled" : (po.stage as any),
            statusDisplay:
              po.stage === "cancelled"
                ? "Cancelled"
                : po.stage === "return"
                ? "Returned"
                : po.stage === "invoice"
                ? "Invoiced"
                : po.stage === "dispatch"
                ? "Dispatched"
                : po.stage === "delivery"
                ? "Out For Delivery"
                : po.stage === "completed"
                ? "Delivered"
                : "Order Placed",
            total: Number(po.total) || 0,
            returnAmount: po.returnAmount,
            totalReturnAmount: po.totalReturnAmount,
            items: Array.isArray(po.items)
              ? po.items.map((it: any) => ({
                  name: it.name || it.product_name || "Item",
                  sku: it.sku,
                  unit: it.unit || "Unit",
                  qty: Number(it.qty ?? it.quantity) || 1,
                  price: Number(it.price ?? it.rate ?? it.unit_price) || 0,
                  costPrice: it.costPrice ?? (it.cost_price != null ? Number(it.cost_price) : undefined),
                  gstRate: it.gstRate ?? (it.gst_rate != null ? Number(it.gst_rate) : undefined),
                  gst: it.gst,
                  amount: it.amount ?? it.total_amount,
                }))
              : existing?.items || [],
          });
  }

  const purgedOrderNos = new Set(["ORD-0496", "ORD-0497", "ORD-0498"]);
  const result = Array.from(map.values()).filter(
    (o) => !purgedOrderNos.has(o.orderNo)
  );
  _crmOrdersCacheDirty = false;
  _crmOrdersCacheData = result;
  return result;
}

// Helper: Merge live backend orders (/api/v1/admin/crm/orders) into in-memory master orders
export function syncBackendOrdersToLocalStore(backendOrders: any[]): void {
  if (!Array.isArray(backendOrders) || backendOrders.length === 0) {
    return;
  }
  const masterMap = new Map<string, any>();
  for (const m of _memMasterOrders) {
    const no = m?.order_number || m?.orderNo;
    if (no) masterMap.set(no, m);
  }

    for (const bo of backendOrders) {
      const orderNo = bo.order_number || bo.orderNo;
      if (!orderNo) continue;
      const rawStaff = (bo.created_by || bo.telecaller_name || "Staff").trim();
      // Guard against raw UUIDs leaking as staff names
      const staffName = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(rawStaff) ? "Staff" : rawStaff;
      const statusLower = String(bo.status || "placed").toLowerCase();
      const mappedStatus =
        statusLower === "cancelled"
          ? "cancelled"
          : statusLower === "delivered"
          ? "completed"
          : statusLower === "out_for_delivery"
          ? "delivery"
          : statusLower === "dispatched"
          ? "dispatch"
          : statusLower === "invoiced" || statusLower === "invoice"
          ? "invoice"
          : "placed";

      const prev = masterMap.get(orderNo) || {};
      const backendVeh = bo.vehicle_no && !/^\d{10,}$/.test(String(bo.vehicle_no)) ? String(bo.vehicle_no) : "";
      const effectiveVeh = backendVeh || prev.vehicle_no || prev.vehicleNo || "";
      masterMap.set(orderNo, {
        ...prev,
        id: bo.id || prev.id || `ord-${orderNo}`,
        order_number: orderNo,
        order_date: bo.order_date || prev.order_date,
        customer_name: bo.customer_name || prev.customer_name || "Customer",
        customer_phone: bo.customer_phone || prev.customer_phone || "",
        shop_name: bo.shop_name || prev.shop_name || "",
        village: bo.village || prev.village || "Bijapur",
        route: bo.route || prev.route || "Bijapur Route",
        telecaller_name: staffName,
        total_amount: Number(bo.total_amount ?? prev.total_amount) || 0,
        status: mappedStatus,
        order_placed: bo.order_placed || prev.order_placed || bo.order_date,
        items: Array.isArray(bo.items) && bo.items.length > 0 ? bo.items : prev.items || [],
        vehicle_no: effectiveVeh,
        vehicleNo: effectiveVeh,
      });
    }

    _memMasterOrders = Array.from(masterMap.values());
    _crmOrdersCacheDirty = true;
}

// Helper: Filter orders by date range
export function getOrdersInDateRange(
  fromDate: string,
  toDate: string,
  preloadedOrders?: CrmOrderRecord[]
): CrmOrderRecord[] {
  const all = preloadedOrders || getAllCrmOrders();

  return all.filter((o) => isDateInRange(o.orderDate, fromDate, toDate));
}

export function cleanStaffName(raw?: string): string {
  const cleaned = (raw || "")
    .replace(/\s*\[[^\]]*\]/g, "")
    .replace(/\s*\([^)]*\)\s*$/g, "")
    .trim();
  return cleaned || "Staff";
}

// Helper: Aggregate staff performance for a given date range
export function getStaffMetricsInDateRange(
  fromDate: string,
  toDate: string,
  preloadedRangeOrders?: CrmOrderRecord[]
): CrmStaffMember[] {
  const rangeOrders = preloadedRangeOrders || getOrdersInDateRange(fromDate, toDate);
  const activeTelecallers = getAllTelecallers();

  return activeTelecallers.map((base) => {
    const staffOrders = rangeOrders.filter(
      (o) => cleanStaffName(o.staffName).toLowerCase() === base.name.toLowerCase() && o.status !== "cancelled"
    );
    const uniqueCusts = new Set(staffOrders.map((o) => o.customerPhone || o.customerName)).size;
    const totalSales = staffOrders.reduce((sum, o) => sum + o.total, 0);

    return {
      id: base.id,
      name: base.name,
      phone: base.phone,
      role: base.role,
      targetMonthly: 400000,
      ordersCount: staffOrders.length,
      customersCount: uniqueCusts,
      totalSales,
      incentive: 0,
      lastOrderTime: staffOrders[0]?.orderTime || "—",
      callResults: {
        notReachable: 0,
        shopClosed: 0,
        callLater: 0,
        stockAvailable: 0,
        notInterested: 0,
        orderPlaced: staffOrders.length,
      },
    };
  });
}

let _lastBackendCrmSyncAt = 0;
let _inflightBackendCrmSync: Promise<CrmOrderRecord[]> | null = null;

/**
 * Fetch live CRM & Storefront orders from PostgreSQL (`/api/v1/admin/crm/orders`),
 * merge them cleanly into `crm_wholesale_pipeline_orders` without overwriting local unsynced edits,
 * invalidate the CRM order read cache, and return the fresh unified CrmOrderRecord list.
 */
export async function syncBackendCrmOrders(force = false): Promise<CrmOrderRecord[]> {
  if (typeof window === "undefined") return [];
  const now = Date.now();
  if (!force && _inflightBackendCrmSync) return _inflightBackendCrmSync;
  if (!force && now - _lastBackendCrmSyncAt < 4000) {
    return getAllCrmOrders();
  }

  _inflightBackendCrmSync = (async () => {
    try {
      const res = await apiClient.get<any[]>("/api/v1/admin/crm/orders?limit=5000");
      _lastBackendCrmSyncAt = Date.now();

      if (Array.isArray(res.data) && res.data.length > 0) {
        const prevMap = new Map<string, any>(
          _memPipelineOrders.map((o: any) => [o.orderNo, o])
        );
        const merged: any[] = [];

        for (const bo of res.data) {
          const orderNo = bo.order_number || `ORD-${bo.id}`;
          const existing = prevMap.get(orderNo);
          const sUpper = String(bo.status || "").toUpperCase();
          const boTotVal = typeof bo.total_amount === "number" ? bo.total_amount : 0;
          const boTotRet = typeof bo.total_return_amount === "number"
            ? bo.total_return_amount
            : (typeof bo.return_amount === "number" ? bo.return_amount : 0);
          const isFullRet = boTotVal > 0 && boTotRet >= boTotVal;
          let stage = existing?.stage || "packing";
          if (sUpper === "RETURNED" || ((sUpper === "DELIVERED" || sUpper === "COMPLETED") && isFullRet)) stage = "return";
          else if (sUpper === "DELIVERED" || sUpper === "COMPLETED") stage = "completed";
          else if (sUpper === "OUT_FOR_DELIVERY") stage = "delivery";
          else if (sUpper === "DISPATCHED") stage = "dispatch";
          else if (sUpper === "INVOICED" || sUpper === "INVOICE" || sUpper === "PACKED") stage = "invoice";
          else if (sUpper === "CANCELLED") stage = "cancelled";

          merged.push({
            id: bo.id || existing?.id || `ord-${orderNo}`,
            orderNo,
            invoiceNo: existing?.invoiceNo || bo.invoice_number || undefined,
            customerName: bo.customer_name || existing?.customerName || "Customer",
            shopName: bo.shop_name || existing?.shopName || "Store",
            village: bo.village || existing?.village || "Bijapur",
            route: bo.route || existing?.route || "Bijapur Route",
            createdBy: (bo.created_by || existing?.createdBy || "Staff")
              .replace(/\s*\([^)]*\)\s*$/g, "")
              .trim(),
            source:
              bo.source?.toUpperCase() === "STORE" || bo.source === "Admin"
                ? "Store"
                : bo.source || existing?.source || "CRM",
            orderDate: bo.order_date || existing?.orderDate || getIstDateString(),
            orderTime:
              bo.order_placed && bo.order_placed !== "—"
                ? bo.order_placed.split(" ").slice(1).join(" ") || "10:00 am"
                : existing?.orderTime || "10:00 am",
            vehicleNo: bo.vehicle_no || existing?.vehicleNo || "",
            total: typeof bo.total_amount === "number" ? bo.total_amount : existing?.total || 0,
            balance:
              bo.payment_status === "PAID"
                ? 0
                : typeof bo.total_amount === "number"
                ? bo.total_amount
                : existing?.balance || 0,
            paymentMode: bo.payment_method || existing?.paymentMode || "Cash",
            stage,
            status: bo.status || existing?.status,
            phone: bo.customer_phone || existing?.phone,
            returnAmount: typeof bo.return_amount === "number" ? bo.return_amount : existing?.returnAmount,
            totalReturnAmount: typeof bo.total_return_amount === "number" ? bo.total_return_amount : existing?.totalReturnAmount,
            packedConfirmedAt:
              bo.packed_confirmed && bo.packed_confirmed !== "—"
                ? bo.packed_confirmed
                : existing?.packedConfirmedAt,
            dispatchedAt:
              bo.dispatched && bo.dispatched !== "—" ? bo.dispatched : existing?.dispatchedAt,
            outForDeliveryAt:
              bo.out_for_delivery && bo.out_for_delivery !== "—"
                ? bo.out_for_delivery
                : existing?.outForDeliveryAt,
            deliveredAt:
              bo.delivered && bo.delivered !== "—" ? bo.delivered : existing?.deliveredAt,
            items:
              Array.isArray(bo.items) && bo.items.length > 0
                ? bo.items.map((it: any) => {
                    const gstVal = typeof it.gst_rate === "number" ? it.gst_rate : Number(it.gst_rate ?? 0) || 0;
                    const costVal = typeof it.cost_price === "number" ? it.cost_price : Number(it.cost_price ?? 0) || 0;
                    return {
                      name: it.product_name,
                      sku: it.sku,
                      unit: "Unit",
                      qty: it.quantity,
                      price: it.unit_price,
                      rate: it.unit_price,
                      costPrice: costVal,
                      gstRate: gstVal,
                      gst: `${gstVal}%`,
                      amount: it.total_amount,
                    };
                  })
                : existing?.items || [],
            history: existing?.history || [],
          });
          prevMap.delete(orderNo);
        }

        _memPipelineOrders = [...merged, ...Array.from(prevMap.values())];
        _crmOrdersCacheDirty = true;
      }
    } catch {
      // Offline / unauthenticated fallback keeps cached orders
    } finally {
      _inflightBackendCrmSync = null;
    }
    return getAllCrmOrders();
  })();

  return _inflightBackendCrmSync;
}
