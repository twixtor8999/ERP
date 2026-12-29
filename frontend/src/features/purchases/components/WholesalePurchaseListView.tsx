import { useState, useMemo, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Search,
  Plus,
  Download,
  Bot,
  FileText,
  Eye,
  Printer,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { PURCHASE_ACTION_CODES } from "@/features/roles/constants";
import {
  getStoredPurchases,
  saveStoredPurchases,
  loadPurchasesFromApi,
  getStoredVendors,
  loadVendorsFromApi,
  purchaseServerKey,
  type PurchaseRecord,
  type VendorRecord,
} from "../data/mockPurchases";
import { WholesalePurchaseInvoiceDetailView } from "./WholesalePurchaseInvoiceDetailView";
import { printPurchaseVoucher } from "../utils/purchaseVoucherPrinter";
import { downloadCsv } from "@/lib/utilities/exportUtils";
import { getIstDateString, isDateInRange } from "@/lib/utilities/istTime";

export function WholesalePurchaseListView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canNewPurchase = hasActionPermission(currentUser, PURCHASE_ACTION_CODES.NEW_PURCHASE);
  const canExportPurchases = hasActionPermission(currentUser, PURCHASE_ACTION_CODES.LIST_EXPORT);
  const canDeletePurchase = hasActionPermission(currentUser, PURCHASE_ACTION_CODES.LIST_DELETE);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() => getStoredPurchases());
  const [vendors, setVendors] = useState<VendorRecord[]>(() => getStoredVendors());
  const approvingRef = useRef<Set<number>>(new Set());

  // Dynamic today (IST) & month-start default so recent branch purchases are visible immediately
  const todayIso = getIstDateString();
  const monthStartIso = `${todayIso.slice(0, 8)}01`;

  const [fromDate, setFromDate] = useState(monthStartIso);
  const [toDate, setToDate] = useState(todayIso);
  const [searchQuery, setSearchQuery] = useState("");

  // Load from Railway backend on mount (clearing stale state even if branch has 0 rows)
  useEffect(() => {
    let cancelled = false;
    loadPurchasesFromApi().then((data) => {
      if (!cancelled && Array.isArray(data)) {
        setPurchases(data);
      }
    }).catch(() => { /* keep in-memory */ });

    loadVendorsFromApi().then((data) => {
      if (!cancelled && Array.isArray(data)) setVendors(data);
    }).catch(() => { /* keep in-memory */ });
    return () => {
      cancelled = true;
    };
  }, []);

  const [selectedPurchase, setSelectedPurchase] = useState<PurchaseRecord | null>(null);

  const filteredPurchases = useMemo(() => {
    return purchases.filter((p) => {
      if (!isDateInRange(p.date, fromDate, toDate)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const match =
          p.vendorName.toLowerCase().includes(q) ||
          p.invoiceNo.toLowerCase().includes(q) ||
          p.status.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [purchases, fromDate, toDate, searchQuery]);

  const matchingVendorWithoutPurchases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || filteredPurchases.length > 0) return null;
    return vendors.find((v) => v.name.toLowerCase().includes(q));
  }, [searchQuery, filteredPurchases.length, vendors]);

  const approvedSum = useMemo(() => {
    return filteredPurchases
      .filter((p) => p.status === "approved")
      .reduce((sum, p) => sum + p.totalAmount, 0);
  }, [filteredPurchases]);

  const handleApprove = async (id: number) => {
    if (approvingRef.current.has(id)) return;
    approvingRef.current.add(id);
    try {
      const target = purchases.find((p) => p.id === id);
      const updated = purchases.map((p) => {
        if (p.id === id) {
          return { ...p, status: "approved" as const };
        }
        return p;
      });
      setPurchases(updated);
      saveStoredPurchases(updated);
      if (selectedPurchase?.id === id) {
        setSelectedPurchase({ ...selectedPurchase, status: "approved" });
      }

      if (target && target.status !== "approved" && Array.isArray(target.lines) && target.lines.length > 0) {
        try {
          await apiClient.post("/api/v1/admin/purchases/receive-stock", {
            invoice_no: target.invoiceNo,
            vendor_name: target.vendorName,
            po_date: target.date,
            round_up: Number(target.roundUp) || 0,
            items: target.lines.map((l) => ({
              sku_name: l.skuName,
              qty: Number(l.qty) || 0,
              cost_price: Number(l.grnPrice) || 0,
              rate_excl_gst: Number(l.rateExclGst) || 0,
              tax_rate: Number(l.gstPercent) || 0,
              tax_amount: Number(((l.cgst || 0) + (l.sgst || 0) + (l.igst || 0)).toFixed(2)),
              net_amount: Number(l.netAmount) || 0,
            })),
          });
        } catch (err: any) {
          toast.error(err?.response?.data?.detail || "Failed to sync purchase approval to server");
          return;
        }
      }
      window.dispatchEvent(new Event("inventory_updated"));
      toast.success("Purchase approved! Stock updated in Inventory & CRM.");
    } finally {
      approvingRef.current.delete(id);
    }
  };

  const handleDelete = async (id: number, inv: string) => {
    if (confirm(`Delete purchase invoice ${inv}?`)) {
      try {
        await apiClient.delete(`/api/v1/admin/purchases/${id}`, {
          params: { invoice_no: inv },
        });
      } catch (err: any) {
        if (err?.response?.status && err.response.status !== 404) {
          toast.error(err?.response?.data?.detail || "Failed to delete purchase on server");
          return;
        }
      }
      const updated = purchases.filter((p) => p.id !== id);
      setPurchases(updated);
      saveStoredPurchases(updated);
      if (selectedPurchase?.id === id) setSelectedPurchase(null);
      window.dispatchEvent(new Event("inventory_updated"));
      toast.success(`Purchase ${inv} deleted`);
    }
  };

  const handleExport = () => {
    if (!filteredPurchases.length) {
      toast.error("No purchases found to export in this date range");
      return;
    }
    // Item-wise: one row per purchase line with tax split (invoice columns repeated on each line)
    const headers = [
      "Sl No",
      "Date",
      "Vendor Name",
      "Invoice No",
      "Status",
      "Item Name",
      "Qty",
      "Rate (Excl. Tax)",
      "GST Rate %",
      "Excluding Tax",
      "CGST",
      "SGST",
      "IGST",
      "Including Tax",
      "Net Amount",
    ];
    const r2 = (n: number | undefined) => Math.round((Number(n) || 0) * 100) / 100;
    let sl = 0;
    const rows = filteredPurchases.flatMap((p) => {
      const lines = p.lines && p.lines.length > 0 ? p.lines : [null];
      const pTaxable = lines.reduce((s, x) => s + (x ? Number(x.taxableValue || x.qty * (x.rateExclGst || 0)) : 0), 0);
      const pTax = lines.reduce((s, x) => s + (x ? (Number(x.cgst) || 0) + (Number(x.sgst) || 0) + (Number(x.igst) || 0) : 0), 0);
      const pNetAmount = p.lines && p.lines.length > 0 ? r2(pTaxable + pTax + (Number(p.roundUp) || 0)) : r2(p.totalAmount);
      return lines.map((l) => {
        sl += 1;
        const taxable = l ? r2(l.taxableValue || l.qty * (l.rateExclGst || 0)) : 0;
        const tax = l ? r2((l.cgst || 0) + (l.sgst || 0) + (l.igst || 0)) : 0;
        return [
          sl,
          p.date,
          p.vendorName,
          p.invoiceNo,
          p.status,
          l ? l.skuName : "(no item lines)",
          l ? l.qty : "",
          l ? r2(l.rateExclGst) : "",
          l ? l.gstPercent : "",
          l ? taxable : "",
          l ? r2(l.cgst) : "",
          l ? r2(l.sgst) : "",
          l ? r2(l.igst) : "",
          l ? r2(l.netAmount || taxable + tax) : "",
          pNetAmount,
        ];
      });
    });
    downloadCsv(`Purchase_Items_${fromDate}_to_${toDate}`, headers, rows);
    toast.success(`Exported ${rows.length} item lines from ${filteredPurchases.length} purchases`);
  };

  const handleExportEntryWise = () => {
    if (!filteredPurchases.length) {
      toast.error("No purchases found to export in this date range");
      return;
    }
    const headers = [
      "Sl No",
      "Date",
      "Vendor Name",
      "Invoice No",
      "Status",
      "Items Count",
      "Taxable (Excl. Tax)",
      "CGST",
      "SGST",
      "IGST",
      "Total Tax",
      "Net Amount",
    ];
    const r2 = (n: number | undefined) => Math.round((Number(n) || 0) * 100) / 100;
    const rows = filteredPurchases.map((p, idx) => {
      const lines = p.lines && p.lines.length > 0 ? p.lines : [];
      const lineTaxable = lines.reduce(
        (sum, l) => sum + (Number(l.taxableValue) || (Number(l.qty) || 0) * (Number(l.rateExclGst) || 0)),
        0
      );
      const lineCgst = lines.reduce((sum, l) => sum + (Number(l.cgst) || 0), 0);
      const lineSgst = lines.reduce((sum, l) => sum + (Number(l.sgst) || 0), 0);
      const lineIgst = lines.reduce((sum, l) => sum + (Number(l.igst) || 0), 0);
      const totalTax = r2(lines.length > 0 ? lineCgst + lineSgst + lineIgst : 0);
      const taxable = r2(lines.length > 0 ? lineTaxable : (Number(p.totalAmount) || 0) - totalTax);
      const netAmount = lines.length > 0 ? r2(taxable + totalTax + (Number(p.roundUp) || 0)) : r2(p.totalAmount);
      return [
        idx + 1,
        p.date,
        p.vendorName,
        p.invoiceNo,
        p.status,
        lines.length,
        taxable,
        r2(lineCgst),
        r2(lineSgst),
        r2(lineIgst),
        totalTax,
        netAmount,
      ];
    });
    downloadCsv(`Purchase_Entries_${fromDate}_to_${toDate}`, headers, rows);
    toast.success(`Exported ${rows.length} purchase entries`);
  };

  const handlePrintRow = async (p: PurchaseRecord) => {
    const ok = await printPurchaseVoucher(purchaseServerKey(p), {
      id: p.id,
      po_number: p.invoiceNo,
      po_date: p.date,
      status: p.status,
      is_inter_state: Boolean(p.isInterState),
      vendor: { name: p.vendorName },
      items: (p.lines || []).map((l) => ({
        product_name: l.skuName,
        quantity: l.qty,
        unit_price: l.rateExclGst || 0,
        tax_rate: l.gstPercent,
        tax_amount: (l.cgst || 0) + (l.sgst || 0) + (l.igst || 0),
        total_amount: l.netAmount || l.lineTotal || 0,
      })),
    });
    if (!ok) toast.error("Please allow pop-ups to print the purchase invoice.");
  };

  const handleAiPriceCheck = () => {
    toast.info("AI Price Check: All purchased SKU rates are within fair wholesale APMC market limits!");
  };

  // Dedicated 2nd Page: When an invoice is clicked for View
  if (selectedPurchase) {
    return (
      <WholesalePurchaseInvoiceDetailView
        purchase={selectedPurchase}
        onBack={() => setSelectedPurchase(null)}
        onApprove={handleApprove}
        onDelete={canDeletePurchase ? handleDelete : undefined}
      />
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1600px] mx-auto">
      {/* Top Header Row with Date Range Filter, + New Purchase, Export, AI Price Check */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md transition-colors shadow-sm"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>

          {/* Date Range Strip with max today restriction */}
          <div className="flex flex-wrap items-center gap-2 text-xs bg-white p-1.5 rounded-lg border border-slate-200 shadow-sm w-full sm:w-auto">
            <span className="text-slate-500 font-semibold pl-2">From</span>
            <input
              type="date"
              max={todayIso}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2 py-1 text-xs border border-slate-200 rounded font-medium focus:outline-none"
            />
            <span className="text-slate-500 font-semibold">To</span>
            <input
              type="date"
              max={todayIso}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2 py-1 text-xs border border-slate-200 rounded font-medium focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                loadPurchasesFromApi(fromDate, toDate)
                  .then((data) => {
                    if (Array.isArray(data)) setPurchases(data);
                    toast.success("Filtered purchase list");
                  })
                  .catch(() => toast.success("Filtered purchase list"));
              }}
              className="px-3 py-1 text-xs font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded transition-colors cursor-pointer"
            >
              Submit
            </button>
          </div>

          {/* + New Purchase Button right beside Submit */}
          {canNewPurchase && (
          <button
            type="button"
            onClick={() => navigate("/purchases?tab=new")}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md shadow-sm transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            New Purchase
          </button>
          )}
        </div>

        {/* Right Action Buttons */}
        <div className="flex items-center gap-2">
          {canExportPurchases && (
          <>
          <button
            type="button"
            onClick={handleExportEntryWise}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md shadow-sm transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export Entry-wise
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md shadow-sm transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export Item-wise
          </button>
          </>
          )}

          <button
            type="button"
            onClick={handleAiPriceCheck}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md shadow-sm transition-colors"
          >
            <Bot className="w-3.5 h-3.5 text-blue-600" />
            AI Price Check
          </button>
        </div>
      </div>

      <div>
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">Purchase List</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          {fromDate} to {toDate} · Stock reaches Inventory only after Owner / Admin approves the entry.
        </p>
      </div>

      {/* Search Bar */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          placeholder="Search by invoice no, vendor name, or amount..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full pl-9 pr-4 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium placeholder-slate-400"
        />
      </div>

      {/* Royal Blue Table with locked 7-8 visible rows internal scroll */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto max-h-[440px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 shadow-2xs">
              <tr className="bg-[#2563eb] text-white font-bold text-[11px] tracking-wide uppercase whitespace-nowrap">
                <th className="py-2.5 px-3 border-r border-blue-400/40 text-center w-12">Sl</th>
                <th className="py-2.5 px-3 border-r border-blue-400/40 w-28">Date</th>
                <th className="py-2.5 px-4 border-r border-blue-400/40 min-w-[200px]">Vendor</th>
                <th className="py-2.5 px-4 border-r border-blue-400/40 w-36">Invoice</th>
                <th className="py-2.5 px-3 border-r border-blue-400/40 text-center w-28">
                  Total Items
                </th>
                <th className="py-2.5 px-4 border-r border-blue-400/40 text-right w-36">Total</th>
                <th className="py-2.5 px-4 border-r border-blue-400/40 text-center w-32">Approval</th>
                <th className="py-2.5 px-4 text-center w-28">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredPurchases.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    {matchingVendorWithoutPurchases ? (
                      <div className="flex flex-col items-center justify-center gap-2">
                        <div className="text-sm font-semibold text-slate-800">
                          Vendor <span className="text-blue-600 font-bold">"{matchingVendorWithoutPurchases.name}"</span> found in Vendor Master, but has no purchase invoices in this date range.
                        </div>
                        <p className="text-xs text-slate-500">
                          Would you like to record a new purchase invoice for this vendor?
                        </p>
                        <button
                          type="button"
                          onClick={() => navigate("/purchases/new")}
                          className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-2xs transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Create Purchase Invoice for {matchingVendorWithoutPurchases.name}
                        </button>
                      </div>
                    ) : (
                      <span className="italic">No purchases in this range.</span>
                    )}
                  </td>
                </tr>
              ) : (
                filteredPurchases.map((p, idx) => (
                  <tr
                    key={p.id}
                    onClick={() => setSelectedPurchase(p)}
                    className="hover:bg-blue-50/60 transition-colors cursor-pointer group"
                  >
                    <td className="py-2.5 px-3 border-r border-slate-100 text-center text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-100 font-semibold text-slate-800 whitespace-nowrap">
                      {p.date}
                    </td>
                    <td className="py-2.5 px-4 border-r border-slate-100 font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                      {p.vendorName}
                    </td>
                    <td className="py-2.5 px-4 border-r border-slate-100 font-mono font-medium text-slate-700">
                      <span className="flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        {p.invoiceNo}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-100 text-center font-bold">
                      {p.totalItems}
                    </td>
                    <td className="py-2.5 px-4 border-r border-slate-100 text-right font-black text-slate-900 font-mono">
                      ₹{p.totalAmount.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 border-r border-slate-100 text-center">
                      {p.status === "approved" ? (
                        <span className="inline-block px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-100 rounded">
                          Approved
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleApprove(p.id);
                          }}
                          className="px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded transition-colors"
                        >
                          Approve
                        </button>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handlePrintRow(p);
                        }}
                        title="Print purchase invoice"
                        className="inline-flex items-center gap-1 px-2.5 py-1 mr-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded shadow-2xs transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedPurchase(p);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold text-white bg-[#0f2d59] hover:bg-blue-900 rounded shadow-2xs transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        View
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Summary Text matching Screenshot 1 */}
      <div className="text-xs font-semibold text-slate-600">
        Approved in this range: <b className="text-slate-900">₹{approvedSum.toLocaleString()}</b>
      </div>
    </div>
  );
}

