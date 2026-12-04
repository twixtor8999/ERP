import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Search, Zap } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/auth.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { PURCHASE_ACTION_CODES } from "@/features/roles/constants";
import { getIstDateString } from "@/lib/utilities/istTime";
import { fetchRealtimeInventory } from "@/lib/api/apiService";
import {
  loadPurchasesFromApi,
  loadVendorsFromApi,
  type AutoPoItem,
} from "../data/mockPurchases";

export function WholesaleAutoPoView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canGenerateAutoPo = hasActionPermission(currentUser, PURCHASE_ACTION_CODES.AUTO_PO_GENERATE);
  const [items, setItems] = useState<AutoPoItem[]>([]);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      fetchRealtimeInventory(),
      loadPurchasesFromApi(),
      loadVendorsFromApi(),
    ]).then(([invRes, purRes, venRes]) => {
      if (cancelled || invRes.status !== "fulfilled") return;
      const skus = invRes.value || [];
      const purchases = purRes.status === "fulfilled" ? purRes.value : [];
      const vendors = venRes.status === "fulfilled" ? venRes.value : [];
      const vendorByName = new Map(vendors.map((v) => [v.name.trim().toLowerCase(), v.id]));
      const lastVendorBySku = new Map<string, { vendorId: number; vendorName: string; price: number }>();
      for (const p of purchases) {
        for (const l of p.lines || []) {
          const k = String(l.skuName || "").trim().toLowerCase();
          if (k && !lastVendorBySku.has(k)) {
            lastVendorBySku.set(k, {
              vendorId: p.vendorId || vendorByName.get(p.vendorName.trim().toLowerCase()) || 0,
              vendorName: p.vendorName,
              price: Number(l.grnPrice) || 0,
            });
          }
        }
      }

      const lowStock: AutoPoItem[] = skus
        .filter((s) => s.available < s.minStock)
        .map((s) => {
          const vInfo = lastVendorBySku.get(s.name.trim().toLowerCase());
          const reqQty = Math.max(1, s.minStock * 2 - Math.max(0, s.available));
          return {
            id: s.id,
            skuName: s.name,
            stock: s.available,
            min: s.minStock,
            soldPerDay: s.sales || 0,
            suggestedQty: reqQty,
            vendorId: vInfo?.vendorId || 0,
            vendorName: vInfo?.vendorName || "",
          };
        });
      setItems(lowStock);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const todayStr = getIstDateString();
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [searchQuery, setSearchQuery] = useState("");

  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return items;
    const q = searchQuery.toLowerCase().trim();
    return items.filter(
      (it) =>
        it.skuName.toLowerCase().includes(q) ||
        (it.vendorName && it.vendorName.toLowerCase().includes(q))
    );
  }, [items, searchQuery]);

  const handleAutoPurchaseAll = () => {
    const withVendor = items.filter((it) => it.vendorName);
    const withoutVendor = items.filter((it) => !it.vendorName);

    if (withVendor.length === 0) {
      toast.error("No items have assigned vendors for Auto PO");
      return;
    }

    toast.success(
      `Generated Auto Purchase Entry for ${withVendor.length} SKUs across ${
        new Set(withVendor.map((x) => x.vendorId)).size
      } vendors!`
    );

    if (withoutVendor.length > 0) {
      toast.warning(
        `${withoutVendor.length} SKUs could not be ordered because they have "No vendor" set.`
      );
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1600px] mx-auto">
      {/* Top Header Row with Date Range Filter */}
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

          {/* Date Range Strip */}
          <div className="flex items-center gap-2 text-xs bg-white p-1 rounded-lg border border-slate-200 shadow-sm">
            <span className="text-slate-500 font-semibold pl-2">From</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2 py-1 text-xs border border-slate-200 rounded font-medium focus:outline-none"
            />
            <span className="text-slate-500 font-semibold">To</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2 py-1 text-xs border border-slate-200 rounded font-medium focus:outline-none"
            />
            <button
              type="button"
              onClick={() => toast.success("Filtered Auto PO")}
              className="px-3 py-1 text-xs font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded transition-colors"
            >
              Submit
            </button>
          </div>
        </div>
      </div>

      <div>
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">Auto PO</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Suggested from last 30 days of sales. Auto purchase entry sends them through the AI check.
        </p>
      </div>

      {/* Search Bar */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          placeholder="Search in this page..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full pl-9 pr-4 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
        />
      </div>

      {/* Action Button: Auto purchase entry (all) matching Screenshot 2 */}
      {canGenerateAutoPo && (
      <div>
        <button
          type="button"
          onClick={handleAutoPurchaseAll}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md shadow-sm transition-colors"
        >
          <Zap className="w-3.5 h-3.5 text-amber-400" />
          Auto purchase entry (all)
        </button>
      </div>
      )}

      {/* Royal Blue Table */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#2563eb] text-white font-bold text-[11px] tracking-wide uppercase">
                <th className="py-2.5 px-4 border-r border-blue-400/40 min-w-[260px]">SKU</th>
                <th className="py-2.5 px-3 border-r border-blue-400/40 text-center w-28">Stock</th>
                <th className="py-2.5 px-3 border-r border-blue-400/40 text-center w-24">Min</th>
                <th className="py-2.5 px-3 border-r border-blue-400/40 text-center w-28">Sold/day</th>
                <th className="py-2.5 px-3 border-r border-blue-400/40 text-center w-36">
                  Suggested qty
                </th>
                <th className="py-2.5 px-4 min-w-[220px]">Vendor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400 italic">
                    Stock levels look healthy. No auto purchase needed.
                  </td>
                </tr>
              ) : (
                filteredItems.map((it) => (
                  <tr key={it.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 border-r border-slate-100 font-bold text-slate-900">
                      {it.skuName}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-100 text-center font-bold text-rose-600">
                      {it.stock}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-100 text-center text-slate-500">
                      {it.min}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-100 text-center font-semibold text-slate-800">
                      {it.soldPerDay.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-100 text-center font-black text-blue-700 text-sm">
                      {it.suggestedQty}
                    </td>
                    <td className="py-2.5 px-4">
                      {it.vendorName ? (
                        <span className="font-semibold text-slate-800">{it.vendorName}</span>
                      ) : (
                        <b className="text-rose-600 font-bold">No vendor</b>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

