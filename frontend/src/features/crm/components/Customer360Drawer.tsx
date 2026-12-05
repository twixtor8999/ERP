import React, { useEffect, useState } from "react";
import {
  Sparkles,
  CalendarClock,
  TrendingDown,
  X,
  Phone,
  Package,
  ShoppingBag,
  Clock,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";

export type SmartTab = "all" | "smart_queue" | "follow_ups" | "overdue_cycle";
export type SmartPriority = "FOLLOW_UP" | "OVERDUE_CYCLE" | "VALUE_DROP" | "NEW" | "HEALTHY";

export interface SmartCustomerTarget {
  id?: string;
  name: string;
  shop?: string;
  village?: string;
  mobile: string;
}

export interface Customer360Data {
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

export function SmartQueueTabs({
  activeTab,
  onChange,
  counts,
}: {
  activeTab: SmartTab;
  onChange: (tab: SmartTab) => void;
  counts: { total: number; smartQueue: number; followUps: number; overdueCycle: number };
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => onChange("smart_queue")}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
          activeTab === "smart_queue"
            ? "bg-blue-600 text-white shadow-xs"
            : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
        }`}
      >
        <Sparkles className="w-3.5 h-3.5" />
        <span>Call Today ({counts.smartQueue})</span>
      </button>
      <button
        type="button"
        onClick={() => onChange("follow_ups")}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
          activeTab === "follow_ups"
            ? "bg-amber-600 text-white shadow-xs"
            : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
        }`}
      >
        <CalendarClock className="w-3.5 h-3.5" />
        <span>Follow-ups ({counts.followUps})</span>
      </button>
      <button
        type="button"
        onClick={() => onChange("overdue_cycle")}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
          activeTab === "overdue_cycle"
            ? "bg-rose-600 text-white shadow-xs"
            : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
        }`}
      >
        <TrendingDown className="w-3.5 h-3.5" />
        <span>Overdue Cycle ({counts.overdueCycle})</span>
      </button>
      <button
        type="button"
        onClick={() => onChange("all")}
        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
          activeTab === "all"
            ? "bg-[#132038] text-white shadow-xs"
            : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
        }`}
      >
        All ({counts.total})
      </button>
    </div>
  );
}

export function SmartPriorityBadge({
  priority,
  reason,
}: {
  priority?: SmartPriority;
  reason?: string;
}) {
  if (!priority || priority === "HEALTHY" || priority === "NEW" || !reason) {
    return null;
  }
  const cls =
    priority === "FOLLOW_UP"
      ? "bg-amber-100 text-amber-800"
      : priority === "OVERDUE_CYCLE"
      ? "bg-rose-100 text-rose-700"
      : "bg-indigo-100 text-indigo-700";

  return (
    <span className={`mt-1 inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${cls}`}>
      {reason}
    </span>
  );
}

export const Customer360Drawer: React.FC<{
  customer: SmartCustomerTarget | null;
  onClose: () => void;
  onUpdated: () => void;
}> = ({ customer, onClose, onUpdated }) => {
  const [data, setData] = useState<Customer360Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchDetails = (cid: string) => {
    setLoading(true);
    apiClient
      .get<Customer360Data>(`/api/v1/admin/crm/customer-360/${cid}`)
      .then((res) => setData(res.data))
      .catch(() => toast.error("Failed to load Customer 360 insights"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setData(null);
    if (customer?.id && !customer.id.startsWith("c-")) {
      fetchDetails(customer.id);
    }
  }, [customer?.id]);

  if (!customer) return null;

  const handleQuickOutcome = async (outcome: string, notes: string, followUpDays?: number) => {
    if (!customer.id) return;
    setSaving(true);
    try {
      await apiClient.post("/api/v1/admin/crm/log-call", {
        customer_id: customer.id,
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
      onUpdated();
      if (!customer.id.startsWith("c-")) {
        fetchDetails(customer.id);
      }
    } catch {
      toast.error("Failed to save call outcome");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
      <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden text-slate-900">
        <div className="px-5 py-4 bg-[#132038] text-white flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" />
              Customer 360° Smart View
            </div>
            <h2 className="text-base font-black truncate mt-0.5">{customer.name}</h2>
            <p className="text-xs text-slate-300 truncate">
              {[customer.shop, customer.village, customer.mobile].filter(Boolean).join(" · ")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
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
                href={`tel:+91${customer.mobile}`}
                className="inline-flex items-center gap-1 bg-[#16a34a] text-white px-2.5 py-1 rounded-full text-[11px] font-bold"
              >
                <Phone className="w-3 h-3" /> Call
              </a>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleQuickOutcome("CALLBACK", "Call tomorrow", 1)}
                className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold cursor-pointer disabled:opacity-50"
              >
                Call Tomorrow (+1d)
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleQuickOutcome("CALLBACK", "Follow up in 3 days", 3)}
                className="px-2.5 py-1.5 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-900 font-bold cursor-pointer disabled:opacity-50"
              >
                Follow up (+3d)
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleQuickOutcome("CALLBACK", "Follow up next week", 7)}
                className="px-2.5 py-1.5 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-900 font-bold cursor-pointer disabled:opacity-50"
              >
                Next Week (+7d)
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleQuickOutcome("ORDER_PLACED", "Order placed")}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold cursor-pointer disabled:opacity-50"
              >
                Order Placed
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleQuickOutcome("BUSY", "Busy / call back later", 1)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold cursor-pointer disabled:opacity-50"
              >
                Busy (+1d)
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleQuickOutcome("RATE_ISSUE", "Rate issue — review pricing", 2)}
                className="px-2.5 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-900 font-bold cursor-pointer disabled:opacity-50"
              >
                Rate Issue (+2d)
              </button>
            </div>
          </div>

          {loading ? (
            <div className="py-10 text-center text-slate-400 font-semibold">
              Loading grouped order insights...
            </div>
          ) : data ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Total Orders</div>
                  <div className="text-base font-black text-slate-900">{data.order_count}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Avg Order Value</div>
                  <div className="text-base font-black text-slate-900">₹{data.avg_order_value.toLocaleString("en-IN")}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Avg Reorder Cycle</div>
                  <div className="text-base font-black text-slate-900">
                    {data.avg_cycle_days ? `${data.avg_cycle_days} days` : "—"}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Days Since Last</div>
                  <div className="text-base font-black text-rose-600">
                    {data.days_since_last_order !== null ? `${data.days_since_last_order} days` : "Never"}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-blue-600" />
                  Top Bought Items
                </div>
                {data.top_items.length === 0 ? (
                  <div className="text-slate-400 italic">No order items yet.</div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {data.top_items.map((it) => (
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

              {data.upsell_suggestions.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <ShoppingBag className="w-3.5 h-3.5 text-emerald-600" />
                    Suggested Upsells (Not Bought Yet)
                  </div>
                  <div className="divide-y divide-slate-100 border border-emerald-200 bg-emerald-50/40 rounded-xl overflow-hidden">
                    {data.upsell_suggestions.map((up) => (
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

              {data.recent_orders.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-slate-600" />
                    Last 3 Orders
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {data.recent_orders.map((ord) => (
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
  );
};
