import { apiClient } from "@/lib/api/client";
import { useBranchStore } from "@/stores/branch.store";
export interface VendorRecord {
  id: number;
  name: string;
  gstin: string;
  ph: string;
  state: string;
  pan: string;
  addr: string;
  createdAt: string;
}

export interface PurchaseLine {
  skuId: number;
  skuName: string;
  qty: number;
  rateExclGst?: number;
  taxableValue?: number;
  gstPercent: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  netAmount?: number;
  grnPrice: number;
  expiryDate?: string;
  unloadingPerUnit?: number;
  landingCost?: number;
  sellPrice: number;
  lineTotal: number;
}

export interface PurchaseRecord {
  id: number;
  date: string;
  vendorId: number;
  vendorName: string;
  invoiceNo: string;
  totalItems: number;
  totalAmount: number;
  status: "approved" | "pending";
  att?: string;
  lines: PurchaseLine[];
  createdAt: string;
  taxableValue?: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  itemsNetAmount?: number;
  transportCharges?: number;
  roundUp?: number;
  unloadingTotal?: number;
  netLandingAmount?: number;
  isInterState?: boolean;
}

export interface PurchaseReturnLine {
  skuId: number;
  skuName: string;
  purchasedQty: number;
  returnedEarlier: number;
  inStock: number;
  canReturn: number;
  grnPrice: number;
  returnQty: number;
  reason: string;
  amount: number;
}

export interface DebitNoteRecord {
  id: number;
  date: string;
  debitNoteNo: string;
  vendorId: number;
  vendorName: string;
  invoiceNo: string;
  totalItems: number;
  amount: number;
  status: "approved" | "pending";
  lines: PurchaseReturnLine[];
}

export const INITIAL_VENDORS: VendorRecord[] = [];

export const INITIAL_PURCHASES: PurchaseRecord[] = [];

export const INITIAL_DEBIT_NOTES: DebitNoteRecord[] = [];

let memVendorsByBranch: Record<string, VendorRecord[]> = {};
let memPurchasesByBranch: Record<string, PurchaseRecord[]> = {};
let memDebitNotesByBranch: Record<string, DebitNoteRecord[]> = {};

function activeBranchKey(): string {
  return useBranchStore.getState().activeBranch?.id || "default";
}

export function getStoredVendors(): VendorRecord[] {
  return memVendorsByBranch[activeBranchKey()] || [];
}

export function saveStoredVendors(list: VendorRecord[]) {
  memVendorsByBranch[activeBranchKey()] = Array.isArray(list) ? list : [];
}

export function getStoredPurchases(): PurchaseRecord[] {
  return memPurchasesByBranch[activeBranchKey()] || [];
}

export function saveStoredPurchases(list: PurchaseRecord[]) {
  memPurchasesByBranch[activeBranchKey()] = Array.isArray(list) ? list : [];
}

export function getStoredDebitNotes(): DebitNoteRecord[] {
  const list = memDebitNotesByBranch[activeBranchKey()];
  if (list && list.length > 0) return list;
  return INITIAL_DEBIT_NOTES;
}

export function saveStoredDebitNotes(list: DebitNoteRecord[]) {
  memDebitNotesByBranch[activeBranchKey()] = Array.isArray(list) ? list : [];
}

export const STATE_CODE_MAP: Record<string, string> = {
  "29": "Karnataka",
  "27": "Maharashtra",
  "30": "Goa",
  "33": "Tamil Nadu",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "24": "Gujarat",
  "07": "Delhi",
};

export interface AutoPoItem {
  id: number;
  skuName: string;
  stock: number;
  min: number;
  soldPerDay: number;
  suggestedQty: number;
  vendorId: number;
  vendorName: string;
}

export const INITIAL_AUTO_PO: AutoPoItem[] = [];
export function getStoredAutoPo(): AutoPoItem[] {
  return [];
}

// ─── API-FIRST LOADERS ────────────────────────────────────────────────────────
import { fetchPurchases as _fetchPurchases, fetchSuppliers as _fetchSuppliers } from "@/lib/api/apiService";

export async function loadPurchasesFromApi(dateFrom?: string, dateTo?: string): Promise<PurchaseRecord[]> {
  const branchKey = activeBranchKey();
  const apiData = await _fetchPurchases(dateFrom, dateTo);
  const existingLocal = memPurchasesByBranch[branchKey] || [];
  const initialMap = new Map(INITIAL_PURCHASES.map((p) => [p.invoiceNo.trim().toUpperCase(), p]));
  const localMap = new Map(existingLocal.map((p) => [p.invoiceNo.trim().toUpperCase(), p]));

  const mapped: PurchaseRecord[] = apiData.map((p: any) => {
    const rawDate = p.po_date || p.date || p.created_at || new Date().toISOString().slice(0, 10);
    const isoDate = String(rawDate).slice(0, 10);
    const st = String(p.status || "").toLowerCase();
    const invNo = String(p.po_number || p.invoice_number || "—").trim().toUpperCase();
    const source = initialMap.get(invNo) || localMap.get(invNo);

    const isInterState = Boolean(source?.isInterState);

    const apiLines: PurchaseLine[] = (p.items || []).map((it: any) => {
      const qty = Number(it.quantity) || 0;
      const rateExcl = Number(it.unit_cost) || 0;
      const gstPct = Number(it.tax_rate) || 0;
      const taxable = Math.round(qty * rateExcl * 100) / 100;
      const totGst = Math.round(taxable * (gstPct / 100) * 100) / 100;
      const cgst = isInterState ? 0 : Math.round((totGst / 2) * 100) / 100;
      const sgst = isInterState ? 0 : Math.round((totGst - cgst) * 100) / 100;
      const igst = isInterState ? totGst : 0;
      const netAmt = Math.round((taxable + totGst) * 100) / 100;
      const grnPrice = Math.round(rateExcl * (1 + gstPct / 100) * 100) / 100;
      const unloading = Number(it.unloading_per_unit) || 0;

      return {
        skuId: 0,
        skuName: it.product_name || it.sku_name || "Item",
        qty,
        rateExclGst: rateExcl,
        taxableValue: taxable,
        gstPercent: gstPct,
        cgst,
        sgst,
        igst,
        netAmount: netAmt,
        grnPrice,
        expiryDate: it.expiry_date || undefined,
        unloadingPerUnit: unloading,
        landingCost: Number((grnPrice + unloading).toFixed(2)),
        sellPrice: Number(it.selling_price) || grnPrice,
        lineTotal: Number(it.total_cost) || netAmt,
      };
    });

    const lines = (source?.lines && source.lines.length > 0) ? source.lines : (apiLines.length > 0 ? apiLines : []);
    const totalItems = lines.length > 0 ? lines.length : (Number(p.items_count) || source?.totalItems || 0);
    const calcTaxable = Math.round(lines.reduce((s, l) => s + (l.taxableValue || 0), 0) * 100) / 100;
    const calcCgst = Math.round(lines.reduce((s, l) => s + (l.cgst || 0), 0) * 100) / 100;
    const calcSgst = Math.round(lines.reduce((s, l) => s + (l.sgst || 0), 0) * 100) / 100;
    const calcIgst = Math.round(lines.reduce((s, l) => s + (l.igst || 0), 0) * 100) / 100;
    const calcItemsNet = Math.round(lines.reduce((s, l) => s + (l.netAmount || l.lineTotal || 0), 0) * 100) / 100;
    const tc = source?.transportCharges ?? 0;
    const ro = source?.roundUp ?? 0;
    const unloadingTotal = source?.unloadingTotal ?? Math.round(lines.reduce((s, l) => s + (l.qty * (l.unloadingPerUnit || 0)), 0) * 100) / 100;
    const totalAmount = (source?.totalAmount && source.totalAmount > 0)
      ? source.totalAmount
      : (Number(p.total_amount) > 0 ? Number(p.total_amount) : Math.round((calcItemsNet + tc + ro) * 100) / 100);
    const netLanding = source?.netLandingAmount || Math.round((totalAmount + unloadingTotal) * 100) / 100;

    const vendorName = (source?.vendorName && source.vendorName !== "SHA HIRACHAND DONGARCHAND & CO")
      ? source.vendorName
      : (p.supplier_name || p.vendor_name || source?.vendorName || "Vendor Partner");

    return {
      id: p.id as unknown as number,
      date: isoDate,
      vendorId: source?.vendorId || 0,
      vendorName,
      invoiceNo: invNo,
      totalItems,
      totalAmount,
      status: (st === "approved" || st === "received" || st === "completed" || source?.status === "approved" ? "approved" : "pending") as "approved" | "pending",
      att: source?.att,
      lines,
      createdAt: p.created_at || isoDate,
      taxableValue: source?.taxableValue || calcTaxable,
      cgst: source?.cgst || calcCgst,
      sgst: source?.sgst || calcSgst,
      igst: source?.igst || calcIgst,
      itemsNetAmount: source?.itemsNetAmount || calcItemsNet,
      transportCharges: tc,
      roundUp: ro,
      unloadingTotal,
      netLandingAmount: netLanding,
      isInterState,
    };
  });

  const seenInv = new Set(mapped.map((m) => m.invoiceNo.trim().toUpperCase()));
  const merged = [
    ...existingLocal.filter((l) => !seenInv.has((l.invoiceNo || "").trim().toUpperCase())),
    ...mapped,
  ];
  memPurchasesByBranch[branchKey] = merged;
  return merged;
}

export async function loadVendorsFromApi(): Promise<VendorRecord[]> {
  const apiData = await _fetchSuppliers();
  return apiData.map((s) => ({
    id: s.id as unknown as number,
    name: s.name,
    gstin: s.gstin || "",
    ph: s.phone || "",
    state: "Karnataka",
    pan: "",
    addr: "",
    createdAt: new Date().toISOString().slice(0, 10),
  }));
}

export interface PurchaseAttachment {
  name: string;
  data: string; // data URI (image or PDF)
}

/** Vendor invoice files attached to a purchase (looked up by backend id or invoice number). */
export async function fetchPurchaseAttachments(purchaseKey: string | number): Promise<PurchaseAttachment[]> {
  const res = await apiClient.get<{ files: PurchaseAttachment[] }>(
    `/api/v1/admin/purchases/${encodeURIComponent(String(purchaseKey))}/attachments`
  );
  return Array.isArray(res.data?.files) ? res.data.files : [];
}

export async function savePurchaseAttachments(purchaseKey: string | number, files: PurchaseAttachment[]): Promise<void> {
  await apiClient.put(`/api/v1/admin/purchases/${encodeURIComponent(String(purchaseKey))}/attachments`, { files });
}

/** Backend id when the record came from the server, otherwise its invoice number. */
export function purchaseServerKey(p: Pick<PurchaseRecord, "id" | "invoiceNo">): string {
  return typeof p.id === "string" ? p.id : p.invoiceNo;
}
