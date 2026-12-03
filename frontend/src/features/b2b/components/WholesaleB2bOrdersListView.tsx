import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Search, Eye } from "lucide-react";
import { toast } from "sonner";
import { getIstDateString, isDateInRange, normalizeDateToIso } from "@/lib/utilities/istTime";
import { apiClient } from "@/lib/api/client";
import { B2bOrderDetailView } from "./B2bOrderDetailView";

export interface B2bOrderRow {
  sl: number;
  id: string;
  orderNo: string;
  invoiceNo?: string;
  date: string;
  customerName: string;
  villageName: string;
  status: "placed" | "packed" | "invoiced" | "dispatched" | "delivered";
  total: number;
  items: Array<{ name: string; qty: number; price: number }>;
}

export function WholesaleB2bOrdersListView() {
  const navigate = useNavigate();

  // Today's IST ISO date (YYYY-MM-DD)
  const todayIso = getIstDateString();

  // Default filter window covers recent active orders so live + backup orders appear cleanly
  const [fromDate, setFromDate] = useState(todayIso);
  const [toDate, setToDate] = useState(todayIso);
  const [appliedFromDate, setAppliedFromDate] = useState(todayIso);
  const [appliedToDate, setAppliedToDate] = useState(todayIso);
  const [pageSearch, setPageSearch] = useState("");

  const [orders, setOrders] = useState<B2bOrderRow[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<B2bOrderRow | null>(null);

  // Helper to format date into YYYY-MM-DD
  const toIsoDate = (dStr: string): string => normalizeDateToIso(dStr);

  // Sync real-time orders from PostgreSQL backend
  useEffect(() => {
    let active = true;
    const syncOrders = async () => {
      try {
        const res = await apiClient.get<any[]>("/api/v1/admin/crm/orders?limit=5000");
        if (!active || !Array.isArray(res.data)) return;

        const mapped: B2bOrderRow[] = res.data
          .filter((bo) => String(bo.status || "").toUpperCase() !== "CANCELLED")
          .map((bo, idx) => {
            const iso = normalizeDateToIso(String(bo.order_date || todayIso)) || todayIso;
            const dParts = iso.split("-");
            const dmy = dParts.length === 3 ? `${dParts[2]}-${dParts[1]}-${dParts[0]}` : iso;
            const items = Array.isArray(bo.items)
              ? bo.items.map((it: any) => ({
                  name: it.product_name || it.name || "Item",
                  qty: Number(it.quantity ?? it.qty ?? 1),
                  price: Number(it.unit_price ?? it.price ?? 0),
                }))
              : [];
            const sUpper = String(bo.status || "").toUpperCase();
            let status: B2bOrderRow["status"] = "placed";
            if (sUpper === "COMPLETED" || sUpper === "DELIVERED" || sUpper === "RETURNED") status = "delivered";
            else if (sUpper === "DISPATCHED" || sUpper === "OUT_FOR_DELIVERY") status = "dispatched";
            else if (sUpper === "INVOICED" || sUpper === "INVOICE") status = "invoiced";
            else if (sUpper === "PACKED") status = "packed";

            return {
              sl: idx + 1,
              id: String(bo.id || bo.order_number),
              orderNo: String(bo.order_number || `ORD-${bo.id}`).replace("-B", ""),
              invoiceNo: bo.invoice_number || undefined,
              date: dmy,
              customerName: bo.shop_name || bo.customer_name || "Customer",
              villageName: bo.village || bo.route || "Bijapur",
              status,
              total: Math.round(Number(bo.total_amount || 0)),
              items,
            };
          });

        setOrders(mapped);
      } catch (e) {
        console.error("Failed to load pipeline orders in B2B Orders List", e);
      }
    };

    void syncOrders();
    const onRefresh = () => void syncOrders();
    window.addEventListener("crm_order_placed", onRefresh);
    window.addEventListener("orders_updated", onRefresh);
    window.addEventListener("branch_changed", onRefresh);
    return () => {
      active = false;
      window.removeEventListener("crm_order_placed", onRefresh);
      window.removeEventListener("orders_updated", onRefresh);
      window.removeEventListener("branch_changed", onRefresh);
    };
  }, [todayIso]);

  const filteredOrders = useMemo(() => {
    return orders
      .filter((o) => {
        if (!isDateInRange(o.date, appliedFromDate, appliedToDate)) return false;
        if (!pageSearch.trim()) return true;
        const q = pageSearch.toLowerCase();
        return (
          o.customerName.toLowerCase().includes(q) ||
          o.villageName.toLowerCase().includes(q) ||
          o.orderNo.toLowerCase().includes(q) ||
          (o.invoiceNo && o.invoiceNo.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        const isoA = toIsoDate(a.date);
        const isoB = toIsoDate(b.date);
        return isoB.localeCompare(isoA);
      });
  }, [orders, appliedFromDate, appliedToDate, pageSearch]);

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (fromDate && toDate && fromDate > toDate) {
      toast.error("From date cannot be after To date");
      return;
    }
    setAppliedFromDate(fromDate);
    setAppliedToDate(toDate);
    toast.info("Filter Applied", {
      description: `Loaded customer orders for ${fromDate} to ${toDate}`,
    });
  };

  // Dedicated 2nd Page: Render full B2B order invoice detail view when an order is selected
  if (selectedOrder) {
    return (
      <B2bOrderDetailView
        order={selectedOrder}
        onBack={() => setSelectedOrder(null)}
      />
    );
  }

  return (
    <div className="space-y-3 font-sans antialiased text-[#0f172a] pb-12">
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

      {/* Date Filter Strip matching Reference App Screenshot 2 */}
      <form onSubmit={handleFilterSubmit} className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-700">
          <span>From</span>
          <input
            type="date"
            value={fromDate}
            max={todayIso}
            onChange={(e) => setFromDate(e.target.value)}
            className="border border-slate-300 rounded-md px-2 py-1 text-xs font-mono bg-white focus:outline-none cursor-pointer"
          />
          <span>To</span>
          <input
            type="date"
            value={toDate}
            max={todayIso}
            onChange={(e) => setToDate(e.target.value)}
            className="border border-slate-300 rounded-md px-2 py-1 text-xs font-mono bg-white focus:outline-none cursor-pointer"
          />
          <button
            type="submit"
            className="bg-[#132038] hover:bg-[#1c2e4f] text-white px-3 py-1 rounded-md text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            Submit
          </button>
        </div>
      </form>

      {/* Heading Title matching Reference App Screenshot 2 */}
      <div>
        <h1 className="text-xl sm:text-2xl font-black text-[#1e293b] tracking-tight">
          Orders List
        </h1>
      </div>

      {/* Search in this page... matching Reference App Screenshot 2 */}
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

      {/* Orders List Table with Fixed 5-Row Viewport and Internal Scroll */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 z-10 shadow-2xs">
              <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
                <th className="py-2.5 px-3 text-left w-14">Sl</th>
                <th className="py-2.5 px-3 text-left">Order</th>
                <th className="py-2.5 px-3 text-left">Date</th>
                <th className="py-2.5 px-3 text-left">Customer</th>
                <th className="py-2.5 px-3 text-left">Village</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 px-3 text-center w-20"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-semibold">
              {filteredOrders.length === 0 ? (
                <tr className="bg-[#0b1a30]">
                  <td colSpan={8} className="py-6 px-3 text-center text-slate-300 font-medium text-xs tracking-wide">
                    No customer orders in these dates.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 transition-colors whitespace-nowrap">
                    <td className="py-3 px-3 text-slate-500 font-bold">{row.sl}</td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900 font-mono">{row.orderNo}</div>
                      {row.invoiceNo && (
                        <div className="text-[10px] text-slate-400 font-mono">{row.invoiceNo}</div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-700 font-mono">{row.date}</td>
                    <td className="py-3 px-3 font-bold text-slate-900">{row.customerName}</td>
                    <td className="py-3 px-3 text-slate-700">{row.villageName || "—"}</td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full capitalize ${
                          row.status === "delivered"
                            ? "bg-emerald-100 text-emerald-800"
                            : row.status === "invoiced"
                            ? "bg-blue-100 text-blue-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-black text-slate-900">
                      ₹{row.total.toLocaleString("en-IN")}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <button
                        onClick={() => setSelectedOrder(row)}
                        className="inline-flex items-center gap-1 bg-[#132038] hover:bg-[#1c2e4f] text-white px-2.5 py-1 rounded-md text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {filteredOrders.length > 0 && (
              <tfoot className="sticky bottom-0 z-10 shadow-xs">
                <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3">Total</td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3 font-bold">{filteredOrders.length} order(s)</td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3 text-right font-mono">
                    ₹{filteredOrders.reduce((a, b) => a + b.total, 0).toLocaleString("en-IN")}
                  </td>
                  <td className="py-2.5 px-3"></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
