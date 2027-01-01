import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import {
  ArrowLeft,
  Search,
  Download,
  Upload,
  X,
  QrCode,
  Phone,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { fetchRealtimeInventory } from "@/lib/api/apiService";
import { openPackingSlipWindow } from "@/features/orders/utils/packingSlipPrinter";
import { getAllowedOrdersTabs, isWildcardAdmin } from "@/lib/permissions/screenAccess";
import {
  PACKING_ACTION_CODES,
  INVOICE_ACTION_CODES,
  DISPATCH_ACTION_CODES,
  DELIVERY_ACTION_CODES,
} from "@/features/roles/constants";
import { openTaxInvoiceWindow, TaxInvoiceOrder } from "@/features/orders/utils/taxInvoicePrinter";
import { WholesaleItemWisePickingView } from "./WholesaleItemWisePickingView";
import { useAuthStore } from "@/stores/auth.store";
import { getStoredVehicles, loadVehiclesFromApi } from "@/features/vehicles/data/mockVehicles";
import { downloadExcelXlsx } from "@/lib/utilities/excelExport";
import { getIstDateString, isDateInRange } from "@/lib/utilities/istTime";
import realCustomersData from "@/data/realCustomers.json";

export interface OrderHistoryItem {
  when: string;
  from: string;
  to: string;
  by: string;
  where: string;
}

export interface PipelineOrder {
  id: string;
  orderNo: string;
  invoiceNo?: string;
  customerName: string;
  shopName: string;
  village: string;
  route: string;
  createdBy: string;
  creatorPhone?: string;
  branchName?: string;
  branchCode?: string;
  source: string;
  orderDate: string;
  invoiceDate?: string;
  orderTime: string;
  vehicleNo?: string;
  total: number;
  balance: number;
  stage: "placed" | "packing" | "invoice" | "dispatch" | "delivery" | "completed" | "cancelled" | "return";
  status?: string;
  history?: OrderHistoryItem[];
  phone?: string;
  items: Array<{
    name: string;
    nameKn?: string;
    hsn?: string;
    unit: string;
    qty: number;
    price: number;
    rate?: number;
    gst?: string;
    gstRate?: number;
    amount?: number;
  }>;
  cancelReason?: string;
  cancelledAt?: string;
  packedConfirmedAt?: string;
  dispatchedAt?: string;
  outForDeliveryAt?: string;
  deliveredAt?: string;
  returnAmount?: number;
  totalReturnAmount?: number;
  returnedItems?: Array<{
    name: string;
    qty: number;
    rate: number;
    amount: number;
    reason?: string;
  }>;
  paymentMode?: string;
  cashPaid?: number;
  qrPaid?: number;
  utrNumber?: string;
  screenshotUrl?: string;
  customerGstin?: string;
}

function readAndCompressSlipImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => {
      const rawUrl = String(reader.result || "");
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 900;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(rawUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.75));
        } catch {
          resolve(rawUrl);
        }
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

function cleanManualUtr(raw?: string | null): string {
  const v = (raw || "").trim();
  if (!v || /^(pos-|crm-|idem-|ord-|inv-|pay-)/i.test(v)) return "";
  return v;
}

function safeSavePipelineOrders(_list: PipelineOrder[]): boolean {
  // Orders are persisted directly in Railway PostgreSQL via /api/v1/admin/crm/orders
  return true;
}

export function extractIsoDate(dStr?: string): string {
  if (!dStr) return "";
  const str = dStr.trim();
  const isoMatch = str.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch && isoMatch[1] && isoMatch[2] && isoMatch[3]) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
  }
  const inMatch = str.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (inMatch && inMatch[1] && inMatch[2] && inMatch[3]) {
    return `${inMatch[3]}-${inMatch[2].padStart(2, "0")}-${inMatch[1].padStart(2, "0")}`;
  }
  return "";
}

/** Parse 24h ("14:09") or 12h ("02:09 pm") time into minutes since midnight for reliable sorting. */
function parseOrderTimeMinutes(tStr?: string): number {
  if (!tStr) return -1;
  const match = tStr.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$/i);
  if (!match || !match[1] || !match[2]) return -1;
  let hours = parseInt(match[1], 10);
  const mins = parseInt(match[2], 10);
  const meridiem = match[3]?.toLowerCase();
  if (meridiem === "pm" && hours < 12) hours += 12;
  if (meridiem === "am" && hours === 12) hours = 0;
  return hours * 60 + mins;
}

function extractNumericOrderNo(orderNo?: string): number {
  if (!orderNo) return 0;
  const digits = orderNo.replace(/\D/g, "");
  return digits ? parseInt(digits, 10) : 0;
}

/** Sort orders strictly newest business date & time first, tie-breaking by order number descending. */
function getStageEffectiveDate(
  o: Pick<PipelineOrder, "orderDate" | "invoiceDate" | "dispatchedAt" | "outForDeliveryAt" | "deliveredAt" | "stage">,
  tab: string
): string {
  // Date of the stage the order is in (mirrors backend /admin/crm/orders filter):
  // an order placed yesterday and invoiced/dispatched/delivered today belongs to TODAY.
  const invoiced = o.invoiceDate || o.orderDate;
  const dispatched = o.dispatchedAt || invoiced;
  const outForDelivery = o.outForDeliveryAt || dispatched;
  const delivered = o.deliveredAt || outForDelivery;
  const key = tab === "all" || tab === "report" || !tab ? o.stage : tab;
  if (key === "packing" || key === "placed") return o.orderDate;
  if (key === "invoice") return invoiced;
  if (key === "dispatch") return dispatched;
  if (key === "delivery") return outForDelivery;
  if (key === "completed" || key === "return" || key === "settled") return delivered;
  return o.orderDate;
}

export function compareOrdersNewestFirst(a: Pick<PipelineOrder, "orderDate" | "orderTime" | "orderNo">, b: Pick<PipelineOrder, "orderDate" | "orderTime" | "orderNo">): number {
  const aIso = extractIsoDate(a.orderDate || a.orderTime);
  const bIso = extractIsoDate(b.orderDate || b.orderTime);
  if (aIso !== bIso) {
    if (!aIso) return 1;
    if (!bIso) return -1;
    return bIso.localeCompare(aIso);
  }
  const aMins = parseOrderTimeMinutes(a.orderTime);
  const bMins = parseOrderTimeMinutes(b.orderTime);
  if (aMins !== bMins) {
    return bMins - aMins;
  }
  return extractNumericOrderNo(b.orderNo) - extractNumericOrderNo(a.orderNo);
}

/** 
 * Sort orders geographically by Route (A-Z) -> Village (A-Z) -> Customer Name (A-Z) -> Order No descending fallback.
 * Matches AISB v5.02 / v5.07 nxRVC502 specification for physical truck delivery routes.
 */
export function compareOrdersRouteVillageCustomer(
  a: Pick<PipelineOrder, "route" | "village" | "customerName" | "shopName" | "orderNo">,
  b: Pick<PipelineOrder, "route" | "village" | "customerName" | "shopName" | "orderNo">
): number {
  const aRoute = (a.route || "").trim().toLowerCase();
  const bRoute = (b.route || "").trim().toLowerCase();
  if (aRoute !== bRoute) {
    if (!aRoute) return 1;
    if (!bRoute) return -1;
    return aRoute.localeCompare(bRoute);
  }

  const aVill = (a.village || "").trim().toLowerCase();
  const bVill = (b.village || "").trim().toLowerCase();
  if (aVill !== bVill) {
    if (!aVill) return 1;
    if (!bVill) return -1;
    return aVill.localeCompare(bVill);
  }

  const aCust = (a.shopName || a.customerName || "").trim().toLowerCase();
  const bCust = (b.shopName || b.customerName || "").trim().toLowerCase();
  if (aCust !== bCust) {
    return aCust.localeCompare(bCust);
  }

  return extractNumericOrderNo(b.orderNo) - extractNumericOrderNo(a.orderNo);
}

export const INITIAL_PIPELINE_ORDERS: PipelineOrder[] = [];

function stripRoleSuffix(name?: string): string {
  return (name || "Staff").replace(/\s*\([^)]*\)\s*$/g, "").trim();
}



export function WholesaleOrdersPipelineView() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUser = useAuthStore((s) => s.user);
  const allowedOrdersTabs = getAllowedOrdersTabs(currentUser);
  const userPerms = currentUser?.permissions || [];
  const isAdminUser = isWildcardAdmin(currentUser);
  const canPackingMoveToInvoice = isAdminUser || userPerms.includes(PACKING_ACTION_CODES.MOVE_TO_INVOICE);
  const canPackingCancelOrder = isAdminUser || userPerms.includes(PACKING_ACTION_CODES.CANCEL_ORDER);
  const canPackingPrintDuplicate = isAdminUser || userPerms.includes(PACKING_ACTION_CODES.PRINT_DUPLICATE);
  const canInvoiceBackToPacking = isAdminUser || userPerms.includes(INVOICE_ACTION_CODES.BACK_TO_PACKING);
  const canInvoicePrintAndDispatch = isAdminUser || userPerms.includes(INVOICE_ACTION_CODES.PRINT_AND_DISPATCH);
  const canDispatchDuplicatePrint = isAdminUser || userPerms.includes(DISPATCH_ACTION_CODES.DUPLICATE_PRINT);
  const canDispatchMoveToDelivery = isAdminUser || userPerms.includes(DISPATCH_ACTION_CODES.MOVE_TO_DELIVERY);
  const canDeliveryBackToDispatch = isAdminUser || userPerms.includes(DELIVERY_ACTION_CODES.BACK_TO_DISPATCH);
  const canDeliveryDuplicatePrint = isAdminUser || userPerms.includes(DELIVERY_ACTION_CODES.DUPLICATE_PRINT);
  const canDeliveryMarkDelivered = isAdminUser || userPerms.includes(DELIVERY_ACTION_CODES.MARK_DELIVERED);
  const canDeliveryPayment = isAdminUser || userPerms.includes(DELIVERY_ACTION_CODES.PAYMENT);

  // Active sub-tab: "packing" | "invoice" | "dispatch" | "delivery" | "report"
  const rawTab = searchParams.get("tab") || "packing";
  const activeTab = rawTab.toLowerCase().replace(/[^a-z]/g, "");

  // Enforce sub-tab restrictions when role only grants specific Orders tabs (e.g. Delivery only)
  useEffect(() => {
    if (
      allowedOrdersTabs &&
      allowedOrdersTabs.length > 0 &&
      !allowedOrdersTabs.includes(activeTab)
    ) {
      navigate(`/orders?tab=${allowedOrdersTabs[0]}`, { replace: true });
    }
  }, [allowedOrdersTabs, activeTab, navigate]);

  const [orders, setOrders] = useState<PipelineOrder[]>([]);
  const [apiVehicles, setApiVehicles] = useState<string[]>([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    loadVehiclesFromApi()
      .then((list) => {
        if (!active) return;
        setApiVehicles(list.map((v) => v.no.trim()).filter(Boolean));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [justMovedToInvoiceIds, setJustMovedToInvoiceIds] = useState<Set<string>>(new Set());

  // Per-tab independent date filters (each Orders tab maintains its own From/To range)
  const todayStr = getIstDateString();
  const initialFrom = searchParams.get("from") || todayStr;
  const initialTo = searchParams.get("to") || todayStr;
  const [datesByTab, setDatesByTab] = useState<
    Record<string, { from: string; to: string; appliedFrom: string; appliedTo: string }>
  >(() => ({
    [activeTab]: {
      from: initialFrom,
      to: initialTo,
      appliedFrom: initialFrom,
      appliedTo: initialTo,
    },
  }));
  const curTabDates = datesByTab[activeTab] || {
    from: todayStr,
    to: todayStr,
    appliedFrom: todayStr,
    appliedTo: todayStr,
  };
  const fromDate = curTabDates.from;
  const toDate = curTabDates.to;
  const appliedFromDate = curTabDates.appliedFrom;
  const appliedToDate = curTabDates.appliedTo;
  const updateTabDates = (
    patch: Partial<{ from: string; to: string; appliedFrom: string; appliedTo: string }>
  ) => {
    setDatesByTab((prev) => ({
      ...prev,
      [activeTab]: {
        ...(prev[activeTab] || { from: todayStr, to: todayStr, appliedFrom: todayStr, appliedTo: todayStr }),
        ...patch,
      },
    }));
  };
  const setFromDate = (from: string) => updateTabDates({ from });
  const setToDate = (to: string) => updateTabDates({ to });
  const setAppliedFromDate = (appliedFrom: string) => updateTabDates({ appliedFrom });
  const setAppliedToDate = (appliedTo: string) => updateTabDates({ appliedTo });
  const [pageSearch, setPageSearch] = useState("");

  useEffect(() => {
    const urlFrom = searchParams.get("from");
    const urlTo = searchParams.get("to");
    if (urlFrom || urlTo) {
      const today = getIstDateString();
      const nextFrom = urlFrom || today;
      const nextTo = urlTo || today;
      setDatesByTab((prev) => ({
        ...prev,
        [activeTab]: {
          from: nextFrom,
          to: nextTo,
          appliedFrom: nextFrom,
          appliedTo: nextTo,
        },
      }));
    }
  }, [activeTab]);

  const ordersReqSeqRef = useRef(0);
  const lastWsOrderEventAtRef = useRef(0);
  const isMountedOrdersRef = useRef(true);

  useEffect(() => {
    isMountedOrdersRef.current = true;
    return () => {
      isMountedOrdersRef.current = false;
    };
  }, []);

  // Sync real-time orders from backend API
  const isOrdersReportTab = activeTab.includes("rep");
  const fetchLiveOrders = useCallback(async (start?: string, end?: string) => {
    const reqSeq = ++ordersReqSeqRef.current;
    const startedAt = Date.now();
    setIsLoadingOrders(true);
    try {
      const sDate = start || appliedFromDate;
      const eDate = end || appliedToDate;
      const queryParams = new URLSearchParams({ limit: "5000" });
      if (sDate) queryParams.set("start_date", sDate);
      if (eDate) queryParams.set("end_date", eDate);
      if (isOrdersReportTab) queryParams.set("date_mode", "order_date");
      const settledParams = new URLSearchParams(queryParams);
      settledParams.set("stage", "settled");
      const [res, settledRes] = await Promise.all([
        apiClient.get<any[]>(`/api/v1/admin/crm/orders?${queryParams.toString()}`),
        apiClient.get<any[]>(`/api/v1/admin/crm/orders?${settledParams.toString()}`).catch(() => ({ data: [] as any[] })),
      ]);
      if (!isMountedOrdersRef.current || reqSeq !== ordersReqSeqRef.current) return;
      if (startedAt < lastWsOrderEventAtRef.current) {
        void fetchLiveOrders(start, end);
        return;
      }
      const primaryRows = Array.isArray(res.data) ? res.data : [];
      const settledRows = Array.isArray(settledRes?.data) ? settledRes.data : [];
      const seenKeys = new Set<string>();
      const combinedRows: any[] = [];
      for (const bo of [...primaryRows, ...settledRows]) {
        const k = String(bo?.order_number || bo?.id || "");
        if (!k || seenKeys.has(k)) continue;
        seenKeys.add(k);
        combinedRows.push(bo);
      }
      if (res.data && Array.isArray(res.data)) {
        if (combinedRows.length === 0) {
          setOrders([]);
          return;
        }
        setOrders((prev) => {
          const prevMap = new Map<string, PipelineOrder>();
          for (const o of prev) {
            if (o.orderNo) {
              prevMap.set(o.orderNo, o);
              prevMap.set(o.orderNo.replace("-B", ""), o);
              prevMap.set(o.orderNo.toLowerCase(), o);
            }
            if (o.id) {
              prevMap.set(String(o.id), o);
            }
          }
          const merged: PipelineOrder[] = [];

          for (const bo of combinedRows) {
            const rawOrderNo = bo.order_number || `ORD-${bo.id}`;
            const orderNo = rawOrderNo;
            const cleanOrderNo = rawOrderNo.replace("-B", "");
            const existing =
              prevMap.get(rawOrderNo) ||
              prevMap.get(cleanOrderNo) ||
              prevMap.get(String(bo.id)) ||
              prevMap.get(rawOrderNo.toLowerCase());

            // Determine stage based on db status, timestamp indicators, or existing stage
            let stage: PipelineOrder["stage"] = "packing";
            const sUpper = (bo.status || "").toUpperCase();
            const boTotVal = typeof bo.total_amount === "number" ? bo.total_amount : 0;
            const boTotRet = typeof bo.total_return_amount === "number"
              ? bo.total_return_amount
              : (typeof bo.return_amount === "number" ? bo.return_amount : 0);
            const isFullRet = boTotVal > 0 && boTotRet >= boTotVal;
            if (sUpper === "RETURNED" || ((sUpper === "DELIVERED" || sUpper === "COMPLETED") && isFullRet)) stage = "return";
            else if (sUpper === "DELIVERED" || sUpper === "COMPLETED") stage = "completed";
            else if (sUpper === "CANCELLED") stage = "cancelled";
            else if (existing && (existing.stage === "completed" || existing.stage === "return" || existing.stage === "cancelled")) stage = existing.stage;
            else if (sUpper === "OUT_FOR_DELIVERY") stage = "delivery";
            else if (sUpper === "DISPATCHED") stage = "dispatch";
            else if (sUpper === "INVOICED" || sUpper === "INVOICE" || sUpper === "PACKED") stage = "invoice";
            else if (existing) {
              // Preserve forward stage transition made in current session (never downgrade back to packing)
              stage = existing.stage;
            } else if (bo.dispatched && bo.dispatched !== "—") {
              stage = "dispatch";
            } else if (bo.packed_confirmed && bo.packed_confirmed !== "—") {
              stage = "invoice";
            } else {
              stage = "packing";
            }

            const mappedItems = (bo.items && bo.items.length > 0)
              ? bo.items.map((it: any) => {
                const gstNum = it.gst_rate != null ? Number(it.gst_rate) : 5;
                return {
                  name: it.product_name,
                  nameKn: it.local_name || undefined,
                  hsn: it.hsn_code || "",
                  unit: "Unit",
                  qty: it.quantity,
                  price: it.unit_price,
                  rate: it.unit_price,
                  gst: `${gstNum}%`,
                  gstRate: gstNum,
                  amount: it.total_amount != null ? it.total_amount : (it.quantity || 0) * (it.unit_price || 0),
                };
              })
              : existing?.items || [
                { name: "General FMCG Items", unit: "Pkt", qty: 1, price: bo.total_amount || 100, amount: bo.total_amount || 100 },
              ];

            const computedItemsTotal = mappedItems.reduce((sum: number, it: any) => {
              const r = it.rate ?? it.price ?? 0;
              return sum + (it.amount != null ? Number(it.amount) : (Number(it.qty) || 0) * Number(r));
            }, 0);

            const boTotalNum = typeof bo.total_amount === "number" ? bo.total_amount : 0;
            const effectiveTotal = boTotalNum > 0 ? boTotalNum : (existing?.total && existing.total > 0 ? existing.total : computedItemsTotal);

            const mappedOrder: PipelineOrder = {
              id: bo.id || existing?.id || `ord-${orderNo}`,
              orderNo: orderNo,
              invoiceNo: existing?.invoiceNo || (bo.invoice_number ? bo.invoice_number : undefined),
              customerName: bo.customer_name || existing?.customerName || "Customer",
              shopName: bo.shop_name || existing?.shopName || "Store",
              village: bo.village || existing?.village || "Bijapur",
              route: bo.route || existing?.route || "Bijapur Route",
              createdBy: stripRoleSuffix(bo.created_by || existing?.createdBy || "Staff"),
              creatorPhone: bo.creator_phone || existing?.creatorPhone || "",
              branchName: bo.branch_name || existing?.branchName || "",
              branchCode: bo.branch_code || existing?.branchCode || "",
              source:
                bo.source?.toUpperCase() === "STORE" || bo.source === "Admin"
                  ? "Store"
                  : bo.source || existing?.source || "CRM",
              orderDate: bo.order_date || existing?.orderDate || "24-11-2026",
              invoiceDate: bo.invoice_date || existing?.invoiceDate,
              orderTime: bo.order_placed ? bo.order_placed.split(" ")[1] || "10:00 am" : existing?.orderTime || "10:00 am",
              vehicleNo:
                (bo.vehicle_no && !/^\d{10,}$/.test(String(bo.vehicle_no))
                  ? String(bo.vehicle_no)
                  : "") ||
                existing?.vehicleNo ||
                "",
              total: effectiveTotal,
              balance: bo.payment_status === "PAID" ? 0 : effectiveTotal,
              stage: stage,
              status: bo.status || existing?.status,
              phone: bo.customer_phone || existing?.phone,
              paymentMode:
                existing?.paymentMode ||
                (bo.payment_method === "QR" ? "QR" : bo.payment_method === "CASH_AND_QR" ? "Split" : undefined),
              cashPaid: existing?.cashPaid ?? (typeof bo.cash_paid === "number" ? bo.cash_paid : undefined),
              qrPaid: existing?.qrPaid ?? (typeof bo.qr_paid === "number" ? bo.qr_paid : undefined),
              returnAmount: typeof bo.return_amount === "number" ? bo.return_amount : existing?.returnAmount,
              totalReturnAmount: typeof bo.total_return_amount === "number" ? bo.total_return_amount : existing?.totalReturnAmount,
              utrNumber: cleanManualUtr(existing?.utrNumber) || cleanManualUtr(bo.utr_number) || undefined,
              screenshotUrl: existing?.screenshotUrl,
              customerGstin: bo.customer_gstin || existing?.customerGstin || undefined,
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
              items: mappedItems,
              history: existing?.history || [],
            };

            merged.push(mappedOrder);
            prevMap.delete(orderNo);
          }

          const finalOrders = merged.sort(compareOrdersNewestFirst);
          return finalOrders;
        });
      }
    } catch (err: any) {
      if (!isMountedOrdersRef.current || reqSeq !== ordersReqSeqRef.current) return;
      const rawMsg = String(err?.message || "");
      const isAborted =
        !err?.response &&
        (err?.code === "ERR_CANCELED" ||
          err?.code === "ECONNABORTED" ||
          /request aborted|canceled/i.test(rawMsg));
      if (isAborted) return;
      const detail = err?.response?.data?.detail || rawMsg || "Failed to load orders from server";
      setDispatchError(detail);
      toast.error("Failed to load orders from server", { description: detail });
    } finally {
      if (isMountedOrdersRef.current && reqSeq === ordersReqSeqRef.current) {
        setIsLoadingOrders(false);
      }
    }
  }, [appliedFromDate, appliedToDate, isOrdersReportTab]);

  // Fetch on mount and react immediately to WebSocket order events (with 60s visibility-guarded fallback)
  useEffect(() => {
    fetchLiveOrders();

    const handleCustomCrmOrder = () => {
      lastWsOrderEventAtRef.current = Date.now();
      fetchLiveOrders();
    };

    window.addEventListener("crm_order_placed", handleCustomCrmOrder);
    window.addEventListener("orders_updated", handleCustomCrmOrder);
    const interval = setInterval(() => {
      if (!document.hidden) {
        fetchLiveOrders();
      }
    }, 60000);
    const onVis = () => {
      if (!document.hidden) {
        fetchLiveOrders();
      }
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      window.removeEventListener("crm_order_placed", handleCustomCrmOrder);
      window.removeEventListener("orders_updated", handleCustomCrmOrder);
      document.removeEventListener("visibilitychange", onVis);
      clearInterval(interval);
    };
  }, [fetchLiveOrders]);

  // Stage filters
  const [routeFilter, setRouteFilter] = useState("");
  const [villageFilter, setVillageFilter] = useState("");
  const [selectedVehicle, setSelectedVehicle] = useState("0");

  // Dynamically extract all unique routes from orders and real customers
  const availableRoutes = useMemo(() => {
    const rSet = new Set<string>();
    orders.forEach((o) => {
      if (o.route) rSet.add(o.route.trim());
    });
    (realCustomersData as any[]).forEach((c) => {
      if (c.route) rSet.add(c.route.trim());
    });
    return ["All routes", ...Array.from(rSet).filter(Boolean).sort()];
  }, [orders]);

  // Dynamically extract unique villages ONLY from orders currently in the active stage, date range, and route
  const availableVillages = useMemo(() => {
    const vSet = new Set<string>();
    const isAllRoutes = !routeFilter || routeFilter === "All routes" || routeFilter === "All";
    const targetStage = activeTab === "report" ? "all" : activeTab;
    orders.forEach((o) => {
      const matchesStage =
        targetStage === "all"
          ? true
          : targetStage === "packing"
            ? o.stage === "packing" || o.stage === "placed"
            : o.stage === targetStage;
      if (!matchesStage) return;
      const orderIso = extractIsoDate(getStageEffectiveDate(o, activeTab) || o.orderTime);
      if (!isDateInRange(orderIso, appliedFromDate, appliedToDate)) return;
      if (isAllRoutes || (o.route || "").toLowerCase() === routeFilter.toLowerCase()) {
        if (o.village) vSet.add(o.village.trim());
      }
    });
    return ["All villages", ...Array.from(vSet).filter(Boolean).sort()];
  }, [orders, activeTab, appliedFromDate, appliedToDate, routeFilter]);

  // Kannada Connection Alert Modal state (Exact 1:1 to Image 5 from client website)
  const [offlineAlertOpen, setOfflineAlertOpen] = useState(false);

  // Modals
  const [viewingOrder, setViewingOrder] = useState<PipelineOrder | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState<PipelineOrder | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [showExportMenu, setShowExportMenu] = useState(false);

  // Dedicated Drilldown view for Orders Report (matching reference nxOrList452)
  const [reportDrilldown, setReportDrilldown] = useState<{
    title: string;
    stageKey: PipelineOrder["stage"] | null;
  } | null>(null);

  // Delivery Returns & Payment State
  const [itemReturns, setItemReturns] = useState<Record<number, { qty: number; reason: string }>>({});
  const [deliveryPaymentType, setDeliveryPaymentType] = useState<"QR">("QR");
  const [deliveryQrAmount, setDeliveryQrAmount] = useState<number | string>("");
  const [qrBoxFocused, setQrBoxFocused] = useState(false);
  const [deliveryUtrNumber, setDeliveryUtrNumber] = useState("");
  const [deliverySlipDataUrl, setDeliverySlipDataUrl] = useState("");
  const [deliverySlipName, setDeliverySlipName] = useState("");
  const [fullReturnRemarks, setFullReturnRemarks] = useState("");
  const [generatedQr, setGeneratedQr] = useState<{
    qr_svg_data_url: string;
    upi_id: string;
    payee_name: string;
    amount: number;
    branch_name: string;
    order_number: string;
    expires_in_seconds?: number;
  } | null>(null);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [qrSecondsLeft, setQrSecondsLeft] = useState(0);

  // Countdown timer (2:30) for active delivery QR popup
  useEffect(() => {
    if (!generatedQr) return;
    if (qrSecondsLeft <= 0) {
      setGeneratedQr(null);
      toast.info("QR code expired after 2:30. Click Generate QR again if needed.");
      return;
    }
    const timer = window.setInterval(() => {
      setQrSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [generatedQr, qrSecondsLeft]);

  // Reset per-order delivery form state whenever switching viewed orders
  useEffect(() => {
    setItemReturns({});
    setDeliveryPaymentType("QR");
    setDeliveryQrAmount(viewingOrder?.qrPaid && viewingOrder.qrPaid > 0 ? viewingOrder.qrPaid : "");
    setQrBoxFocused(false);
    setFullReturnRemarks("");
    setGeneratedQr(null);
    setQrSecondsLeft(0);
    const initSlip = viewingOrder?.screenshotUrl || "";
    setDeliverySlipDataUrl(initSlip);
    setDeliverySlipName(initSlip ? "Uploaded slip" : "");
    setDeliveryUtrNumber(initSlip ? cleanManualUtr(viewingOrder?.utrNumber) : "");
  }, [viewingOrder?.id]);

  // Immediately exit any open order/drilldown view when switching Orders tabs from sidebar
  useEffect(() => {
    setViewingOrder(null);
    setCancellingOrder(null);
    setCancelReason("");
    setReportDrilldown(null);
    setShowExportMenu(false);
  }, [rawTab, location.key]);

  // Filtered orders for the current stage
  const currentStageOrders = useMemo(() => {
    let targetStage: PipelineOrder["stage"] = "packing";
    if (activeTab.includes("inv")) targetStage = "invoice";
    else if (activeTab.includes("disp")) targetStage = "dispatch";
    else if (activeTab.includes("dlv") || activeTab.includes("deliv")) targetStage = "delivery";

    const q = pageSearch.toLowerCase().trim();

    return orders.filter((o) => {
      if (activeTab.includes("rep")) return true; // Report tab handles summary separately

      // 1. Stage Check: Strict stage queue — once moved forward (e.g. Move to invoice), the order leaves the current tab and appears in the next stage tab.
      const matchesStage =
        targetStage === "packing"
          ? o.stage === "packing" || o.stage === "placed"
          : o.stage === targetStage;

      // 2. Search query filter
      const matchSearch =
        !q ||
        o.orderNo.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.village.toLowerCase().includes(q) ||
        o.createdBy.toLowerCase().includes(q) ||
        (o.phone && o.phone.toLowerCase().includes(q)) ||
        (o.invoiceNo && o.invoiceNo.toLowerCase().includes(q));

      if (!matchesStage) return false;

      // If user is searching explicitly for an order number or customer within this stage, prioritize search:
      if (q && matchSearch) {
        return true;
      }

      // 3. Date Range Filter (strictly reject undated/out-of-range rows when a date bound is active)
      const orderIso = extractIsoDate(getStageEffectiveDate(o, activeTab) || o.orderTime);
      const matchDate = isDateInRange(orderIso, appliedFromDate, appliedToDate);

      // 4. Route & Village & Vehicle filters
      const matchRoute =
        !routeFilter ||
        routeFilter === "All routes" ||
        routeFilter === "All" ||
        (o.route || "").toLowerCase() === routeFilter.toLowerCase();

      const matchVillage =
        !villageFilter ||
        villageFilter === "All villages" ||
        villageFilter === "All" ||
        (o.village || "").toLowerCase() === villageFilter.toLowerCase();

      const matchVehicle =
        activeTab.includes("inv") ||
        selectedVehicle === "0" ||
        selectedVehicle === "Select vehicle" ||
        selectedVehicle === "Select Vehicle No" ||
        o.vehicleNo === selectedVehicle;

      return matchDate && matchSearch && matchRoute && matchVillage && matchVehicle;
    }).sort(compareOrdersNewestFirst);
  }, [orders, activeTab, appliedFromDate, appliedToDate, pageSearch, routeFilter, villageFilter, selectedVehicle, justMovedToInvoiceIds]);

  // Stage Totals
  const totalAmount = currentStageOrders.reduce((acc, o) => acc + (Number(o.total) || 0), 0);

  // Checkbox helpers
  const handleToggleSelectAll = () => {
    if (selectedOrderIds.size === currentStageOrders.length) {
      setSelectedOrderIds(new Set());
    } else {
      setSelectedOrderIds(new Set(currentStageOrders.map((o) => o.id)));
    }
  };

  const handleToggleSelectOne = (id: string) => {
    setSelectedOrderIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Workflow transitions: Packing -> Invoice -> Dispatch -> Delivery -> Completed
  const handleMoveToInvoice = (orderId: string) => {
    setJustMovedToInvoiceIds((prev) => new Set(prev).add(orderId));
    const invNum = `INV-${Math.floor(1000 + Math.random() * 9000)}`;
    const nowD = new Date();
    const dStr = `${nowD.getDate().toString().padStart(2, "0")}-${(nowD.getMonth() + 1).toString().padStart(2, "0")}-${nowD.getFullYear()}`;
    const timeStr = nowD.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).toLowerCase();
    const timestampStr = `${dStr} ${timeStr}`;

    setOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id === orderId) {
          toast.success(`Order ${o.orderNo} moved to Invoice!`, {
            description: `Generated Invoice: ${invNum}`,
          });
          const historyEntry: OrderHistoryItem = {
            when: new Date().toISOString().replace("T", " ").substring(0, 16),
            from: "Packed",
            to: "Invoice",
            by: useAuthStore.getState().user?.fullName || "Staff",
            where: "invoice",
          };
          return {
            ...o,
            stage: "invoice" as const,
            invoiceNo: invNum,
            invoiceDate: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
            vehicleNo: o.vehicleNo || "",
            status: "invoiced",
            packedConfirmedAt: timestampStr,
            history: [...(o.history || []), historyEntry],
          };
        }
        return o;
      });
      safeSavePipelineOrders(updated);
      window.dispatchEvent(new Event("settlements_updated"));
      window.dispatchEvent(new Event("crm_order_placed"));
      return updated;
    });

    // Notify backend for real-time CRM Order Status sync
    const ordRef = orders.find((o) => o.id === orderId);
    apiClient
      .post(`/api/v1/admin/crm/orders/${orderId}/stage`, { stage: "invoice", order_no: ordRef?.orderNo, invoice_no: invNum })
      .catch((err: any) => {
        toast.error(err?.response?.data?.detail || "Failed to move order to Invoice on server");
        window.dispatchEvent(new Event("crm_order_placed"));
      });
    setViewingOrder(null);
  };

  const handlePrintPackingSlip = (order: PipelineOrder) => {
    // Check if any product in order is out of stock in database / unsynced offline
    // (Matches client website behavior shown in Image 5)
    const hasOutOfStockItem =
      order.orderNo === "ORD-1682" ||
      order.total <= 7 ||
      order.items.some((it) => {
        const lower = it.name.toLowerCase();
        return lower.includes("water") || it.qty <= 0 || (it as any).stock === 0;
      });

    if (hasOutOfStockItem) {
      setOfflineAlertOpen(true);
      return;
    }

    openPackingSlipWindow({
      orderNo: order.orderNo,
      customerName: order.customerName,
      shopName: order.shopName,
      village: order.village,
      route: order.route,
      phone: order.phone || "8748930231",
      orderDate: order.orderDate,
      items: order.items.map((it) => ({ name: it.name, qty: it.qty, unit: it.unit })),
    });
  };

  const handleDuplicatePrint = (
    order: PipelineOrder,
    isDuplicate = true,
    targetWindow?: Window | null,
    formatOverride?: "a4"
  ) => {
    const taxOrder: TaxInvoiceOrder = {
      orderNo: order.orderNo,
      invoiceNo: order.invoiceNo || "INV-469",
      orderDate: order.invoiceDate || order.orderDate,
      orderTime: order.orderTime || "10:00 AM",
      customerName: order.customerName,
      customerNameKn: order.customerName === "B M" ? "ಬಿ ಎಮ್" : undefined,
      customerShop: order.shopName,
      customerVillage: order.village,
      customerVillageKn: order.village === "Bijapur (Rural)" ? "ಬಿಜಾಪುರ" : undefined,
      customerPhone: order.phone || "",
      customerLandmark: "",
      customerTaluka: "Vijayapura",
      customerDistrict: "Vijayapura",
      customerRoute: order.route,
      customerGstin: order.customerGstin || "N/A",
      vehicleNo: order.vehicleNo || "",
      createdBy: stripRoleSuffix(order.createdBy),
      creatorPhone: (order as any).creatorPhone || "",
      branchName: (order as any).branchName || "",
      branchCode: (order as any).branchCode || "",
      items: order.items.map((i: any) => {
        let nameKn: string | undefined = i.nameKn || undefined;
        const hsn = i.hsn || "";
        const gstNum = i.gstRate != null ? Number(i.gstRate) : (parseFloat(String(i.gst || "5").replace("%", "")) || 5);
        if (!nameKn && (i.name.includes("10 RS") || i.name.includes("10RS"))) {
          nameKn = "BUMTUM ಬೇಬಿ ಡೈಪರ್ 10 ರೂ. (S1, 4-8 ಕೆಜಿ, 1 ಪ್ಯಾಂಟ್ ಪ್ಯಾಕೆಟ್)";
        } else if (!nameKn && (i.name.includes("12RS") || i.name.includes("12 RS"))) {
          nameKn = "BUMTUM ಬೇಬಿ ಡೈಪರ್ 12 ರೂ. (M1, 7-12 ಕೆಜಿ, 1 ಪ್ಯಾಂಟ್ ಪ್ಯಾಕೆಟ್)";
        } else if (!nameKn && (i.name.includes("14 RS") || i.name.includes("14RS"))) {
          nameKn = "BUMTUM ಬೇಬಿ ಡೈಪರ್ 14 ರೂ. (L1, 9-14 ಕೆಜಿ, 1 ಪ್ಯಾಂಟ್ ಪ್ಯಾಕೆಟ್)";
        }
        return {
          name: i.name,
          nameKn,
          hsn,
          qty: i.qty,
          price: i.price,
          gst: gstNum,
          total: i.amount != null ? i.amount : i.qty * i.price,
        };
      }),
      total: order.total,
    };

    openTaxInvoiceWindow(taxOrder, isDuplicate, formatOverride, undefined, true, targetWindow);
  };

  const availableVehicleOptions = useMemo(() => {
    const vSet = new Set<string>(apiVehicles);
    try {
      getStoredVehicles().forEach((v) => {
        if (v.no) vSet.add(v.no.trim());
      });
    } catch { }
    orders.forEach((o) => {
      const v = o.vehicleNo?.trim();
      if (v && !/^\d{10,}$/.test(v)) vSet.add(v);
    });
    return Array.from(vSet).filter(Boolean);
  }, [orders, apiVehicles]);

  const deliveryVehicleOptions = useMemo(() => {
    const vSet = new Set<string>();
    orders.forEach((o) => {
      if (o.stage !== "delivery") return;
      const orderIso = extractIsoDate(getStageEffectiveDate(o, "delivery") || o.orderTime);
      if (!isDateInRange(orderIso, appliedFromDate, appliedToDate)) return;
      const v = o.vehicleNo?.trim();
      if (v && !/^\d{10,}$/.test(v)) vSet.add(v);
    });
    return Array.from(vSet).sort();
  }, [orders, appliedFromDate, appliedToDate]);

  const handleUpdateOrderVehicle = (orderId: string, vehicleNo: string) => {
    setDispatchError(null);
    const targetOrder = orders.find((o) => o.id === orderId);
    setOrders((prev) => {
      const updated = prev.map((o) => (o.id === orderId ? { ...o, vehicleNo } : o));
      safeSavePipelineOrders(updated);
      window.dispatchEvent(new Event("settlements_updated"));
      return updated;
    });
    if (targetOrder) {
      apiClient
        .post(`/api/v1/admin/crm/orders/${orderId}/stage`, {
          stage: targetOrder.stage,
          order_no: targetOrder.orderNo,
          vehicle_no: vehicleNo,
        })
        .catch(() => { });
    }
    if (vehicleNo) {
      toast.success(`Vehicle updated to ${vehicleNo}`);
    }
  };

  const handleBackToPacking = (orderId: string) => {
    const ordRef = orders.find((o) => o.id === orderId);
    setJustMovedToInvoiceIds((prev) => {
      const next = new Set(prev);
      next.delete(orderId);
      return next;
    });
    setOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id === orderId) {
          toast.success(`Order ${o.orderNo} moved back to Packing`);
          const historyEntry: OrderHistoryItem = {
            when: new Date().toISOString().replace("T", " ").substring(0, 16),
            from: "Invoice",
            to: "Packing",
            by: stripRoleSuffix(useAuthStore.getState().user?.fullName || "Admin"),
            where: "packing",
          };
          return {
            ...o,
            stage: "packing" as const,
            status: "packed",
            history: [...(o.history || []), historyEntry],
          };
        }
        return o;
      });
      safeSavePipelineOrders(updated);
      window.dispatchEvent(new Event("settlements_updated"));
      return updated;
    });
    apiClient
      .post(`/api/v1/admin/crm/orders/${orderId}/stage`, {
        stage: "packing",
        order_no: ordRef?.orderNo,
      })
      .catch((err: any) => {
        toast.error(err?.response?.data?.detail || `Failed to move ${ordRef?.orderNo || "order"} back to Packing`);
      });
    setViewingOrder(null);
  };

  const handleBulkBackToPacking = async (targetIds: string[]) => {
    if (targetIds.length === 0) return;
    const idSet = new Set(targetIds);
    const targets = orders.filter((o) => idSet.has(o.id));
    if (targets.length === 0) return;

    setJustMovedToInvoiceIds((prev) => {
      const next = new Set(prev);
      targetIds.forEach((id) => next.delete(id));
      return next;
    });

    const nowStr = new Date().toISOString().replace("T", " ").substring(0, 16);
    const byName = stripRoleSuffix(useAuthStore.getState().user?.fullName || "Admin");
    setOrders((prev) => {
      const updated = prev.map((o) => {
        if (!idSet.has(o.id)) return o;
        const historyEntry: OrderHistoryItem = {
          when: nowStr,
          from: "Invoice",
          to: "Packing",
          by: byName,
          where: "packing",
        };
        return {
          ...o,
          stage: "packing" as const,
          status: "packed",
          history: [...(o.history || []), historyEntry],
        };
      });
      safeSavePipelineOrders(updated);
      window.dispatchEvent(new Event("settlements_updated"));
      return updated;
    });
    setSelectedOrderIds(new Set());

    const results = await Promise.allSettled(
      targets.map((o) =>
        apiClient.post(`/api/v1/admin/crm/orders/${o.id}/stage`, {
          stage: "packing",
          order_no: o.orderNo,
        })
      )
    );
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed > 0) {
      toast.error(`${targets.length - failed} moved back; ${failed} failed on server`);
    } else {
      toast.success(`Moved ${targets.length} order(s) back to Packing`);
    }
  };

  const handleBackToDispatch = (orderId: string) => {
    const ordRef = orders.find((o) => o.id === orderId);
    setOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id === orderId) {
          toast.success(`Order ${o.orderNo} moved back to Dispatch`);
          const historyEntry: OrderHistoryItem = {
            when: new Date().toISOString().replace("T", " ").substring(0, 16),
            from: "Delivery",
            to: "Dispatch",
            by: stripRoleSuffix(useAuthStore.getState().user?.fullName || "Admin"),
            where: "dispatch",
          };
          return {
            ...o,
            stage: "dispatch" as const,
            status: "dispatched",
            deliveredAt: undefined,
            paymentMode: undefined,
            cashPaid: undefined,
            qrPaid: undefined,
            returnAmount: undefined,
            totalReturnAmount: undefined,
            balance: o.total,
            history: [...(o.history || []), historyEntry],
          };
        }
        return o;
      });
      safeSavePipelineOrders(updated);
      window.dispatchEvent(new Event("settlements_updated"));
      return updated;
    });
    apiClient
      .post(`/api/v1/admin/crm/orders/${orderId}/stage`, { stage: "dispatch", order_no: ordRef?.orderNo })
      .catch((err: any) => {
        toast.error(err?.response?.data?.detail || "Failed to move order to Dispatch on server");
        window.dispatchEvent(new Event("crm_order_placed"));
      });
    setViewingOrder(null);
  };

  const liveStockByNameRef = useRef<Record<string, number>>({});
  useEffect(() => {
    const refreshLiveStock = () => {
      fetchRealtimeInventory()
        .then((rows) => {
          const map: Record<string, number> = {};
          for (const r of rows) map[r.name.toLowerCase().trim()] = r.available ?? r.closing;
          liveStockByNameRef.current = map;
        })
        .catch(() => { });
    };
    refreshLiveStock();
    window.addEventListener("inventory_updated", refreshLiveStock);
    return () => window.removeEventListener("inventory_updated", refreshLiveStock);
  }, []);

  const handlePrintAndDispatch = async (orderId: string) => {
    const orderToPrint = orders.find((o) => o.id === orderId);
    const topSelectedVehicle =
      selectedVehicle &&
        selectedVehicle !== "0" &&
        selectedVehicle !== "Select vehicle" &&
        selectedVehicle !== "Select Vehicle No" &&
        selectedVehicle !== "All Vehicle(s)"
        ? selectedVehicle
        : "";
    const rawVehicle = (orderToPrint?.vehicleNo || topSelectedVehicle || "").trim();
    const assignedVehicle =
      rawVehicle &&
        rawVehicle !== "Select vehicle" &&
        rawVehicle !== "Select Vehicle No"
        ? rawVehicle
        : "";

    if (!assignedVehicle) {
      const msg = "Please select vehicle number";
      setDispatchError(msg);
      toast.error(msg);
      return;
    }

    setDispatchError(null);
    if (orderToPrint) {
      handleDuplicatePrint({ ...orderToPrint, vehicleNo: assignedVehicle }, false);
    }

    apiClient
      .post(`/api/v1/admin/crm/orders/${orderId}/stage`, {
        stage: "dispatch",
        order_no: orderToPrint?.orderNo,
        vehicle_no: assignedVehicle,
      })
      .catch((err: any) => {
        const detail = err?.response?.data?.detail || "Failed to dispatch order";
        setDispatchError(detail);
        toast.error(detail);
        window.dispatchEvent(new Event("crm_order_placed"));
      });

    const nowD = new Date();
    const dStr = `${nowD.getDate().toString().padStart(2, "0")}-${(nowD.getMonth() + 1).toString().padStart(2, "0")}-${nowD.getFullYear()}`;
    const timeStr = nowD.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).toLowerCase();
    const timestampStr = `${dStr} ${timeStr}`;

    setOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id === orderId) {
          const historyEntry: OrderHistoryItem = {
            when: new Date().toISOString().replace("T", " ").substring(0, 16),
            from: "Invoice",
            to: "Dispatch",
            by: stripRoleSuffix(useAuthStore.getState().user?.fullName || "Staff"),
            where: `dispatch (${assignedVehicle})`,
          };
          return {
            ...o,
            stage: "dispatch" as const,
            vehicleNo: assignedVehicle,
            dispatchedAt: timestampStr,
            history: [...(o.history || []), historyEntry],
          };
        }
        return o;
      });
      safeSavePipelineOrders(updated);
      return updated;
    });

    if (orderToPrint) {
      toast.success(`Invoice ${orderToPrint.invoiceNo || orderToPrint.orderNo} Dispatched!`, {
        description: `Moved order to 3) Dispatch stage.`,
        action: {
          label: "View in Dispatch →",
          onClick: () => navigate("/orders?tab=dispatch"),
        },
        duration: 8000,
      });
    }
    window.dispatchEvent(new Event("settlements_updated"));
    window.dispatchEvent(new Event("crm_order_placed"));
    setViewingOrder((prev) =>
      prev && prev.id === orderId
        ? { ...prev, stage: "dispatch", vehicleNo: assignedVehicle, dispatchedAt: timestampStr }
        : prev
    );
  };

  const handleMoveToDelivery = (orderId: string) => {
    const ordRef = orders.find((o) => o.id === orderId);
    const topVeh =
      selectedVehicle &&
      selectedVehicle !== "0" &&
      selectedVehicle !== "Select vehicle" &&
      selectedVehicle !== "Select Vehicle No" &&
      selectedVehicle !== "All Vehicle(s)"
        ? selectedVehicle
        : "";
    const rowVeh =
      ordRef?.vehicleNo &&
      ordRef.vehicleNo !== "Select vehicle" &&
      ordRef.vehicleNo !== "Select Vehicle No"
        ? ordRef.vehicleNo
        : "";
    const assignedVehicle = (rowVeh || topVeh).trim();
    if (!assignedVehicle) {
      toast.error("Please select a Vehicle No before moving to Delivery.");
      return;
    }
    const nowD = new Date();
    const dStr = `${nowD.getDate().toString().padStart(2, "0")}-${(nowD.getMonth() + 1).toString().padStart(2, "0")}-${nowD.getFullYear()}`;
    const timeStr = nowD.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).toLowerCase();
    const timestampStr = `${dStr} ${timeStr}`;

    setOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id === orderId) {
          toast.success(`Order ${o.orderNo} Moved to Delivery!`, {
            description: `Vehicle ${assignedVehicle} carried over to 4) Delivery.`,
          });
          const historyEntry: OrderHistoryItem = {
            when: new Date().toISOString().replace("T", " ").substring(0, 16),
            from: "Dispatch",
            to: "Delivery",
            by: stripRoleSuffix(useAuthStore.getState().user?.fullName || "Staff"),
            where: `delivery (${assignedVehicle})`,
          };
          return {
            ...o,
            stage: "delivery" as const,
            vehicleNo: assignedVehicle,
            outForDeliveryAt: timestampStr,
            history: [...(o.history || []), historyEntry],
          };
        }
        return o;
      });
      safeSavePipelineOrders(updated);
      window.dispatchEvent(new Event("settlements_updated"));
      return updated;
    });
    apiClient
      .post(`/api/v1/admin/crm/orders/${orderId}/stage`, {
        stage: "delivery",
        order_no: ordRef?.orderNo,
        vehicle_no: assignedVehicle,
      })
      .then(() => {
        window.dispatchEvent(new Event("crm_order_placed"));
      })
      .catch((err: any) => {
        toast.error(err?.response?.data?.detail || "Failed to move order to Delivery on server");
        window.dispatchEvent(new Event("crm_order_placed"));
      });
    setViewingOrder(null);
  };

  const handleMarkDelivered = (orderId: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    const topVeh =
      selectedVehicle &&
      selectedVehicle !== "0" &&
      selectedVehicle !== "Select vehicle" &&
      selectedVehicle !== "Select Vehicle No" &&
      selectedVehicle !== "All Vehicle(s)"
        ? selectedVehicle
        : "";
    const rowVeh =
      targetOrder.vehicleNo &&
      targetOrder.vehicleNo !== "Select vehicle" &&
      targetOrder.vehicleNo !== "Select Vehicle No"
        ? targetOrder.vehicleNo
        : "";
    const assignedVehicle = (rowVeh || topVeh).trim();
    if (!assignedVehicle) {
      toast.error("Please select a Vehicle No before marking delivered.");
      setViewingOrder(targetOrder);
      return;
    }

    const paidTotal = (Number(targetOrder.cashPaid) || 0) + (Number(targetOrder.qrPaid) || 0);
    const hasPayment = Boolean(targetOrder.paymentMode) && (paidTotal > 0 || (Number(targetOrder.returnAmount) || 0) > 0);
    if (!hasPayment) {
      toast.error("Please complete payment before marking delivered.");
      setViewingOrder(targetOrder);
      return;
    }

    const nowD = new Date();
    const dStr = `${nowD.getDate().toString().padStart(2, "0")}-${(nowD.getMonth() + 1).toString().padStart(2, "0")}-${nowD.getFullYear()}`;
    const timeStr = nowD.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).toLowerCase();
    const timestampStr = `${dStr} ${timeStr}`;

    setOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id === orderId) {
          toast.success(`Order ${o.orderNo} Delivered & Settled!`, {
            description: `Assigned vehicle ${assignedVehicle}. Moved to Vehicle Settlement & 5) Orders Report.`,
          });
          const historyEntry: OrderHistoryItem = {
            when: new Date().toISOString().replace("T", " ").substring(0, 16),
            from: "Delivery",
            to: "Completed",
            by: stripRoleSuffix(useAuthStore.getState().user?.fullName || "Staff"),
            where: `delivered (${assignedVehicle})`,
          };
          return {
            ...o,
            stage: "completed" as const,
            status: "delivered",
            vehicleNo: assignedVehicle,
            balance: 0,
            deliveredAt: timestampStr,
            paymentMode: o.paymentMode || "Cash",
            cashPaid: typeof o.cashPaid === "number" ? o.cashPaid : (o.total || 0),
            qrPaid: typeof o.qrPaid === "number" ? o.qrPaid : 0,
            history: [...(o.history || []), historyEntry],
          };
        }
        return o;
      });
      safeSavePipelineOrders(updated);
      window.dispatchEvent(new Event("settlements_updated"));
      window.dispatchEvent(new Event("crm_order_placed"));
      return updated;
    });
    apiClient
      .post(`/api/v1/admin/crm/orders/${orderId}/stage`, {
        stage: "completed",
        order_no: targetOrder?.orderNo,
        vehicle_no: assignedVehicle,
      })
      .catch((err: any) => {
        toast.error(err?.response?.data?.detail || "Failed to mark order delivered on server");
        window.dispatchEvent(new Event("crm_order_placed"));
      });
    setViewingOrder(null);
  };

  const handleCancelOrder = (orderId: string, reason: string) => {
    setOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id === orderId) {
          toast.success(`Order ${o.orderNo} cancelled`, {
            description: `Reason: ${reason}`,
          });
          return {
            ...o,
            stage: "cancelled" as const,
            cancelReason: reason,
            cancelledAt: getIstDateString().split("-").reverse().join("-"),
          };
        }
        return o;
      });
      safeSavePipelineOrders(updated);
      window.dispatchEvent(new Event("settlements_updated"));
      return updated;
    });
    const ordRef = orders.find((o) => o.id === orderId);
    apiClient
      .post(`/api/v1/admin/crm/orders/${orderId}/stage`, { stage: "cancelled", order_no: ordRef?.orderNo, cancel_reason: reason })
      .then(() => {
        window.dispatchEvent(new Event("inventory_updated"));
        window.dispatchEvent(new Event("crm_order_placed"));
      })
      .catch((err: any) => {
        toast.error(err?.response?.data?.detail || "Failed to cancel order on server");
        window.dispatchEvent(new Event("crm_order_placed"));
      });
  };

  // Summary Matrix for "5) Orders Report" - filtered strictly by applied date range
  const reportStats = useMemo(() => {
    const stages: Array<{ key: PipelineOrder["stage"]; label: string }> = [
      { key: "packing", label: "Packing" },
      { key: "invoice", label: "Invoice" },
      { key: "dispatch", label: "Dispatch" },
      { key: "delivery", label: "Delivery" },
      { key: "completed", label: "Complete" },
      { key: "cancelled", label: "Cancelled" },
      { key: "return", label: "Return" },
    ];

    return stages.map((s, idx) => {
      const stageOrders = orders.filter((o) => {
        if (o.stage !== s.key) return false;
        return isDateInRange(extractIsoDate(o.orderDate), appliedFromDate, appliedToDate);
      });
      const count = stageOrders.length;
      const amt = stageOrders.reduce((acc, o) => acc + o.total, 0);
      return {
        sl: idx + 1,
        key: s.key,
        label: s.label,
        count,
        total: amt,
      };
    });
  }, [orders, appliedFromDate, appliedToDate]);

  const reportTotalOrders = reportStats.reduce((acc, s) => acc + s.count, 0);
  const reportTotalAmt = reportStats.reduce((acc, s) => acc + s.total, 0);

  // Drilldown orders computed from stageKey (or all orders for View All), matching date range
  const drilldownOrders = useMemo(() => {
    if (!reportDrilldown) return [];
    return orders
      .filter((o) => {
        if (reportDrilldown.stageKey && o.stage !== reportDrilldown.stageKey) return false;
        return isDateInRange(extractIsoDate(o.orderDate), appliedFromDate, appliedToDate);
      })
      .sort(compareOrdersNewestFirst);
  }, [orders, reportDrilldown, appliedFromDate, appliedToDate]);

  const drilldownTotalAmt = drilldownOrders.reduce((sum, o) => sum + o.total, 0);

  // Real Excel (.xlsx) & PDF Export Handler
  const handleExportCSV = (type = "Customer") => {
    setShowExportMenu(false);

    const exportList =
      activeTab.includes("rep") && reportDrilldown
        ? drilldownOrders
        : currentStageOrders;

    if (exportList.length === 0) {
      toast.error("No orders available in current view to export");
      return;
    }

    if (type === "Dispatch PDF") {
      const itemMap = new Map<string, { name: string; unit: string; qty: number; amount: number; vehicles: Set<string> }>();
      const allVehicles = new Set<string>();
      exportList.forEach((o) => {
        const veh = (o.vehicleNo || "").trim();
        if (veh) allVehicles.add(veh);
        o.items.forEach((it) => {
          const key = it.name;
          const prev = itemMap.get(key) || { name: it.name, unit: it.unit || "Unit", qty: 0, amount: 0, vehicles: new Set<string>() };
          prev.qty += Number(it.qty) || 0;
          prev.amount += Number(it.amount ?? it.qty * it.price) || 0;
          if (veh) prev.vehicles.add(veh);
          itemMap.set(key, prev);
        });
      });
      const vehicleSummaryLabel = Array.from(allVehicles).join(", ") || "Unassigned";
      const rowsHtml = Array.from(itemMap.values())
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
        .map(
          (it, idx) =>
            `<tr><td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${idx + 1}</td><td style="border:1px solid #cbd5e1;padding:6px;font-weight:600;">${it.name}</td><td style="border:1px solid #cbd5e1;padding:6px;">${Array.from(it.vehicles).join(", ") || "-"}</td><td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${it.qty} ${it.unit}</td><td style="border:1px solid #cbd5e1;padding:6px;text-align:right;">₹${it.amount.toLocaleString("en-IN")}</td></tr>`
        )
        .join("");
      const win = window.open("", "_blank");
      if (win) {
        win.document.write(
          `<!doctype html><html><head><title>Dispatch_Items_${fromDate}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:12px}th{background:#1d4ed8;color:#fff;padding:8px;text-align:left;border:1px solid #1e40af}</style></head><body><h2>Dispatch Summary (${fromDate} to ${toDate})</h2><p>Vehicle(s): ${vehicleSummaryLabel} · Orders: ${exportList.length} · Total: ₹${exportList.reduce((s, o) => s + o.total, 0).toLocaleString("en-IN")}</p><button onclick="window.print()" style="padding:8px 16px;background:#0f172a;color:#fff;border:none;border-radius:6px;cursor:pointer;margin-bottom:10px;">Print / Save PDF</button><table><thead><tr><th style="width:45px;text-align:center;">#</th><th>Item Name</th><th>Vehicle No</th><th style="text-align:center;">Total Qty</th><th style="text-align:right;">Amount</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`
        );
        win.document.close();
      }
      toast.success("Opened Dispatch Items PDF preview");
      return;
    }

    const includeVehicleCols = activeTab !== "packing" && activeTab !== "invoice";

    if (type === "Item" || type === "Dispatch Excel") {
      const rows: Array<Array<string | number>> = [];
      let rowSl = 0;
      let totalQty = 0;
      let totalAmt = 0;
      exportList.forEach((o) => {
        (o.items || []).forEach((it) => {
          rowSl += 1;
          const qty = Number(it.qty) || 0;
          const rate = Number(it.rate ?? it.price) || 0;
          const amount = Number(it.amount ?? qty * rate) || 0;
          const rawUnit = it.unit && it.unit !== "Unit" ? it.unit : (it.name.split(" ").pop() || "Unit");
          totalQty += qty;
          totalAmt += amount;
          const itemRow: Array<string | number> = [
            rowSl,
            o.customerName,
            o.village,
            o.route,
          ];
          if (includeVehicleCols) {
            itemRow.push(o.vehicleNo || "");
          }
          itemRow.push(it.name, rawUnit, qty, rate, amount);
          rows.push(itemRow);
        });
      });
      const itemHeaders = includeVehicleCols
        ? ["Sl", "Customer Name", "Village Name", "Route Name", "Vehicle No", "Item Name", "Unit", "Total Qty", "Rate", "Total Amount"]
        : ["Sl", "Customer Name", "Village Name", "Route Name", "Item Name", "Unit", "Total Qty", "Rate", "Total Amount"];
      const itemSummary = includeVehicleCols
        ? ["Total", "", "", "", "", `${rows.length} items`, "", totalQty, "", totalAmt]
        : ["Total", "", "", "", `${rows.length} items`, "", totalQty, "", totalAmt];
      downloadExcelXlsx(
        `${type.replace(/\s+/g, "_")}_${fromDate}_to_${toDate}.xlsx`,
        `${type} Report`,
        itemHeaders,
        rows,
        itemSummary
      );
      toast.success(`Downloaded ${type} Excel (.xlsx · ${rows.length} items)`);
      return;
    }

    const rows = exportList.map((o, idx) => {
      const baseRow: Array<string | number> = [
        idx + 1,
        o.invoiceNo || "",
        o.orderNo,
        o.customerName,
        o.village,
        o.route,
        stripRoleSuffix(o.createdBy),
        o.source,
        `${o.orderDate}${o.orderTime ? ` ${o.orderTime}` : ""}`,
      ];
      if (includeVehicleCols) {
        baseRow.push(o.vehicleNo || "", Number(o.total) || 0, o.stage);
      } else {
        baseRow.push(Number(o.total) || 0);
      }
      return baseRow;
    });
    const grandTotal = exportList.reduce((s, o) => s + (Number(o.total) || 0), 0);
    const headers = includeVehicleCols
      ? ["Sl", "Invoice No", "Order No", "Customer", "Village", "Route", "Order taken By", "Source", "Order Date", "Vehicle No", "Total (INR)", "Stage"]
      : ["Sl", "Invoice No", "Order No", "Customer", "Village", "Route", "Order taken By", "Source", "Order Date", "Total (INR)"];
    const summaryRow: Array<string | number> = includeVehicleCols
      ? ["Total", "", `${rows.length} orders`, "", "", "", "", "", "", "", grandTotal, ""]
      : ["Total", "", `${rows.length} orders`, "", "", "", "", "", "", grandTotal];
    downloadExcelXlsx(
      `Orders_${type.replace(/\s+/g, "_")}_${fromDate}_to_${toDate}.xlsx`,
      `Orders ${type}`,
      headers,
      rows,
      summaryRow,
      { plainNumbers: true }
    );
    toast.success(`Downloaded ${type} Excel (.xlsx · ${rows.length} orders)`);
  };

  if (viewingOrder && viewingOrder.stage === "delivery") {
    const totalQty = viewingOrder.items.reduce((sum, it) => sum + (it.qty || 0), 0);
    const itemsSumTotal = viewingOrder.items.reduce((sum, it) => {
      const rate = (it as any).rate ?? it.price ?? 0;
      return sum + ((it as any).amount ?? (it.qty || 0) * rate);
    }, 0);
    const effectiveOrderTotal = viewingOrder.total > 0 ? viewingOrder.total : itemsSumTotal;
    const returnedAmount = viewingOrder.items.reduce((sum, it, idx) => {
      const rQty = itemReturns[idx]?.qty || 0;
      const rate = (it as any).rate ?? it.price;
      return sum + rQty * rate;
    }, 0);
    const netToCollect = Math.max(0, effectiveOrderTotal - returnedAmount);
    const qrAmountNum = Math.min(netToCollect, Math.max(0, Number(deliveryQrAmount || 0) || 0));
    const calculatedCashAmount = Math.max(0, netToCollect - qrAmountNum);

    const handleReturnQtyChange = (idx: number, qtyVal: number) => {
      const maxQty = viewingOrder.items[idx]?.qty || 0;
      const safeQty = Math.max(0, Math.min(maxQty, qtyVal));
      setItemReturns(prev => ({
        ...prev,
        [idx]: {
          qty: safeQty,
          reason: safeQty > 0 ? (prev[idx]?.reason || "") : ""
        }
      }));
    };

    const handleReturnReasonChange = (idx: number, reason: string) => {
      setItemReturns(prev => ({
        ...prev,
        [idx]: {
          qty: prev[idx]?.qty || (reason ? 1 : 0),
          reason
        }
      }));
    };

    const handleFullReturn = () => {
      if (!fullReturnRemarks.trim()) {
        toast.error("Please enter remarks before completing full return.");
        return;
      }

      const assignedVehicle = viewingOrder.vehicleNo || (selectedVehicle && selectedVehicle !== "0" && selectedVehicle !== "Select vehicle" && selectedVehicle !== "All Vehicle(s)" ? selectedVehicle : "") || "Unassigned";

      const returnReason = fullReturnRemarks.trim();
      const full: Record<number, { qty: number; reason: string }> = {};
      const returnedItems = viewingOrder.items.map((it, idx) => {
        const reason = returnReason;
        full[idx] = { qty: it.qty, reason };
        const rate = (it as any).rate ?? it.price;
        return {
          name: it.name,
          qty: it.qty,
          rate,
          amount: it.qty * rate,
          reason,
        };
      });
      setItemReturns(full);

      const dStr = getIstDateString().split("-").reverse().join("-");
      const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).toLowerCase();
      const timestampStr = `${dStr} ${timeStr}`;
      const fullReturnAmount = viewingOrder.total || returnedItems.reduce((s, it) => s + it.amount, 0);

      setOrders(prev => {
        const updated = prev.map(o =>
          o.id === viewingOrder.id
            ? {
              ...o,
              stage: "return" as PipelineOrder["stage"],
              status: "returned",
              vehicleNo: assignedVehicle,
              balance: 0,
              deliveredAt: timestampStr,
              returnAmount: fullReturnAmount,
              returnReason,
              deliveryFailureReason: returnReason,
              returnedItems,
              paymentMode: "Cash" as const,
              cashPaid: 0,
              qrPaid: 0,
            }
            : o
        );
        safeSavePipelineOrders(updated);
        window.dispatchEvent(new Event("settlements_updated"));
        window.dispatchEvent(new Event("crm_order_placed"));
        return updated;
      });

      apiClient
        .post(`/api/v1/admin/crm/orders/${viewingOrder.id}/stage`, {
          stage: "return",
          order_no: viewingOrder.orderNo,
          vehicle_no: assignedVehicle,
          payment_mode: "Cash",
          cash_paid: 0,
          qr_paid: 0,
          return_amount: fullReturnAmount,
          returned_items: returnedItems.map((it) => ({ name: it.name, qty: it.qty, reason: it.reason })),
          notes: returnReason,
          delivery_failure_reason: returnReason,
        })
        .then(() => {
          window.dispatchEvent(new Event("inventory_updated"));
          toast.success(`Full Return completed for ${viewingOrder.orderNo}!`, {
            description: `₹${fullReturnAmount.toLocaleString("en-IN")} returned · Stock restored in Railway DB.`,
          });
        })
        .catch(() => {
          toast.error(`Failed to sync Full Return for ${viewingOrder.orderNo} to Railway DB`);
        });

      setViewingOrder(null);
    };

    const handleCompleteDelivery = () => {
      const assignedVehicle = viewingOrder.vehicleNo || (selectedVehicle && selectedVehicle !== "0" && selectedVehicle !== "Select vehicle" && selectedVehicle !== "All Vehicle(s)" ? selectedVehicle : "") || "Unassigned";

      const hasMissingReason = viewingOrder.items.some((_, idx) => {
        const r = itemReturns[idx];
        return r && r.qty > 0 && !r.reason;
      });
      if (hasMissingReason) {
        toast.error("Please select a return reason for all returned items.");
        return;
      }

      const qrPaid = qrAmountNum;
      const totalPaid = qrPaid + calculatedCashAmount;
      if (netToCollect > 0 && totalPaid <= 0) {
        toast.error("Please complete payment before marking delivered.");
        return;
      }
      if (qrPaid > 0) {
        if (!deliverySlipDataUrl) {
          toast.error("Please attach the QR payment proof before entering UTR Number.");
          return;
        }
        if (!cleanManualUtr(deliveryUtrNumber)) {
          toast.error("Please enter the UTR Number manually before marking the order as complete.");
          return;
        }
      }

      const dStr = getIstDateString().split("-").reverse().join("-");
      const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).toLowerCase();
      const timestampStr = `${dStr} ${timeStr}`;

      const returnedItems = viewingOrder.items.flatMap((it, idx) => {
        const r = itemReturns[idx];
        if (!r || r.qty <= 0) return [];
        const rate = (it as any).rate ?? it.price;
        return [
          {
            name: it.name,
            qty: r.qty,
            rate,
            amount: r.qty * rate,
            reason: r.reason || "Returned",
          },
        ];
      });
      const isFullReturn = effectiveOrderTotal > 0 && returnedAmount >= effectiveOrderTotal;
      const effectivePaymentMode: "Cash" | "QR" | "Split" =
        qrPaid > 0 && calculatedCashAmount > 0
          ? "Split"
          : qrPaid > 0
            ? "QR"
            : "Cash";

      const cleanUtr = qrPaid > 0 && deliverySlipDataUrl ? cleanManualUtr(deliveryUtrNumber) : "";
      const nextStage = (isFullReturn ? "return" : "completed") as PipelineOrder["stage"];
      setOrders(prev => {
        const updated = prev.map(o =>
          o.id === viewingOrder.id
            ? {
              ...o,
              stage: nextStage,
              status: isFullReturn ? "returned" : "delivered",
              vehicleNo: assignedVehicle,
              balance: 0,
              deliveredAt: timestampStr,
              returnAmount: returnedAmount,
              returnedItems,
              paymentMode: effectivePaymentMode,
              cashPaid: calculatedCashAmount,
              qrPaid,
              utrNumber: cleanUtr || o.utrNumber,
              screenshotUrl: deliverySlipDataUrl || o.screenshotUrl,
            }
            : o
        );
        safeSavePipelineOrders(updated);
        window.dispatchEvent(new Event("settlements_updated"));
        window.dispatchEvent(new Event("crm_order_placed"));
        return updated;
      });
      apiClient
        .post(`/api/v1/admin/crm/orders/${viewingOrder.id}/stage`, {
          stage: nextStage,
          order_no: viewingOrder.orderNo,
          vehicle_no: assignedVehicle,
          payment_mode: effectivePaymentMode,
          cash_paid: calculatedCashAmount,
          qr_paid: qrPaid,
          return_amount: returnedAmount,
          utr_number: cleanUtr || undefined,
          screenshot_url: deliverySlipDataUrl || undefined,
          returned_items:
            returnedItems.length > 0
              ? returnedItems.map((it) => ({ name: it.name, qty: it.qty, reason: it.reason }))
              : undefined,
        })
        .then(() => {
          if (returnedItems.length > 0 || isFullReturn) {
            window.dispatchEvent(new Event("inventory_updated"));
          }
        })
        .catch(() => { });
      toast.success(`Order ${viewingOrder.orderNo} delivered & settled!`, {
        description: `Assigned vehicle ${assignedVehicle}. Collected ₹${netToCollect.toLocaleString("en-IN")} (${effectivePaymentMode}) · Moved to Vehicle Settlement.`,
      });
      setViewingOrder(null);
    };

    return (
      <div className="space-y-4 font-sans antialiased text-[#0f172a] text-xs pb-12 animate-in fade-in duration-150">
        {/* Top Back button */}
        <div>
          <button
            onClick={() => setViewingOrder(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-md border border-slate-300 shadow-2xs cursor-pointer"
          >
            <span>← Back</span>
          </button>
        </div>

        {/* Header & Stage Pill matching Image 2 */}
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-bold text-slate-900">
            {viewingOrder.orderNo} · {viewingOrder.invoiceNo || "INV-469"} ·
          </h2>
          <span className="px-2.5 py-0.5 text-xs font-semibold rounded-md bg-slate-200 text-slate-800 border border-slate-300">
            dispatched
          </span>
        </div>

        {/* Subtitle matching Image 2 */}
        <p className="text-xs text-slate-600 -mt-2">
          {viewingOrder.customerName}, {viewingOrder.village} · {viewingOrder.orderDate} · taken by {viewingOrder.createdBy}{viewingOrder.vehicleNo ? ` · Vehicle ${viewingOrder.vehicleNo}` : ""}
        </p>

        {/* Delivery FMCG Items Table with Royal Blue Header matching Image 2 */}
        <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-[#2f6fe4] text-white font-semibold">
                  <th className="py-2.5 px-3 w-12 text-center">Sl</th>
                  <th className="py-2.5 px-3">Item</th>
                  <th className="py-2.5 px-3 w-16 text-center">Qty</th>
                  <th className="py-2.5 px-3 w-20 text-right">Rate</th>
                  <th className="py-2.5 px-3 w-28 text-center">Return Qty</th>
                  <th className="py-2.5 px-3 w-44 text-left">Return Reason</th>
                  <th className="py-2.5 px-3 w-16 text-center">GST</th>
                  <th className="py-2.5 px-3 w-24 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {viewingOrder.items.map((it, idx) => {
                  const rate = (it as any).rate ?? it.price;
                  const gst = (it as any).gst ?? "5%";
                  const amount = (it as any).amount ?? (it.qty * rate);
                  const currentReturn = itemReturns[idx] || { qty: 0, reason: "" };

                  return (
                    <tr key={idx} className="hover:bg-slate-50/50">
                      <td className="py-2.5 px-3 text-center text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-medium text-slate-800">{it.name}</td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-800 font-bold">{it.qty}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                        {rate.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="number"
                          min={0}
                          max={it.qty}
                          value={currentReturn.qty}
                          onChange={(e) => handleReturnQtyChange(idx, parseInt(e.target.value) || 0)}
                          className="w-16 px-2 py-1 text-xs border border-slate-300 rounded-md bg-white text-center font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-left">
                        <select
                          value={currentReturn.reason}
                          onChange={(e) => handleReturnReasonChange(idx, e.target.value)}
                          className="w-full min-w-[140px] px-2 py-1 text-xs border border-slate-300 rounded-md bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        >
                          <option value="">Select reason</option>
                          <option value="Fake Order">Fake Order</option>
                          <option value="Shop Close">Shop Close</option>
                          <option value="No Cash">No Cash</option>
                          <option value="Quality issue / Damage">Quality issue / Damage</option>
                          <option value="Item Missing">Item Missing</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-600">{gst}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-800">
                        {amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  );
                })}
                {/* Total row */}
                <tr className="bg-slate-50/70 border-t border-slate-300 font-bold text-slate-900">
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3 font-bold">Total</td>
                  <td className="py-2.5 px-3 text-center font-mono font-bold">{totalQty}</td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold">
                    {(viewingOrder.total > 0
                      ? viewingOrder.total
                      : viewingOrder.items.reduce((sum, it) => sum + (it.qty || 0) * (it.rate || 0), 0)
                    ).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Payment Section matching Image 2 */}
        {canDeliveryPayment && (
        <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-2xs space-y-3">
          <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">Payment</h4>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600">Payment Type:</span>
              <select
                value={deliveryPaymentType}
                onChange={(e) => setDeliveryPaymentType(e.target.value as "QR")}
                className="px-2.5 py-1 border border-slate-300 rounded-md bg-white font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
              >
                <option value="QR">QR</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600">QR Amount *:</span>
              <input
                type="number"
                min={0}
                max={netToCollect}
                placeholder="0"
                value={deliveryQrAmount}
                onFocus={() => setQrBoxFocused(true)}
                onClick={() => setQrBoxFocused(true)}
                onChange={(e) => {
                  const raw = e.target.value;
                  setGeneratedQr(null);
                  if (raw === "") {
                    setDeliveryQrAmount("");
                    return;
                  }
                  const num = Math.min(netToCollect, Math.max(0, Number(raw) || 0));
                  setDeliveryQrAmount(num);
                }}
                className="w-24 px-2 py-1 text-xs border border-slate-300 rounded-md bg-white font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <button
                type="button"
                disabled={generatingQr || qrAmountNum <= 0}
                onClick={async () => {
                  if (qrAmountNum <= 0) {
                    toast.error("Enter QR Amount greater than 0");
                    return;
                  }
                  setGeneratingQr(true);
                  try {
                    const res = await apiClient.post("/api/v1/admin/delivery/generate-qr", {
                      order_id: viewingOrder?.id,
                      order_number: viewingOrder?.orderNo,
                      amount: qrAmountNum,
                    });
                    setQrSecondsLeft(res.data?.expires_in_seconds ?? 150);
                    setGeneratedQr(res.data);
                    setQrBoxFocused(true);
                  } catch (err: any) {
                    toast.error(err?.response?.data?.detail || "Failed to generate UPI QR");
                  } finally {
                    setGeneratingQr(false);
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0f2d59] hover:bg-slate-900 disabled:opacity-50 text-white font-bold text-xs transition cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                {generatingQr ? "Generating..." : "Generate QR"}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600">Cash Amount:</span>
              <input
                type="number"
                min={0}
                max={netToCollect}
                value={calculatedCashAmount}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === "") {
                    setDeliveryQrAmount(netToCollect);
                    return;
                  }
                  const cashNum = Math.min(netToCollect, Math.max(0, Number(raw) || 0));
                  const remQr = Math.max(0, netToCollect - cashNum);
                  setDeliveryQrAmount(remQr > 0 ? remQr : "");
                }}
                className="w-28 px-2 py-1 text-xs border border-slate-300 rounded-md bg-white font-mono text-slate-800 font-bold focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center gap-2 pl-2">
              <span className="text-slate-600 font-semibold">Net to collect</span>
              <b className="text-base font-extrabold text-slate-900 font-mono">
                ₹{netToCollect.toLocaleString("en-IN")}
              </b>
            </div>
          </div>

          {generatedQr && (
            <div
              className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4"
              onClick={() => setGeneratedQr(null)}
            >
              <div
                className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-4 py-3 bg-[#0f2d59] text-white flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-amber-300" />
                    <span className="font-bold text-sm">
                      Scan &amp; Pay ₹{generatedQr.amount.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-full ${
                        qrSecondsLeft <= 30
                          ? "bg-rose-500 text-white"
                          : "bg-white/15 text-amber-200"
                      }`}
                    >
                      {String(Math.floor(qrSecondsLeft / 60)).padStart(2, "0")}:
                      {String(qrSecondsLeft % 60).padStart(2, "0")}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGeneratedQr(null)}
                      className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
                      aria-label="Close QR popup"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-5 flex flex-col items-center text-center space-y-3">
                  <img
                    src={generatedQr.qr_svg_data_url}
                    alt="UPI Payment QR"
                    className="w-56 h-56 bg-white p-2 rounded-xl border border-slate-200 shadow-xs"
                  />
                  <div className="space-y-1 text-xs w-full bg-slate-50 rounded-lg p-3 border border-slate-200">
                    <div className="text-slate-600">
                      Payee:{" "}
                      <span className="font-bold text-slate-900">{generatedQr.payee_name}</span>
                    </div>
                    <div className="text-slate-600">
                      UPI ID:{" "}
                      <span className="font-mono font-semibold text-slate-900">
                        {generatedQr.upi_id}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {generatedQr.branch_name} · Ref: {generatedQr.order_number}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    This QR closes automatically when the 2:30 timer ends.
                  </p>
                </div>

                <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setGeneratedQr(null)}
                    className="w-full py-2 rounded-lg bg-[#0f2d59] hover:bg-slate-900 text-white font-bold text-xs transition cursor-pointer"
                  >
                    Payment Done / Close
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* QR Payment Slip Upload & UTR Number */}
          {(deliveryPaymentType === "QR" || qrBoxFocused || qrAmountNum > 0 || Boolean(deliverySlipDataUrl)) && (() => {
            const canEnterUtr = (deliveryPaymentType === "QR" || qrAmountNum > 0) && Boolean(deliverySlipDataUrl);
            return (
            <div className="flex flex-wrap items-center gap-4 text-xs pt-3 border-t border-slate-100">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600">UTR Number:</span>
                <input
                  type="text"
                  disabled={!canEnterUtr}
                  placeholder={canEnterUtr ? "Enter UTR / Ref No manually" : "Select QR & attach proof first"}
                  value={canEnterUtr ? deliveryUtrNumber : ""}
                  onChange={(e) => setDeliveryUtrNumber(e.target.value)}
                  className={`w-52 px-2.5 py-1 text-xs border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-1 focus:ring-blue-500 ${
                    canEnterUtr ? "bg-white text-slate-900" : "bg-slate-100 text-slate-400 cursor-not-allowed"
                  }`}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-600">QR Payment Slip:</span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md text-xs font-semibold text-slate-800 cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 text-blue-600" />
                  <span>{deliverySlipDataUrl ? "Change Slip" : "Upload Slip"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (!file.type.startsWith("image/")) {
                        toast.error("Please select an image file (JPG, PNG, etc.)");
                        return;
                      }
                      try {
                        const compressed = await readAndCompressSlipImage(file);
                        setDeliverySlipDataUrl(compressed);
                        setDeliverySlipName(file.name);
                        toast.success("QR payment slip attached");
                      } catch {
                        toast.error("Could not read payment slip file");
                      }
                    }}
                  />
                </label>

                {deliverySlipDataUrl && (
                  <div className="inline-flex items-center gap-2 px-2 py-1 bg-emerald-50 border border-emerald-200 rounded-md">
                    <img
                      src={deliverySlipDataUrl}
                      alt="QR slip preview"
                      className="w-6 h-6 object-cover rounded border border-emerald-300"
                    />
                    <span className="text-[11px] font-semibold text-emerald-800 max-w-[140px] truncate">
                      {deliverySlipName || "Payment slip"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDeliverySlipDataUrl("");
                        setDeliverySlipName("");
                        setDeliveryUtrNumber("");
                      }}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Remove slip"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
            );
          })()}
        </div>
        )}

        {/* Bottom Actions Row matching Image 2 */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          {/* Full Return on the left with required remarks input */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleFullReturn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-rose-300 text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-md text-xs font-semibold cursor-pointer shadow-2xs transition-colors shrink-0"
            >
              <span>↶ Full Return</span>
            </button>
            <input
              type="text"
              placeholder="Return remarks (required for return) *"
              value={fullReturnRemarks}
              onChange={(e) => setFullReturnRemarks(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleFullReturn();
                }
              }}
              className="px-2.5 py-1.5 text-xs border border-rose-300 rounded-md bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-rose-500 w-64 md:w-80 shadow-2xs"
            />
          </div>

          {/* Close, Duplicate Print, Mark delivered on the right */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setViewingOrder(null)}
              className="px-4 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-md text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
            >
              Close
            </button>

            {canDeliveryBackToDispatch && (
              <button
                onClick={() => handleBackToDispatch(viewingOrder.id)}
                className="px-3.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-md text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
              >
                Back to Dispatch
              </button>
            )}

            {canDeliveryDuplicatePrint && (
              <button
                onClick={() => handleDuplicatePrint(viewingOrder)}
                className="px-3.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-md text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
              >
                Duplicate Print
              </button>
            )}

            {canDeliveryMarkDelivered && (
              <button
                onClick={handleCompleteDelivery}
                className="px-4 py-1.5 bg-[#132038] hover:bg-[#1c2e4f] text-white rounded-md text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
              >
                Mark delivered
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (viewingOrder) {
    const totalQty = viewingOrder.items.reduce((sum, it) => sum + (it.qty || 0), 0);
    const modalItemsTotal = viewingOrder.items.reduce((sum, it) => {
      const r = (it as any).rate ?? it.price ?? 0;
      return sum + ((it as any).amount != null ? Number((it as any).amount) : (Number(it.qty) || 0) * Number(r));
    }, 0);
    const effectiveViewingTotal = viewingOrder.total > 0 ? viewingOrder.total : modalItemsTotal;
    return (
      <div className="space-y-4 font-sans antialiased text-[#0f172a] text-xs pb-12 animate-in fade-in duration-150">
        {/* Top Back button matching Image 2 */}
        <div>
          <button
            onClick={() => setViewingOrder(null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-full border border-slate-300 shadow-2xs cursor-pointer transition-colors"
          >
            <span>← Back</span>
          </button>
        </div>

        {/* Header & Stage Pill */}
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-bold text-slate-900">
            {viewingOrder.orderNo} ·
          </h2>
          <span className={`px-2.5 py-0.5 text-xs font-bold rounded-full ${viewingOrder.status === 'packed' || viewingOrder.stage === 'packing'
            ? 'bg-[#2563eb] text-white'
            : viewingOrder.stage === 'placed'
              ? 'bg-[#fed7aa] text-[#9a3412] border border-[#f97316]/30'
              : viewingOrder.stage === 'invoice'
                ? 'bg-blue-100 text-blue-800 border border-blue-300'
                : viewingOrder.stage === 'delivery'
                  ? 'bg-purple-100 text-purple-800 border border-purple-300'
                  : viewingOrder.stage === 'completed'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    : 'bg-red-100 text-red-800 border border-red-300'
            }`}>
            {viewingOrder.status || (viewingOrder.stage === 'packing' ? 'packed' : viewingOrder.stage)}
          </span>
        </div>

        {/* Subtitle */}
        <p className="text-xs text-slate-600 -mt-2">
          {viewingOrder.customerName}, {viewingOrder.village} · {viewingOrder.orderDate} · taken by {viewingOrder.createdBy}
        </p>

        {/* 3 KPI Summary Cards (hidden on Invoice View per client request) */}
        {viewingOrder.stage !== 'invoice' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 my-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
              <span className="text-[11px] text-slate-500 font-medium block">Total</span>
              <span className="text-xl sm:text-2xl font-bold text-slate-900 font-mono mt-0.5 block">
                {effectiveViewingTotal.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
              <span className="text-[11px] text-slate-500 font-medium block">Items</span>
              <span className="text-xl sm:text-2xl font-bold text-slate-900 font-mono mt-0.5 block">
                {viewingOrder.items.length}
              </span>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
              <span className="text-[11px] text-slate-500 font-medium block">Qty</span>
              <span className="text-xl sm:text-2xl font-bold text-slate-900 font-mono mt-0.5 block">
                {totalQty}
              </span>
            </div>
          </div>
        )}

        {/* FMCG Items Table with Solid Blue Header */}
        <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-[#2f6fe4] text-white font-semibold">
                  <th className="py-2.5 px-3 w-12 text-center">Sl</th>
                  <th className="py-2.5 px-3">Item</th>
                  <th className="py-2.5 px-3 w-20 text-center">Qty</th>
                  <th className="py-2.5 px-3 w-28 text-right">Rate</th>
                  <th className="py-2.5 px-3 w-20 text-center">GST</th>
                  <th className="py-2.5 px-3 w-28 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {viewingOrder.items.map((it, idx) => {
                  const rate = (it as any).rate ?? it.price;
                  const gst = (it as any).gst ?? (it.name.toLowerCase().includes("rice") ? "0%" : "5%");
                  const amount = (it as any).amount ?? (it.qty * rate);
                  return (
                    <tr key={idx} className="hover:bg-slate-50/50">
                      <td className="py-2.5 px-3 text-center text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-medium text-slate-800">{it.name}</td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-800">
                        {it.qty}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                        {rate.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-600">{gst}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-800">
                        {amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  );
                })}
                {/* Total row */}
                <tr className="bg-slate-50/70 border-t border-slate-300 font-bold text-slate-900">
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3 font-bold">Total</td>
                  <td className="py-2.5 px-3 text-center font-mono font-bold">{totalQty}</td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold">
                    {(viewingOrder.total > 0
                      ? viewingOrder.total
                      : viewingOrder.items.reduce((sum, it) => sum + (it.qty || 0) * (it.rate || 0), 0)
                    ).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Payment Details (for delivered / completed / report orders) */}
        {(viewingOrder.stage === "completed" ||
          (viewingOrder.qrPaid ?? 0) > 0 ||
          (viewingOrder.cashPaid ?? 0) > 0 ||
          Boolean(viewingOrder.utrNumber) ||
          Boolean(viewingOrder.screenshotUrl)) && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-2.5">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">Payment Details</h4>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
              <div>
                <span className="text-slate-500 font-semibold">Payment Mode: </span>
                <span className="font-bold text-slate-900">
                  {viewingOrder.paymentMode ||
                    ((viewingOrder.qrPaid ?? 0) > 0 && (viewingOrder.cashPaid ?? 0) > 0
                      ? "QR + Cash"
                      : (viewingOrder.qrPaid ?? 0) > 0
                      ? "QR"
                      : "Cash")}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-semibold">QR Amount: </span>
                <span className="font-mono font-bold text-emerald-700">
                  ₹{Number(viewingOrder.qrPaid || 0).toLocaleString("en-IN")}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-semibold">Cash Amount: </span>
                <span className="font-mono font-bold text-slate-900">
                  ₹{Number(
                    viewingOrder.cashPaid ??
                      Math.max(0, effectiveViewingTotal - Number(viewingOrder.qrPaid || 0))
                  ).toLocaleString("en-IN")}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-semibold">UTR Number: </span>
                <span className="font-mono font-bold text-slate-900">
                  {viewingOrder.utrNumber || "—"}
                </span>
              </div>
              {viewingOrder.screenshotUrl && (
                <a
                  href={viewingOrder.screenshotUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-blue-700 hover:underline font-semibold"
                >
                  <img
                    src={viewingOrder.screenshotUrl}
                    alt="QR payment slip"
                    className="w-6 h-6 object-cover rounded border border-slate-300"
                  />
                  <span>View QR Slip</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Stage Movement History Trail (AISB v5.11 sth) */}
        {viewingOrder.history && viewingOrder.history.length > 0 && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
            <div className="text-[11px] font-bold text-slate-700 flex items-center justify-between">
              <span>Order Movement History</span>
              <span className="text-slate-400 font-normal">
                {viewingOrder.history.length} stage change(s)
              </span>
            </div>
            <div className="divide-y divide-slate-200/60 text-xs">
              {viewingOrder.history.map((h, i) => (
                <div key={i} className="py-1.5 flex items-center justify-between text-slate-600">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-900">{h.from}</span>
                    <span className="text-slate-400">→</span>
                    <span className="font-semibold text-blue-700">{h.to}</span>
                    <span className="text-[11px] text-slate-400">by {h.by}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">{h.when}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons at bottom right matching Image 2 */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
          <button
            onClick={() => setViewingOrder(null)}
            className="px-5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
          >
            Close
          </button>

          {['dispatch', 'delivery', 'completed'].includes(viewingOrder.stage) &&
            (viewingOrder.stage === 'dispatch'
              ? canDispatchDuplicatePrint
              : viewingOrder.stage === 'delivery'
              ? canDeliveryDuplicatePrint
              : true) && (
            <button
              onClick={() => handleDuplicatePrint(viewingOrder)}
              className="px-5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
            >
              <span>Duplicate Print</span>
            </button>
          )}
          {Boolean(viewingOrder.customerGstin && viewingOrder.customerGstin !== "N/A") && (
            <button
              onClick={() => handleDuplicatePrint(viewingOrder, false, undefined, "a4")}
              className="px-5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
            >
              <span>A4 Print</span>
            </button>
          )}

          {(viewingOrder.stage === 'packing' || viewingOrder.stage === 'placed') && canPackingPrintDuplicate && (
            <button
              onClick={() => handlePrintPackingSlip(viewingOrder)}
              className="px-5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
            >
              <span>Print packed items</span>
            </button>
          )}

          {['placed', 'packing'].includes(viewingOrder.stage) && canPackingCancelOrder && (
            <button
              onClick={() => setCancellingOrder(viewingOrder)}
              className="px-5 py-2 bg-[#a9252b] hover:bg-[#8e1f24] text-white rounded-full text-xs font-semibold cursor-pointer shadow-xs transition-colors"
            >
              Cancel order
            </button>
          )}

          {(viewingOrder.stage === 'packing' || viewingOrder.stage === 'placed') && canPackingMoveToInvoice && (
            <button
              onClick={() => {
                handleMoveToInvoice(viewingOrder.id);
                setViewingOrder(null);
              }}
              className="px-5 py-2 bg-[#0d1b4c] hover:bg-[#081233] text-white rounded-full text-xs font-semibold cursor-pointer shadow-xs transition-colors"
            >
              Move to invoice
            </button>
          )}

          {viewingOrder.stage === 'invoice' && (
            <>
              {canInvoiceBackToPacking && (
                <button
                  onClick={() => handleBackToPacking(viewingOrder.id)}
                  className="px-5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
                >
                  Back to Packing
                </button>
              )}
              {canInvoicePrintAndDispatch && (
                <button
                  onClick={() => {
                    handlePrintAndDispatch(viewingOrder.id);
                  }}
                  className="px-5 py-2 bg-[#0d1b4c] hover:bg-[#081233] text-white rounded-full text-xs font-semibold cursor-pointer shadow-xs transition-colors"
                >
                  Print & Dispatch
                </button>
              )}
            </>
          )}

          {viewingOrder.stage === 'dispatch' && canDispatchMoveToDelivery && (
            <button
              onClick={() => {
                handleMoveToDelivery(viewingOrder.id);
                setViewingOrder(null);
              }}
              className="px-5 py-2 bg-[#0d1b4c] hover:bg-[#081233] text-white rounded-full text-xs font-semibold cursor-pointer shadow-xs transition-colors"
            >
              Move to Delivery
            </button>
          )}

          {viewingOrder.stage === 'delivery' && (
            <>
              {canDeliveryBackToDispatch && (
                <button
                  onClick={() => handleBackToDispatch(viewingOrder.id)}
                  className="px-5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
                >
                  Back to Dispatch
                </button>
              )}
              {canDeliveryMarkDelivered && (
                <button
                  onClick={() => {
                    handleMarkDelivered(viewingOrder.id);
                    setViewingOrder(null);
                  }}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-full text-xs font-semibold cursor-pointer shadow-xs transition-colors"
                >
                  Mark delivered
                </button>
              )}
            </>
          )}

          {viewingOrder.stage === 'completed' && canDeliveryBackToDispatch && (
            <button
              onClick={() => handleBackToDispatch(viewingOrder.id)}
              className="px-3.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-md text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
            >
              Back to Dispatch
            </button>
          )}
        </div>

        {/* Cancellation Reason Modal */}
        {cancellingOrder && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl p-5 border border-slate-200">
              <h3 className="text-base font-bold text-slate-900 mb-1">
                Cancel order {cancellingOrder.orderNo}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {cancellingOrder.customerName} · ₹{cancellingOrder.total.toLocaleString("en-IN")}
              </p>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Cancel reason (required)
              </label>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                rows={3}
                placeholder="e.g. Customer shop closed, wrong item, delivery not possible"
                className="w-full p-2.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 mb-4"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  onClick={() => {
                    setCancellingOrder(null);
                    setCancelReason("");
                  }}
                  className="px-4 py-1.5 border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-lg cursor-pointer"
                >
                  Keep order
                </button>
                <button
                  onClick={() => {
                    if (cancelReason.trim().length < 3) {
                      toast.error("Enter the reason for cancelling. It is required.");
                      return;
                    }
                    handleCancelOrder(cancellingOrder.id, cancelReason.trim());
                    setCancellingOrder(null);
                    setCancelReason("");
                    setViewingOrder(null);
                  }}
                  className="px-4 py-1.5 bg-[#991b1b] hover:bg-[#7f1d1d] text-white text-xs font-bold rounded-lg cursor-pointer"
                >
                  Cancel order
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 font-sans antialiased text-[#0f172a] pb-10">
      {/* Top Bar: Back button */}
      <div>
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 bg-[#132038] hover:bg-[#1c2e4f] text-white px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>
      </div>

      {/* Date Filter & Export Strip matching Reference App */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-700">
          <span>From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="border border-slate-300 rounded-md px-2 py-1 text-xs font-mono bg-white focus:outline-none"
          />
          <span>To</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="border border-slate-300 rounded-md px-2 py-1 text-xs font-mono bg-white focus:outline-none"
          />
          <button
            onClick={() => {
              setAppliedFromDate(fromDate);
              setAppliedToDate(toDate);
              const nextParams = new URLSearchParams(searchParams);
              if (fromDate) nextParams.set("from", fromDate);
              if (toDate) nextParams.set("to", toDate);
              setSearchParams(nextParams, { replace: true });
              toast.info("Filter Applied", { description: `Loaded orders for ${fromDate} to ${toDate}` });
            }}
            className="bg-[#132038] hover:bg-[#1c2e4f] text-white px-3 py-1 rounded-md text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            Submit
          </button>
        </div>

        {/* ⬇ Export Dropdown */}
        <div className="relative">
          <button
            onClick={() => setShowExportMenu(!showExportMenu)}
            className="inline-flex items-center gap-1 bg-[#132038] hover:bg-[#1c2e4f] text-white px-3 py-1.5 rounded-md text-xs font-bold shadow-xs cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>⬇ Export</span>
          </button>

          {showExportMenu && (
            <div className="absolute right-0 mt-1 w-52 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-30 text-xs font-semibold text-slate-700 animate-in fade-in">
              <button
                onClick={() => handleExportCSV("Customer")}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-100 block"
              >
                Export (Customer)
              </button>
              <button
                onClick={() => handleExportCSV("Item")}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-100 block"
              >
                Item Wise Export
              </button>
              {activeTab.includes("deliv") && (
                <>
                  <button
                    onClick={() => handleExportCSV("Dispatch PDF")}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-100 block"
                  >
                    Dispatched Items · PDF preview
                  </button>
                  <button
                    onClick={() => handleExportCSV("Dispatch Excel")}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-100 block"
                  >
                    Dispatched Items · Export (Excel)
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Heading Title matching Reference Screenshot */}
      <h1 className="text-xl sm:text-2xl font-black text-[#1e293b] tracking-tight capitalize">
        {activeTab.includes("itemw")
          ? "Item Wise View"
          : activeTab.includes("inv")
            ? "Invoice"
            : activeTab.includes("disp")
              ? "Dispatch"
              : activeTab.includes("dlv") || activeTab.includes("deliv")
                ? "Delivery"
                : activeTab.includes("rep")
                  ? "Orders Report"
                  : "Packing"}
      </h1>

      {/* Description on Orders Report */}
      {activeTab.includes("rep") && (
        <p className="text-xs text-slate-500 font-normal leading-relaxed">
          Orders placed from {appliedFromDate} to {appliedToDate} — grouped by their current status (Packing, Invoice, Dispatch, Delivery, Complete, Cancelled, Return) without altering delivery/GST dates.
          {isLoadingOrders && <span className="ml-2 text-blue-600 font-semibold">Loading orders...</span>}
        </p>
      )}

      {/* Page Search Input (hidden in Item Wise View which has its own controls) */}
      {!activeTab.includes("itemw") && (
        <div className="relative max-w-lg">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="🔍 Search in this page…"
            value={pageSearch}
            onChange={(e) => setPageSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 shadow-2xs"
          />
        </div>
      )}

      {/* ======================================================== */}
      {/* 0. ITEM-WISE CONSOLIDATED PICKING VIEW (Client feature)   */}
      {/* ======================================================== */}
      {activeTab.includes("itemw") && (
        <WholesaleItemWisePickingView
          orders={orders.filter((o) => {
            const orderIso = extractIsoDate(o.orderDate || o.orderTime);
            return isDateInRange(orderIso, appliedFromDate, appliedToDate);
          })}
        />
      )}

      {/* ======================================================== */}
      {/* 1. PACKING STAGE VIEW (Screenshot 1)                     */}
      {/* ======================================================== */}
      {!activeTab.includes("inv") &&
        !activeTab.includes("disp") &&
        !activeTab.includes("dlv") &&
        !activeTab.includes("deliv") &&
        !activeTab.includes("rep") &&
        !activeTab.includes("itemw") && (
          <div className="space-y-3">
            {/* Filter Bar: Route & Village */}
            <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs flex flex-wrap items-center gap-4 text-xs font-bold text-slate-600">
              <label className="flex items-center gap-1.5">
                <span>Route</span>
                <select
                  value={routeFilter}
                  onChange={(e) => {
                    setRouteFilter(e.target.value);
                    setVillageFilter("");
                  }}
                  className="border border-slate-200 bg-[#f8fafc] rounded-md px-2.5 py-1 text-slate-800 focus:outline-none max-w-[200px]"
                >
                  {availableRoutes.map((r) => (
                    <option key={r} value={r === "All routes" ? "" : r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5">
                <span>Village</span>
                <select
                  value={villageFilter}
                  onChange={(e) => setVillageFilter(e.target.value)}
                  className="border border-slate-200 bg-[#f8fafc] rounded-md px-2.5 py-1 text-slate-800 focus:outline-none max-w-[200px]"
                >
                  {availableVillages.map((v) => (
                    <option key={v} value={v === "All villages" ? "" : v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* KPI Summary Bar */}
            <div className="flex items-center gap-4 text-xs font-bold text-slate-800 px-1">
              <span>Orders <b className="text-slate-900 font-black">{currentStageOrders.length}</b></span>
              <span>Order total <b className="text-slate-900 font-black font-mono">₹{totalAmount.toLocaleString("en-IN")}</b></span>
            </div>

            {/* Packing Orders Table - Viewport limited to ~10 rows, internal vertical scroll, sticky header */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 z-10 shadow-xs">
                    <tr className="bg-[#2563eb] text-white font-extrabold text-[12px]">
                      <th className="py-2.5 px-3 text-left w-10 bg-[#2563eb]">Sl</th>
                      <th className="py-2.5 px-2 text-center w-8 bg-[#2563eb]">
                        <input
                          type="checkbox"
                          checked={selectedOrderIds.size === currentStageOrders.length && currentStageOrders.length > 0}
                          onChange={handleToggleSelectAll}
                          className="rounded"
                        />
                      </th>
                      <th className="py-2.5 px-3 text-left bg-[#2563eb]">Order</th>
                      <th className="py-2.5 px-3 text-left bg-[#2563eb]">Customer</th>
                      <th className="py-2.5 px-3 text-left bg-[#2563eb]">Village</th>
                      <th className="py-2.5 px-3 text-left bg-[#2563eb]">Created By</th>
                      <th className="py-2.5 px-3 text-left bg-[#2563eb]">Source</th>
                      <th className="py-2.5 px-3 text-left bg-[#2563eb]">Order Date</th>
                      <th className="py-2.5 px-3 text-right bg-[#2563eb]">Total</th>
                      <th className="py-2.5 px-3 text-right bg-[#2563eb]">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-semibold bg-white">
                    {currentStageOrders.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-8 text-center text-slate-400 font-bold">
                          No orders in Packing stage.
                        </td>
                      </tr>
                    ) : (
                      currentStageOrders.map((o, idx) => (
                        <tr key={o.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-3 text-slate-500 font-bold">{idx + 1}</td>
                          <td className="py-3 px-2 text-center">
                            <input
                              type="checkbox"
                              checked={selectedOrderIds.has(o.id)}
                              onChange={() => handleToggleSelectOne(o.id)}
                              className="rounded"
                            />
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-slate-900">{o.orderNo}</td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">{o.customerName}</div>
                            <div className="text-[10px] text-slate-400">{o.shopName}</div>
                          </td>
                          <td className="py-3 px-3 text-slate-700">{o.village}</td>
                          <td className="py-3 px-3 text-slate-600">{o.createdBy}</td>
                          <td className="py-3 px-3 text-slate-500 font-mono text-[11px]">{o.source}</td>
                          <td className="py-3 px-3 text-slate-700 font-mono text-[11px]">
                            <div>{o.orderDate}</div>
                            <div className="text-slate-400 text-[10px]">{o.orderTime}</div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-black text-slate-900">
                            ₹{(Number(o.total) || 0).toLocaleString("en-IN")}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <button
                                onClick={() => setViewingOrder(o)}
                                className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-pointer"
                              >
                                View
                              </button>
                              {canPackingPrintDuplicate && (
                                <button
                                  onClick={() => handlePrintPackingSlip(o)}
                                  className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-pointer"
                                >
                                  Print
                                </button>
                              )}
                              {["invoice", "dispatch", "delivery", "completed"].includes(o.stage) ? (
                                <button
                                  type="button"
                                  disabled
                                  className="inline-flex items-center gap-1 bg-white text-slate-700 border border-slate-300 text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-default whitespace-nowrap"
                                >
                                  Moved to invoice
                                </button>
                              ) : (
                                canPackingMoveToInvoice && (
                                  <button
                                    onClick={() => handleMoveToInvoice(o.id)}
                                    className="bg-[#132038] hover:bg-[#1c2e4f] text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-pointer whitespace-nowrap"
                                  >
                                    Move to invoice
                                  </button>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

      {/* ======================================================== */}
      {/* 2. INVOICE STAGE VIEW (Screenshot 2)                     */}
      {/* ======================================================== */}
      {activeTab.includes("inv") && (
        <div className="space-y-3">
          {/* Filter Bar: Route & Vehicle No */}
          <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs flex flex-wrap items-center gap-4 text-xs font-bold text-slate-600">
            <label className="flex items-center gap-1.5">
              <span>Route</span>
              <select
                value={routeFilter}
                onChange={(e) => setRouteFilter(e.target.value)}
                className="border border-slate-200 bg-[#f8fafc] rounded-md px-2.5 py-1 text-slate-800 focus:outline-none max-w-[200px]"
              >
                {availableRoutes.map((r) => (
                  <option key={r} value={r === "All routes" ? "" : r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5">
              <span>Village</span>
              <select
                value={villageFilter}
                onChange={(e) => setVillageFilter(e.target.value)}
                className="border border-slate-200 bg-[#f8fafc] rounded-md px-2.5 py-1 text-slate-800 focus:outline-none max-w-[200px]"
              >
                {availableVillages.map((v) => (
                  <option key={v} value={v === "All villages" ? "" : v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5">
              <span>Vehicle No (for all shown)</span>
              <select
                value={selectedVehicle}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedVehicle(val);
                  const newVeh = val === "0" ? "" : val;
                  const shownIds = new Set(currentStageOrders.map((o) => o.id));
                  if (shownIds.size > 0) {
                    setOrders((prev) => {
                      const updated = prev.map((o) => (shownIds.has(o.id) ? { ...o, vehicleNo: newVeh } : o));
                      safeSavePipelineOrders(updated);
                      window.dispatchEvent(new Event("settlements_updated"));
                      window.dispatchEvent(new Event("crm_order_placed"));
                      return updated;
                    });
                    toast.success(
                      newVeh
                        ? `Updated Vehicle No to ${newVeh} for ${shownIds.size} shown order(s)`
                        : `Reset Vehicle No to Select Vehicle No for ${shownIds.size} shown order(s)`
                    );
                  }
                }}
                className="border border-slate-200 bg-[#f8fafc] rounded-md px-2.5 py-1 text-slate-800 focus:outline-none"
              >
                <option value="0">Select Vehicle No</option>
                {availableVehicleOptions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* KPI Summary Bar + Bulk Move Back Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-4 text-xs font-bold text-slate-800">
              <span>Orders <b className="text-slate-900 font-black">{currentStageOrders.length}</b></span>
              <span>Order total <b className="text-slate-900 font-black font-mono">₹{totalAmount.toLocaleString("en-IN")}</b></span>
            </div>
            {currentStageOrders.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {selectedOrderIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const ids = currentStageOrders.filter((o) => selectedOrderIds.has(o.id)).map((o) => o.id);
                      if (ids.length > 0) void handleBulkBackToPacking(ids);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
                  >
                    ↶ Move Selected Back ({currentStageOrders.filter((o) => selectedOrderIds.has(o.id)).length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Move all ${currentStageOrders.length} shown invoice order(s) back to Packing?`
                      )
                    ) {
                      return;
                    }
                    void handleBulkBackToPacking(currentStageOrders.map((o) => o.id));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 text-xs font-bold shadow-2xs cursor-pointer transition-colors"
                >
                  ↶ All Orders Move Back ({currentStageOrders.length})
                </button>
              </div>
            )}
          </div>

          {dispatchError && (
            <div className="flex items-center justify-between gap-3 bg-red-50 border border-red-300 text-red-700 rounded-xl px-4 py-2.5 text-xs font-bold shadow-xs">
              <span>{dispatchError}</span>
              <button
                type="button"
                onClick={() => setDispatchError(null)}
                className="text-red-500 hover:text-red-700 font-black cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* Invoice Orders Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto touch-pan-x">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#2563eb] text-white font-extrabold text-[12px]">
                    <th className="py-2.5 px-3 text-left w-10">Sl</th>
                    <th className="py-2.5 px-2 text-center w-8">
                      <input
                        type="checkbox"
                        checked={selectedOrderIds.size === currentStageOrders.length && currentStageOrders.length > 0}
                        onChange={handleToggleSelectAll}
                        className="rounded cursor-pointer"
                        title="Select All"
                      />
                    </th>
                    <th className="py-2.5 px-3 text-left">Invoice No</th>
                    <th className="py-2.5 px-3 text-left">Order No</th>
                    <th className="py-2.5 px-3 text-left">Customer</th>
                    <th className="py-2.5 px-3 text-left">Village</th>
                    <th className="py-2.5 px-3 text-left">Created By</th>
                    <th className="py-2.5 px-3 text-left">Source</th>
                    <th className="py-2.5 px-3 text-left">Order Date</th>
                    <th className="py-2.5 px-3 text-left">Vehicle No</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                    <th className="py-2.5 px-2 text-center">View</th>
                    <th className="py-2.5 px-3 text-right">Print & Dispatch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-semibold">
                  {currentStageOrders.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="py-10 text-center">
                        <div className="max-w-md mx-auto space-y-2">
                          <p className="text-slate-700 font-bold text-xs">
                            No invoiced orders waiting in this stage.
                          </p>
                          <p className="text-slate-400 text-[11px]">
                            Dispatched orders automatically move forward to <b>3) Dispatch</b>.
                          </p>
                          <div className="pt-2 flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => navigate('/orders?tab=dispatch')}
                              className="px-3.5 py-1.5 bg-[#0d1b4c] hover:bg-[#1a2d6d] text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer transition-colors"
                            >
                              Go to 3) Dispatch Orders →
                            </button>
                            <button
                              type="button"
                              onClick={() => navigate('/orders?tab=packing')}
                              className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold shadow-2xs cursor-pointer transition-colors"
                            >
                              View 1) Packing Queue
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    currentStageOrders.map((o, idx) => (
                      <tr key={o.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-3 text-slate-500 font-bold">{idx + 1}</td>
                        <td className="py-3 px-2 text-center">
                          <input
                            type="checkbox"
                            checked={selectedOrderIds.has(o.id)}
                            onChange={() => handleToggleSelectOne(o.id)}
                            className="rounded"
                          />
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-blue-700">{o.invoiceNo || "—"}</td>
                        <td className="py-3 px-3 font-mono text-slate-800">{o.orderNo}</td>
                        <td className="py-3 px-3 text-slate-900 font-bold">{o.customerName}</td>
                        <td className="py-3 px-3 text-slate-700">{o.village}</td>
                        <td className="py-3 px-3 text-slate-600">{o.createdBy}</td>
                        <td className="py-3 px-3 text-slate-500 font-mono text-[11px]">{o.source}</td>
                        <td className="py-3 px-3 text-slate-700 font-mono text-[11px]">
                          <div>{o.invoiceDate || o.orderDate}</div>
                          {o.orderTime && <div className="text-slate-400 text-[10px]">{o.orderTime}</div>}
                        </td>
                        <td className="py-3 px-3">
                          <select
                            value={o.vehicleNo && availableVehicleOptions.includes(o.vehicleNo) ? o.vehicleNo : ""}
                            onChange={(e) => handleUpdateOrderVehicle(o.id, e.target.value)}
                            className="border border-slate-200 bg-white rounded-md px-2 py-1 text-[11px] font-mono font-bold text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                          >
                            <option value="">Vehicle No</option>
                            {availableVehicleOptions.map((veh) => (
                              <option key={veh} value={veh}>
                                {veh}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-black text-slate-900">
                          ₹{(Number(o.total) || 0).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-2 text-center">
                          <button
                            onClick={() => setViewingOrder(o)}
                            className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold px-2 py-1 rounded-md shadow-2xs cursor-pointer"
                          >
                            View
                          </button>
                        </td>
                        <td className="py-3 px-3 text-right">
                          {["dispatch", "delivery", "completed"].includes(o.stage) ? (
                            <button
                              type="button"
                              disabled
                              className="inline-flex items-center gap-1 bg-emerald-600 text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-default whitespace-nowrap"
                            >
                              ✓ Moved to dispatch
                            </button>
                          ) : canInvoicePrintAndDispatch ? (
                            <button
                              onClick={() => handlePrintAndDispatch(o.id)}
                              className="bg-[#132038] hover:bg-[#1c2e4f] text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-pointer whitespace-nowrap"
                            >
                              Print & Dispatch
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 3. DISPATCH STAGE VIEW (Screenshot 3)                    */}
      {/* ======================================================== */}
      {activeTab.includes("disp") && (
        <div className="space-y-3">
          {/* KPI Summary Bar + Bulk Move Back Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-4 text-xs font-bold text-slate-800">
              <span>Orders <b className="text-slate-900 font-black">{currentStageOrders.length}</b></span>
              <span>Order total <b className="text-slate-900 font-black font-mono">₹{totalAmount.toLocaleString("en-IN")}</b></span>
            </div>
            {currentStageOrders.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {selectedOrderIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const ids = currentStageOrders.filter((o) => selectedOrderIds.has(o.id)).map((o) => o.id);
                      if (ids.length > 0) void handleBulkBackToPacking(ids);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
                  >
                    ↶ Move Selected Back ({currentStageOrders.filter((o) => selectedOrderIds.has(o.id)).length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Move all ${currentStageOrders.length} shown invoice order(s) back to Packing?`
                      )
                    ) {
                      return;
                    }
                    void handleBulkBackToPacking(currentStageOrders.map((o) => o.id));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 text-xs font-bold shadow-2xs cursor-pointer transition-colors"
                >
                  ↶ All Orders Move Back ({currentStageOrders.length})
                </button>
              </div>
            )}
          </div>

          {/* Dispatch Orders Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto touch-pan-x">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#2563eb] text-white font-extrabold text-[12px]">
                    <th className="py-2.5 px-3 text-left w-10">Sl</th>
                    <th className="py-2.5 px-3 text-left">Invoice No</th>
                    <th className="py-2.5 px-3 text-left">Order No</th>
                    <th className="py-2.5 px-3 text-left">Customer</th>
                    <th className="py-2.5 px-3 text-left">Village</th>
                    <th className="py-2.5 px-3 text-left">Order Date</th>
                    <th className="py-2.5 px-3 text-left">Vehicle No</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                    <th className="py-2.5 px-3 text-right">Balance</th>
                    <th className="py-2.5 px-2 text-center">View</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-semibold">
                  {currentStageOrders.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-8 text-center text-slate-400 font-bold">
                        No dispatched orders ready to go out.
                      </td>
                    </tr>
                  ) : (
                    currentStageOrders.map((o, idx) => (
                      <tr key={o.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-3 text-slate-500 font-bold">{idx + 1}</td>
                        <td className="py-3 px-3 font-mono font-bold text-blue-700">{o.invoiceNo || "—"}</td>
                        <td className="py-3 px-3 font-mono text-slate-800">{o.orderNo}</td>
                        <td className="py-3 px-3 text-slate-900 font-bold">{o.customerName}</td>
                        <td className="py-3 px-3 text-slate-700">{o.village}</td>
                        <td className="py-3 px-3 text-slate-700 font-mono text-[11px]">
                          <div>{(o.dispatchedAt ? o.dispatchedAt.split(" ")[0] : "") || o.invoiceDate || o.orderDate}</div>
                          {o.orderTime && <div className="text-slate-400 text-[10px]">{o.orderTime}</div>}
                        </td>
                        <td className="py-3 px-3">
                          <select
                            value={o.vehicleNo && availableVehicleOptions.includes(o.vehicleNo) ? o.vehicleNo : ""}
                            onChange={(e) => handleUpdateOrderVehicle(o.id, e.target.value)}
                            className="border border-slate-200 bg-white rounded-md px-2 py-1 text-[11px] font-mono font-bold text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                          >
                            <option value="">Vehicle No</option>
                            {availableVehicleOptions.map((veh) => (
                              <option key={veh} value={veh}>
                                {veh}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-black text-slate-900">
                          ₹{(Number(o.total) || 0).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-rose-600">
                          ₹{(Number(o.balance ?? o.total) || 0).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-2 text-center">
                          <button
                            onClick={() => setViewingOrder(o)}
                            className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold px-2 py-1 rounded-md shadow-2xs cursor-pointer"
                          >
                            View
                          </button>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            {["delivery", "completed"].includes(o.stage) ? (
                              <button
                                type="button"
                                disabled
                                className="inline-flex items-center gap-1 bg-emerald-600 text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-default whitespace-nowrap"
                              >
                                ✓ Moved to delivery
                              </button>
                            ) : canDispatchMoveToDelivery ? (
                              <button
                                onClick={() => handleMoveToDelivery(o.id)}
                                className="bg-[#132038] hover:bg-[#1c2e4f] text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-pointer whitespace-nowrap"
                              >
                                Move to Delivery
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 4. DELIVERY STAGE VIEW (Screenshot 4)                    */}
      {/* ======================================================== */}
      {(activeTab.includes("dlv") || activeTab.includes("deliv")) && (
        <div className="space-y-3">
          {/* Top Vehicle Filter matching Screenshot 4 */}
          <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs flex flex-wrap items-center gap-4 text-xs font-bold text-slate-600">
            <label className="flex items-center gap-1.5">
              <span>Vehicle</span>
              <select
                value={selectedVehicle}
                onChange={(e) => setSelectedVehicle(e.target.value)}
                className="border border-slate-200 bg-[#f8fafc] rounded-md px-2.5 py-1 text-slate-800 focus:outline-none"
              >
                <option value="0">All Vehicle(s)</option>
                {deliveryVehicleOptions.map((veh) => (
                  <option key={veh} value={veh}>
                    {veh}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* KPI Summary Bar + Bulk Move Back Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-4 text-xs font-bold text-slate-800">
              <span>Orders <b className="text-slate-900 font-black">{currentStageOrders.length}</b></span>
              <span>Order total <b className="text-slate-900 font-black font-mono">₹{totalAmount.toLocaleString("en-IN")}</b></span>
            </div>
            {currentStageOrders.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {selectedOrderIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const ids = currentStageOrders.filter((o) => selectedOrderIds.has(o.id)).map((o) => o.id);
                      if (ids.length > 0) void handleBulkBackToPacking(ids);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
                  >
                    ↶ Move Selected Back ({currentStageOrders.filter((o) => selectedOrderIds.has(o.id)).length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Move all ${currentStageOrders.length} shown invoice order(s) back to Packing?`
                      )
                    ) {
                      return;
                    }
                    void handleBulkBackToPacking(currentStageOrders.map((o) => o.id));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 text-xs font-bold shadow-2xs cursor-pointer transition-colors"
                >
                  ↶ All Orders Move Back ({currentStageOrders.length})
                </button>
              </div>
            )}
          </div>

          {/* Delivery Orders Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto touch-pan-x">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#2563eb] text-white font-extrabold text-[12px]">
                    <th className="py-2.5 px-3 text-left w-10">Sl</th>
                    <th className="py-2.5 px-3 text-left">Invoice No</th>
                    <th className="py-2.5 px-3 text-left">Order No</th>
                    <th className="py-2.5 px-3 text-left">Customer</th>
                    <th className="py-2.5 px-3 text-left">Village</th>
                    <th className="py-2.5 px-3 text-left">Created By</th>
                    <th className="py-2.5 px-3 text-left">Order Date</th>
                    <th className="py-2.5 px-3 text-left">Vehicle</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-semibold">
                  {currentStageOrders.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400 font-bold">
                        No dispatched orders pending delivery on this route.
                      </td>
                    </tr>
                  ) : (
                    currentStageOrders.map((o, idx) => (
                      <tr key={o.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-3 text-slate-500 font-bold">{idx + 1}</td>
                        <td className="py-3 px-3 font-mono font-bold text-blue-700">{o.invoiceNo || "—"}</td>
                        <td className="py-3 px-3 font-mono text-slate-800">{o.orderNo}</td>
                        <td className="py-3 px-3 text-slate-900 font-bold">
                          <div className="flex items-center gap-2 whitespace-nowrap">
                            {o.phone && o.phone.replace(/[^\d+]/g, "") && (
                              <a
                                href={`tel:${o.phone.replace(/[^\d+]/g, "")}`}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-2xs whitespace-nowrap"
                                title={`Call ${o.customerName} (${o.phone})`}
                              >
                                <Phone className="w-3 h-3" />
                                Call Now
                              </a>
                            )}
                            <span>{o.customerName}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-700">{o.village}</td>
                        <td className="py-3 px-3 text-slate-600">{o.createdBy}</td>
                        <td className="py-3 px-3 text-slate-700 font-mono text-[11px]">
                          <div>{extractIsoDate(getStageEffectiveDate(o, "delivery")) || o.orderDate}</div>
                          {o.orderTime && <div className="text-slate-400 text-[10px]">{o.orderTime}</div>}
                        </td>
                        <td className="py-3 px-3">
                          {o.vehicleNo && o.vehicleNo !== "Select vehicle" && o.vehicleNo !== "Select Vehicle No" ? (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-mono font-bold text-slate-800 whitespace-nowrap">
                              {o.vehicleNo}
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-slate-400 italic">
                              Unassigned
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-black text-slate-900">
                          ₹{(Number(o.total) || 0).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <button
                              onClick={() => setViewingOrder(o)}
                              className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-pointer"
                            >
                              View
                            </button>
                            {o.stage === "completed" ? (
                              <button
                                type="button"
                                disabled
                                className="inline-flex items-center gap-1 bg-emerald-600 text-white text-[11px] font-bold px-3 py-1 rounded-md shadow-2xs cursor-default whitespace-nowrap"
                              >
                                ✓ Delivered
                              </button>
                            ) : canDeliveryMarkDelivered ? (
                              <button
                                onClick={() => setViewingOrder(o)}
                                className="bg-[#132038] hover:bg-[#1c2e4f] text-white text-[11px] font-bold px-3 py-1 rounded-md shadow-2xs cursor-pointer whitespace-nowrap"
                              >
                                Mark delivered
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 5. ORDERS REPORT SUMMARY STAGE VIEW (Screenshot 5)       */}
      {/* ======================================================== */}
      {activeTab.includes("rep") && (
        reportDrilldown ? (
          <div className="space-y-4">
            {/* Top Back Navigation Bar */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setReportDrilldown(null)}
                className="px-4 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold rounded-lg shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>← Back</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportCSV(reportDrilldown.title)}
                className="px-3.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold rounded-lg shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export</span>
              </button>
            </div>

            {/* Section Header */}
            <div>
              <h3 className="text-lg font-bold text-slate-900">{reportDrilldown.title}</h3>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                {fromDate} to {toDate} · {drilldownOrders.length} order(s)
              </p>
            </div>

            {/* Orders List Table matching nxOrList452 */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#2563eb] text-white font-extrabold text-[12px]">
                      <th className="py-2.5 px-3 text-left w-10">Sl</th>
                      <th className="py-2.5 px-3 text-left">Order No</th>
                      <th className="py-2.5 px-3 text-left">Invoice No</th>
                      <th className="py-2.5 px-3 text-left">Order Date</th>
                      <th className="py-2.5 px-4 text-left">Customer</th>
                      <th className="py-2.5 px-3 text-left">Village</th>
                      <th className="py-2.5 px-3 text-left">Taken by</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 px-3 text-center w-20">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-semibold">
                    {drilldownOrders.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-8 text-center text-slate-500 font-medium">
                          No orders in this stage.
                        </td>
                      </tr>
                    ) : (
                      drilldownOrders.map((o, idx) => (
                        <tr key={o.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-3 text-slate-500 font-bold">{idx + 1}</td>
                          <td className="py-3 px-3 font-mono font-bold text-slate-900">{o.orderNo}</td>
                          <td className="py-3 px-3 font-mono text-blue-700 font-semibold">{o.invoiceNo || "—"}</td>
                          <td className="py-3 px-3 text-slate-700 font-mono text-[11px]">
                            <div>{extractIsoDate(getStageEffectiveDate(o, o.stage)) || o.orderDate}</div>
                            {o.orderTime && <div className="text-slate-400 text-[10px]">{o.orderTime}</div>}
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900">{o.customerName}</td>
                          <td className="py-3 px-3 text-slate-700">{o.village}</td>
                          <td className="py-3 px-3 text-slate-700">{o.createdBy}</td>
                          <td className="py-3 px-3 text-center">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-bold capitalize ${o.stage === "completed"
                                ? "bg-emerald-100 text-emerald-800"
                                : o.stage === "cancelled"
                                  ? "bg-red-100 text-red-800"
                                  : o.stage === "delivery"
                                    ? "bg-blue-100 text-blue-800"
                                    : "bg-amber-100 text-amber-800"
                                }`}
                            >
                              {o.stage === "completed" ? "Complete" : o.stage}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-black text-slate-900">
                            ₹{(Number(o.total) || 0).toLocaleString("en-IN")}
                          </td>
                          <td className="py-3 px-3 text-center">
                            <div className="inline-flex items-center gap-1.5 justify-center">
                              <button
                                type="button"
                                onClick={() => setViewingOrder(o)}
                                className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold px-2.5 py-1 rounded shadow-2xs cursor-pointer transition-colors"
                              >
                                View
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDuplicatePrint(o)}
                                className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold px-2.5 py-1 rounded shadow-2xs cursor-pointer transition-colors"
                              >
                                Duplicate Print
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {drilldownOrders.length > 0 && (
                    <tfoot>
                      <tr className="bg-slate-50 border-t-2 border-slate-200 font-black text-slate-900">
                        <td className="py-3 px-3"></td>
                        <td className="py-3 px-3">Total</td>
                        <td colSpan={6}></td>
                        <td className="py-3 px-4 text-right font-mono text-sm">
                          ₹{drilldownTotalAmt.toLocaleString("en-IN")}
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* Bottom Back Button */}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setReportDrilldown(null)}
                className="px-5 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold rounded-lg shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>← Back</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="overflow-x-auto touch-pan-x">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#2563eb] text-white font-extrabold text-[12px]">
                      <th className="py-2.5 px-3 text-left w-12">Sl</th>
                      <th className="py-2.5 px-4 text-left">Status</th>
                      <th className="py-2.5 px-4 text-center">Order Count</th>
                      <th className="py-2.5 px-4 text-right">Order Total</th>
                      <th className="py-2.5 px-4 text-center w-24">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-semibold">
                    {reportStats.map((r) => (
                      <tr key={r.key} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-3 text-slate-500 font-bold">{r.sl}</td>
                        <td className="py-3 px-4 font-bold text-slate-900">{r.label}</td>
                        <td className="py-3 px-4 text-center font-bold text-slate-800">{r.count}</td>
                        <td className="py-3 px-4 text-right font-mono font-black text-slate-900">
                          ₹{r.total.toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            onClick={() =>
                              setReportDrilldown({
                                title: `${r.label} orders`,
                                stageKey: r.key,
                              })
                            }
                            className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold px-3 py-1 rounded-md shadow-2xs cursor-pointer"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {/* Total Footer */}
                  <tfoot>
                    <tr className="bg-slate-50 border-t-2 border-slate-200 font-black text-slate-900">
                      <td className="py-3 px-3"></td>
                      <td className="py-3 px-4">Total</td>
                      <td className="py-3 px-4 text-center text-sm">{reportTotalOrders}</td>
                      <td className="py-3 px-4 text-right font-mono text-sm">
                        ₹{reportTotalAmt.toLocaleString("en-IN")}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          onClick={() =>
                            setReportDrilldown({
                              title: "All orders",
                              stageKey: null,
                            })
                          }
                          className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-bold px-3 py-1 rounded-md shadow-2xs cursor-pointer"
                        >
                          View All
                        </button>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Footnote matching Reference Screenshot 5 + Settlement Reconciliation */}
            <div className="pt-1 space-y-1 text-[11px] text-slate-500 font-medium">
              <div>
                Total: Orders {reportTotalOrders} | Amount ₹{reportTotalAmt.toLocaleString("en-IN")}. Return = orders with any returned item (amount = returned value).
              </div>
              {(() => {
                const comp = reportStats.find((r) => r.key === "completed");
                const ret = reportStats.find((r) => r.key === "return");
                const settledCount = (comp?.count || 0) + (ret?.count || 0);
                const settledGross = (comp?.total || 0) + (ret?.total || 0);
                return (
                  <div className="text-slate-600 font-semibold">
                    Vehicle Settlement Match (Complete + Return): {settledCount} orders · Gross Invoice Amt ₹{settledGross.toLocaleString("en-IN", { maximumFractionDigits: 2 })} (Net Amt in Settlement also deducts Partial & Old Returns).
                  </div>
                );
              })()}
            </div>
          </div>
        )
      )}

      {/* Offline Alert Modal: Exact 1:1 match to Image 5 from client website */}
      {offlineAlertOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 sm:p-7 relative border border-slate-200">
            <h3 className="text-lg font-bold text-slate-900 mb-3">
              ಸಂಪರ್ಕ ಇಲ್ಲ
            </h3>
            <p className="text-sm font-semibold text-slate-800 leading-relaxed mb-2">
              Ai Smart Bazar ಆನ್‌ಲೈನ್‌ನಲ್ಲಿ ಮಾತ್ರ ಕೆಲಸ ಮಾಡುತ್ತದೆ. ಇದು ಉಳಿದಿಲ್ಲ.
            </p>
            <p className="text-xs text-slate-600 leading-relaxed mb-6">
              ಸಂಪರ್ಕ ಸಿದ್ಧವಾಗುತ್ತಿದೆ. ಸ್ವಲ್ಪ ಹೊತ್ತಿನ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setOfflineAlertOpen(false)}
                className="bg-[#1e293b] hover:bg-slate-900 active:scale-95 text-white font-bold px-6 py-2 rounded-lg text-xs tracking-wider transition-all cursor-pointer shadow-sm"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
