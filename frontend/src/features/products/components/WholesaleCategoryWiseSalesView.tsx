import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, Search, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/auth.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { PRODUCT_ACTION_CODES } from "@/features/roles/constants";
import { getStoredSkuProducts, fetchLiveSkuProducts, type SkuProduct } from "../data/mockProducts";
import { getAllMergedPnlOrders } from "@/features/pnl/data/pnlEngine";
import { apiClient } from "@/lib/api/client";
import { type ApiCrmOrder } from "@/lib/api/apiService";
import { getIstDateString, isDateInRange } from "@/lib/utilities/istTime";
import { IstLiveClockText } from "@/lib/utilities/IstLiveClockText";
import { createSkuMatcher, type GenericOrderItem } from "../utils/skuMatching";

export function WholesaleCategoryWiseSalesView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canExportCategories = hasActionPermission(currentUser, PRODUCT_ACTION_CODES.CATEGORIES_EXPORT);
  const today = getIstDateString();
  const [fromDate, setFromDate] = useState(() => `${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(() => today);
  const [searchQuery, setSearchQuery] = useState("");
  const [liveOrders, setLiveOrders] = useState<ApiCrmOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const [skus, setSkus] = useState<SkuProduct[]>(() => getStoredSkuProducts());

  const loadOrders = async (start = fromDate, end = toDate) => {
    try {
      setLoadingOrders(true);
      const [ordRes, liveSkus] = await Promise.all([
        apiClient.get<ApiCrmOrder[]>("/api/v1/admin/crm/orders", {
          params: { limit: 5000, start_date: start, end_date: end },
        }),
        fetchLiveSkuProducts().catch(() => [] as SkuProduct[]),
      ]);
      setLiveOrders(Array.isArray(ordRes.data) ? ordRes.data : []);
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

  // Aggregate category wise data dynamically from live + backup orders in date range
  const categoryRows = useMemo(() => {
    const matcher = createSkuMatcher(skus);
    const seenOrders = new Set<string>();

    const map = new Map<string, { stockAmt: number; salesAmt: number }>();

    // Initialise all categories with stock amount
    skus.forEach((s) => {
      const cat = (s.category || "Uncategorised").trim();
      const existing = map.get(cat) || { stockAmt: 0, salesAmt: 0 };
      existing.stockAmt += (Number(s.stock) || 0) * (Number(s.cost) || 0);
      map.set(cat, existing);
    });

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
      if (st === "cancelled") return;

      if (!isDateInRange(dateVal, fromDate, toDate)) return;

      for (const it of items) {
        const matched = matcher.match(it);
        const cat = (matched?.category || it.category || "Uncategorised").trim();

        const qty = Number(it.quantity ?? it.q ?? 1) || 0;
        if (qty <= 0) continue;

        const unitPrice = Number(it.unit_price ?? it.p ?? matched?.price ?? 0) || (matched ? matched.price : 0);
        const itemAmt = qty * unitPrice;

        const existing = map.get(cat) || { stockAmt: 0, salesAmt: 0 };
        existing.salesAmt += itemAmt;
        map.set(cat, existing);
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

    const totalSales = Array.from(map.values()).reduce((a, b) => a + b.salesAmt, 0);

    const list = Array.from(map.entries()).map(([cat, val]) => {
      const ssRatio = val.stockAmt > 0 ? (val.salesAmt / val.stockAmt) * 100 : 0;
      const csShare = totalSales > 0 ? (val.salesAmt / totalSales) * 100 : 0;

      return {
        category: cat,
        stockAmt: Math.round(val.stockAmt * 100) / 100,
        salesAmt: Math.round(val.salesAmt * 100) / 100,
        ssRatio,
        csShare,
      };
    });

    list.sort((a, b) => b.salesAmt - a.salesAmt);
    return list;
  }, [skus, liveOrders, fromDate, toDate, today]);

  const filteredCategories = useMemo(() => {
    if (!searchQuery.trim()) return categoryRows;
    const q = searchQuery.toLowerCase().trim();
    return categoryRows.filter((r) => r.category.toLowerCase().includes(q));
  }, [categoryRows, searchQuery]);

  const totals = useMemo(() => {
    const st = filteredCategories.reduce((a, b) => a + b.stockAmt, 0);
    const sa = filteredCategories.reduce((a, b) => a + b.salesAmt, 0);
    const ss = st > 0 ? (sa / st) * 100 : 0;
    return { st, sa, ss };
  }, [filteredCategories]);

  const handleExport = () => {
    if (filteredCategories.length === 0) {
      toast.error("No category sales rows to export");
      return;
    }
    const csvRows = [
      ["Sl", "Category Name", "Stock Amt", "Sales Amt", "Sales/Stock %", "Category/Sales %"],
      ...filteredCategories.map((r, i) => [
        i + 1,
        r.category,
        r.stockAmt,
        r.salesAmt,
        r.ssRatio.toFixed(1) + "%",
        r.csShare.toFixed(1) + "%",
      ]),
      ["", "Total", totals.st, totals.sa, totals.ss.toFixed(1) + "%", "100.0%"],
    ];

    const csvContent = "data:text/csv;charset=utf-8," + csvRows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Category_Wise_Sales_${fromDate}_to_${toDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Category sales exported");
  };

  return (
    <div className="space-y-4 pb-12">
      {/* Top Bar with Back, Dates & Export */}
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

        {canExportCategories && (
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
        <h1 className="text-xl sm:text-2xl font-bold text-[#0f2d59]">Category wise sales</h1>
        <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
          <span>Sales in the selected dates by category, with today's stock.</span>
          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block"></span>
          <span>Live · updated <IstLiveClockText /></span>
        </p>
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
                <th className="py-2.5 px-3 border-r border-blue-700/50 min-w-[240px]">Category Name</th>
                <th className="py-2.5 px-3 border-r border-blue-700/50 text-right w-36">Stock Amt</th>
                <th className="py-2.5 px-3 border-r border-blue-700/50 text-right w-36">Sales Amt</th>
                <th className="py-2.5 px-3 border-r border-blue-700/50 text-right w-32">
                  Sales/Stock
                </th>
                <th className="py-2.5 px-3 text-center w-48">Category/Sales</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {filteredCategories.map((r, idx) => (
                <tr key={r.category} className="hover:bg-blue-50/40 transition">
                  <td className="py-2.5 px-3 border-r border-slate-100 text-center text-slate-400">
                    {idx + 1}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-100 font-semibold text-slate-900">
                    {r.category}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-100 text-right font-medium whitespace-nowrap">
                    ₹{r.stockAmt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-100 text-right font-medium text-emerald-700 whitespace-nowrap">
                    ₹{r.salesAmt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-100 text-right font-semibold text-slate-700">
                    {r.ssRatio.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2 justify-center">
                      <div className="w-20 h-2 rounded-full bg-blue-100 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-blue-400 to-blue-600 rounded-full"
                          style={{ width: `${Math.min(100, Math.max(0, r.csShare))}%` }}
                        ></div>
                      </div>
                      <span className="font-semibold text-slate-700 w-12 text-right">
                        {r.csShare.toFixed(1)}%
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            {filteredCategories.length > 0 && (
              <tfoot className="bg-slate-100/90 font-bold text-slate-900 border-t-2 border-slate-300 sticky bottom-0 z-10 shadow-xs">
                <tr>
                  <td className="py-2.5 px-3 border-r border-slate-200"></td>
                  <td className="py-2.5 px-3 border-r border-slate-200">Total</td>
                  <td className="py-2.5 px-3 border-r border-slate-200 text-right whitespace-nowrap">
                    ₹{totals.st.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-200 text-right text-emerald-800 whitespace-nowrap">
                    ₹{totals.sa.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-200 text-right">
                    {totals.ss.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-3 text-center text-blue-900">100.0%</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
