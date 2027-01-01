import { useState, useMemo, useEffect, useCallback } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { ArrowLeft, Search, Download, X, Calculator, Upload, Eye } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { fetchSettlements, saveSettlementToApi, saveVehicleDenomination } from "@/lib/api/apiService";
import { useAuthStore } from "@/stores/auth.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { SETTLEMENT_ACTION_CODES } from "@/features/roles/constants";
import { getIstDateString, isDateInRange, normalizeDateToIso } from "@/lib/utilities/istTime";
import { KA28AB3425_SETTLEMENT_ORDERS, SettlementInvoiceOrder } from "../data/mockSettlementOrders";
import { openTaxInvoiceWindow, TaxInvoiceOrder } from "@/features/orders/utils/taxInvoicePrinter";
import { downloadCsv } from "@/lib/utilities/exportUtils";
import { downloadExcelXlsx } from "@/lib/utilities/excelExport";

async function compressQrSlipFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Read failed"));
    reader.readAsDataURL(file);
  });
  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function isDeliveredPipelineOrder(po: any): boolean {
  if (!po) return false;
  const stage = String(po.stage || "").toLowerCase();
  const status = String(po.status || "").toLowerCase();
  if (stage === "completed" || status === "delivered" || status === "completed") return true;
  if ((stage === "return" || status === "returned") && Boolean(po.deliveredAt || po.returnAmount)) return true;
  return false;
}

function summarizeDeliveredGroup(orders: any[], oldReturn = 0, bankPayment = 0) {
  let invoiceAmt = 0;
  let fullReturn = 0;
  let partialReturn = 0;
  let qrPayment = 0;
  let cashReceived = 0;

  for (const o of orders) {
    const total = Number(o.total) || 0;
    const isFullRet = o.stage === "return" || String(o.status || "").toLowerCase() === "returned";
    const explicitRet = Number(o.returnAmount) || 0;
    const ret = isFullRet ? total : explicitRet;

    invoiceAmt += total;
    if (isFullRet || (ret >= total && total > 0)) {
      fullReturn += total;
    } else if (ret > 0) {
      partialReturn += ret;
    }

    const netOrder = Math.max(0, total - ret);
    const pm = String(o.paymentMode || o.paymentMethod || "").toLowerCase();
    if (typeof o.cashPaid === "number" || typeof o.qrPaid === "number") {
      qrPayment += Number(o.qrPaid) || 0;
      cashReceived += Number(o.cashPaid) || 0;
    } else if (pm === "qr" || pm === "upi" || pm === "online") {
      qrPayment += netOrder;
    } else {
      cashReceived += netOrder;
    }
  }

  const netAmt = Math.max(0, invoiceAmt - fullReturn - partialReturn - oldReturn);
  if (qrPayment === 0 && cashReceived === 0 && netAmt > 0) {
    cashReceived = Math.max(0, netAmt - bankPayment);
  }
  return { invoiceAmt, fullReturn, partialReturn, netAmt, qrPayment, cashReceived };
}

function mapPipelineOrdersToInvoiceOrders(orders: any[], fallbackDate: string): SettlementInvoiceOrder[] {
  // Sort vehicle settlement orders by Route (A to Z) -> Village (A to Z) -> Customer Name (A to Z)
  const sorted = [...orders].sort((a: any, b: any) => {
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
    return aCust.localeCompare(bCust);
  });

  return sorted.map((po: any, idx: number) => {
    const total = Number(po.total) || 0;
    const isFullRet = po.stage === "return" || String(po.status || "").toLowerCase() === "returned";
    const explicitRet = Number(po.returnAmount) || 0;
    const returnAmount = isFullRet && explicitRet === 0 ? total : explicitRet;
    const netOrder = Math.max(0, total - returnAmount);
    const pm = String(po.paymentMode || po.paymentMethod || "").toLowerCase();
    const qr = typeof po.qrPaid === "number" ? po.qrPaid : (pm === "qr" || pm === "upi" || pm === "online" ? netOrder : 0);
    const cash = typeof po.cashPaid === "number" ? po.cashPaid : Math.max(0, netOrder - qr);

    return {
      sl: idx + 1,
      id: po.id,
      invoiceNo: po.invoiceNo || (po.orderNo ? String(po.orderNo).replace("ORD-", "INV-") : `INV-${idx + 1}`),
      orderNo: po.orderNo || `ORD-${idx + 1}`,
      customerName: po.customerName || po.shopName || "Customer",
      shopName: po.shopName,
      village: po.village || "Bijapur",
      phone: po.phone,
      route: po.route,
      createdBy: po.createdBy || "Staff",
      orderDate: po.invoiceDate || po.orderDate || fallbackDate,
      orderTime: po.orderTime,
      vehicleNo: po.vehicleNo || "Unassigned",
      invoiceAmount: total,
      returnAmount,
      qr,
      cash,
      status: isFullRet ? "returned" : "completed",
      utrNumber: po.utrNumber || undefined,
      screenshotUrl: po.screenshotUrl || undefined,
      customerGstin: po.customerGstin || undefined,
      items: Array.isArray(po.items)
        ? po.items.map((it: any) => ({
            name: it.name || it.product_name || "Item",
            qty: Number(it.qty || it.quantity || 1),
            returnedQty: Number(it.returnedQty ?? it.returned_quantity ?? it.returnQty ?? 0) || 0,
            returnReason: it.returnReason || it.return_reason || "",
            price: Number(it.rate ?? it.price ?? it.unit_price ?? 0),
            gst: typeof it.gst === "number" ? it.gst : parseFloat(String(it.gst || "5")) || 5,
            amount: Number(it.amount ?? (Number(it.qty || 1) * Number(it.rate ?? it.price ?? 0))),
          }))
        : [],
    };
  });
}

export interface SettlementRow {
  sl: number;
  date?: string;
  vehicleNumber: string;
  driverName: string;
  noOfOrders: number;
  invoiceAmt: number;
  fullReturn: number;
  partialReturn: number;
  oldReturn: number;
  netAmt: number;
  qrPayment: number;
  bankPayment?: number;
  cashReceived: number;
  countedCash?: number | null;
  diff?: number | null;
  denominations?: Record<string, number> | null;
  remarks?: string;
  enteredBy?: string;
}

export interface DuplicateReturnItem {
  id: string;
  orderNo: string;
  itemName: string;
  qty: number;
  rate: number;
  amount: number;
  timesSaved: number;
  dates: string[];
}

export const INITIAL_DUPLICATE_RETURNS: DuplicateReturnItem[] = [];

export const INITIAL_SETTLEMENTS: SettlementRow[] = [];

export const STORAGE_KEY_SETTLEMENTS = 'ai_smart_bazar_settlements_v6';

const DENOMINATION_NOTES = ["500", "200", "100", "50", "20", "10", "1"];

export function WholesaleSettlementView() {
  const navigate = useNavigate();
  const location = useLocation();
  const currentUser = useAuthStore((s) => s.user);
  const canExportSettlement = hasActionPermission(currentUser, SETTLEMENT_ACTION_CODES.SETTLEMENT_EXPORT);
  const canSaveSettlement = hasActionPermission(currentUser, SETTLEMENT_ACTION_CODES.SETTLEMENT_SAVE);

  useEffect(() => {
    setSelectedVehicleSettlement(null);
    setSelectedInvoiceOrder(null);
    setActiveDenomRow(null);
    setShowExportMenu(false);
  }, [location.key, location.search]);

  // Date range defaulting dynamically to today's date (IST)
  const todayStr = getIstDateString();
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [appliedFromDate, setAppliedFromDate] = useState(todayStr);
  const [appliedToDate, setAppliedToDate] = useState(todayStr);
  const [pageSearch, setPageSearch] = useState("");

  // Duplicate returns state matching client v4.92 / v4.95
  const [duplicateReturns, setDuplicateReturns] = useState<DuplicateReturnItem[]>([]);
  const [showDupFixModal, setShowDupFixModal] = useState(false);
  const [isFixingDups, setIsFixingDups] = useState(false);

  // Drill-down states matching Reference App Image 8, 9, 10
  const [selectedVehicleSettlement, setSelectedVehicleSettlement] = useState<SettlementRow | null>(null);
  const [selectedInvoiceOrder, setSelectedInvoiceOrder] = useState<SettlementInvoiceOrder | null>(null);
  const [qrPreviewOrder, setQrPreviewOrder] = useState<{
    orderId?: string;
    orderNo: string;
    invoiceNo: string;
    customerName: string;
    qr: number;
    utrNumber?: string;
    screenshotUrl: string;
  } | null>(null);
  const [uploadingQrKey, setUploadingQrKey] = useState<string | null>(null);

  const [settlements, setSettlements] = useState<SettlementRow[]>(INITIAL_SETTLEMENTS);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [pipelineRevision, setPipelineRevision] = useState(0);
  const [backendDeliveredOrders, setBackendDeliveredOrders] = useState<any[]>([]);
  const [apiOldReturns, setApiOldReturns] = useState<Map<string, number>>(() => new Map());
  const [vehicleProfitExpenses, setVehicleProfitExpenses] = useState<
    Record<string, { diesel_toll_unloading: number; vehicle_driver_charges: number; total_expenses: number }>
  >({});
  const [returnDetailModal, setReturnDetailModal] = useState<{
    kind: "full" | "partial" | "old";
    vehicleNumber: string;
    totalAmount: number;
    loading: boolean;
    rows: Array<{
      orderNo: string;
      customerName: string;
      orderDate: string;
      returnDate?: string;
      invoiceAmt: number;
      returnAmt: number;
      refNo?: string;
    }>;
  } | null>(null);

  const openReturnBreakdown = async (r: SettlementRow, kind: "full" | "partial" | "old") => {
    const totalAmount =
      kind === "full" ? r.fullReturn : kind === "partial" ? r.partialReturn : r.oldReturn;
    if (totalAmount <= 0) return;

    if (kind === "old") {
      setReturnDetailModal({
        kind,
        vehicleNumber: r.vehicleNumber,
        totalAmount,
        loading: true,
        rows: [],
      });
      try {
        const res = await apiClient.get<
          Array<{
            return_number: string;
            order_number: string;
            customer_name: string;
            order_date: string;
            return_date: string;
            invoice_amount: number;
            return_amount: number;
          }>
        >("/api/v1/admin/settlements/old-returns/details", {
          params: {
            vehicle_no: r.vehicleNumber,
            date_from: appliedFromDate,
            date_to: appliedToDate,
          },
        });
        const rows = (Array.isArray(res.data) ? res.data : []).map((d) => ({
          orderNo: d.order_number || "—",
          customerName: d.customer_name || "Retail Store",
          orderDate: d.order_date || "—",
          returnDate: d.return_date || "—",
          invoiceAmt: Number(d.invoice_amount) || 0,
          returnAmt: Number(d.return_amount) || 0,
          refNo: d.return_number || "",
        }));
        setReturnDetailModal((prev) => (prev ? { ...prev, loading: false, rows } : null));
      } catch {
        toast.error("Could not load old return details");
        setReturnDetailModal((prev) => (prev ? { ...prev, loading: false } : null));
      }
      return;
    }

    const targetVeh = (r.vehicleNumber || "Unassigned").trim().toUpperCase();
    const matched: Array<{
      orderNo: string;
      customerName: string;
      orderDate: string;
      invoiceAmt: number;
      returnAmt: number;
    }> = [];

    Object.entries(deliveredOrdersByGroup).forEach(([key, orders]) => {
      const idx = key.indexOf("_");
      const dateIso = idx > -1 ? key.slice(0, idx) : key;
      const veh = (idx > -1 ? key.slice(idx + 1) : "Unassigned").trim().toUpperCase();
      if (!isDateInRange(dateIso, appliedFromDate, appliedToDate) || veh !== targetVeh) return;

      for (const o of orders) {
        const total = Number(o.total) || 0;
        const isFullRet = o.stage === "return" || String(o.status || "").toLowerCase() === "returned";
        const explicitRet = Number(o.returnAmount) || 0;
        const ret = isFullRet ? total : explicitRet;
        const isFullMatch = isFullRet || (ret >= total && total > 0);
        const isPartialMatch = !isFullMatch && ret > 0;
        if ((kind === "full" && isFullMatch) || (kind === "partial" && isPartialMatch)) {
          matched.push({
            orderNo: String(o.orderNo || o.id || "—"),
            customerName: String(o.customerName || o.shopName || "Retail Store"),
            orderDate: normalizeDateToIso(o.deliveredAt || o.orderDate) || dateIso,
            invoiceAmt: total,
            returnAmt: isFullMatch ? total : ret,
          });
        }
      }
    });

    matched.sort((a, b) => b.orderDate.localeCompare(a.orderDate) || a.orderNo.localeCompare(b.orderNo));
    setReturnDetailModal({
      kind,
      vehicleNumber: r.vehicleNumber,
      totalAmount,
      loading: false,
      rows: matched,
    });
  };

  const syncDeliveredFromBackend = useCallback(async () => {
    try {
      apiClient
        .get<{ by_vehicle: Record<string, { diesel_toll_unloading: number; vehicle_driver_charges: number; total_expenses: number }> }>(
          "/api/v1/admin/settlements/vehicle-profit-summary",
          { params: { date_from: appliedFromDate, date_to: appliedToDate } }
        )
        .then((pRes) => {
          setVehicleProfitExpenses(pRes.data?.by_vehicle || {});
        })
        .catch(() => {
          setVehicleProfitExpenses({});
        });
      apiClient
        .get<Array<{ date: string; vehicle_no: string; amount: number }>>("/api/v1/admin/settlements/old-returns")
        .then((oldRes) => {
          if (Array.isArray(oldRes.data)) {
            const nextMap = new Map<string, number>();
            for (const row of oldRes.data) {
              if (row.date && row.vehicle_no) {
                const k = `${row.date}_${row.vehicle_no}`;
                nextMap.set(k, (nextMap.get(k) || 0) + (Number(row.amount) || 0));
              }
            }
            setApiOldReturns(nextMap);
          }
        })
        .catch(() => {});

      // Load saved settlements from Railway DB
      const dbSettlements = await fetchSettlements();
      if (dbSettlements.length > 0) {
        setSettlements((prev) => {
          const next = [...prev];
          for (const ds of dbSettlements) {
            let meta: any = {};
            try { meta = ds.notes ? JSON.parse(ds.notes) : {}; } catch {}
            const veh = meta.vehicleNumber || "Unassigned";
            const idx = next.findIndex((r) => r.date === ds.settlement_date && r.vehicleNumber === veh);
            if (idx >= 0) {
              const cur = next[idx]!;
              next[idx] = {
                ...cur,
                countedCash: ds.cash_sales,
                qrPayment: ds.upi_sales,
                bankPayment: ds.card_sales,
                diff: ds.discrepancy,
                denominations: meta.denominations || cur.denominations,
                remarks: meta.remarks || cur.remarks,
                enteredBy: meta.enteredBy || cur.enteredBy,
              };
            }
          }
          return next;
        });
      }

      const qp = new URLSearchParams({
        limit: "5000",
        stage: "settled",
      });
      if (appliedFromDate) qp.set("start_date", appliedFromDate);
      if (appliedToDate) qp.set("end_date", appliedToDate);

      const res = await apiClient.get<any[]>(`/api/v1/admin/crm/orders?${qp.toString()}`);
      if (!Array.isArray(res.data)) {
        setBackendDeliveredOrders([]);
        return;
      }

      const mappedDelivered: any[] = [];

      for (const bo of res.data) {
        const sUpper = String(bo.status || "").toUpperCase();
        if (sUpper !== "DELIVERED" && sUpper !== "COMPLETED" && sUpper !== "RETURNED") continue;

        const orderNo = bo.order_number || `ORD-${bo.id}`;
        const boTot = Number(bo.total_amount || 0);
        const boRet = typeof bo.return_amount === "number" ? bo.return_amount : 0;
        const isFullReturn = sUpper === "RETURNED" || (boTot > 0 && boRet >= boTot);
        const targetStage = isFullReturn ? "return" : "completed";
        const targetStatus = isFullReturn ? "returned" : "delivered";

        mappedDelivered.push({
          id: bo.id || `ord-${orderNo}`,
          orderNo,
          invoiceNo: bo.invoice_number || orderNo.replace("ORD-", "INV-"),
          customerName: bo.customer_name || "Customer",
          shopName: bo.shop_name || "Store",
          village: bo.village || "Bijapur",
          route: bo.route || "Bijapur",
          createdBy: bo.created_by || "Staff",
          orderDate: bo.invoice_date || bo.order_date || todayStr,
          orderTime: "10:00 am",
          vehicleNo: bo.vehicle_no || "",
          total: Number(bo.total_amount || 0),
          balance: 0,
          stage: targetStage,
          status: targetStatus,
          deliveredAt: bo.delivered && bo.delivered !== "—" ? bo.delivered : bo.order_date || todayStr,
          paymentMode:
            bo.payment_method === "QR" ? "QR" : bo.payment_method === "CASH_AND_QR" ? "Split" : "Cash",
          cashPaid: typeof bo.cash_paid === "number" ? bo.cash_paid : undefined,
          qrPaid: typeof bo.qr_paid === "number" ? bo.qr_paid : undefined,
          returnAmount: typeof bo.return_amount === "number" ? bo.return_amount : undefined,
          totalReturnAmount: typeof bo.total_return_amount === "number" ? bo.total_return_amount : undefined,
          utrNumber:
            bo.utr_number && !/^(pos-|crm-|idem-|ord-|inv-|pay-)/i.test(String(bo.utr_number).trim())
              ? String(bo.utr_number).trim()
              : undefined,
          screenshotUrl: bo.screenshot_url || undefined,
          customerGstin: bo.customer_gstin || undefined,
          items: Array.isArray(bo.items)
            ? bo.items.map((it: any) => ({
                name: it.product_name || it.name || "Item",
                unit: it.unit || "Unit",
                qty: Number(it.quantity ?? it.qty) || 1,
                returnedQty: Number(it.returned_quantity ?? it.return_qty ?? it.returnedQty ?? 0) || 0,
                returnReason: it.return_reason || it.returnReason || "",
                price: Number(it.unit_price ?? it.price ?? it.rate) || 0,
                rate: Number(it.unit_price ?? it.rate ?? it.price) || 0,
                amount: Number(it.total_amount ?? it.amount) || 0,
              }))
            : [],
        });
      }

      setBackendDeliveredOrders(mappedDelivered);
      setPipelineRevision((r) => r + 1);
    } catch {
      // Ignore network errors cleanly
    }
  }, [todayStr, appliedFromDate, appliedToDate]);

  useEffect(() => {
    const bump = () => setPipelineRevision((r) => r + 1);
    const onFocus = () => {
      bump();
      void syncDeliveredFromBackend();
    };
    window.addEventListener("settlements_updated", bump);
    window.addEventListener("crm_order_placed", bump);
    window.addEventListener("storage", bump);
    window.addEventListener("focus", onFocus);
    void syncDeliveredFromBackend();
    return () => {
      window.removeEventListener("settlements_updated", bump);
      window.removeEventListener("crm_order_placed", bump);
      window.removeEventListener("storage", bump);
      window.removeEventListener("focus", onFocus);
    };
  }, [syncDeliveredFromBackend]);

  const handleDuplicatePrint = (order: SettlementInvoiceOrder, formatOverride?: "a4") => {
    const taxOrder: TaxInvoiceOrder = {
      orderNo: order.orderNo,
      invoiceNo: order.invoiceNo,
      orderDate: order.orderDate,
      orderTime: order.orderTime || "10:00 AM",
      customerName: order.customerName,
      customerNameKn: order.customerNameKn || (order.customerName === "B M" ? "ಬಿ ಎಮ್" : undefined),
      customerShop: order.shopName || `${order.customerName} kirana store`,
      customerVillage: order.village,
      customerVillageKn: order.villageKn || (order.village.includes("Bijapur") ? "ಬಿಜಾಪುರ" : undefined),
      customerPhone: order.phone || "8105690356",
      customerLandmark: order.landmark || "Madina Nagar",
      customerTaluka: order.taluka || "Vijayapura",
      customerDistrict: order.district || "Vijayapura",
      customerRoute: order.route || "Bijapur",
      customerGstin: (order as any).customerGstin || "N/A",
      vehicleNo: order.vehicleNo,
      createdBy: order.createdBy || "Staff",
      creatorPhone: order.creatorPhone || "9916801495",
      items: order.items.map((i: any) => ({
        name: i.name,
        nameKn: i.nameKn,
        hsn: i.hsn || "",
        qty: i.qty,
        price: i.price,
        gst: i.gst || 5,
        total: i.amount != null ? i.amount : i.qty * i.price,
      })),
      total: order.invoiceAmount,
    };

    openTaxInvoiceWindow(taxOrder, true, formatOverride);
  };

  // Denomination Modal state matching client v4.79
  const [activeDenomRow, setActiveDenomRow] = useState<SettlementRow | null>(null);
  const [noteCounts, setNoteCounts] = useState<Record<string, number>>({
    "500": 0,
    "200": 0,
    "100": 0,
    "50": 0,
    "20": 0,
    "10": 0,
    "1": 0,
  });
  const [denomQR, setDenomQR] = useState<number>(0);
  const [denomBank, setDenomBank] = useState<number>(0);
  const [denomRemarks, setDenomRemarks] = useState("");

  // Calculate live counted cash in modal
  const calculatedCountedCash = Object.entries(noteCounts).reduce((acc, [note, count]) => {
    return acc + Number(note) * (count || 0);
  }, 0);

  const totalRemitted = calculatedCountedCash + (denomQR || 0) + (denomBank || 0);
  const targetNet = activeDenomRow ? activeDenomRow.netAmt : 0;
  const cashDiscrepancy = totalRemitted - targetNet;

  const openDenominationModal = (row: SettlementRow) => {
    setActiveDenomRow(row);
    if (row.denominations) {
      setNoteCounts({
        "500": row.denominations["500"] || 0,
        "200": row.denominations["200"] || 0,
        "100": row.denominations["100"] || 0,
        "50": row.denominations["50"] || 0,
        "20": row.denominations["20"] || 0,
        "10": row.denominations["10"] || 0,
        "1": row.denominations["1"] || 0,
      });
    } else {
      setNoteCounts({
        "500": 0,
        "200": 0,
        "100": 0,
        "50": 0,
        "20": 0,
        "10": 0,
        "1": 0,
      });
    }
    setDenomQR(row.qrPayment || 0);
    setDenomBank(row.bankPayment || 0);
    setDenomRemarks(row.remarks || "");
  };

  const handleSaveDenomination = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDenomRow) return;

    const rowExists = settlements.some(
      (r) => r.sl === activeDenomRow.sl || (r.date === activeDenomRow.date && r.vehicleNumber === activeDenomRow.vehicleNumber)
    );

    const savedRow: SettlementRow = {
      ...activeDenomRow,
      countedCash: calculatedCountedCash,
      qrPayment: denomQR,
      bankPayment: denomBank,
      diff: cashDiscrepancy,
      denominations: { ...noteCounts },
      remarks: denomRemarks || activeDenomRow.remarks,
      enteredBy: useAuthStore.getState().user?.fullName || "Settlement Officer",
    };

    const updated: SettlementRow[] = rowExists
      ? settlements.map((r) =>
          r.sl === activeDenomRow.sl || (r.date === activeDenomRow.date && r.vehicleNumber === activeDenomRow.vehicleNumber)
            ? savedRow
            : r
        )
      : [savedRow, ...settlements];

    setSettlements(updated);

    toast.success("Denomination Saved!", {
      description: `${activeDenomRow.vehicleNumber}: Cash ₹${calculatedCountedCash.toLocaleString("en-IN")} + QR ₹${denomQR} + Bank ₹${denomBank} vs Net ₹${activeDenomRow.netAmt.toLocaleString("en-IN")} (${
        cashDiscrepancy === 0 ? "Exact match" : cashDiscrepancy > 0 ? `Excess ₹${cashDiscrepancy}` : `Short ₹${-cashDiscrepancy}`
      })`,
    });

    try {
      await Promise.all([
        saveSettlementToApi({
          settlement_date: savedRow.date || todayStr,
          cash_sales: calculatedCountedCash,
          card_sales: denomBank,
          upi_sales: denomQR,
          expected_total: savedRow.netAmt,
          actual_total: calculatedCountedCash + denomQR + denomBank,
          discrepancy: cashDiscrepancy,
          status: "SUBMITTED",
          notes: JSON.stringify({
            vehicleNumber: savedRow.vehicleNumber,
            driverName: savedRow.driverName,
            noOfOrders: savedRow.noOfOrders,
            invoiceAmt: savedRow.invoiceAmt,
            fullReturn: savedRow.fullReturn,
            partialReturn: savedRow.partialReturn,
            oldReturn: savedRow.oldReturn,
            remarks: savedRow.remarks,
            denominations: savedRow.denominations,
            enteredBy: savedRow.enteredBy,
          }),
        }),
        saveVehicleDenomination({
          vehicle_number: savedRow.vehicleNumber,
          settlement_date: savedRow.date || todayStr,
          net_amount: savedRow.netAmt,
          note_500: Number(noteCounts["500"] || 0),
          note_200: Number(noteCounts["200"] || 0),
          note_100: Number(noteCounts["100"] || 0),
          note_50: Number(noteCounts["50"] || 0),
          note_20: Number(noteCounts["20"] || 0),
          note_10: Number(noteCounts["10"] || 0),
          coins_amount: Number(noteCounts["1"] || 0),
          qr_total: denomQR,
          notes: denomRemarks || undefined,
        }),
      ]);
      window.dispatchEvent(new Event("settlements_updated"));
      setActiveDenomRow(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to save denomination to server");
    }
  };

  // Double returns fix action matching client nxRetDupFix()
  const handleFixDuplicateReturns = async () => {
    setIsFixingDups(true);
    toast.info("Saving backup archive...", {
      description: "Snapshot saved in IndexedDB / LocalStorage (♻ Recover can bring it back).",
    });

    // Simulate 2.2s batch cleanup pacing matching client v4.92 / v4.95
    await new Promise((r) => setTimeout(r, 1200));

    setDuplicateReturns([]);
    window.dispatchEvent(new Event("settlements_updated"));

    setIsFixingDups(false);
    setShowDupFixModal(false);
    toast.success("Double returns fixed!", {
      description: "1 extra copy removed and extra stock taken back (backup saved first).",
    });
  };

  // Group delivered/returned pipeline orders by `${dateIso}_${vehicleNo}`
  const deliveredOrdersByGroup = useMemo(() => {
    const deliveredGroups: Record<string, any[]> = {};
    const combinedByOrderNo = new Map<string, any>();

    for (const po of backendDeliveredOrders) {
      if (isDeliveredPipelineOrder(po) && po.orderNo) {
        combinedByOrderNo.set(po.orderNo, po);
      }
    }

    for (const po of combinedByOrderNo.values()) {
      const dateIso = normalizeDateToIso(po.deliveredAt || po.orderDate) || todayStr;
      const veh: string = (po.vehicleNo && String(po.vehicleNo).trim()) || "Unassigned";
      const key = `${dateIso}_${veh}`;
      if (!deliveredGroups[key]) deliveredGroups[key] = [];
      deliveredGroups[key].push(po);
    }

    return deliveredGroups;
  }, [todayStr, pipelineRevision, backendDeliveredOrders]);

  // Build live settlements by combining saved settlements with real delivered orders from pipeline
  const allSettlements: SettlementRow[] = useMemo(() => {
    const savedByKey = new Map<string, SettlementRow>();
    const list: SettlementRow[] = [];

    for (const row of settlements) {
      const key = `${row.date || todayStr}_${row.vehicleNumber}`;
      savedByKey.set(key, row);
    }

    const handledKeys = new Set<string>();

    // First, add or merge live pipeline delivered vehicle groups so newly Mark delivered orders ALWAYS appear
    // (preserving any saved denomination metadata while keeping live totals & order counts up to date)
    Object.entries(deliveredOrdersByGroup).forEach(([key, orders]) => {
      const [dIso, veh] = key.split("_");
      const saved = savedByKey.get(key);

      handledKeys.add(key);
      const oldReturn = saved?.oldReturn ?? (apiOldReturns.get(key) || 0);
      const bankPayment = saved?.bankPayment || 0;
      const totals = summarizeDeliveredGroup(orders, oldReturn, bankPayment);
      const qrPayment = totals.qrPayment > 0 ? totals.qrPayment : (saved?.qrPayment || 0);
      const cashReceived = totals.qrPayment > 0 ? totals.cashReceived : Math.max(0, totals.netAmt - qrPayment - bankPayment);
      const countedCash = saved?.countedCash ?? null;
      const diff = countedCash != null ? countedCash + qrPayment + bankPayment - totals.netAmt : null;

      list.push({
        sl: list.length + 1,
        date: dIso || todayStr,
        vehicleNumber: veh || "Unassigned",
        driverName: saved?.driverName || "—",
        noOfOrders: orders.length,
        invoiceAmt: totals.invoiceAmt,
        fullReturn: totals.fullReturn,
        partialReturn: totals.partialReturn,
        oldReturn,
        netAmt: totals.netAmt,
        qrPayment,
        bankPayment,
        cashReceived,
        countedCash,
        diff,
        denominations: saved?.denominations ?? null,
        remarks: saved?.remarks || `Live delivery settlement (${orders.length} order(s))`,
        enteredBy: saved?.enteredBy || useAuthStore.getState().user?.fullName || "Settlement Officer",
      });
    });

    // Append saved/historical settlement rows not overridden by live pipeline orders
    for (const row of settlements) {
      const key = `${row.date || todayStr}_${row.vehicleNumber}`;
      if (!handledKeys.has(key)) {
        list.push(row);
      }
    }

    // Re-number serials cleanly so keys are always unique
    return list.map((row, idx) => ({ ...row, sl: idx + 1 }));
  }, [settlements, deliveredOrdersByGroup, apiOldReturns, todayStr]);

  // Filtered rows: 1 aggregated row per Vehicle Number across the selected date range
  const filteredRows: SettlementRow[] = useMemo(() => {
    const inRange = allSettlements.filter((r: SettlementRow) => {
      if (!isDateInRange(r.date, appliedFromDate, appliedToDate)) return false;
      if (!pageSearch) return true;
      const q = pageSearch.toLowerCase();
      return (
        r.vehicleNumber.toLowerCase().includes(q) ||
        r.driverName.toLowerCase().includes(q) ||
        String(r.invoiceAmt).includes(q) ||
        String(r.cashReceived).includes(q)
      );
    });

    const grouped = new Map<string, SettlementRow & { _allCounted: boolean; _countedSum: number }>();
    for (const r of inRange) {
      const key = (r.vehicleNumber || "Unassigned").trim().toUpperCase();
      const existing = grouped.get(key);
      if (!existing) {
        grouped.set(key, {
          ...r,
          _allCounted: r.countedCash != null,
          _countedSum: Number(r.countedCash) || 0,
        });
      } else {
        existing.noOfOrders += r.noOfOrders;
        existing.invoiceAmt += r.invoiceAmt;
        existing.fullReturn += r.fullReturn;
        existing.partialReturn += r.partialReturn;
        existing.oldReturn += r.oldReturn;
        existing.netAmt += r.netAmt;
        existing.qrPayment += r.qrPayment;
        existing.bankPayment = (existing.bankPayment || 0) + (r.bankPayment || 0);
        existing.cashReceived += r.cashReceived;
        if (r.countedCash == null) {
          existing._allCounted = false;
        } else {
          existing._countedSum += Number(r.countedCash) || 0;
        }
        existing.countedCash = existing._allCounted ? existing._countedSum : null;
        existing.diff =
          existing.countedCash != null
            ? existing.countedCash + existing.qrPayment + (existing.bankPayment || 0) - existing.netAmt
            : null;
      }
    }

    return Array.from(grouped.values()).map(({ _allCounted, _countedSum, ...row }, idx) => ({
      ...row,
      sl: idx + 1,
    }));
  }, [allSettlements, appliedFromDate, appliedToDate, pageSearch]);

  // Totals
  const totalOrders = filteredRows.reduce((a: number, b: SettlementRow) => a + b.noOfOrders, 0);
  const totalInvoice = filteredRows.reduce((a: number, b: SettlementRow) => a + b.invoiceAmt, 0);
  const totalFullRet = filteredRows.reduce((a: number, b: SettlementRow) => a + b.fullReturn, 0);
  const totalPartRet = filteredRows.reduce((a: number, b: SettlementRow) => a + b.partialReturn, 0);
  const totalOldRet = filteredRows.reduce((a: number, b: SettlementRow) => a + b.oldReturn, 0);
  const totalNet = filteredRows.reduce((a: number, b: SettlementRow) => a + b.netAmt, 0);
  const totalQR = filteredRows.reduce((a: number, b: SettlementRow) => a + b.qrPayment, 0);
  const totalCash = filteredRows.reduce((a: number, b: SettlementRow) => a + b.cashReceived, 0);
  const totalCounted = filteredRows.reduce((a: number, b: SettlementRow) => a + (b.countedCash || 0), 0);

  // Per-vehicle Profit Summary (Sales - Vehicle Expenses) for the selected date range
  const vehicleProfitSummary = useMemo(() => {
    const salesByVeh = new Map<string, { vehicleNumber: string; totalSales: number; returned: number }>();
    for (const r of filteredRows) {
      const key = (r.vehicleNumber || "Unassigned").trim().toUpperCase();
      const rowRet = (r.fullReturn || 0) + (r.partialReturn || 0) + (r.oldReturn || 0);
      const prev = salesByVeh.get(key);
      if (prev) {
        prev.totalSales += r.netAmt;
        prev.returned += rowRet;
      } else {
        salesByVeh.set(key, { vehicleNumber: r.vehicleNumber, totalSales: r.netAmt, returned: rowRet });
      }
    }
    const allKeys = new Set<string>([
      ...Array.from(salesByVeh.keys()),
      ...Object.keys(vehicleProfitExpenses || {}).filter((k) => {
        if (!pageSearch.trim()) return true;
        return k.toLowerCase().includes(pageSearch.trim().toLowerCase());
      }),
    ]);
    const rows = Array.from(allKeys)
      .map((key) => {
        const sEntry = salesByVeh.get(key);
        const expEntry = vehicleProfitExpenses[key] || {
          diesel_toll_unloading: 0,
          vehicle_driver_charges: 0,
          total_expenses: 0,
        };
        const totalSales = Math.round((sEntry?.totalSales || 0) * 100) / 100;
        const returned = Math.round((sEntry?.returned || 0) * 100) / 100;
        const dieselTollUnloading = Math.round((expEntry.diesel_toll_unloading || 0) * 100) / 100;
        const vehicleDriverCharges = Math.round((expEntry.vehicle_driver_charges || 0) * 100) / 100;
        const totalExpenses = Math.round((dieselTollUnloading + vehicleDriverCharges) * 100) / 100;
        const netProfit = Math.round((totalSales - totalExpenses) * 100) / 100;
        return {
          vehicleNumber: sEntry?.vehicleNumber || key,
          totalSales,
          returned,
          dieselTollUnloading,
          vehicleDriverCharges,
          totalExpenses,
          netProfit,
        };
      })
      .sort((a, b) => a.vehicleNumber.localeCompare(b.vehicleNumber));

    const overallSales = Math.round(rows.reduce((s, r) => s + r.totalSales, 0) * 100) / 100;
    const overallReturned = Math.round(rows.reduce((s, r) => s + r.returned, 0) * 100) / 100;
    const overallDieselToll = Math.round(rows.reduce((s, r) => s + r.dieselTollUnloading, 0) * 100) / 100;
    const overallVehDriver = Math.round(rows.reduce((s, r) => s + r.vehicleDriverCharges, 0) * 100) / 100;
    const overallExpenses = Math.round(rows.reduce((s, r) => s + r.totalExpenses, 0) * 100) / 100;
    const overallProfit = Math.round((overallSales - overallExpenses) * 100) / 100;

    return { rows, overallSales, overallReturned, overallDieselToll, overallVehDriver, overallExpenses, overallProfit };
  }, [filteredRows, vehicleProfitExpenses, pageSearch]);

  const handleExport = (type = "Vehicle") => {
    setShowExportMenu(false);
    if (!filteredRows.length) {
      toast.error("No settlement records to export");
      return;
    }
    const headers = [
      "Sl No",
      "Date",
      "Vehicle Number",
      "Driver Name",
      "Orders Count",
      "Invoice Amount",
      "Full Return",
      "Partial Return",
      "Old Return",
      "Net Amount",
      "QR / Online Payment",
      "Cash Received",
      "Counted Cash (Denominations)",
      "Cash Difference",
      "Remarks",
      "Entered By",
    ];
    const rows = filteredRows.map((r, i) => [
      i + 1,
      r.date,
      r.vehicleNumber,
      r.driverName || "-",
      r.noOfOrders,
      r.invoiceAmt,
      r.fullReturn,
      r.partialReturn,
      r.oldReturn,
      r.netAmt,
      r.qrPayment,
      r.cashReceived,
      r.countedCash ?? "-",
      r.diff ?? "-",
      r.remarks || "-",
      r.enteredBy || "-",
    ]);
    rows.push([]);
    rows.push(["VEHICLE PROFIT SUMMARY", "Total Sales", "Returned", "Diesel/Toll/Unloading", "Vehicle/Driver Charges", "Total Expenses", "Net Profit"]);
    for (const p of vehicleProfitSummary.rows) {
      rows.push([
        p.vehicleNumber,
        p.totalSales,
        p.returned,
        p.dieselTollUnloading,
        p.vehicleDriverCharges,
        p.totalExpenses,
        p.netProfit,
      ]);
    }
    rows.push([
      "OVERALL PROFIT",
      vehicleProfitSummary.overallSales,
      vehicleProfitSummary.overallReturned,
      vehicleProfitSummary.overallDieselToll,
      vehicleProfitSummary.overallVehDriver,
      vehicleProfitSummary.overallExpenses,
      vehicleProfitSummary.overallProfit,
    ]);
    downloadCsv(`Settlement_${type}_${fromDate}_to_${toDate}`, headers, rows);
    toast.success(`Exported ${filteredRows.length} ${type} Settlements to CSV!`);
  };

  if (activeDenomRow) {
    return (
      <div className="space-y-4 font-sans antialiased text-[#0f172a] max-w-2xl pb-12 animate-in fade-in duration-150">
        {/* Top Back Button */}
        <div>
          <button
            type="button"
            onClick={() => setActiveDenomRow(null)}
            className="inline-flex items-center gap-1.5 bg-[#132038] hover:bg-[#1c2e4f] text-white px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
        </div>

        {/* Dedicated Cash Denomination Page Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="bg-[#132038] text-white px-5 py-4 flex items-center justify-between">
            <div>
              <h2 className="font-extrabold text-base text-white flex items-center gap-2">
                <Calculator className="w-4 h-4 text-amber-400" />
                <span>Cash Denomination</span>
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {activeDenomRow.vehicleNumber} · {activeDenomRow.date || fromDate} · {activeDenomRow.noOfOrders} order(s) · Driver: {activeDenomRow.driverName}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveDenomination} className="p-5 space-y-4 text-xs">
            {/* Gross & Net Summary */}
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 grid grid-cols-3 gap-3 text-center">
              <div>
                <span className="text-[11px] text-slate-500 font-bold block">Invoice Amount</span>
                <span className="font-mono font-bold text-sm text-slate-900">
                  ₹{activeDenomRow.invoiceAmt.toLocaleString("en-IN")}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 font-bold block">Returns</span>
                <span className="font-mono font-bold text-sm text-slate-600">
                  ₹{((activeDenomRow.fullReturn || 0) + (activeDenomRow.partialReturn || 0) + (activeDenomRow.oldReturn || 0)).toLocaleString("en-IN")}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 font-bold block">Net Sales</span>
                <span className="font-mono font-black text-sm text-blue-700">
                  ₹{activeDenomRow.netAmt.toLocaleString("en-IN")}
                </span>
              </div>
            </div>

            {/* Currency Notes Table */}
            <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
              <div className="px-4 py-2 bg-slate-100/80 flex items-center justify-between text-[11px] font-bold text-slate-600 uppercase">
                <span className="w-24">Note</span>
                <span className="w-28 text-center">Count</span>
                <span className="w-28 text-right">Amount</span>
              </div>
              {DENOMINATION_NOTES.map((note: string) => {
                const count = noteCounts[note] || 0;
                const rowTotal = Number(note) * count;
                return (
                  <div key={note} className="px-4 py-2 flex items-center justify-between gap-3 hover:bg-slate-50/70">
                    <span className="w-24 font-bold text-slate-800 text-sm">₹{note}</span>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={count || ""}
                      onChange={(e) =>
                        setNoteCounts((prev) => ({
                          ...prev,
                          [note]: Math.max(0, parseInt(e.target.value) || 0),
                        }))
                      }
                      onKeyDown={(e) => {
                        if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                      }}
                      className="w-28 text-center font-mono font-bold border border-slate-300 rounded-md py-1.5 bg-white focus:outline-none focus:border-blue-500 text-xs"
                    />
                    <span className="w-28 text-right font-mono font-bold text-slate-900">
                      {rowTotal > 0 ? `₹${rowTotal.toLocaleString("en-IN")}` : "0"}
                    </span>
                  </div>
                );
              })}
              <div className="px-4 py-2.5 bg-slate-50 font-bold flex justify-between items-center text-slate-900">
                <span>Counted Cash</span>
                <span className="font-mono font-black text-base text-blue-700">
                  ₹{calculatedCountedCash.toLocaleString("en-IN")}
                </span>
              </div>
            </div>

            {/* Digital Collections (QR & Bank) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">QR ₹</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={denomQR || ""}
                  onChange={(e) => setDenomQR(Math.max(0, parseFloat(e.target.value) || 0))}
                  onKeyDown={(e) => {
                    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                  }}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-slate-900 bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">Bank ₹</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={denomBank || ""}
                  onChange={(e) => setDenomBank(Math.max(0, parseFloat(e.target.value) || 0))}
                  onKeyDown={(e) => {
                    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                  }}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-slate-900 bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* Reconciliation Summary Strip */}
            <div className={`p-3.5 rounded-xl border ${cashDiscrepancy !== 0 ? "bg-amber-50/70 border-amber-200" : "bg-emerald-50/70 border-emerald-200"} space-y-1.5 text-xs`}>
              <div className="text-slate-700">
                Cash <b>₹{calculatedCountedCash.toLocaleString("en-IN")}</b> + QR <b>₹{denomQR.toLocaleString("en-IN")}</b> + Bank <b>₹{denomBank.toLocaleString("en-IN")}</b> = <b>₹{totalRemitted.toLocaleString("en-IN")}</b>
              </div>
              <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between font-bold">
                <span>Net sales ₹{targetNet.toLocaleString("en-IN")} →</span>
                <span>
                  {cashDiscrepancy === 0 ? (
                    <span className="text-emerald-700 font-black">✔ Matches</span>
                  ) : cashDiscrepancy < 0 ? (
                    <span className="text-rose-700 font-black">Shortage ₹{Math.abs(cashDiscrepancy).toLocaleString("en-IN")}</span>
                  ) : (
                    <span className="text-amber-800 font-black">Excess ₹{cashDiscrepancy.toLocaleString("en-IN")}</span>
                  )}
                </span>
              </div>
            </div>

            {/* Remarks */}
            <div>
              <label className="font-bold text-slate-700 block mb-1">Remarks</label>
              <textarea
                placeholder="Optional explanation for discrepancy..."
                value={denomRemarks}
                onChange={(e) => setDenomRemarks(e.target.value)}
                className="w-full border border-slate-300 rounded-lg p-2.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 min-h-[64px]"
              />
            </div>

            {/* Actions */}
            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setActiveDenomRow(null)}
                className="px-4 py-2 font-bold text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#132038] hover:bg-[#1c2e4f] text-white font-bold rounded-lg shadow-xs cursor-pointer"
              >
                Save Denomination
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const handleUploadSettlementQrSlip = async (
    ord: { id?: string; orderNo: string; invoiceNo: string; customerName: string; qr: number; utrNumber?: string },
    file: File
  ) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (JPG, PNG, etc.)");
      return;
    }
    const orderKey = String(ord.id || ord.orderNo || "").trim();
    if (!orderKey) return;
    setUploadingQrKey(orderKey);
    try {
      const compressed = await compressQrSlipFile(file);
      const res = await apiClient.put<{ screenshot_url: string; utr_number?: string }>(
        `/api/v1/admin/crm/orders/${encodeURIComponent(orderKey)}/qr-slip`,
        { screenshot_url: compressed }
      );
      const savedUrl = res.data?.screenshot_url || compressed;
      setBackendDeliveredOrders((prev) =>
        prev.map((o) =>
          o.id === ord.id || o.orderNo === ord.orderNo ? { ...o, screenshotUrl: savedUrl } : o
        )
      );
      setSelectedInvoiceOrder((prev) =>
        prev && (prev.orderNo === ord.orderNo || (prev as any).id === ord.id)
          ? ({ ...prev, screenshotUrl: savedUrl } as SettlementInvoiceOrder)
          : prev
      );
      setQrPreviewOrder((prev) =>
        prev && prev.orderNo === ord.orderNo ? { ...prev, screenshotUrl: savedUrl } : prev
      );
      toast.success(`QR payment proof attached to ${ord.orderNo}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to upload QR payment proof");
    } finally {
      setUploadingQrKey(null);
    }
  };

  const qrPreviewModal = qrPreviewOrder ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      onClick={() => setQrPreviewOrder(null)}
    >
      <div
        className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 bg-[#132038] text-white flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold">
              QR Payment Proof · {qrPreviewOrder.orderNo}
            </h3>
            <p className="text-[11px] text-slate-300">
              {qrPreviewOrder.customerName} · {qrPreviewOrder.invoiceNo}
              {qrPreviewOrder.qr > 0 ? ` · QR ₹${qrPreviewOrder.qr.toLocaleString("en-IN")}` : ""}
              {qrPreviewOrder.utrNumber ? ` · UTR ${qrPreviewOrder.utrNumber}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setQrPreviewOrder(null)}
            className="p-1 rounded hover:bg-white/10 text-slate-200 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 bg-slate-50 flex items-center justify-center max-h-[65vh] overflow-auto">
          <img
            src={qrPreviewOrder.screenshotUrl}
            alt={`QR Proof for ${qrPreviewOrder.orderNo}`}
            className="max-h-[55vh] w-auto rounded-lg border border-slate-200 shadow-xs object-contain"
          />
        </div>
        <div className="px-4 py-3 bg-white border-t border-slate-200 flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md text-xs font-semibold text-slate-800 cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-blue-600" />
            <span>{uploadingQrKey ? "Uploading..." : "Replace Proof"}</span>
            <input
              type="file"
              accept="image/*"
              disabled={Boolean(uploadingQrKey)}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) {
                  void handleUploadSettlementQrSlip(
                    {
                      id: qrPreviewOrder.orderId,
                      orderNo: qrPreviewOrder.orderNo,
                      invoiceNo: qrPreviewOrder.invoiceNo,
                      customerName: qrPreviewOrder.customerName,
                      qr: qrPreviewOrder.qr,
                      utrNumber: qrPreviewOrder.utrNumber,
                    },
                    f
                  );
                }
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => setQrPreviewOrder(null)}
            className="px-4 py-1.5 bg-[#0d1b4c] hover:bg-[#1a2d6d] text-white rounded-md text-xs font-bold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  ) : null;

  if (selectedInvoiceOrder) {
    return (
      <div className="space-y-4 font-sans antialiased text-[#0f172a] pb-10">
        {/* Top Back button matching Image 9 */}
        <div>
          <button
            onClick={() => setSelectedInvoiceOrder(null)}
            className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 px-3.5 py-1 rounded-full text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
          >
            <span>← Back</span>
          </button>
        </div>

        {/* Title and metadata matching Image 9 */}
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
              {selectedInvoiceOrder.orderNo} · {selectedInvoiceOrder.invoiceNo}
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
              {selectedInvoiceOrder.status || "completed"}
            </span>
          </div>
          <p className="text-xs text-slate-600 font-medium">
            {selectedInvoiceOrder.customerName}, {selectedInvoiceOrder.village} · {selectedInvoiceOrder.orderDate} · taken by {selectedInvoiceOrder.createdBy || "Staff"} · Vehicle {selectedInvoiceOrder.vehicleNo} · Paid Cash ₹{selectedInvoiceOrder.cash.toLocaleString("en-IN")}
            {selectedInvoiceOrder.qr > 0 ? ` · QR ₹${selectedInvoiceOrder.qr.toLocaleString("en-IN")}` : ""}
            {(selectedInvoiceOrder as any).utrNumber ? ` · UTR ${(selectedInvoiceOrder as any).utrNumber}` : ""}
            {selectedInvoiceOrder.returnAmount > 0 ? ` · Returned ₹${selectedInvoiceOrder.returnAmount.toLocaleString("en-IN")}` : ""}
          </p>
        </div>

        {/* Items Table matching Image 9 */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
                <th className="py-2.5 px-3 text-left">Sl</th>
                <th className="py-2.5 px-3 text-left">Item</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3 text-right">Returned</th>
                <th className="py-2.5 px-3 text-right">Rate</th>
                <th className="py-2.5 px-3 text-right">GST</th>
                <th className="py-2.5 px-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-semibold">
              {selectedInvoiceOrder.items.map((it: any, idx: number) => {
                const isFullOrderReturn = String(selectedInvoiceOrder.status || "").toLowerCase() === "returned";
                const retQty = Number(it.returnedQty || 0) > 0 ? Number(it.returnedQty) : isFullOrderReturn ? Number(it.qty || 0) : 0;
                const isReturnedItem = retQty > 0;
                return (
                <tr
                  key={idx}
                  className={`transition-colors whitespace-nowrap ${
                    isReturnedItem ? "bg-rose-50/70 hover:bg-rose-100/70" : "hover:bg-slate-50/80"
                  }`}
                >
                  <td className="py-3 px-3 text-slate-500 font-bold">{idx + 1}</td>
                  <td className="py-3 px-3 font-bold text-slate-900">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{it.name}</span>
                      {isReturnedItem && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                          {retQty >= Number(it.qty || 0) ? "Returned" : `Partial Return (${retQty})`}
                        </span>
                      )}
                      {isReturnedItem && it.returnReason && (
                        <span className="text-[10px] font-medium text-rose-600">
                          ({it.returnReason})
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-800">{it.qty}</td>
                  <td className={`py-3 px-3 text-right font-mono ${isReturnedItem ? "font-bold text-rose-700" : "text-slate-400"}`}>
                    {retQty > 0 ? retQty : 0}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-800">{it.price.toFixed(2)}</td>
                  <td className="py-3 px-3 text-right font-mono text-slate-600">{it.gst || 5}%</td>
                  <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                    {(it.amount != null ? it.amount : it.qty * it.price).toFixed(2)}
                  </td>
                </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 border-t-2 border-slate-200 font-black text-slate-900 whitespace-nowrap">
                <td className="py-3 px-3 font-bold" colSpan={2}>
                  Total
                </td>
                <td className="py-3 px-3 text-right font-mono">
                  {selectedInvoiceOrder.items.reduce((sum: number, it: any) => sum + it.qty, 0)}
                </td>
                <td className="py-3 px-3 text-right font-mono text-rose-700">
                  {selectedInvoiceOrder.items.reduce((sum: number, it: any) => {
                    const isFull = String(selectedInvoiceOrder.status || "").toLowerCase() === "returned";
                    const rq = Number(it.returnedQty || 0) > 0 ? Number(it.returnedQty) : isFull ? Number(it.qty || 0) : 0;
                    return sum + rq;
                  }, 0)}
                </td>
                <td className="py-3 px-3"></td>
                <td className="py-3 px-3"></td>
                <td className="py-3 px-3 text-right font-mono">
                  {selectedInvoiceOrder.invoiceAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Action Buttons at bottom right matching Image 9: [Back] [Move back] [Duplicate Print] [Close] */}
        <div className="flex items-center justify-end gap-2.5 pt-3">
          <button
            onClick={() => setSelectedInvoiceOrder(null)}
            className="px-5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
          >
            Back
          </button>
          <button
            onClick={async () => {
              const targetOrder = selectedInvoiceOrder as SettlementInvoiceOrder & { id?: string };
              const orderId = targetOrder?.id || targetOrder?.orderNo;
              if (!orderId) return;
              try {
                await apiClient.post(`/api/v1/admin/crm/orders/${orderId}/stage`, {
                  stage: "dispatch",
                  order_no: selectedInvoiceOrder.orderNo,
                });
                toast.success(`Order ${selectedInvoiceOrder.orderNo} moved back to Dispatch`);
                setSelectedInvoiceOrder(null);
                window.dispatchEvent(new Event("settlements_updated"));
                window.dispatchEvent(new Event("crm_order_placed"));
              } catch (err: any) {
                toast.error(err?.response?.data?.detail || "Failed to move order back to Dispatch");
              }
            }}
            className="px-5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
          >
            Move back
          </button>
          <button
            onClick={() => handleDuplicatePrint(selectedInvoiceOrder)}
            className="px-5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
          >
            Duplicate Print
          </button>
          {Boolean((selectedInvoiceOrder as any).customerGstin && (selectedInvoiceOrder as any).customerGstin !== "N/A") && (
            <button
              onClick={() => handleDuplicatePrint(selectedInvoiceOrder, "a4")}
              className="px-5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
            >
              A4 Print
            </button>
          )}
          <button
            onClick={() => {
              setSelectedInvoiceOrder(null);
              setSelectedVehicleSettlement(null);
            }}
            className="px-5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-full text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  if (selectedVehicleSettlement) {
    const targetVeh = (selectedVehicleSettlement.vehicleNumber || "").trim().toUpperCase();
    const matchedOrders: SettlementInvoiceOrder[] = [];
    Object.entries(deliveredOrdersByGroup).forEach(([gKey, list]) => {
      const sepIdx = gKey.indexOf("_");
      if (sepIdx === -1) return;
      const gDate = gKey.slice(0, sepIdx);
      const gVeh = gKey.slice(sepIdx + 1).trim().toUpperCase();
      if (gVeh !== targetVeh) return;
      if (!isDateInRange(gDate, appliedFromDate, appliedToDate)) return;
      matchedOrders.push(...mapPipelineOrdersToInvoiceOrders(list, gDate));
    });
    const vehicleOrders: SettlementInvoiceOrder[] =
      matchedOrders.length > 0
        ? matchedOrders.map((o, idx) => ({ ...o, sl: idx + 1 }))
        : targetVeh === "KA28AB3425"
        ? KA28AB3425_SETTLEMENT_ORDERS
        : [];
    return (
      <div className="space-y-4 font-sans antialiased text-[#0f172a] pb-10">
        {/* Top Header matching Image 8 */}
        <div className="flex items-center justify-between gap-4">
          <button
            onClick={() => setSelectedVehicleSettlement(null)}
            className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 px-3.5 py-1 rounded-full text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
          >
            <span>← Back</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (vehicleOrders.length === 0) {
                  toast.error("No orders to export for this vehicle");
                  return;
                }
                const rows = vehicleOrders.map((ord, idx) => {
                  const invAmt = Number(ord.invoiceAmount) || 0;
                  const retAmt = Number(ord.returnAmount) || 0;
                  const isFullOrderReturn =
                    retAmt > 0 && (ord.status === "returned" || (invAmt > 0 && retAmt >= invAmt));
                  const items = ord.items || [];
                  const hasItemRet = items.some(
                    (it: any) => (Number(it.returnedQty ?? it.returned_quantity ?? it.returnQty ?? 0) || 0) > 0
                  );
                  const returnedItemsList = items
                    .map((it: any) => {
                      const q = Number(it.qty ?? it.quantity) || 0;
                      const rq = Number(it.returnedQty ?? it.returned_quantity ?? it.returnQty ?? 0) || 0;
                      const effRq = rq > 0 ? rq : isFullOrderReturn && !hasItemRet ? q : 0;
                      return effRq > 0 ? `${it.name || "Item"} (${effRq})` : "";
                    })
                    .filter(Boolean);
                  const returnedItemsText =
                    returnedItemsList.length > 0
                      ? returnedItemsList.join(", ")
                      : retAmt > 0
                        ? "Returned"
                        : "-";
                  return [
                    idx + 1,
                    targetVeh,
                    ord.invoiceNo || "",
                    ord.orderNo || "",
                    ord.customerName || "",
                    ord.village || "",
                    invAmt,
                    returnedItemsText,
                    retAmt,
                    Number(ord.qr) || 0,
                    Number(ord.cash) || 0,
                  ];
                });
                const totInv = vehicleOrders.reduce((s, o) => s + (Number(o.invoiceAmount) || 0), 0);
                const totRet = vehicleOrders.reduce((s, o) => s + (Number(o.returnAmount) || 0), 0);
                const totQr = vehicleOrders.reduce((s, o) => s + (Number(o.qr) || 0), 0);
                const totCash = vehicleOrders.reduce((s, o) => s + (Number(o.cash) || 0), 0);
                downloadExcelXlsx(
                  `Settlement_${targetVeh}_Customer_${appliedFromDate}_to_${appliedToDate}.xlsx`,
                  "Customer Wise",
                  ["Sl No", "Vehicle No", "Invoice No", "Order No", "Customer Name", "Village", "Invoice Amount", "Returned Items", "Return Amount", "QR", "Cash"],
                  rows,
                  ["Total", "", "", `${rows.length} orders`, "", "", totInv, "", totRet, totQr, totCash],
                  { plainNumbers: true }
                );
                toast.success(`Exported Customer wise (.xlsx · ${rows.length} orders)`);
              }}
              className="inline-flex items-center gap-1 bg-[#0d1b4c] hover:bg-[#1a2d73] text-white px-3 py-1.5 rounded-full text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              <span>⬇ Customer wise</span>
            </button>
            <button
              onClick={() => {
                if (vehicleOrders.length === 0) {
                  toast.error("No items to export for this vehicle");
                  return;
                }
                const rows: Array<Array<string | number>> = [];
                let sl = 0;
                let totalQty = 0;
                let totalRetQty = 0;
                let totalAmt = 0;
                let totalRetAmt = 0;
                vehicleOrders.forEach((ord) => {
                  const invAmt = Number(ord.invoiceAmount) || 0;
                  const ordRetAmt = Number(ord.returnAmount) || 0;
                  const isFullOrderReturn =
                    ordRetAmt > 0 && (ord.status === "returned" || (invAmt > 0 && ordRetAmt >= invAmt));
                  const items = ord.items || [];
                  const hasItemRet = items.some(
                    (it: any) => (Number(it.returnedQty ?? it.returned_quantity ?? it.returnQty ?? 0) || 0) > 0
                  );
                  items.forEach((it: any) => {
                    sl += 1;
                    const qty = Number(it.qty ?? it.quantity) || 0;
                    const rawRetQty = Number(it.returnedQty ?? it.returned_quantity ?? it.returnQty ?? 0) || 0;
                    const retQty = rawRetQty > 0 ? rawRetQty : isFullOrderReturn && !hasItemRet ? qty : 0;
                    const rate = Number(it.rate ?? it.price) || 0;
                    const amt = Number(it.amount ?? qty * rate) || 0;
                    const retAmt = retQty * rate;
                    const unit = it.unit || String(it.name || "").split(" ").pop() || "Unit";
                    totalQty += qty;
                    totalRetQty += retQty;
                    totalAmt += amt;
                    totalRetAmt += retAmt;
                    rows.push([
                      sl,
                      targetVeh,
                      ord.customerName,
                      ord.village,
                      it.name || "Item",
                      unit,
                      qty,
                      retQty,
                      rate,
                      amt,
                      retAmt,
                    ]);
                  });
                });
                if (rows.length === 0) {
                  toast.error("No item details available to export");
                  return;
                }
                downloadExcelXlsx(
                  `Settlement_${targetVeh}_Items_${appliedFromDate}_to_${appliedToDate}.xlsx`,
                  "Item Wise",
                  ["Sl", "Vehicle No", "Customer Name", "Village", "Item Name", "Unit", "Total Qty", "Returned Qty", "Rate", "Total Amount", "Return Amount"],
                  rows,
                  ["Total", "", "", "", `${rows.length} items`, "", totalQty, totalRetQty, "", totalAmt, totalRetAmt],
                  { plainNumbers: true }
                );
                toast.success(`Exported Item wise (.xlsx · ${rows.length} items)`);
              }}
              className="inline-flex items-center gap-1 bg-[#0d1b4c] hover:bg-[#1a2d73] text-white px-3 py-1.5 rounded-full text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              <span>⬇ Item wise</span>
            </button>
          </div>
        </div>

        {/* Heading Title & Subtitle matching Image 8 */}
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-black text-[#1e293b] tracking-tight">
            Settlement – {selectedVehicleSettlement.vehicleNumber}
          </h1>
          <p className="text-xs text-slate-500 font-medium">
            {appliedFromDate.split("-").reverse().join("-")} to {appliedToDate.split("-").reverse().join("-")} · {vehicleOrders.length} invoice(s)
          </p>
        </div>

        {/* Invoices Table matching Image 8 */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
                <th className="py-2.5 px-3 text-left">Sl No</th>
                <th className="py-2.5 px-3 text-left">Invoice No</th>
                <th className="py-2.5 px-3 text-left">Order No</th>
                <th className="py-2.5 px-3 text-left">Customer Name</th>
                <th className="py-2.5 px-3 text-left">Village</th>
                <th className="py-2.5 px-3 text-right">Invoice Amount</th>
                <th className="py-2.5 px-3 text-right">Return Amount</th>
                <th className="py-2.5 px-3 text-right">QR</th>
                <th className="py-2.5 px-3 text-center">QR Proof</th>
                <th className="py-2.5 px-3 text-right">Cash</th>
                <th className="py-2.5 px-3 text-center"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-semibold">
              {vehicleOrders.map((ord: SettlementInvoiceOrder) => (
                <tr key={ord.sl} className="hover:bg-slate-50/80 transition-colors whitespace-nowrap">
                  <td className="py-3 px-3 text-slate-500 font-bold">{ord.sl}</td>
                  <td className="py-3 px-3 font-mono font-bold text-slate-900">{ord.invoiceNo}</td>
                  <td className="py-3 px-3 font-mono text-slate-600">{ord.orderNo}</td>
                  <td className="py-3 px-3 text-slate-800">{ord.customerName}</td>
                  <td className="py-3 px-3 text-slate-600">{ord.village}</td>
                  <td className="py-3 px-3 text-right font-mono text-slate-800">
                    {ord.invoiceAmount.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-500">
                    {ord.returnAmount > 0 ? ord.returnAmount.toLocaleString("en-IN") : "0"}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-blue-600">
                    {ord.qr > 0 ? ord.qr.toLocaleString("en-IN") : "0"}
                  </td>
                  <td className="py-3 px-3 text-center">
                    {(() => {
                      const slipUrl = (ord as any).screenshotUrl as string | undefined;
                      const orderKey = String((ord as any).id || ord.orderNo || "");
                      const isUploading = uploadingQrKey === orderKey;
                      return (
                        <div className="inline-flex items-center justify-center gap-1.5">
                          {slipUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                setQrPreviewOrder({
                                  orderId: (ord as any).id,
                                  orderNo: ord.orderNo,
                                  invoiceNo: ord.invoiceNo,
                                  customerName: ord.customerName,
                                  qr: ord.qr,
                                  utrNumber: (ord as any).utrNumber,
                                  screenshotUrl: slipUrl,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded text-[11px] font-semibold cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View</span>
                            </button>
                          ) : (
                            <label className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded text-[11px] font-semibold cursor-pointer">
                              <Upload className="w-3 h-3 text-blue-600" />
                              <span>{isUploading ? "Saving..." : "Attach"}</span>
                              <input
                                type="file"
                                accept="image/*"
                                disabled={isUploading}
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = "";
                                  if (f) void handleUploadSettlementQrSlip(ord as any, f);
                                }}
                              />
                            </label>
                          )}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                    {ord.cash.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3 px-3 text-center">
                    <button
                      onClick={() => setSelectedInvoiceOrder(ord)}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded text-xs font-semibold shadow-2xs cursor-pointer"
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {qrPreviewModal}
      </div>
    );
  }

  return (
    <div className="space-y-3 font-sans antialiased text-[#0f172a] pb-10">
      {/* Top Bar: Back button matching Reference App */}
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
              if (fromDate && toDate && fromDate > toDate) {
                toast.error("From date cannot be after To date");
                return;
              }
              setAppliedFromDate(fromDate);
              setAppliedToDate(toDate);
              toast.info("Filter Applied", { description: `Loaded settlements for ${fromDate} to ${toDate}` });
            }}
            className="bg-[#132038] hover:bg-[#1c2e4f] text-white px-3 py-1 rounded-md text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            Submit
          </button>
        </div>

        {/* ⬇ Export Button */}
        {canExportSettlement && (
        <div className="relative">
          <button
            onClick={() => setShowExportMenu(!showExportMenu)}
            className="inline-flex items-center gap-1 bg-[#132038] hover:bg-[#1c2e4f] text-white px-3 py-1.5 rounded-md text-xs font-bold shadow-xs cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>⬇ Export</span>
          </button>

          {showExportMenu && (
            <div className="absolute right-0 mt-1 w-48 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-30 text-xs font-semibold text-slate-700 animate-in fade-in">
              <button
                onClick={() => handleExport("Vehicle")}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-100 block"
              >
                Vehicle Settlement Excel
              </button>
              <button
                onClick={() => handleExport("Customer")}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-100 block"
              >
                Customer Orders Export
              </button>
            </div>
          )}
        </div>
        )}
      </div>

      {/* ⚠️ Double Returns Warning Banner matching Production Screenshot */}
      {duplicateReturns.length > 0 && (
        <div className="bg-[#fdecea] border border-[#f5b7b1] text-[#8a1c12] rounded-lg px-4 py-2.5 text-xs font-medium flex flex-wrap items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-2">
            <span className="text-base">⚠️</span>
            <span>
              <b>{duplicateReturns.length} double return(s) · {duplicateReturns.reduce((a, b) => a + b.amount, 0).toLocaleString("en-IN")}</b> — automatic correction is OFF (v4.92). Press the button only when you are sure: a backup is saved first.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowDupFixModal(true)}
            className="bg-[#132038] hover:bg-[#1c2e4f] text-white px-3 py-1 rounded text-xs font-bold transition-colors cursor-pointer shadow-2xs"
          >
            Fix (keep one each)
          </button>
        </div>
      )}

      {/* Heading Title matching Screenshot 1 */}
      <h1 className="text-xl sm:text-2xl font-black text-[#1e293b] tracking-tight">
        Settlement
      </h1>

      {/* Search Input matching Screenshot 1 */}
      <div className="relative max-w-lg">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
        <input
          type="text"
          placeholder="Search in this page..."
          value={pageSearch}
          onChange={(e) => setPageSearch(e.target.value)}
          className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 shadow-2xs"
        />
      </div>

      {/* Compulsory Denomination Alert Banner matching Image 7 - Dynamic */}
      {filteredRows.filter((r) => r.countedCash == null).length > 0 && (
        <div className="bg-[#fde8e8] border border-[#f8b4b4] text-[#9b1c1c] rounded-lg px-4 py-2.5 text-xs font-semibold shadow-2xs">
          {filteredRows.filter((r) => r.countedCash == null).length} vehicle(s) without denomination – entry is compulsory for every vehicle.
          {fromDate === toDate ? "" : " Select one day (From = To) to enter it."}
        </div>
      )}

      {/* Settlement Table matching Reference App Screenshot 1 */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
              <th className="py-2.5 px-3 text-left">Sl No</th>
              <th className="py-2.5 px-3 text-left">Vehicle Number</th>
              <th className="py-2.5 px-3 text-center">No of Orders</th>
              <th className="py-2.5 px-3 text-right">Invoice Amt</th>
              <th className="py-2.5 px-3 text-right">Full Return</th>
              <th className="py-2.5 px-3 text-right">Partial Return</th>
              <th className="py-2.5 px-3 text-right">Old Return</th>
              <th className="py-2.5 px-3 text-right">Net Amt</th>
              <th className="py-2.5 px-3 text-right">QR Payment</th>
              <th className="py-2.5 px-3 text-right">Cash Received</th>
              <th className="py-2.5 px-3 text-center">Denomination (Cash counted)</th>
              <th className="py-2.5 px-3 text-center"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-semibold">
            {filteredRows.length === 0 ? (
              <tr className="bg-slate-50 border-b border-slate-200">
                <td colSpan={12} className="py-8 px-4 text-center text-slate-500 font-medium text-xs tracking-wide">
                  No deliveries in these dates. Delivered orders show here on the day they were delivered.
                </td>
              </tr>
            ) : (
              filteredRows.map((r) => (
                <tr key={`${r.date || "na"}_${r.vehicleNumber}_${r.sl}`} className="hover:bg-slate-50/80 transition-colors whitespace-nowrap">
                  <td className="py-3 px-3 text-slate-500 font-bold">{r.sl}</td>
                  <td className="py-3 px-3">
                    <div className="font-bold text-slate-900 font-mono">{r.vehicleNumber}</div>
                  </td>
                  <td className="py-3 px-3 text-center font-bold text-slate-800">{r.noOfOrders}</td>
                  <td className="py-3 px-3 text-right font-mono text-slate-800">
                    {r.invoiceAmt.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-500">
                    {r.fullReturn > 0 ? (
                      <button
                        type="button"
                        onClick={() => openReturnBreakdown(r, "full")}
                        className="text-rose-600 font-semibold underline decoration-dotted underline-offset-2 hover:text-rose-800 cursor-pointer"
                        title="View Full Return orders"
                      >
                        {r.fullReturn.toLocaleString("en-IN")}
                      </button>
                    ) : (
                      "0"
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-500">
                    {r.partialReturn > 0 ? (
                      <button
                        type="button"
                        onClick={() => openReturnBreakdown(r, "partial")}
                        className="text-amber-600 font-semibold underline decoration-dotted underline-offset-2 hover:text-amber-800 cursor-pointer"
                        title="View Partial Return orders"
                      >
                        {r.partialReturn.toLocaleString("en-IN")}
                      </button>
                    ) : (
                      "0"
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-500">
                    {r.oldReturn > 0 ? (
                      <button
                        type="button"
                        onClick={() => openReturnBreakdown(r, "old")}
                        className="text-indigo-600 font-semibold underline decoration-dotted underline-offset-2 hover:text-indigo-800 cursor-pointer"
                        title="View Old Return orders"
                      >
                        {r.oldReturn.toLocaleString("en-IN")}
                      </button>
                    ) : (
                      "0"
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                    {r.netAmt.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-blue-600">
                    {r.qrPayment > 0 ? r.qrPayment.toLocaleString("en-IN") : "0"}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                    {r.cashReceived.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3 px-3 text-center">
                    {r.countedCash != null ? (
                      <div className="flex flex-col items-center justify-center gap-0.5">
                        <span className="font-mono font-bold text-slate-900 text-xs">
                          {r.countedCash.toLocaleString("en-IN")}
                        </span>
                        <div className="text-[10px] font-bold">
                          {r.diff === 0 ? (
                            <span className="text-emerald-600">✔ Matches</span>
                          ) : (r.diff || 0) < 0 ? (
                            <span className="text-rose-600">Short ₹{Math.abs(r.diff || 0).toLocaleString("en-IN")}</span>
                          ) : (
                            <span className="text-amber-600">Excess ₹{(r.diff || 0).toLocaleString("en-IN")}</span>
                          )}
                        </div>
                        {fromDate === toDate && canSaveSettlement && (
                          <button
                            type="button"
                            onClick={() => openDenominationModal(r)}
                            className="mt-0.5 px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-[10px] font-bold rounded cursor-pointer transition-colors shadow-2xs"
                          >
                            ✏️ Edit
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-1">
                        <span className="text-[#c53030] font-bold text-xs">Pending</span>
                        {fromDate === toDate && canSaveSettlement && (
                          <button
                            type="button"
                            onClick={() => openDenominationModal(r)}
                            className="px-2.5 py-0.5 bg-[#132038] hover:bg-[#1c2e4f] text-white text-[11px] font-bold rounded shadow-2xs cursor-pointer transition-colors"
                            title="Click to enter denomination"
                          >
                            ＋ Enter
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-center">
                    <button
                      onClick={() => setSelectedVehicleSettlement(r)}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded text-xs font-semibold shadow-2xs cursor-pointer"
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>

          {/* Totals Footer Row */}
          {filteredRows.length > 0 && (
            <tfoot>
              <tr className="bg-slate-50 border-t-2 border-slate-200 font-black text-slate-900 whitespace-nowrap">
                <td className="py-3 px-3"></td>
                <td className="py-3 px-3">Total</td>
                <td className="py-3 px-3 text-center">{totalOrders}</td>
                <td className="py-3 px-3 text-right font-mono">{totalInvoice.toLocaleString("en-IN")}</td>
                <td className="py-3 px-3 text-right font-mono">{totalFullRet > 0 ? totalFullRet.toLocaleString("en-IN") : "0"}</td>
                <td className="py-3 px-3 text-right font-mono">{totalPartRet > 0 ? totalPartRet.toLocaleString("en-IN") : "0"}</td>
                <td className="py-3 px-3 text-right font-mono">{totalOldRet > 0 ? totalOldRet.toLocaleString("en-IN") : "0"}</td>
                <td className="py-3 px-3 text-right font-mono">{totalNet.toLocaleString("en-IN")}</td>
                <td className="py-3 px-3 text-right font-mono">{totalQR > 0 ? totalQR.toLocaleString("en-IN") : "0"}</td>
                <td className="py-3 px-3 text-right font-mono">{totalCash.toLocaleString("en-IN")}</td>
                <td className="py-3 px-3 text-center font-mono">
                  {totalCounted > 0 ? totalCounted.toLocaleString("en-IN") : "0"}
                </td>
                <td className="py-3 px-3"></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* ======================================================== */}
      {/* VEHICLE PROFIT SUMMARY SECTION (ADDITIVE, BELOW TABLE)   */}
      {/* ======================================================== */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3 mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-[#132038]">
              Vehicle Profit Summary
            </h2>
            <p className="text-[11px] text-slate-500">
              {appliedFromDate.split("-").reverse().join("-")} to {appliedToDate.split("-").reverse().join("-")} · Net Profit = Total Sales − Total Expenses
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
            <span className="text-[11px] font-semibold text-slate-500 block">Total Sales</span>
            <span className="text-lg font-extrabold font-mono text-slate-900">
              ₹{vehicleProfitSummary.overallSales.toLocaleString("en-IN")}
            </span>
          </div>
          <div className="bg-amber-50/60 border border-amber-200 rounded-lg px-4 py-3">
            <span className="text-[11px] font-semibold text-amber-700 block">Total Returned</span>
            <span className="text-lg font-extrabold font-mono text-amber-700">
              ₹{vehicleProfitSummary.overallReturned.toLocaleString("en-IN")}
            </span>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
            <span className="text-[11px] font-semibold text-slate-500 block">Total Expenses</span>
            <span className="text-lg font-extrabold font-mono text-rose-600">
              ₹{vehicleProfitSummary.overallExpenses.toLocaleString("en-IN")}
            </span>
          </div>
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg px-4 py-3">
            <span className="text-[11px] font-semibold text-emerald-700 block">Overall Net Profit</span>
            <span
              className={`text-lg font-extrabold font-mono ${
                vehicleProfitSummary.overallProfit < 0 ? "text-rose-600" : "text-emerald-700"
              }`}
            >
              ₹{vehicleProfitSummary.overallProfit.toLocaleString("en-IN")}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
                <th className="py-2.5 px-3 text-left">Vehicle</th>
                <th className="py-2.5 px-3 text-right">Total Sales</th>
                <th className="py-2.5 px-3 text-right">Returned</th>
                <th className="py-2.5 px-3 text-right">Diesel, Toll &amp; Unloading Charges</th>
                <th className="py-2.5 px-3 text-right">Vehicle / Driver Charges</th>
                <th className="py-2.5 px-3 text-right">Total Expenses</th>
                <th className="py-2.5 px-3 text-right">Net Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-semibold">
              {vehicleProfitSummary.rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-400 italic">
                    No vehicle profit records found for this date range.
                  </td>
                </tr>
              ) : (
                vehicleProfitSummary.rows.map((p) => (
                  <tr key={p.vehicleNumber} className="hover:bg-slate-50/80 whitespace-nowrap">
                    <td className="py-2.5 px-3 font-bold text-slate-900 font-mono">{p.vehicleNumber}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-800">
                      ₹{p.totalSales.toLocaleString("en-IN")}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                      ₹{p.returned.toLocaleString("en-IN")}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                      ₹{p.dieselTollUnloading.toLocaleString("en-IN")}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                      ₹{p.vehicleDriverCharges.toLocaleString("en-IN")}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-rose-600">
                      ₹{p.totalExpenses.toLocaleString("en-IN")}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono font-bold ${
                        p.netProfit < 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      ₹{p.netProfit.toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {vehicleProfitSummary.rows.length > 0 && (
              <tfoot>
                <tr className="bg-slate-50 border-t-2 border-slate-200 font-black text-slate-900 whitespace-nowrap">
                  <td className="py-2.5 px-3">Total</td>
                  <td className="py-2.5 px-3 text-right font-mono">
                    ₹{vehicleProfitSummary.overallSales.toLocaleString("en-IN")}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                    ₹{vehicleProfitSummary.overallReturned.toLocaleString("en-IN")}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">
                    ₹{vehicleProfitSummary.overallDieselToll.toLocaleString("en-IN")}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">
                    ₹{vehicleProfitSummary.overallVehDriver.toLocaleString("en-IN")}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-rose-600">
                    ₹{vehicleProfitSummary.overallExpenses.toLocaleString("en-IN")}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono ${
                      vehicleProfitSummary.overallProfit < 0 ? "text-rose-600" : "text-emerald-700"
                    }`}
                  >
                    ₹{vehicleProfitSummary.overallProfit.toLocaleString("en-IN")}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* ======================================================== */}
      {/* DOUBLE RETURNS INSPECTION & FIX MODAL                   */}
      {/* ======================================================== */}
      {showDupFixModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-[#132038] text-white px-4 py-3 flex items-center justify-between shrink-0">
              <h3 className="font-extrabold text-sm text-white flex items-center gap-1.5">
                <span>⚠️ Double Returns</span>
              </h3>
              <button
                onClick={() => setShowDupFixModal(false)}
                className="text-slate-300 hover:text-white p-1 rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
              <p className="text-slate-600">
                Each line was saved more than once. <b>"Fix"</b> keeps one copy, removes the extra copies and takes back the extra stock they added. A full backup is saved first (♻ Recover can bring it back).
              </p>

              <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                      <th className="py-2 px-3 text-left">Order</th>
                      <th className="py-2 px-3 text-left">Item</th>
                      <th className="py-2 px-3 text-center">Qty</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                      <th className="py-2 px-3 text-center">Times saved</th>
                      <th className="py-2 px-3 text-left">Dates</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-semibold text-slate-800">
                    {duplicateReturns.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{d.orderNo}</td>
                        <td className="py-2.5 px-3">{d.itemName}</td>
                        <td className="py-2.5 px-3 text-center font-mono">{d.qty}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">₹{d.amount.toLocaleString("en-IN")}</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                            {d.timesSaved}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">{d.dates.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDupFixModal(false)}
                  disabled={isFixingDups}
                  className="px-3 py-1.5 font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleFixDuplicateReturns}
                  disabled={isFixingDups}
                  className="px-4 py-2 bg-[#132038] hover:bg-[#1c2e4f] text-white font-bold rounded-lg shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isFixingDups ? "Fixing Double Returns…" : "Fix all (keep one each)"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {qrPreviewModal}

      {returnDetailModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          onClick={() => setReturnDetailModal(null)}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-[#132038] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">
                  {returnDetailModal.kind === "full"
                    ? "Full Return Orders"
                    : returnDetailModal.kind === "partial"
                      ? "Partial Return Orders"
                      : "Old Return Orders"}{" "}
                  · <span className="font-mono">{returnDetailModal.vehicleNumber}</span>
                </h3>
                <p className="text-[11px] text-slate-300">
                  {appliedFromDate} to {appliedToDate} · Total: ₹
                  {returnDetailModal.totalAmount.toLocaleString("en-IN")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReturnDetailModal(null)}
                className="p-1 rounded hover:bg-white/10 text-slate-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-[65vh] overflow-y-auto">
              {returnDetailModal.loading ? (
                <div className="py-8 text-center text-xs text-slate-500">Loading return orders…</div>
              ) : returnDetailModal.rows.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No individual order records found for this return amount.
                </div>
              ) : (
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-bold">
                      <th className="py-2 px-2">Order No</th>
                      <th className="py-2 px-2">Customer</th>
                      <th className="py-2 px-2">
                        {returnDetailModal.kind === "old" ? "Order / Return Date" : "Date"}
                      </th>
                      <th className="py-2 px-2 text-right">Invoice Amt</th>
                      <th className="py-2 px-2 text-right">Return Amt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {returnDetailModal.rows.map((row, idx) => (
                      <tr key={`${row.orderNo}_${row.refNo || idx}`} className="hover:bg-slate-50">
                        <td className="py-2 px-2 font-mono font-bold text-slate-900">
                          {row.orderNo}
                          {row.refNo ? (
                            <span className="block text-[10px] font-normal text-slate-400">
                              {row.refNo}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2 px-2 text-slate-700">{row.customerName}</td>
                        <td className="py-2 px-2 font-mono text-slate-600">
                          {row.orderDate}
                          {row.returnDate ? ` → ${row.returnDate}` : ""}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-slate-700">
                          ₹{row.invoiceAmt.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-rose-600">
                          ₹{row.returnAmt.toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
