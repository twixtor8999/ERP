import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Search,
  Check,
  Phone,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Sparkles,
  CalendarClock,
  TrendingDown,
  X,
  Package,
  Clock,
  ShoppingBag,
} from "lucide-react";
import { toast } from "sonner";
import { getAllCrmOrders, type CrmOrderRecord } from "@/features/crm/data/mockCrmReports";
import { apiClient } from "@/lib/api/client";
import realCustomersData from "@/data/realCustomers.json";

interface CallingRow {
  sl: number;
  id?: string;
  name: string;
  shop: string;
  village: string;
  villageKey: string;
  mobile: string;
  lastOrder: string;
  lastOrderTimestamp?: string;
  remark?: string;
  route?: string;
  beatDay?: string;
  orderCount?: number;
  avgOrderValue?: number;
  daysSinceLastOrder?: number | null;
  avgCycleDays?: number | null;
  smartPriority?: "FOLLOW_UP" | "OVERDUE_CYCLE" | "VALUE_DROP" | "NEW" | "HEALTHY";
  smartScore?: number;
  smartReason?: string;
  nextFollowUp?: {
    id: string;
    scheduled_at: string;
    scheduled_date: string;
    is_due_today: boolean;
    is_overdue: boolean;
    notes?: string | null;
    priority?: string;
  } | null;
}

interface Customer360Data {
  customer_id: string;
  customer_name: string;
  phone: string;
  order_count: number;
  total_spend: number;
  avg_order_value: number;
  days_since_last_order: number | null;
  avg_cycle_days: number | null;
  top_items: Array<{
    product_variant_id: string;
    product_name: string;
    total_qty: number;
    avg_unit_price: number;
    order_times: number;
  }>;
  recent_orders: Array<{
    id: string;
    order_number: string;
    order_date: string;
    total_amount: number;
    status: string;
  }>;
  upsell_suggestions: Array<{
    product_variant_id: string;
    product_name: string;
    popular_buyers: number;
    typical_price: number;
  }>;
  recent_calls: Array<{
    id: string;
    call_date: string;
    outcome: string;
    notes?: string | null;
  }>;
  next_follow_up: {
    id: string;
    scheduled_at: string;
    scheduled_date: string;
    notes?: string | null;
    priority?: string;
  } | null;
}

type SmartTab = "all" | "smart_queue" | "follow_ups" | "overdue_cycle";

function isValidCustomerRecord(name?: string, mobile?: string): boolean {
  if (!name || !name.trim()) return false;
  const lower = name.toLowerCase();
  for (const tag of [
    "pcs bag",
    "pcs box",
    "pcs pkt",
    "gm box",
    "gm pkt",
    "12pcs",
    "120pcs",
    "168pcs",
    "144pcs",
    "224pcs",
    "336pcs",
    "960pcs",
    "288pcs",
    "detergent powder",
    "glucose biscuit",
  ]) {
    if (lower.includes(tag)) return false;
  }
  if (mobile && (mobile.startsWith("900000") || mobile.startsWith("+91 900000"))) return false;
  return true;
}

export const DEFAULT_CALLINGS: CallingRow[] = [];

const REMARKS_LIST = [
  "Customer remark...",
  "Number not reachable / wrong — update new number",
  "Shop closed",
  "Call back later",
  "Stock available, order later",
  "Not interested",
  "Order placed",
];

export function CallingsRunSheetView() {
  const navigate = useNavigate();

  const initialCallings = useMemo<CallingRow[]>(() => {
    const DAYS_LIST = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    return (realCustomersData as any[])
      .filter((c) => isValidCustomerRecord(c.name, c.phone))
      .map((c, idx) => ({
        sl: idx + 1,
        id: String(c.id || `c-${idx}`),
        name: c.name || "Customer",
        shop: c.shop || c.shop_name || "Shop",
        village: c.village || "Bijapur",
        villageKey: c.village_key || "Nil",
        mobile: c.phone || "",
        lastOrder: c.status?.toLowerCase() === "active" ? "23-11-2026" : "—",
        route: c.route || "Bijapur",
        beatDay: c.beat_day || DAYS_LIST[idx % 7],
        remark: "Customer remark...",
      }));
  }, []);

  const [callings, setCallings] = useState<CallingRow[]>(initialCallings);
  const [beatDay, setBeatDay] = useState("All Days");
  const [routeName, setRouteName] = useState("All Routes");
  const [villageKey, setVillageKey] = useState("All Keys");
  const [village, setVillage] = useState("All villages");
  const [pageSearch, setPageSearch] = useState("");
  const [copiedMobile, setCopiedMobile] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);
  const [smartTab, setSmartTab] = useState<SmartTab>("all");
  const [selectedCustomer, setSelectedCustomer] = useState<CallingRow | null>(null);
  const [customer360, setCustomer360] = useState<Customer360Data | null>(null);
  const [loading360, setLoading360] = useState(false);
  const [savingQuickAction, setSavingQuickAction] = useState(false);

  const loadCallings = (signal?: { active: boolean }) => {
    apiClient
      .get<{ routes?: string[]; customers?: any[] }>("/api/v1/admin/crm/callings?limit=2500")
      .then((res) => {
        if ((signal && !signal.active) || !res.data?.customers || res.data.customers.length === 0) return;
        const DAYS_LIST = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
        const mapped: CallingRow[] = res.data.customers
          .filter((c: any) => isValidCustomerRecord(c.name || c.full_name || c.display_name, c.phone || c.mobile))
          .map((c: any, idx: number) => ({
            sl: idx + 1,
            id: String(c.id || `c-${idx}`),
            name: c.name || c.full_name || "Customer",
            shop: c.shop_name || c.shop || c.name || "Shop",
            village: c.village || c.route || "Bijapur",
            villageKey: c.village_key || "Nil",
            mobile: c.phone || c.mobile || "",
            lastOrder: c.last_order_date || "—",
            lastOrderTimestamp: c.last_order_timestamp || "",
            route: c.route || "Bijapur",
            beatDay: c.beat_day || DAYS_LIST[idx % 7],
            remark: c.last_call?.last_remark || c.last_remark || c.remark || "Customer remark...",
            orderCount: c.order_count ?? 0,
            avgOrderValue: c.avg_order_value ?? 0,
            daysSinceLastOrder: c.days_since_last_order ?? null,
            avgCycleDays: c.avg_cycle_days ?? null,
            smartPriority: c.smart_priority || "HEALTHY",
            smartScore: c.smart_score ?? 10,
            smartReason: c.smart_reason || "",
            nextFollowUp: c.next_follow_up || null,
          }));
        setCallings(mapped);
      })
      .catch(() => {
        // Fallback preloaded customers remain active
      });
  };

  useEffect(() => {
    const signal = { active: true };
    loadCallings(signal);
    return () => {
      signal.active = false;
    };
  }, []);

  const openCustomer360 = (row: CallingRow) => {
    setSelectedCustomer(row);
    setCustomer360(null);
    if (!row.id || row.id.startsWith("c-")) return;
    setLoading360(true);
    apiClient
      .get<Customer360Data>(`/api/v1/admin/crm/customer-360/${row.id}`)
      .then((res) => setCustomer360(res.data))
      .catch(() => toast.error("Failed to load Customer 360 insights"))
      .finally(() => setLoading360(false));
  };

  const handleQuickOutcome = async (
    outcome: string,
    notes: string,
    followUpDays?: number
  ) => {
    if (!selectedCustomer?.id) return;
    setSavingQuickAction(true);
    try {
      await apiClient.post("/api/v1/admin/crm/log-call", {
        customer_id: selectedCustomer.id,
        outcome,
        notes,
        duration_seconds: 0,
        follow_up_days: followUpDays,
      });
      toast.success(
        followUpDays
          ? `Saved & follow-up scheduled in ${followUpDays}d`
          : `Call outcome saved: ${notes}`
      );
      loadCallings();
      openCustomer360(selectedCustomer);
    } catch {
      toast.error("Failed to save call outcome");
    } finally {
      setSavingQuickAction(false);
    }
  };

  const availableRoutes = useMemo(() => {
    const set = new Set<string>();
    callings.forEach((c) => {
      const matchDay = beatDay === "All Days" || (c.beatDay || "").toLowerCase() === beatDay.toLowerCase();
      if (matchDay && c.route) {
        set.add(c.route);
      }
    });
    return ["All Routes", ...Array.from(set).sort()];
  }, [callings, beatDay]);

  // If selected route is not valid for current beatDay, auto-reset to "All Routes"
  useEffect(() => {
    if (routeName !== "All Routes" && !availableRoutes.includes(routeName)) {
      setRouteName("All Routes");
      setVillage("All villages");
    }
  }, [availableRoutes, routeName]);

  const availableVillages = useMemo(() => {
    const vSet = new Set<string>();
    callings.forEach((c) => {
      const matchRoute = routeName === "All Routes" || (c.route || "").toLowerCase() === routeName.toLowerCase();
      const matchDay = beatDay === "All Days" || (c.beatDay || "").toLowerCase() === beatDay.toLowerCase();
      if (matchRoute && matchDay && c.village && c.village !== "—") {
        vSet.add(c.village);
      }
    });
    return ["All villages", ...Array.from(vSet).sort()];
  }, [callings, routeName, beatDay]);

  const handleCopy = (mobile: string) => {
    navigator.clipboard?.writeText(mobile);
    setCopiedMobile(mobile);
    toast.success("Phone Number Copied!", {
      description: `${mobile} copied to clipboard`,
    });
    setTimeout(() => setCopiedMobile(null), 1500);
  };

  const handleRemarkChange = (sl: number, val: string) => {
    const target = callings.find((c) => c.sl === sl);
    setCallings((prev) =>
      prev.map((c) => (c.sl === sl ? { ...c, remark: val } : c))
    );
    if (val && val !== "Customer remark...") {
      if (target && (target as any).id) {
        apiClient
          .post("/api/v1/admin/crm/log-call", {
            customer_id: String((target as any).id),
            outcome: "CALLBACK",
            notes: val,
            duration_seconds: 0,
          })
          .catch(() => toast.error("Failed to save remark on server"));
      }
      toast.success("Remark Recorded", {
        description: `Customer remark updated: "${val}"`,
      });
    }
  };

  // Load dynamic orders and merge with callings so latest orders show on top
  const mergedCallings = useMemo((): CallingRow[] => {
    try {
      const allOrders = getAllCrmOrders();
      // Map customerPhone/name to latest order
      const orderMap = new Map<string, CrmOrderRecord>();
      for (const ord of allOrders) {
        const phone = (ord.customerPhone || "").replace(/\D/g, "");
        const name = ord.customerName.toLowerCase().trim();
        if (phone && !orderMap.has(phone)) {
          orderMap.set(phone, ord);
        }
        if (name && !orderMap.has(name)) {
          orderMap.set(name, ord);
        }
      }

      const updated = callings.map((c) => {
        const cleanMobile = c.mobile.replace(/\D/g, "");
        const cleanName = c.name.toLowerCase().trim();
        const matched = orderMap.get(cleanMobile) || orderMap.get(cleanName);

        if (matched) {
          // Format date as YYYY-MM-DD
          let formattedDate = matched.orderDate;
          if (formattedDate.includes("-") && formattedDate.split("-")[0]?.length === 2) {
            const [d, m, y] = formattedDate.split("-");
            formattedDate = `${y}-${m}-${d}`;
          }
          return {
            ...c,
            lastOrder: formattedDate || c.lastOrder,
            lastOrderTimestamp: matched.placedTimestamp || `${formattedDate} 10:00 am`,
          };
        }
        return c;
      });

      // Sort with latest order dates/calls on top (descending)
      return updated.sort((a, b) => {
        const dateA = a.lastOrder || "";
        const dateB = b.lastOrder || "";
        if (dateA !== dateB) {
          return dateB.localeCompare(dateA); // newest date first
        }
        return (b.lastOrderTimestamp || "").localeCompare(a.lastOrderTimestamp || "");
      });
    } catch {
      return callings;
    }
  }, [callings]);

  const smartCounts = useMemo(() => {
    let smartQueue = 0;
    let followUps = 0;
    let overdueCycle = 0;
    for (const c of mergedCallings) {
      if (c.smartPriority === "FOLLOW_UP") {
        followUps += 1;
        smartQueue += 1;
      } else if (c.smartPriority === "OVERDUE_CYCLE") {
        overdueCycle += 1;
        smartQueue += 1;
      } else if (c.smartPriority === "VALUE_DROP") {
        smartQueue += 1;
      }
    }
    return { total: mergedCallings.length, smartQueue, followUps, overdueCycle };
  }, [mergedCallings]);

  const filteredCallings = useMemo(() => {
    const filtered = mergedCallings.filter((c) => {
      if (smartTab === "smart_queue") {
        if (!["FOLLOW_UP", "OVERDUE_CYCLE", "VALUE_DROP"].includes(c.smartPriority || "")) {
          return false;
        }
      } else if (smartTab === "follow_ups") {
        if (c.smartPriority !== "FOLLOW_UP" && !c.nextFollowUp) return false;
      } else if (smartTab === "overdue_cycle") {
        if (c.smartPriority !== "OVERDUE_CYCLE") return false;
      }

      const cRoute = (c as any).route || "";
      const cBeatDay = (c as any).beatDay || "";
      const matchRoute = routeName === "All Routes" || cRoute.toLowerCase() === routeName.toLowerCase();
      const matchDay = beatDay === "All Days" || cBeatDay.toLowerCase() === beatDay.toLowerCase();
      const matchKey =
        villageKey === "All Keys" ||
        villageKey === "Nil" ||
        (c.villageKey || "Nil").toLowerCase() === villageKey.toLowerCase();
      const matchVillage =
        village === "All villages" ||
        (c.village || "").toLowerCase() === village.toLowerCase();

      if (!pageSearch) return matchRoute && matchDay && matchKey && matchVillage;

      const q = pageSearch.toLowerCase().trim();
      const matchSearch =
        c.name.toLowerCase().includes(q) ||
        c.shop.toLowerCase().includes(q) ||
        c.mobile.includes(q) ||
        c.village.toLowerCase().includes(q);

      return matchRoute && matchDay && matchKey && matchVillage && matchSearch;
    });

    if (smartTab !== "all") {
      return [...filtered].sort((a, b) => (b.smartScore || 0) - (a.smartScore || 0));
    }
    return filtered;
  }, [mergedCallings, smartTab, routeName, beatDay, villageKey, village, pageSearch]);

  // Reset pagination to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [smartTab, routeName, beatDay, villageKey, village, pageSearch, pageSize]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredCallings.length / (pageSize === -1 ? filteredCallings.length || 1 : pageSize))
  );
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedCallings = useMemo(() => {
    if (pageSize === -1) return filteredCallings;
    const start = (safePage - 1) * pageSize;
    return filteredCallings.slice(start, start + pageSize);
  }, [filteredCallings, safePage, pageSize]);

  return (
    <div className="space-y-3 font-sans antialiased text-[#0f172a]">
      {/* Top Bar: Back button matching Reference App */}
      <div>
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 bg-[#132038] hover:bg-[#1c2e4f] text-white px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>
      </div>

      {/* Title & Smart Queue Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h1 className="text-xl sm:text-2xl font-black text-[#1e293b] tracking-tight">
          Callings
        </h1>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSmartTab("smart_queue")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              smartTab === "smart_queue"
                ? "bg-blue-600 text-white shadow-xs"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Call Today ({smartCounts.smartQueue})</span>
          </button>
          <button
            type="button"
            onClick={() => setSmartTab("follow_ups")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              smartTab === "follow_ups"
                ? "bg-amber-600 text-white shadow-xs"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            <span>Follow-ups ({smartCounts.followUps})</span>
          </button>
          <button
            type="button"
            onClick={() => setSmartTab("overdue_cycle")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              smartTab === "overdue_cycle"
                ? "bg-rose-600 text-white shadow-xs"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <TrendingDown className="w-3.5 h-3.5" />
            <span>Overdue Cycle ({smartCounts.overdueCycle})</span>
          </button>
          <button
            type="button"
            onClick={() => setSmartTab("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              smartTab === "all"
                ? "bg-[#132038] text-white shadow-xs"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            All ({smartCounts.total})
          </button>
        </div>
      </div>

      {/* Page Search Input */}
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

      {/* Filter Row: Beat Day, Route Name, Village Key, Village, Pagination */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs space-y-2">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
          {/* Beat Day */}
          <div>
            <label className="text-[11px] font-bold text-slate-500 block mb-1">
              Beat Day
            </label>
            <select
              value={beatDay}
              onChange={(e) => setBeatDay(e.target.value)}
              className="w-full text-xs font-bold text-slate-800 bg-[#f8fafc] border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none"
            >
              <option value="All Days">All Days</option>
              <option value="Monday">Monday</option>
              <option value="Tuesday">Tuesday</option>
              <option value="Wednesday">Wednesday</option>
              <option value="Thursday">Thursday</option>
              <option value="Friday">Friday</option>
              <option value="Saturday">Saturday</option>
              <option value="Sunday">Sunday</option>
            </select>
          </div>

          {/* Route Name */}
          <div>
            <label className="text-[11px] font-bold text-slate-500 block mb-1">
              Route Name
            </label>
            <select
              value={routeName}
              onChange={(e) => {
                setRouteName(e.target.value);
                setVillage("All villages");
              }}
              className="w-full text-xs font-bold text-slate-800 bg-[#f8fafc] border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none"
            >
              {availableRoutes.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          {/* Village Key */}
          <div>
            <label className="text-[11px] font-bold text-slate-500 block mb-1">
              Village Key
            </label>
            <select
              value={villageKey}
              onChange={(e) => setVillageKey(e.target.value)}
              className="w-full text-xs font-bold text-slate-800 bg-[#f8fafc] border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none"
            >
              <option value="All Keys">All Keys</option>
              <option value="Nil">Nil</option>
              <option value="V1">V1</option>
              <option value="V2">V2</option>
              <option value="V3">V3</option>
              <option value="V4">V4</option>
              <option value="V5">V5</option>
            </select>
          </div>

          {/* Village */}
          <div>
            <label className="text-[11px] font-bold text-slate-500 block mb-1">
              Village
            </label>
            <select
              value={village}
              onChange={(e) => setVillage(e.target.value)}
              className="w-full text-xs font-bold text-slate-800 bg-[#f8fafc] border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none"
            >
              {availableVillages.map((v) => (
                <option key={v} value={v}>
                  {v === "All villages"
                    ? `All villages (${availableVillages.length > 1 ? availableVillages.length - 1 : 0})`
                    : v}
                </option>
              ))}
            </select>
          </div>

          {/* Pagination Buttons */}
          <div className="flex items-center gap-2 justify-end col-span-2 sm:col-span-1 pt-1">
            <button
              type="button"
              disabled={availableVillages.indexOf(village) <= 1 && village !== "All villages"}
              onClick={() => {
                const villagesOnly = availableVillages.slice(1);
                const curIdx = villagesOnly.indexOf(village);
                const prev = curIdx > 0 ? villagesOnly[curIdx - 1] : undefined;
                if (prev) {
                  setVillage(prev);
                } else {
                  setVillage("All villages");
                }
              }}
              className="text-xs font-bold text-slate-700 disabled:text-slate-400 px-2 py-1 rounded hover:bg-slate-100 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed"
            >
              ← Previous
            </button>
            <button
              type="button"
              onClick={() => {
                const villagesOnly = availableVillages.slice(1);
                if (village === "All villages") {
                  const first = villagesOnly[0];
                  if (first) setVillage(first);
                } else {
                  const curIdx = villagesOnly.indexOf(village);
                  const next = (curIdx >= 0 && curIdx < villagesOnly.length - 1) ? villagesOnly[curIdx + 1] : undefined;
                  if (next) {
                    setVillage(next);
                  }
                }
              }}
              className="bg-[#132038] hover:bg-[#1c2e4f] text-white text-xs font-bold px-3 py-1 rounded-md shadow-2xs cursor-pointer"
            >
              Next →
            </button>
          </div>
        </div>

        {/* Route Summary Sub-line */}
        <div className="pt-1 text-[11px] font-bold text-slate-500">
          {beatDay} · {routeName} · {availableVillages.length > 1 ? availableVillages.length - 1 : 0} village(s) · {filteredCallings.length} customer(s)
          {filteredCallings.length > 0 && pageSize !== -1 && ` · Page ${safePage} of ${totalPages}`}
        </div>
      </div>

      {/* Callings Table matching Reference App Screenshot 9 with internal 8-row viewport scroll */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="max-h-[520px] overflow-y-auto overflow-x-auto scrollbar-thin scrollbar-thumb-slate-300">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 shadow-xs">
              <tr className="bg-[#2563eb] text-white font-extrabold text-[12px]">
                <th className="py-2.5 px-3 text-left w-10">Sl</th>
                <th className="py-2.5 px-3 text-left">Customer Name</th>
                <th className="py-2.5 px-3 text-left">Village</th>
                <th className="py-2.5 px-3 text-left">Village Key</th>
                <th className="py-2.5 px-3 text-left">Mobile No</th>
                <th className="py-2.5 px-3 text-left">Last order</th>
                <th className="py-2.5 px-3 text-left">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-semibold">
              {paginatedCallings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 bg-slate-50/50">
                    <p className="text-sm font-bold text-slate-700">No customers found for this filter</p>
                    <p className="text-xs text-slate-400 mt-1">
                      {beatDay !== "All Days" && `Beat Day "${beatDay}" `}
                      {routeName !== "All Routes" && `on route "${routeName}" `}
                      has 0 customers matching your filters.
                    </p>
                    <button
                      onClick={() => {
                        setBeatDay("All Days");
                        setRouteName("All Routes");
                        setVillageKey("All Keys");
                        setVillage("All villages");
                        setPageSearch("");
                      }}
                      className="mt-3 px-3.5 py-1.5 bg-[#132038] hover:bg-[#1c2e4f] text-white text-xs font-bold rounded-lg shadow-xs cursor-pointer transition"
                    >
                      Show All Days & Routes
                    </button>
                  </td>
                </tr>
              ) : (
                paginatedCallings.map((c) => (
                  <tr key={c.id || c.sl} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-3 text-slate-500 font-bold">{c.sl}</td>
                    <td className="py-3 px-3">
                      <button
                        type="button"
                        onClick={() => openCustomer360(c)}
                        className="text-left group cursor-pointer"
                        title="Open Customer 360° Insights"
                      >
                        <div className="font-bold text-slate-900 group-hover:text-blue-600 underline-offset-2 group-hover:underline">
                          {c.name}
                        </div>
                        <div className="text-[11px] text-slate-400 font-medium">{c.shop}</div>
                      </button>
                      {c.smartPriority && c.smartPriority !== "HEALTHY" && c.smartPriority !== "NEW" && c.smartReason && (
                        <span
                          className={`mt-1 inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            c.smartPriority === "FOLLOW_UP"
                              ? "bg-amber-100 text-amber-800"
                              : c.smartPriority === "OVERDUE_CYCLE"
                              ? "bg-rose-100 text-rose-700"
                              : "bg-indigo-100 text-indigo-700"
                          }`}
                        >
                          {c.smartReason}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-700 font-medium">{c.village}</td>
                    <td className="py-3 px-3 text-slate-500 font-medium">{c.villageKey}</td>
                    <td className="py-3 px-3 font-mono text-slate-800">{c.mobile}</td>
                    <td className="py-3 px-3 text-slate-600 font-medium">{c.lastOrder}</td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* Call Now button */}
                        <a
                          href={`tel:+91${c.mobile}`}
                          className="inline-flex items-center gap-1 bg-[#16a34a] hover:bg-[#15803d] text-white text-[11px] font-bold px-2.5 py-1 rounded-full shadow-2xs"
                        >
                          <Phone className="w-3 h-3" />
                          <span>Call Now</span>
                        </a>

                        {/* Copy button */}
                        <button
                          onClick={() => handleCopy(c.mobile)}
                          className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-pointer"
                        >
                          {copiedMobile === c.mobile ? (
                            <span className="text-emerald-600 flex items-center gap-0.5">
                              <Check className="w-3 h-3" /> Copied
                            </span>
                          ) : (
                            "Copy"
                          )}
                        </button>

                        {/* Place Order button */}
                        <button
                          onClick={() => navigate(`/pos?customer=${c.id || c.mobile || c.sl}`)}
                          className="bg-[#132038] hover:bg-[#1c2e4f] text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-2xs cursor-pointer"
                        >
                          Place Order
                        </button>

                        {/* Customer Remark Dropdown */}
                        <select
                          value={c.remark || ""}
                          onChange={(e) => handleRemarkChange(c.sl, e.target.value)}
                          className="text-[11px] font-medium bg-[#f8fafc] border border-slate-200 rounded-md px-2 py-1 text-slate-700 focus:outline-none max-w-[170px]"
                        >
                          {REMARKS_LIST.map((r, i) => (
                            <option key={i} value={i === 0 ? "" : r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom Pagination Bar */}
        {filteredCallings.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-slate-50/80 border-t border-slate-200 text-xs text-slate-600 font-medium">
            <div className="flex items-center gap-2">
              <span>
                Showing{" "}
                <strong className="text-slate-900 font-bold">
                  {filteredCallings.length === 0 ? 0 : (safePage - 1) * (pageSize === -1 ? filteredCallings.length : pageSize) + 1}
                </strong>{" "}
                to{" "}
                <strong className="text-slate-900 font-bold">
                  {pageSize === -1 ? filteredCallings.length : Math.min(safePage * pageSize, filteredCallings.length)}
                </strong>{" "}
                of <strong className="text-slate-900 font-bold">{filteredCallings.length}</strong> customers
              </span>
              <div className="flex items-center gap-1.5 ml-3">
                <span className="text-slate-400">Rows:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="bg-white border border-slate-200 rounded px-2 py-0.5 text-xs font-semibold text-slate-700 focus:outline-none shadow-2xs"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                  <option value={-1}>All ({filteredCallings.length})</option>
                </select>
              </div>
            </div>

            {pageSize !== -1 && totalPages > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(1)}
                  className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed text-slate-600"
                  title="First Page"
                >
                  <ChevronsLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-700 font-bold hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-white cursor-pointer disabled:cursor-not-allowed text-xs flex items-center gap-1 shadow-2xs"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>

                <div className="px-3 py-1 text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-md shadow-2xs">
                  Page <span className="text-blue-600">{safePage}</span> of {totalPages}
                </div>

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-700 font-bold hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-white cursor-pointer disabled:cursor-not-allowed text-xs flex items-center gap-1 shadow-2xs"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                  className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed text-slate-600"
                  title="Last Page"
                >
                  <ChevronsRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Customer 360° Smart CRM Drawer */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-[#132038] text-white flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  Customer 360° Smart View
                </div>
                <h2 className="text-base font-black truncate mt-0.5">{selectedCustomer.name}</h2>
                <p className="text-xs text-slate-300 truncate">
                  {selectedCustomer.shop} · {selectedCustomer.village} · {selectedCustomer.mobile}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
                aria-label="Close Customer 360"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {/* 1-Click Call Outcome & Follow-up */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="font-bold text-slate-800 flex items-center justify-between">
                  <span>Quick Call Outcome & Follow-up</span>
                  <a
                    href={`tel:+91${selectedCustomer.mobile}`}
                    className="inline-flex items-center gap-1 bg-[#16a34a] text-white px-2.5 py-1 rounded-full text-[11px] font-bold"
                  >
                    <Phone className="w-3 h-3" /> Call
                  </a>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={savingQuickAction}
                    onClick={() => handleQuickOutcome("CALLBACK", "Call tomorrow", 1)}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold cursor-pointer disabled:opacity-50"
                  >
                    Call Tomorrow (+1d)
                  </button>
                  <button
                    type="button"
                    disabled={savingQuickAction}
                    onClick={() => handleQuickOutcome("CALLBACK", "Follow up in 3 days", 3)}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-900 font-bold cursor-pointer disabled:opacity-50"
                  >
                    Follow up (+3d)
                  </button>
                  <button
                    type="button"
                    disabled={savingQuickAction}
                    onClick={() => handleQuickOutcome("CALLBACK", "Follow up next week", 7)}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-900 font-bold cursor-pointer disabled:opacity-50"
                  >
                    Next Week (+7d)
                  </button>
                  <button
                    type="button"
                    disabled={savingQuickAction}
                    onClick={() => handleQuickOutcome("ORDER_PLACED", "Order placed")}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold cursor-pointer disabled:opacity-50"
                  >
                    Order Placed
                  </button>
                  <button
                    type="button"
                    disabled={savingQuickAction}
                    onClick={() => handleQuickOutcome("BUSY", "Busy / call back later", 1)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold cursor-pointer disabled:opacity-50"
                  >
                    Busy (+1d)
                  </button>
                  <button
                    type="button"
                    disabled={savingQuickAction}
                    onClick={() => handleQuickOutcome("RATE_ISSUE", "Rate issue — review pricing", 2)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-900 font-bold cursor-pointer disabled:opacity-50"
                  >
                    Rate Issue (+2d)
                  </button>
                </div>
              </div>

              {loading360 ? (
                <div className="py-10 text-center text-slate-400 font-semibold">
                  Loading grouped order insights...
                </div>
              ) : customer360 ? (
                <>
                  {/* Buying Cycle KPIs (no udhaar/pending dues) */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">Total Orders</div>
                      <div className="text-base font-black text-slate-900">{customer360.order_count}</div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">Avg Order Value</div>
                      <div className="text-base font-black text-slate-900">₹{customer360.avg_order_value.toLocaleString("en-IN")}</div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">Avg Reorder Cycle</div>
                      <div className="text-base font-black text-slate-900">
                        {customer360.avg_cycle_days ? `${customer360.avg_cycle_days} days` : "—"}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">Days Since Last</div>
                      <div className="text-base font-black text-rose-600">
                        {customer360.days_since_last_order !== null ? `${customer360.days_since_last_order} days` : "Never"}
                      </div>
                    </div>
                  </div>

                  {/* Top Bought Items */}
                  <div className="space-y-1.5">
                    <div className="font-bold text-slate-800 flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-blue-600" />
                      Top Bought Items
                    </div>
                    {customer360.top_items.length === 0 ? (
                      <div className="text-slate-400 italic">No order items yet.</div>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                        {customer360.top_items.map((it) => (
                          <div key={it.product_variant_id} className="px-3 py-2 flex items-center justify-between bg-white">
                            <div>
                              <div className="font-bold text-slate-800">{it.product_name}</div>
                              <div className="text-[11px] text-slate-400">{it.order_times} orders · Avg ₹{it.avg_unit_price}</div>
                            </div>
                            <span className="font-black text-slate-700">{it.total_qty} qty</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Smart Upsell Suggestions */}
                  {customer360.upsell_suggestions.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-bold text-slate-800 flex items-center gap-1.5">
                        <ShoppingBag className="w-3.5 h-3.5 text-emerald-600" />
                        Suggested Upsells (Not Bought Yet)
                      </div>
                      <div className="divide-y divide-slate-100 border border-emerald-200 bg-emerald-50/40 rounded-xl overflow-hidden">
                        {customer360.upsell_suggestions.map((up) => (
                          <div key={up.product_variant_id} className="px-3 py-2 flex items-center justify-between">
                            <div>
                              <div className="font-bold text-slate-800">{up.product_name}</div>
                              <div className="text-[11px] text-emerald-700">Popular with {up.popular_buyers} buyers</div>
                            </div>
                            <span className="font-bold text-slate-700">~₹{up.typical_price}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Recent Orders */}
                  {customer360.recent_orders.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-bold text-slate-800 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-600" />
                        Last 3 Orders
                      </div>
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                        {customer360.recent_orders.map((ord) => (
                          <div key={ord.id} className="px-3 py-2 flex items-center justify-between bg-white">
                            <div>
                              <div className="font-bold text-slate-800">{ord.order_number}</div>
                              <div className="text-[11px] text-slate-400">{ord.order_date} · {ord.status}</div>
                            </div>
                            <span className="font-black text-slate-900">₹{ord.total_amount.toLocaleString("en-IN")}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-slate-400">No detailed order history available.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
