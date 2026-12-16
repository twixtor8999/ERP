import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Search, Download, Eye } from "lucide-react";
import { toast } from "sonner";
import {
  getStaffMetricsInDateRange,
  getOrdersInDateRange,
  syncBackendCrmOrders,
  syncBackendCrmStaff,
  type CrmStaffMember,
} from "../data/mockCrmReports";
import { loadEmployeesFromApi } from "../../employees/data/mockEmployees";
import { CrmStaffOrdersDetailView } from "./CrmStaffOrdersDetailView";
import { downloadCsv } from "@/lib/utilities/exportUtils";
import { getIstDateString } from "@/lib/utilities/istTime";
import { useAuthStore } from "@/stores/auth.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { CRM_REPORT_ACTION_CODES } from "@/features/roles/constants";

export function CrmSalesView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canExportCrmSales = hasActionPermission(currentUser, CRM_REPORT_ACTION_CODES.SALES_EXPORT);

  const todayIso = getIstDateString();

  const [fromDate, setFromDate] = useState(todayIso);
  const [toDate, setToDate] = useState(todayIso);
  const [appliedFrom, setAppliedFrom] = useState(todayIso);
  const [appliedTo, setAppliedTo] = useState(todayIso);
  const [searchQuery, setSearchQuery] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const syncNow = () => {
      Promise.all([
        syncBackendCrmOrders(),
        syncBackendCrmStaff(),
        loadEmployeesFromApi().catch(() => []),
      ]).then(() => setRevision((v) => v + 1));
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

  const staff = useMemo(() => {
    return getStaffMetricsInDateRange(appliedFrom, appliedTo);
  }, [appliedFrom, appliedTo, revision]);

  const orders = useMemo(() => {
    return getOrdersInDateRange(appliedFrom, appliedTo);
  }, [appliedFrom, appliedTo, revision]);

  const [selectedStaff, setSelectedStaff] = useState<CrmStaffMember | null>(null);

  // Show all CRM telecallers, including staff with 0 orders in the selected range
  const activeStaff = staff;

  const totalSales = useMemo(() => {
    return staff.reduce((sum, s) => sum + s.totalSales, 0);
  }, [staff]);

  const totalOrders = useMemo(() => {
    return staff.reduce((sum, s) => sum + s.ordersCount, 0);
  }, [staff]);

  const totalIncentive = useMemo(() => {
    return staff.reduce((sum, s) => sum + s.incentive, 0);
  }, [staff]);

  const filteredStaff = useMemo(() => {
    if (!searchQuery.trim()) return activeStaff;
    const q = searchQuery.toLowerCase().trim();
    return activeStaff.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.phone.includes(q) ||
        String(s.totalSales).includes(q)
    );
  }, [activeStaff, searchQuery]);

  const handleExport = () => {
    if (!filteredStaff.length) {
      toast.error("No CRM sales rows to export");
      return;
    }
    const headers = [
      "Sl No",
      "Sales Staff",
      "Phone",
      "Target Monthly",
      "Customers Count",
      "Total Orders",
      "Total Sales Amount",
      "Incentive Earned",
    ];
    const rows = filteredStaff.map((s, idx) => [
      idx + 1,
      s.name,
      s.phone,
      s.targetMonthly,
      s.customersCount,
      s.ordersCount,
      s.totalSales,
      s.incentive,
    ]);
    downloadCsv(`CRM_Sales_${appliedFrom}_to_${appliedTo}`, headers, rows);
    toast.success(`Exported ${filteredStaff.length} CRM sales rows to CSV!`);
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
    toast.success(`CRM Sales data loaded for ${fromDate} to ${toDate}`);
  };

  const selectedStaffOrders = useMemo(() => {
    if (!selectedStaff) return [];
    return orders.filter((o) => o.staffName === selectedStaff.name);
  }, [selectedStaff, orders]);

  // Dedicated 2nd Page: When a staff member is clicked for View
  if (selectedStaff) {
    return (
      <CrmStaffOrdersDetailView
        staff={selectedStaff}
        orders={selectedStaffOrders}
        onBack={() => setSelectedStaff(null)}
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

        {canExportCrmSales && (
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
          CRM sales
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

      {/* Metric Cards (4 cards) matching Screenshot 2 */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
          <div className="text-xs font-medium text-gray-500">CRM staff</div>
          <div className="text-xl md:text-2xl font-bold text-gray-900 mt-1">
            {activeStaff.length}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
          <div className="text-xs font-medium text-gray-500">No of Orders</div>
          <div className="text-xl md:text-2xl font-bold text-gray-900 mt-1">
            {totalOrders}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
          <div className="text-xs font-medium text-gray-500">Sales</div>
          <div className="text-xl md:text-2xl font-bold text-gray-900 mt-1">
            {totalSales.toLocaleString()}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
          <div className="text-xs font-medium text-gray-500">Incentive</div>
          <div className="text-xl md:text-2xl font-bold text-gray-900 mt-1">
            ₹{totalIncentive.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Sales Table with 5-row internal scroll */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
          <table className="w-full text-left text-xs md:text-sm border-collapse">
            <thead className="sticky top-0 z-10 shadow-2xs">
              <tr className="bg-[#1e40af] text-white whitespace-nowrap">
                <th className="py-3 px-3.5 font-semibold min-w-[180px]">Employee</th>
                <th className="py-3 px-3.5 font-semibold text-center">No of Orders</th>
                <th className="py-3 px-3.5 font-semibold text-center">No of Customers</th>
                <th className="py-3 px-3.5 font-semibold text-right">Sales</th>
                <th className="py-3 px-3.5 font-semibold text-center">Incentive</th>
                <th className="py-3 px-3.5 font-semibold">Last order</th>
                <th className="py-3 px-3.5 font-semibold text-center w-24">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredStaff.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-gray-400">
                    No CRM sales in these dates.
                  </td>
                </tr>
              ) : (
                filteredStaff.map((s) => (
                  <tr key={s.id} className="hover:bg-gray-50/80 transition-colors">
                    <td className="py-3 px-3.5 font-bold text-gray-900">{s.name}</td>
                    <td className="py-3 px-3.5 text-center font-medium text-gray-700">
                      {s.ordersCount}
                    </td>
                    <td className="py-3 px-3.5 text-center font-medium text-gray-700">
                      {s.customersCount}
                    </td>
                    <td className="py-3 px-3.5 text-right font-bold text-gray-900">
                      {s.totalSales.toLocaleString()}
                    </td>
                    <td className="py-3 px-3.5 text-center font-medium text-gray-700">
                      ₹{s.incentive.toLocaleString()}
                    </td>
                    <td className="py-3 px-3.5 text-gray-600 text-xs">{s.lastOrderTime}</td>
                    <td className="py-3 px-3.5 text-center">
                      <button
                        type="button"
                        onClick={() => setSelectedStaff(s)}
                        className="px-3 py-1 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded border border-gray-300 transition-colors inline-flex items-center gap-1"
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

      {/* Daily Incentive Section matching Screenshot 2 */}
      <div className="space-y-1 pt-2">
        <h2 className="text-sm font-bold text-gray-900">Daily incentive</h2>
        <p className="text-xs text-gray-500">No eligible incentive in these dates.</p>
      </div>
    </div>
  );
}
