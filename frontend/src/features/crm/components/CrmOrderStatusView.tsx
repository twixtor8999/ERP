import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Search, Download } from "lucide-react";
import { toast } from "sonner";
import {
  getOrdersInDateRange,
  syncBackendCrmOrders,
  type CrmOrderRecord,
} from "../data/mockCrmReports";
import { CrmOrderStatusDetailView } from "./CrmOrderStatusDetailView";
import { getIstDateString } from "@/lib/utilities/istTime";
import { downloadCsv } from "@/lib/utilities/exportUtils";
import { useAuthStore } from "@/stores/auth.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { CRM_REPORT_ACTION_CODES } from "@/features/roles/constants";

export function CrmOrderStatusView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canExportOrderStatus = hasActionPermission(currentUser, CRM_REPORT_ACTION_CODES.ORDER_STATUS_EXPORT);

  const todayIso = getIstDateString();

  const [fromDate, setFromDate] = useState("2026-11-20");
  const [toDate, setToDate] = useState(todayIso);
  const [appliedFrom, setAppliedFrom] = useState("2026-11-20");
  const [appliedTo, setAppliedTo] = useState(todayIso);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<CrmOrderRecord | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const syncNow = () => {
      syncBackendCrmOrders().then(() => setRevision((v) => v + 1));
    };
    const bump = () => setRevision((v) => v + 1);
    syncNow();
    window.addEventListener("crm_order_placed", bump);
    window.addEventListener("settlements_updated", bump);
    window.addEventListener("storage", bump);
    window.addEventListener("focus", syncNow);
    return () => {
      window.removeEventListener("crm_order_placed", bump);
      window.removeEventListener("settlements_updated", bump);
      window.removeEventListener("storage", bump);
      window.removeEventListener("focus", syncNow);
    };
  }, []);

  const orders = useMemo(() => {
    return getOrdersInDateRange(appliedFrom, appliedTo);
  }, [appliedFrom, appliedTo, revision]);

  const filteredOrders = useMemo(() => {
    if (!searchQuery.trim()) return orders;
    const q = searchQuery.toLowerCase().trim();
    return orders.filter(
      (o) =>
        o.orderNo.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.includes(q) ||
        o.statusDisplay.toLowerCase().includes(q)
    );
  }, [orders, searchQuery]);

  // Stage counts for table headers
  const countPlaced = useMemo(() => orders.filter((o) => o.placedTimestamp).length, [orders]);
  const countPacked = useMemo(() => orders.filter((o) => o.packedTimestamp).length, [orders]);
  const countDispatched = useMemo(() => orders.filter((o) => o.dispatchedTimestamp).length, [orders]);
  const countOutForDelivery = useMemo(() => orders.filter((o) => o.outForDeliveryTimestamp).length, [orders]);
  const countDelivered = useMemo(() => orders.filter((o) => o.deliveredTimestamp).length, [orders]);
  const countCompleted = useMemo(() => orders.filter((o) => o.completedTimestamp).length, [orders]);

  const handleExport = () => {
    if (!filteredOrders.length) {
      toast.error("No CRM orders to export");
      return;
    }
    const headers = [
      "Sl No",
      "Order Date",
      "Order No",
      "Customer Name",
      "Shop Name",
      "Mobile No",
      "Route",
      "Village",
      "Items Count",
      "Total Amount",
      "Status",
      "Staff Name",
    ];
    const rows = filteredOrders.map((o, idx) => [
      idx + 1,
      o.orderDate,
      o.orderNo,
      o.customerName,
      o.shopName || "-",
      o.customerPhone || "-",
      o.route || "-",
      o.village || "-",
      o.items?.length || 0,
      o.total,
      o.status,
      o.staffName,
    ]);
    downloadCsv(`CRM_Orders_${appliedFrom}_to_${appliedTo}`, headers, rows);
    toast.success(`Exported ${filteredOrders.length} CRM orders to CSV!`);
  };

  const handleSubmitDate = (e: React.FormEvent) => {
    e.preventDefault();
    if (fromDate && toDate && fromDate > toDate) {
      toast.error("From date cannot be after To date");
      return;
    }
    setAppliedFrom(fromDate);
    setAppliedTo(toDate);
    syncBackendCrmOrders(true).then(() => setRevision((v) => v + 1));
    toast.success(`Order status loaded for ${fromDate} to ${toDate}`);
  };

  // Dedicated 2nd Page: When an order is clicked for View
  if (selectedOrder) {
    return (
      <CrmOrderStatusDetailView
        order={selectedOrder}
        onBack={() => setSelectedOrder(null)}
      />
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Top Bar with Back Button & Date Filter & Export */}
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

          <form onSubmit={handleSubmitDate} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-gray-600 font-medium">From</span>
            <input
              type="date"
              max={todayIso}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1 bg-white border border-gray-300 rounded text-xs focus:ring-1 focus:ring-blue-500"
            />
            <span className="text-gray-600 font-medium">To</span>
            <input
              type="date"
              max={todayIso}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2.5 py-1 bg-white border border-gray-300 rounded text-xs focus:ring-1 focus:ring-blue-500"
            />
            <button
              type="submit"
              className="px-3.5 py-1 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded transition-colors shadow-sm"
            >
              Submit
            </button>
          </form>
        </div>

        {canExportOrderStatus && (
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded transition-colors shadow-sm"
        >
          <Download className="w-3.5 h-3.5" />
          Export
        </button>
        )}
      </div>

      {/* Page Title */}
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-[#0d1b4c]">
          Order Status
        </h1>
      </div>

      {/* Search Input Filter */}
      <div className="relative max-w-md">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search in this page..."
          className="w-full pl-9 pr-4 py-2 text-xs md:text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
        />
        <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
      </div>

      {/* Metric Card: Orders matching Screenshot 4 */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm max-w-xs">
        <div className="text-xs font-medium text-gray-500">Orders</div>
        <div className="text-xl md:text-2xl font-bold text-gray-900 mt-1">
          {orders.length}
        </div>
      </div>

      {/* Order Status Multi-Stage Table with 5-row internal scroll (Image 5) */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
          <table className="w-full text-left text-xs md:text-sm border-collapse">
            <thead className="sticky top-0 z-10 shadow-2xs">
              <tr className="bg-[#1e40af] text-white whitespace-nowrap">
                <th className="py-3 px-3 font-semibold text-center w-12">Sl</th>
                <th className="py-3 px-3 font-semibold min-w-[170px]">Customer Name</th>
                <th className="py-3 px-3 font-semibold">Order No</th>
                <th className="py-3 px-3 font-semibold text-center whitespace-nowrap">
                  Order Placed <span className="bg-white/20 text-white rounded-full px-1.5 py-0.2 text-[11px] font-bold">{countPlaced}</span>
                </th>
                <th className="py-3 px-3 font-semibold text-center whitespace-nowrap">
                  Packed & Confirmed <span className="bg-white/20 text-white rounded-full px-1.5 py-0.2 text-[11px] font-bold">{countPacked}</span>
                </th>
                <th className="py-3 px-3 font-semibold text-center whitespace-nowrap">
                  Dispatched <span className="bg-white/20 text-white rounded-full px-1.5 py-0.2 text-[11px] font-bold">{countDispatched}</span>
                </th>
                <th className="py-3 px-3 font-semibold text-center whitespace-nowrap">
                  Out For Delivery <span className="bg-white/20 text-white rounded-full px-1.5 py-0.2 text-[11px] font-bold">{countOutForDelivery}</span>
                </th>
                <th className="py-3 px-3 font-semibold text-center whitespace-nowrap">
                  Delivered <span className="bg-white/20 text-white rounded-full px-1.5 py-0.2 text-[11px] font-bold">{countDelivered}</span>
                </th>
                <th className="py-3 px-3 font-semibold text-center whitespace-nowrap">
                  Completed <span className="bg-white/20 text-white rounded-full px-1.5 py-0.2 text-[11px] font-bold">{countCompleted}</span>
                </th>
                <th className="py-3 px-3 font-semibold text-center whitespace-nowrap">Current Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-gray-400">
                    No orders in these dates.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((o, idx) => (
                  <tr
                    key={o.id}
                    onClick={() => setSelectedOrder(o)}
                    className="hover:bg-blue-50/70 transition-colors cursor-pointer group"
                    title="Click to view order details"
                  >
                    <td className="py-3 px-3 text-center text-gray-700 font-medium">{idx + 1}</td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-gray-900">{o.customerName}</div>
                      <div className="text-[11px] text-gray-600">{o.customerPhone}</div>
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-blue-700 group-hover:underline whitespace-nowrap">{o.orderNo}</td>
                    <td className={`py-3 px-3 text-center text-xs whitespace-nowrap ${o.placedTimestamp ? "text-gray-800 font-medium" : "text-gray-400"}`}>
                      {o.placedTimestamp || "—"}
                    </td>
                    <td className={`py-3 px-3 text-center text-xs whitespace-nowrap ${o.packedTimestamp ? "text-gray-800 font-medium" : "text-gray-400"}`}>
                      {o.packedTimestamp || "—"}
                    </td>
                    <td className={`py-3 px-3 text-center text-xs whitespace-nowrap ${o.dispatchedTimestamp ? "text-gray-800 font-medium" : "text-gray-400"}`}>
                      {o.dispatchedTimestamp || "—"}
                    </td>
                    <td className={`py-3 px-3 text-center text-xs whitespace-nowrap ${o.outForDeliveryTimestamp ? "text-gray-800 font-medium" : "text-gray-400"}`}>
                      {o.outForDeliveryTimestamp || "—"}
                    </td>
                    <td className={`py-3 px-3 text-center text-xs whitespace-nowrap ${o.deliveredTimestamp ? "text-gray-800 font-medium" : "text-gray-400"}`}>
                      {o.deliveredTimestamp || "—"}
                    </td>
                    <td className={`py-3 px-3 text-center text-xs whitespace-nowrap ${o.completedTimestamp ? "text-gray-800 font-medium" : "text-gray-400"}`}>
                      {o.completedTimestamp || "—"}
                    </td>
                    <td className="py-3 px-3 text-center font-bold text-blue-700 text-xs whitespace-nowrap">
                      {o.statusDisplay}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {/* Total summary footer matching Screenshot 4 */}
            <tfoot className="bg-gray-50 font-bold border-t border-gray-200 text-xs">
              <tr>
                <td className="py-2.5 px-3">Total</td>
                <td className="py-2.5 px-3"></td>
                <td className="py-2.5 px-3"></td>
                <td className="py-2.5 px-3 text-center">{countPlaced}</td>
                <td className="py-2.5 px-3 text-center">{countPacked}</td>
                <td className="py-2.5 px-3 text-center">{countDispatched}</td>
                <td className="py-2.5 px-3 text-center">{countOutForDelivery}</td>
                <td className="py-2.5 px-3 text-center">{countDelivered}</td>
                <td className="py-2.5 px-3 text-center">{countCompleted}</td>
                <td className="py-2.5 px-3 text-center"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
