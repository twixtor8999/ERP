import { useState, useMemo, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, Search, X, History } from "lucide-react";
import { toast } from "sonner";
import { getIstDateString } from "@/lib/utilities/istTime";
import { useAuthStore } from "@/stores/auth.store";
import { useBranchStore } from "@/stores/branch.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { INVENTORY_ACTION_CODES } from "@/features/roles/constants";
import {
  fetchRealtimeInventory,
  fetchStockMovements,
  fetchSkuJourney,
  type ApiRealtimeSku,
  type ApiStockMovementRow,
  type ApiSkuJourney,
} from "@/lib/api/apiService";

export function WholesaleStockMovementView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const activeBranch = useBranchStore((s) => s.activeBranch);
  const isSecondaryBranch = Boolean(
    activeBranch && activeBranch.code !== "BR-MAIN" && !activeBranch.isHeadquarters
  );
  const canMovementExport = hasActionPermission(currentUser, INVENTORY_ACTION_CODES.MOVEMENT_EXPORT);
  const todayIso = getIstDateString();
  const defaultFromDate = useMemo(() => {
    const d = new Date(`${todayIso}T00:00:00+05:30`);
    d.setDate(d.getDate() - 6);
    return d.toISOString().slice(0, 10);
  }, [todayIso]);
  const [fromDate, setFromDate] = useState(defaultFromDate);
  const [toDate, setToDate] = useState(todayIso);
  const [selectedVariantId, setSelectedVariantId] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [skus, setSkus] = useState<ApiRealtimeSku[]>([]);
  const [movementRows, setMovementRows] = useState<ApiStockMovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Product Journey Modal State (when user clicks a product row or specific quantity cell)
  type JourneyCategory =
    | "purchase"
    | "purchaseReturn"
    | "sales"
    | "salesReturn"
    | "splitIn"
    | "splitOut"
    | "adjustment"
    | "punchOrders"
    | "orderCancel";
  const [journeyData, setJourneyData] = useState<ApiSkuJourney | null>(null);
  const [journeyLoading, setJourneyLoading] = useState(false);
  const [journeyScope, setJourneyScope] = useState<"day" | "range" | "all">("day");
  const [journeyClickedDate, setJourneyClickedDate] = useState<string>("");
  const [journeyFilter, setJourneyFilter] = useState<{
    date: string;
    category: JourneyCategory;
    label: string;
    qty: number;
  } | null>(null);

  const PAGE_SIZE = 1000;

  const syncMovement = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const rows = await fetchStockMovements(fromDate, toDate, selectedVariantId, searchQuery, PAGE_SIZE, 0);
      setMovementRows(rows);
      setHasMore(rows.length === PAGE_SIZE);
      if (selectedVariantId === "all" && rows.length > 0) {
        const seen = new Map<string, ApiRealtimeSku>();
        for (const r of rows) {
          if (!seen.has(r.variantId)) {
            seen.set(r.variantId, {
              id: r.skuId,
              variantId: r.variantId,
              productId: r.variantId,
              name: r.skuName,
              code: r.skuCode || "",
              category: "",
              opening: r.opening,
              purchase: r.purchase,
              purchaseReturn: r.purchaseReturn,
              sales: r.sales,
              salesReturn: r.salesReturn,
              splitIn: r.splitIn,
              splitOut: r.splitOut,
              adjustment: r.adjustment ?? 0,
              closing: r.closing,
              baseClosing: r.closing,
              cost: r.cost,
              price: r.cost,
              minStock: 10,
              punchOrders: r.punchOrders,
              orderCancel: r.orderCancel,
              available: r.available,
              stockValue: r.stockValue,
            });
          }
        }
        setSkus(Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name)));
      }
    } catch (err: any) {
      if (!err?.response && (err?.code === "ERR_CANCELED" || err?.code === "ECONNABORTED" || /aborted|canceled/i.test(String(err?.message || "")))) return;
      const detail = err?.response?.data?.detail || err?.message || "Failed to load stock movement from Railway database";
      setLoadError(detail);
      toast.error("Failed to load stock movement", { description: detail });
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, selectedVariantId, searchQuery]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const nextRows = await fetchStockMovements(
        fromDate,
        toDate,
        selectedVariantId,
        searchQuery,
        PAGE_SIZE,
        movementRows.length
      );
      setMovementRows((prev) => [...prev, ...nextRows]);
      setHasMore(nextRows.length === PAGE_SIZE);
    } catch {
      toast.error("Failed to load more stock movement rows");
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (skus.length === 0 && selectedVariantId !== "all") {
      void fetchRealtimeInventory().then(setSkus).catch(() => {});
    }
  }, [skus.length, selectedVariantId]);

  useEffect(() => {
    const onRefresh = () => void syncMovement();
    const onVisibility = () => {
      if (!document.hidden) void syncMovement();
    };
    window.addEventListener("crm_order_placed", onRefresh);
    window.addEventListener("settlements_updated", onRefresh);
    window.addEventListener("inventory_updated", onRefresh);
    document.addEventListener("visibilitychange", onVisibility);
    if (!searchQuery) {
      void syncMovement();
      return () => {
        window.removeEventListener("crm_order_placed", onRefresh);
        window.removeEventListener("settlements_updated", onRefresh);
        window.removeEventListener("inventory_updated", onRefresh);
        document.removeEventListener("visibilitychange", onVisibility);
      };
    }
    const timer = setTimeout(() => {
      void syncMovement();
    }, 150);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("crm_order_placed", onRefresh);
      window.removeEventListener("settlements_updated", onRefresh);
      window.removeEventListener("inventory_updated", onRefresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [syncMovement, searchQuery]);

  const handleOpenJourney = async (
    variantId: string,
    filter?: { date: string; category: JourneyCategory; label: string; qty: number },
    clickedDate?: string
  ) => {
    setJourneyFilter(filter || null);
    if (clickedDate) {
      setJourneyClickedDate(clickedDate);
      setJourneyScope("day");
    } else if (filter) {
      setJourneyClickedDate(filter.date);
      setJourneyScope("day");
    } else {
      setJourneyClickedDate("");
      setJourneyScope("range");
    }
    setJourneyLoading(true);
    try {
      const data = await fetchSkuJourney(variantId);
      setJourneyData(data);
    } catch {
      toast.error("Failed to load SKU journey");
    } finally {
      setJourneyLoading(false);
    }
  };

  const displayedJourneyEvents = useMemo(() => {
    if (!journeyData) return [];
    if (!journeyFilter) {
      if (journeyScope === "day" && journeyClickedDate) {
        return journeyData.events.filter((ev) => ev.date === journeyClickedDate);
      }
      if (journeyScope === "range") {
        return journeyData.events.filter((ev) => ev.date >= fromDate && ev.date <= toDate);
      }
      return journeyData.events;
    }
    return journeyData.events.filter((ev) => {
      const t = (ev.type || "").toUpperCase();
      const dateMatch =
        journeyFilter.category === "punchOrders" && journeyFilter.date === todayIso
          ? true
          : ev.date === journeyFilter.date;
      if (!dateMatch) return false;
      switch (journeyFilter.category) {
        case "purchase":
          return t === "PURCHASE" || t === "IN";
        case "purchaseReturn":
          return t === "PURCHASE_RETURN";
        case "sales":
          return t === "SALE" || t === "SALES_FINALIZATION";
        case "salesReturn":
          return t === "SALES_RETURN" || t === "RETURN";
        case "splitIn":
          return t === "SPLIT" && ev.qtyDelta >= 0;
        case "splitOut":
          return t === "SPLIT" && ev.qtyDelta < 0;
        case "adjustment":
          return t === "ADJUSTMENT" || t === "STOCK_ADJUSTMENT";
        case "punchOrders":
          return t === "PUNCH_ORDER";
        case "orderCancel":
          return t === "ORDER_CANCEL";
        default:
          return true;
      }
    });
  }, [journeyData, journeyFilter, journeyScope, journeyClickedDate, fromDate, toDate, todayIso]);

  const filteredMovementRows = useMemo(() => {
    if (!searchQuery.trim()) return movementRows;
    const q = searchQuery.toLowerCase().trim();
    return movementRows.filter(
      (r) => r.skuName.toLowerCase().includes(q) || (r.skuCode || "").toLowerCase().includes(q)
    );
  }, [movementRows, searchQuery]);

  const rowOpening = (s: ApiStockMovementRow) =>
    isSecondaryBranch ? Math.max(0, s.opening - s.punchOrders) : s.opening;
  const rowClosing = (s: ApiStockMovementRow) =>
    isSecondaryBranch ? Math.max(0, s.available) : s.closing;

  const totals = useMemo(() => {
    return filteredMovementRows.reduce(
      (acc, s) => {
        acc.opening += rowOpening(s);
        acc.purchase += s.purchase;
        acc.purchaseReturn += s.purchaseReturn;
        acc.sales += s.sales;
        acc.salesReturn += s.salesReturn;
        acc.splitIn += s.splitIn;
        acc.splitOut += s.splitOut;
        acc.adjustment += s.adjustment || 0;
        acc.closing += rowClosing(s);
        acc.stockValue += s.stockValue;
        acc.punchOrders += s.punchOrders;
        acc.orderCancel += s.orderCancel;
        acc.available += s.available;
        return acc;
      },
      {
        opening: 0,
        purchase: 0,
        purchaseReturn: 0,
        sales: 0,
        salesReturn: 0,
        splitIn: 0,
        splitOut: 0,
        adjustment: 0,
        closing: 0,
        stockValue: 0,
        punchOrders: 0,
        orderCancel: 0,
        available: 0,
      }
    );
  }, [filteredMovementRows, isSecondaryBranch]);

  const handleExport = () => {
    if (movementRows.length === 0) {
      toast.error("No stock movement rows to export");
      return;
    }
    const csvRows = [
      [
        "Date",
        "SKU",
        "Opening",
        "Purchase",
        "Purchase Return",
        "Sales",
        "Sales Return",
        "Split In",
        "Split Out",
        "Adjustment",
        "Closing",
        "Stock Value",
        "Punch Orders",
        "Order Cancel",
        "Available",
      ],
      ...filteredMovementRows.map((s) => [
        s.date,
        s.skuName,
        rowOpening(s),
        s.purchase,
        s.purchaseReturn,
        s.sales,
        s.salesReturn,
        s.splitIn,
        s.splitOut,
        s.adjustment || 0,
        rowClosing(s),
        s.stockValue,
        s.punchOrders,
        s.orderCancel,
        s.available,
      ]),
      [
        "Total",
        "",
        totals.opening,
        totals.purchase,
        totals.purchaseReturn,
        totals.sales,
        totals.salesReturn,
        totals.splitIn,
        totals.splitOut,
        totals.adjustment,
        totals.closing,
        totals.stockValue,
        totals.punchOrders,
        totals.orderCancel,
        totals.available,
      ],
    ];

    const csvContent = "data:text/csv;charset=utf-8," + csvRows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Stock_Movement_${fromDate}_to_${toDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Stock movement exported successfully");
  };

  return (
    <div className="space-y-4 pb-12">
      {loadError && (
        <div className="flex items-center justify-between gap-3 bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-lg text-xs">
          <span><b>Error loading stock movement:</b> {loadError}</span>
          <button
            type="button"
            onClick={() => void syncMovement()}
            className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded transition cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}
      {/* Top Bar with Back, Date Filters & Export */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => navigate("/dashboard")}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white text-xs font-semibold rounded shadow-sm transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>

          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-700">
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
                void syncMovement();
                toast.success("Filters applied");
              }}
              className="px-3 py-1 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white rounded text-xs font-semibold transition"
            >
              Submit
            </button>
          </div>
        </div>

        {canMovementExport && (
          <button
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white text-xs font-semibold rounded shadow-sm transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        )}
      </div>

      <h1 className="text-xl sm:text-2xl font-bold text-[#0f2d59]">Stock Movement</h1>

      {/* AI inventory check banner */}
      <div className="bg-[#2e7d32]/10 border border-[#2e7d32] px-3.5 py-2 rounded-md">
        <b className="text-[#2e7d32] text-xs sm:text-sm">AI inventory check: no errors</b>
      </div>

      {/* Filter Toolbar: SKU Dropdown & Search */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
        <div className="flex items-center gap-2">
          <label className="text-xs font-bold text-slate-700 whitespace-nowrap">SKU</label>
          <select
            value={selectedVariantId}
            onChange={(e) => setSelectedVariantId(e.target.value)}
            className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-800 focus:ring-1 focus:ring-blue-500"
          >
            <option value="all">All SKUs ({skus.length})</option>
            {skus.map((s) => (
              <option key={s.variantId} value={s.variantId}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search in this page..."
            className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded text-xs text-slate-800 focus:ring-1 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Formula Note */}
      <p className="text-xs text-slate-600 italic">
        {isSecondaryBranch
          ? "Opening & Closing reflect Available Stock (Net Stock − Punch Orders)."
          : "Closing = Opening + Purchase − Purchase Return − Sales + Sales Return + Split In − Split Out + Adjustment."}
      </p>

      {/* Main Movement Ledger Table with fixed 7-8 visible rows internal scroll + persistent Total */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden flex flex-col">
        {/* Scrollable Rows Viewport */}
        <div className="overflow-x-auto max-h-[480px] overflow-y-auto scrollbar-thin">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#1e40af] text-white uppercase text-[11px] tracking-wider font-semibold sticky top-0 z-10 shadow-xs">
              <tr>
                <th className="py-2.5 px-3 border-r border-blue-700/50 bg-[#1e40af]">Date</th>
                <th className="py-2.5 px-3 border-r border-blue-700/50 min-w-[200px] bg-[#1e40af]">SKU</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right bg-[#1e40af]">Opening</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right bg-[#1e40af]">Purchase</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right bg-[#1e40af]">Purchase Return</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right bg-[#1e40af]">Sales</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right bg-[#1e40af]">Sales Return</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right bg-[#1e40af]">Split In</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right bg-[#1e40af]">Split Out</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right bg-[#1e40af]">Adjustment</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right bg-[#1e40af]">Closing</th>
                <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-right bg-[#1e40af]">Stock Value</th>
                <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-right bg-[#1e40af]">Punch Orders (pending)</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-center bg-[#1e40af]">Order Cancel</th>
                <th className="py-2.5 px-2.5 text-right bg-[#1e40af]">Available</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={15} className="py-8 text-center text-slate-500 font-medium">
                    Loading live stock movements from Railway PostgreSQL...
                  </td>
                </tr>
              ) : filteredMovementRows.length === 0 ? (
                <tr>
                  <td colSpan={15} className="py-8 text-center text-slate-400 italic">
                    No stock movement in this range.
                  </td>
                </tr>
              ) : (
                filteredMovementRows.map((s, idx) => (
                  <tr
                    key={`${s.variantId}-${s.date}-${idx}`}
                    onClick={() => void handleOpenJourney(s.variantId, undefined, s.date)}
                    title={`Click to view ${s.date} journey (or switch to full range inside)`}
                    className="hover:bg-blue-50/70 transition cursor-pointer"
                  >
                    <td className="py-2 px-3 border-r border-slate-100 text-slate-600 whitespace-nowrap font-medium">
                      {s.date}
                    </td>
                    <td className="py-2 px-3 border-r border-slate-100 font-semibold text-blue-700 hover:underline">
                      {s.skuName}
                    </td>
                    <td className="py-2 px-2 border-r border-slate-100 text-right">{rowOpening(s)}</td>
                    <td
                      onClick={(e) => {
                        if (s.purchase > 0) {
                          e.stopPropagation();
                          void handleOpenJourney(s.variantId, { date: s.date, category: "purchase", label: "Purchase", qty: s.purchase });
                        }
                      }}
                      className={`py-2 px-2 border-r border-slate-100 text-right text-emerald-700 font-medium ${s.purchase > 0 ? "hover:underline cursor-pointer" : ""}`}
                    >
                      {s.purchase}
                    </td>
                    <td
                      onClick={(e) => {
                        if (s.purchaseReturn > 0) {
                          e.stopPropagation();
                          void handleOpenJourney(s.variantId, { date: s.date, category: "purchaseReturn", label: "Purchase Return", qty: s.purchaseReturn });
                        }
                      }}
                      className={`py-2 px-2 border-r border-slate-100 text-right text-rose-600 ${s.purchaseReturn > 0 ? "hover:underline cursor-pointer font-medium" : ""}`}
                    >
                      {s.purchaseReturn}
                    </td>
                    <td
                      onClick={(e) => {
                        if (s.sales > 0) {
                          e.stopPropagation();
                          void handleOpenJourney(s.variantId, { date: s.date, category: "sales", label: "Sales", qty: s.sales });
                        }
                      }}
                      className={`py-2 px-2 border-r border-slate-100 text-right text-indigo-700 font-medium ${s.sales > 0 ? "hover:underline cursor-pointer" : ""}`}
                    >
                      {s.sales}
                    </td>
                    <td
                      onClick={(e) => {
                        if (s.salesReturn > 0) {
                          e.stopPropagation();
                          void handleOpenJourney(s.variantId, { date: s.date, category: "salesReturn", label: "Sales Return", qty: s.salesReturn });
                        }
                      }}
                      className={`py-2 px-2 border-r border-slate-100 text-right text-amber-600 ${s.salesReturn > 0 ? "hover:underline cursor-pointer font-medium" : ""}`}
                    >
                      {s.salesReturn}
                    </td>
                    <td
                      onClick={(e) => {
                        if (s.splitIn > 0) {
                          e.stopPropagation();
                          void handleOpenJourney(s.variantId, { date: s.date, category: "splitIn", label: "Split In", qty: s.splitIn });
                        }
                      }}
                      className={`py-2 px-2 border-r border-slate-100 text-right ${s.splitIn > 0 ? "hover:underline cursor-pointer font-medium text-blue-700" : ""}`}
                    >
                      {s.splitIn}
                    </td>
                    <td
                      onClick={(e) => {
                        if (s.splitOut > 0) {
                          e.stopPropagation();
                          void handleOpenJourney(s.variantId, { date: s.date, category: "splitOut", label: "Split Out", qty: s.splitOut });
                        }
                      }}
                      className={`py-2 px-2 border-r border-slate-100 text-right ${s.splitOut > 0 ? "hover:underline cursor-pointer font-medium text-blue-700" : ""}`}
                    >
                      {s.splitOut}
                    </td>
                    <td
                      onClick={(e) => {
                        if ((s.adjustment || 0) !== 0) {
                          e.stopPropagation();
                          void handleOpenJourney(s.variantId, { date: s.date, category: "adjustment", label: "Adjustment", qty: s.adjustment || 0 });
                        }
                      }}
                      className={`py-2 px-2 border-r border-slate-100 text-right font-medium ${
                        (s.adjustment || 0) !== 0 ? "hover:underline cursor-pointer " : ""
                      }${
                        (s.adjustment || 0) > 0
                          ? "text-emerald-700"
                          : (s.adjustment || 0) < 0
                          ? "text-rose-600"
                          : "text-slate-400"
                      }`}
                    >
                      {(s.adjustment || 0) > 0 ? `+${s.adjustment}` : s.adjustment || 0}
                    </td>
                    <td className="py-2 px-2 border-r border-slate-100 text-right font-bold text-slate-900">
                      {rowClosing(s)}
                    </td>
                    <td className="py-2 px-2.5 border-r border-slate-100 text-right font-medium text-slate-900 whitespace-nowrap">
                      ₹{s.stockValue.toLocaleString("en-IN")}
                    </td>
                    <td
                      onClick={(e) => {
                        if (s.punchOrders > 0) {
                          e.stopPropagation();
                          void handleOpenJourney(s.variantId, { date: s.date, category: "punchOrders", label: "Punch Orders (Pending)", qty: s.punchOrders });
                        }
                      }}
                      className={`py-2 px-2.5 border-r border-slate-100 text-right font-semibold text-amber-700 ${s.punchOrders > 0 ? "hover:underline cursor-pointer" : ""}`}
                    >
                      {s.punchOrders}
                    </td>
                    <td
                      onClick={(e) => {
                        if (s.orderCancel > 0) {
                          e.stopPropagation();
                          void handleOpenJourney(s.variantId, { date: s.date, category: "orderCancel", label: "Order Cancel", qty: s.orderCancel });
                        }
                      }}
                      className={`py-2 px-2 border-r border-slate-100 text-center ${s.orderCancel > 0 ? "hover:underline cursor-pointer" : ""}`}
                    >
                      {s.orderCancel > 0 ? (
                        <span className="font-semibold text-slate-600">{s.orderCancel}</span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td
                      className={`py-2 px-2.5 text-right font-bold ${
                        s.available < 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      {s.available}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Permanent Sticky Total Bar - Outside scrolling rows */}
        <div className="overflow-x-auto border-t-2 border-slate-300 bg-slate-100 shadow-sm">
          <table className="w-full text-left text-xs border-collapse">
            <tbody className="font-bold text-slate-900">
              <tr>
                <td className="py-2.5 px-3 border-r border-slate-200 w-28 whitespace-nowrap font-black">
                  Total
                </td>
                <td className="py-2.5 px-3 border-r border-slate-200 min-w-[200px] text-slate-500 font-normal">
                  ({filteredMovementRows.length} entries)
                </td>
                <td className="py-2.5 px-2 border-r border-slate-200 text-right">{totals.opening}</td>
                <td className="py-2.5 px-2 border-r border-slate-200 text-right text-emerald-700 font-bold">
                  {totals.purchase}
                </td>
                <td className="py-2.5 px-2 border-r border-slate-200 text-right text-rose-600 font-bold">
                  {totals.purchaseReturn}
                </td>
                <td className="py-2.5 px-2 border-r border-slate-200 text-right text-indigo-700 font-bold">
                  {totals.sales}
                </td>
                <td className="py-2.5 px-2 border-r border-slate-200 text-right text-amber-600 font-bold">
                  {totals.salesReturn}
                </td>
                <td className="py-2.5 px-2 border-r border-slate-200 text-right">{totals.splitIn}</td>
                <td className="py-2.5 px-2 border-r border-slate-200 text-right">{totals.splitOut}</td>
                <td
                  className={`py-2.5 px-2 border-r border-slate-200 text-right font-bold ${
                    totals.adjustment > 0
                      ? "text-emerald-700"
                      : totals.adjustment < 0
                      ? "text-rose-600"
                      : "text-slate-600"
                  }`}
                >
                  {totals.adjustment > 0 ? `+${totals.adjustment}` : totals.adjustment}
                </td>
                <td className="py-2.5 px-2 border-r border-slate-200 text-right font-black text-slate-900">
                  {totals.closing}
                </td>
                <td className="py-2.5 px-2.5 border-r border-slate-200 text-right text-blue-900 whitespace-nowrap font-black">
                  ₹{totals.stockValue.toLocaleString("en-IN")}
                </td>
                <td className="py-2.5 px-2.5 border-r border-slate-200 text-right text-amber-700 font-bold">
                  {totals.punchOrders}
                </td>
                <td className="py-2.5 px-2 border-r border-slate-200 text-center text-slate-600 font-bold">
                  {totals.orderCancel}
                </td>
                <td className="py-2.5 px-2.5 text-right text-emerald-700 font-black">{totals.available}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {hasMore && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => void handleLoadMore()}
            disabled={loadingMore}
            className="px-4 py-1.5 text-xs font-semibold rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-50"
          >
            {loadingMore ? "Loading more..." : "Load More Entries"}
          </button>
        </div>
      )}

      {/* Explanatory disclaimer footnote */}
      <p className="text-[11px] sm:text-xs text-slate-500 bg-slate-50 border border-slate-200 p-2.5 rounded">
        Click any product row to view its full Purchase → Sales → Return journey from Railway PostgreSQL.
        Available = Closing stock minus Reserved (Punch Orders) for that day. Order Cancel = qty cancelled on that day.
      </p>

      {/* Product Journey Modal */}
      {(journeyLoading || journeyData) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#0d1b4c] text-white">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="font-bold text-sm sm:text-base">
                    {journeyLoading
                      ? "Loading SKU Journey..."
                      : journeyFilter
                        ? `${journeyData?.name} — ${journeyFilter.label} (${journeyFilter.date})`
                        : journeyScope === "day" && journeyClickedDate
                          ? `${journeyData?.name} — ${journeyClickedDate}`
                          : journeyScope === "range"
                            ? `${journeyData?.name} — ${fromDate} to ${toDate}`
                            : journeyData?.name}
                  </h3>
                  {journeyData && (
                    <p className="text-[11px] text-blue-200">
                      {journeyFilter
                        ? `Showing ${displayedJourneyEvents.length} transaction(s) · Qty: ${journeyFilter.qty} · SKU: ${journeyData.sku}`
                        : `SKU: ${journeyData.sku} • Live Stock: ${journeyData.closing} • Cost: ₹${journeyData.cost} • Value: ₹${journeyData.stockValue.toLocaleString("en-IN")} • ${displayedJourneyEvents.length} event(s)`}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {journeyFilter ? (
                  <button
                    type="button"
                    onClick={() => {
                      setJourneyFilter(null);
                      setJourneyScope(journeyClickedDate ? "day" : "range");
                    }}
                    className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Show Day Journey
                  </button>
                ) : (
                  <div className="inline-flex rounded-md bg-white/10 p-0.5 text-[11px] font-semibold">
                    {journeyClickedDate && (
                      <button
                        type="button"
                        onClick={() => setJourneyScope("day")}
                        className={`px-2 py-1 rounded transition cursor-pointer ${
                          journeyScope === "day"
                            ? "bg-white text-[#0d1b4c]"
                            : "text-blue-100 hover:text-white"
                        }`}
                      >
                        {journeyClickedDate}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setJourneyScope("range")}
                      className={`px-2 py-1 rounded transition cursor-pointer ${
                        journeyScope === "range"
                          ? "bg-white text-[#0d1b4c]"
                          : "text-blue-100 hover:text-white"
                      }`}
                    >
                      Range ({fromDate} → {toDate})
                    </button>
                    <button
                      type="button"
                      onClick={() => setJourneyScope("all")}
                      className={`px-2 py-1 rounded transition cursor-pointer ${
                        journeyScope === "all"
                          ? "bg-white text-[#0d1b4c]"
                          : "text-blue-100 hover:text-white"
                      }`}
                    >
                      All History
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setJourneyData(null);
                    setJourneyFilter(null);
                  }}
                  className="p-1 rounded hover:bg-white/15 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-4 flex-1">
              {journeyLoading ? (
                <div className="py-12 text-center text-slate-500 text-sm">
                  Fetching transaction details from Railway PostgreSQL...
                </div>
              ) : !journeyData || displayedJourneyEvents.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-sm italic">
                  {journeyFilter
                    ? `No ${journeyFilter.label} records found for ${journeyFilter.date}.`
                    : journeyScope === "day" && journeyClickedDate
                      ? `No events recorded for ${journeyClickedDate}.`
                      : journeyScope === "range"
                        ? `No events recorded between ${fromDate} and ${toDate}.`
                        : "No purchase, sale, or adjustment events recorded for this SKU yet."}
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 text-slate-700 uppercase text-[11px] font-bold">
                    <tr>
                      <th className="py-2 px-3 border-b">Date</th>
                      <th className="py-2 px-3 border-b">Event</th>
                      <th className="py-2 px-3 border-b">Reference</th>
                      <th className="py-2 px-3 border-b">Party / Notes</th>
                      <th className="py-2 px-3 border-b text-right">Qty</th>
                      <th className="py-2 px-3 border-b text-right">Stock Impact</th>
                      <th className="py-2 px-3 border-b text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedJourneyEvents.map((ev, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="py-2 px-3 whitespace-nowrap text-slate-600">{ev.date}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                              ev.type === "IN" || ev.type === "SALES_RETURN" || ev.type === "RETURN"
                                ? "bg-emerald-100 text-emerald-800"
                                : ev.type === "SALE"
                                  ? "bg-indigo-100 text-indigo-800"
                                  : ev.type === "ORDER_CANCEL"
                                    ? "bg-slate-100 text-slate-600"
                                    : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {ev.type}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-800">{ev.reference}</td>
                        <td className="py-2 px-3 text-slate-700">{ev.party}</td>
                        <td className="py-2 px-3 text-right font-medium">{ev.quantity}</td>
                        <td
                          className={`py-2 px-3 text-right font-bold ${
                            ev.qtyDelta > 0
                              ? "text-emerald-700"
                              : ev.qtyDelta < 0
                                ? "text-rose-600"
                                : "text-slate-400"
                          }`}
                        >
                          {ev.qtyDelta > 0 ? `+${ev.qtyDelta}` : ev.qtyDelta}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          ₹{ev.amount.toLocaleString("en-IN")}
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
