import { Fragment, useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, Search, RefreshCw, ChevronRight, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/auth.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { PRODUCT_ACTION_CODES } from "@/features/roles/constants";
import { getStoredSkuProducts, fetchLiveSkuProducts, type SkuProduct } from "../data/mockProducts";
import { getAllMergedPnlOrders } from "@/features/pnl/data/pnlEngine";
import { apiClient } from "@/lib/api/client";
import { type ApiCrmOrder } from "@/lib/api/apiService";
import { getIstDateString, isDateInRange } from "@/lib/utilities/istTime";
import { createSkuMatcher, type GenericOrderItem } from "../utils/skuMatching";

interface ApiBatch {
  variant_id: string;
  batch_no: number;
  reference: string;
  received_at: string | null;
  unit_cost: number;
  received_qty: number;
  remaining_at_start: number;
}

interface BatchMarginLine {
  label: string;
  unitCost: number;
  qty: number;
  salesAmtExclGst: number;
  profit: number;
  profitPc: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function WholesaleSkuWiseMarginView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canExportMargin = hasActionPermission(currentUser, PRODUCT_ACTION_CODES.MARGIN_EXPORT);
  const today = getIstDateString();
  const [fromDate, setFromDate] = useState(() => `${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(() => today);
  const [searchQuery, setSearchQuery] = useState("");
  const [liveOrders, setLiveOrders] = useState<ApiCrmOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [batches, setBatches] = useState<ApiBatch[]>([]);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());

  const [skus, setSkus] = useState<SkuProduct[]>(() => getStoredSkuProducts());

  const loadOrders = async (start = fromDate, end = toDate) => {
    try {
      setLoadingOrders(true);
      const [ordRes, liveSkus, batchRes] = await Promise.all([
        apiClient.get<ApiCrmOrder[]>("/api/v1/admin/crm/orders", {
          params: { limit: 5000, start_date: start, end_date: end },
        }),
        fetchLiveSkuProducts().catch(() => [] as SkuProduct[]),
        apiClient
          .get<ApiBatch[]>("/api/v1/admin/products/batch-margins", { params: { start_date: start } })
          .catch(() => ({ data: [] as ApiBatch[] })),
      ]);
      setLiveOrders(Array.isArray(ordRes.data) ? ordRes.data : []);
      setBatches(Array.isArray(batchRes.data) ? batchRes.data : []);
      if (liveSkus.length > 0) setSkus(liveSkus);
    } catch (err) {
      console.warn("Could not load live CRM orders, falling back to local/cached orders:", err);
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    loadOrders(fromDate, toDate);
  }, [fromDate, toDate]);

  // Compute margin per SKU dynamically from live + backup orders in date range
  const skuMarginRows = useMemo(() => {
    const matcher = createSkuMatcher(skus);
    const seenOrders = new Set<string>();

    interface SkuAgg {
      salesQty: number;
      salesAmtExclGst: number;
    }
    const aggBySkuId = new Map<number, SkuAgg>();

    const processOrder = (
      orderNo: string,
      status: string,
      dateVal: string,
      items: GenericOrderItem[]
    ) => {
      const normNo = orderNo.toLowerCase().trim();
      if (seenOrders.has(normNo)) return;
      seenOrders.add(normNo);

      const st = (status || "").toLowerCase();
      if (st === "cancelled" || st === "returned") return;

      if (!isDateInRange(dateVal, fromDate, toDate)) return;

      for (const it of items) {
        const matched = matcher.match(it);
        if (!matched) continue;

        const qty = Number(it.quantity ?? it.q ?? 1) || 0;
        if (qty <= 0) continue;

        const unitPrice = Number(it.unit_price ?? it.p ?? matched.price) || matched.price;
        const gstFactor = 1 + (matched.gst || 0) / 100;
        const itemSalesExclGst = (qty * unitPrice) / gstFactor;

        const existing = aggBySkuId.get(matched.id) || { salesQty: 0, salesAmtExclGst: 0 };
        existing.salesQty += qty;
        existing.salesAmtExclGst += itemSalesExclGst;
        aggBySkuId.set(matched.id, existing);
      }
    };

    // 1. Process Live CRM orders first (highest priority)
    for (const cord of liveOrders) {
      const orderNo = String(cord.order_number || cord.id);
      const status = cord.status || "CONFIRMED";
      const dateVal = cord.order_date || cord.delivered || today;
      processOrder(orderNo, status, dateVal, (cord.items as GenericOrderItem[]) || []);
    }

    // 2. Process historical PNL orders
    const pnlOrders = getAllMergedPnlOrders();
    for (const pord of pnlOrders) {
      const orderNo = String(pord.no || pord.id);
      const status = pord.st || "completed";
      const dateVal = pord.dsp || pord.date || today;
      processOrder(orderNo, status, dateVal, (pord.items as GenericOrderItem[]) || []);
    }

    const batchesByVariant = new Map<string, ApiBatch[]>();
    for (const b of batches) {
      const list = batchesByVariant.get(b.variant_id) || [];
      list.push(b);
      batchesByVariant.set(b.variant_id, list);
    }

    return skus.map((s) => {
      const agg = aggBySkuId.get(s.id) || { salesQty: 0, salesAmtExclGst: 0 };
      const salesQty = agg.salesQty;
      const gstFactor = 1 + (s.gst || 0) / 100;
      const salesAmtExclGst = r2(agg.salesAmtExclGst);
      const avgSaleExcl = salesQty > 0 ? agg.salesAmtExclGst / salesQty : 0;

      // FIFO: period sales consume the oldest purchase batch still in stock at the period start
      const batchLines: BatchMarginLine[] = [];
      let left = salesQty;
      let costAmtExclGst = 0;
      const pushLine = (label: string, unitCost: number, qty: number) => {
        const sales = qty * avgSaleExcl;
        const cost = (qty * unitCost) / gstFactor;
        costAmtExclGst += cost;
        const profit = r2(sales - cost);
        batchLines.push({ label, unitCost, qty, salesAmtExclGst: r2(sales), profit, profitPc: sales > 0 ? (profit / sales) * 100 : 0 });
      };
      for (const b of (s.variantId && batchesByVariant.get(s.variantId)) || []) {
        if (left <= 0) break;
        const take = Math.min(left, Math.max(0, b.remaining_at_start));
        if (take <= 0) continue;
        left -= take;
        const unitCost = b.unit_cost > 0 ? b.unit_cost : s.cost;
        pushLine(`Batch ${b.batch_no} · Inv ${b.reference}${b.received_at ? ` · ${b.received_at.slice(0, 10)}` : ""}`, unitCost, take);
      }
      if (left > 0) pushLine(batchLines.length ? "No purchase batch (current GRN cost)" : "Current GRN cost", s.cost, left);

      const profit = r2(salesAmtExclGst - costAmtExclGst);
      const profitPc = salesAmtExclGst > 0 ? (profit / salesAmtExclGst) * 100 : 0;

      return {
        sku: s,
        salesQty,
        salesAmtExclGst,
        profit,
        profitPc,
        batchLines,
      };
    });
  }, [skus, liveOrders, batches, fromDate, toDate, today]);

  const toggleExpanded = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const filteredRows = useMemo(() => {
    if (!searchQuery.trim()) return skuMarginRows;
    const q = searchQuery.toLowerCase().trim();
    return skuMarginRows.filter(
      (r) =>
        r.sku.name.toLowerCase().includes(q) ||
        (r.sku.kannadaName && r.sku.kannadaName.toLowerCase().includes(q)) ||
        r.sku.category.toLowerCase().includes(q) ||
        r.sku.code.toLowerCase().includes(q)
    );
  }, [skuMarginRows, searchQuery]);

  const totals = useMemo(() => {
    const q = filteredRows.reduce((a, b) => a + b.salesQty, 0);
    const amt = filteredRows.reduce((a, b) => a + b.salesAmtExclGst, 0);
    const prf = filteredRows.reduce((a, b) => a + b.profit, 0);
    const pc = amt > 0 ? (prf / amt) * 100 : 0;
    return { q, amt, prf, pc };
  }, [filteredRows]);

  const handleExport = () => {
    if (filteredRows.length === 0) {
      toast.error("No SKU margin rows to export");
      return;
    }
    const csvRows = [
      ["Sl", "SKU Name", "Category", "Sales Qty", "Sales Amount excl. GST", "Profit", "Profit %"],
      ...filteredRows.map((r, i) => [
        i + 1,
        r.sku.kannadaName ? `${r.sku.name} (${r.sku.kannadaName})` : r.sku.name,
        r.sku.category,
        r.salesQty,
        r.salesAmtExclGst,
        r.profit,
        r.profitPc.toFixed(1) + "%",
      ]).flatMap((row, i) => [
        row,
        ...filteredRows[i]!.batchLines
          .filter(() => filteredRows[i]!.salesQty > 0)
          .map((b) => ["", `   ${b.label} @ ₹${b.unitCost}`, "", b.qty, b.salesAmtExclGst, b.profit, b.profitPc.toFixed(1) + "%"]),
      ]),
      ["", "Total", "", totals.q, totals.amt, totals.prf, totals.pc.toFixed(1) + "%"],
    ];

    const csvContent = "data:text/csv;charset=utf-8," + csvRows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `SKU_Wise_Margin_${fromDate}_to_${toDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("SKU margins exported");
  };

  return (
    <div className="space-y-4 pb-12">
      {/* Top Bar with Back, Date Filters and Export */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => navigate("/dashboard")}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white text-xs font-semibold rounded shadow-sm transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>

          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <span>From</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1 text-xs focus:ring-1 focus:ring-blue-500"
            />
            <span>To</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1 text-xs focus:ring-1 focus:ring-blue-500"
            />
            <button
              onClick={() => {
                toast.success("Date filters applied");
                loadOrders();
              }}
              className="px-3 py-1 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white rounded text-xs font-semibold transition inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${loadingOrders ? "animate-spin" : ""}`} />
              Submit
            </button>
          </div>
        </div>

        {canExportMargin && (
        <button
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white text-xs font-semibold rounded shadow-sm transition"
        >
          <Download className="w-3.5 h-3.5" />
          Export
        </button>
        )}
      </div>

      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#0f2d59]">SKU's Wise Margin</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Invoiced orders in the date range, net of returns (same as the P&L report). Sales amount and
          profit are without GST (the GST part goes to the government). Profit = sales amount − GRN cost
          without GST. Profit % is the same with or without GST.
        </p>
      </div>

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 rounded-lg border border-slate-200 shadow-sm">
          <span className="text-xs text-slate-500 font-medium block">Sales qty</span>
          <b className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5 block">{totals.q}</b>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-slate-200 shadow-sm">
          <span className="text-xs text-slate-500 font-medium block">Sales amount</span>
          <b className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5 block whitespace-nowrap">
            ₹{totals.amt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
          </b>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-slate-200 shadow-sm">
          <span className="text-xs text-slate-500 font-medium block">Profit</span>
          <b
            className={`text-lg sm:text-xl font-bold mt-0.5 block whitespace-nowrap ${
              totals.prf < 0 ? "text-rose-600" : "text-emerald-700"
            }`}
          >
            ₹{totals.prf.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
          </b>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-slate-200 shadow-sm">
          <span className="text-xs text-slate-500 font-medium block">Profit %</span>
          <b className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5 block">
            {totals.pc.toFixed(1)}%
          </b>
        </div>
      </div>

      {/* Search Input */}
      <div className="relative bg-white p-2.5 rounded-lg border border-slate-200 shadow-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-5 top-4" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search in this page..."
          className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded text-xs text-slate-800 focus:ring-1 focus:ring-blue-500"
        />
      </div>

      {/* Table with 7-8 visible rows internal scroll */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="max-h-[480px] overflow-y-auto overflow-x-auto scrollbar-thin scrollbar-thumb-slate-300">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#1e40af] text-white uppercase text-[11px] tracking-wider font-semibold sticky top-0 z-10 shadow-xs">
              <tr>
                <th className="py-2.5 px-3 border-r border-blue-700/50 w-12 text-center">Sl</th>
                <th className="py-2.5 px-3 border-r border-blue-700/50 min-w-[240px]">SKU Name</th>
                <th className="py-2.5 px-3 border-r border-blue-700/50 text-right w-28">Sales Qty</th>
                <th className="py-2.5 px-3 border-r border-blue-700/50 text-right w-44">
                  Sales Amount
                  <div className="text-[9px] font-normal lowercase">excl. GST</div>
                </th>
                <th className="py-2.5 px-3 border-r border-blue-700/50 text-right w-36">Profit</th>
                <th className="py-2.5 px-3 text-right w-28">Profit %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No sales in this date range.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r, idx) => (
                  <Fragment key={r.sku.id}>
                  <tr
                    className={`hover:bg-blue-50/40 transition ${r.salesQty > 0 ? "cursor-pointer" : ""}`}
                    onClick={() => r.salesQty > 0 && toggleExpanded(r.sku.id)}
                    title={r.salesQty > 0 ? "Click to see batch-wise margin" : undefined}
                  >
                    <td className="py-2.5 px-3 border-r border-slate-100 text-center text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-100 font-semibold text-slate-900">
                      <div className="flex items-center gap-1">
                        {r.salesQty > 0 &&
                          (expanded.has(r.sku.id) ? (
                            <ChevronDown className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          ))}
                        {r.sku.name}
                      </div>
                      {r.sku.kannadaName && r.sku.kannadaName !== r.sku.name && (
                        <div className="text-[11px] text-slate-500 font-normal mt-0.5">
                          {r.sku.kannadaName}
                        </div>
                      )}
                      <span className="block text-[10px] text-slate-400 font-normal mt-0.5">
                        {r.sku.category} • {r.sku.code}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-100 text-right font-bold text-slate-800">
                      {r.salesQty}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-100 text-right font-medium text-slate-900 whitespace-nowrap">
                      ₹{r.salesAmtExclGst.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td
                      className={`py-2.5 px-3 border-r border-slate-100 text-right font-bold whitespace-nowrap ${
                        r.profit < 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      ₹{r.profit.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-bold ${
                        r.profitPc <= 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      {r.profitPc.toFixed(1)}%
                    </td>
                  </tr>
                  {expanded.has(r.sku.id) &&
                    r.batchLines.map((b, bi) => (
                      <tr key={`${r.sku.id}-b${bi}`} className="bg-slate-50 text-[11px]">
                        <td className="py-1.5 px-3 border-r border-slate-100"></td>
                        <td className="py-1.5 px-3 pl-8 border-r border-slate-100 text-slate-600">
                          {b.label}
                          <span className="block text-[10px] text-slate-400">GRN cost ₹{b.unitCost.toLocaleString("en-IN")}</span>
                        </td>
                        <td className="py-1.5 px-3 border-r border-slate-100 text-right">{b.qty}</td>
                        <td className="py-1.5 px-3 border-r border-slate-100 text-right whitespace-nowrap">
                          ₹{b.salesAmtExclGst.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                        <td className={`py-1.5 px-3 border-r border-slate-100 text-right whitespace-nowrap ${b.profit < 0 ? "text-rose-600" : "text-emerald-700"}`}>
                          ₹{b.profit.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                        <td className={`py-1.5 px-3 text-right ${b.profitPc <= 0 ? "text-rose-600" : "text-emerald-700"}`}>
                          {b.profitPc.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))
              )}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot className="bg-slate-100/90 font-bold text-slate-900 border-t-2 border-slate-300 sticky bottom-0 z-10 shadow-xs">
                <tr>
                  <td className="py-2.5 px-3 border-r border-slate-200"></td>
                  <td className="py-2.5 px-3 border-r border-slate-200">Total</td>
                  <td className="py-2.5 px-3 border-r border-slate-200 text-right">{totals.q}</td>
                  <td className="py-2.5 px-3 border-r border-slate-200 text-right text-blue-900 whitespace-nowrap">
                    ₹{totals.amt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </td>
                  <td
                    className={`py-2.5 px-3 border-r border-slate-200 text-right whitespace-nowrap ${
                      totals.prf < 0 ? "text-rose-600" : "text-emerald-700"
                    }`}
                  >
                    ₹{totals.prf.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-700">
                    {totals.pc.toFixed(1)}%
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
