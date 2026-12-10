import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Search,
  Download,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/auth.store";
import {
  loadExpensesFromApi,
  addExpenseToApi,
  approveExpenseInApi,
  type InwardExpenseRecord,
} from "../data/mockExpenses";
import { loadPurchasesFromApi } from "@/features/purchases/data/mockPurchases";
import { getIstDateString, isDateInRange } from "@/lib/utilities/istTime";
import { WholesaleInwardExpenseDetailView } from "./WholesaleInwardExpenseDetailView";
import { downloadCsv } from "@/lib/utilities/exportUtils";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { EXPENSE_ACTION_CODES } from "@/features/roles/constants";

export function WholesaleInwardExpensesView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canExportInward = hasActionPermission(currentUser, EXPENSE_ACTION_CODES.INWARD_EXPORT);
  const todayIso = getIstDateString();
  const [fromDate, setFromDate] = useState(todayIso);
  const [toDate, setToDate] = useState(todayIso);
  const [searchQuery, setSearchQuery] = useState("");

  const [inwardExpenses, setInwardExpenses] = useState<InwardExpenseRecord[]>([]);
  const [viewExpense, setViewExpense] = useState<InwardExpenseRecord | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([loadPurchasesFromApi(), loadExpensesFromApi()]).then(([purRes, expRes]) => {
      if (cancelled) return;
      const combined: InwardExpenseRecord[] = [];
      if (purRes.status === "fulfilled" && Array.isArray(purRes.value)) {
        purRes.value.forEach((p, idx) => {
          combined.push({
            id: p.id || idx + 1,
            purchaseId: p.id || idx + 1,
            date: p.date,
            invoiceNo: p.invoiceNo,
            invoiceTotal: Number(p.totalAmount) || 0,
            vendorName: p.vendorName,
            expenseType: "Purchase (Stock Inward)",
            ap: p.status === "approved" ? { by: "Admin", date: p.date, at: p.createdAt || p.date } : undefined,
          });
        });
      }
      if (expRes.status === "fulfilled" && Array.isArray(expRes.value)) {
        expRes.value.forEach((ex, idx) => {
          const text = `${ex.cat || ""} ${ex.sub || ""} ${ex.remarks || ""}`.toLowerCase();
          if (
            text.includes("loading") ||
            text.includes("unloading") ||
            text.includes("inward") ||
            text.includes("hamali") ||
            text.includes("freight")
          ) {
            combined.push({
              id: ex.id || (100000 + idx),
              purchaseId: ex.id || (100000 + idx),
              date: ex.date,
              invoiceNo: ex.billNo || `EXP-${idx + 1}`,
              invoiceTotal: Number(ex.amt) || 0,
              vendorName: ex.paidTo || "Loading & Unloading",
              expenseType: ex.sub || ex.cat || "Loading & Unloading",
              ap: ex.ap,
            });
          }
        });
      }
      combined.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      setInwardExpenses(combined);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Filtered expenses based on date & search
  const filteredExpenses = useMemo(() => {
    return inwardExpenses.filter((e) => {
      if (!isDateInRange(e.date, fromDate, toDate)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const match =
          e.invoiceNo.toLowerCase().includes(q) ||
          e.vendorName.toLowerCase().includes(q) ||
          e.expenseType.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [inwardExpenses, fromDate, toDate, searchQuery]);

  // KPI Calculations
  const pendingAmount = useMemo(() => {
    return filteredExpenses
      .filter((e) => !e.ap)
      .reduce((sum, e) => sum + e.invoiceTotal, 0);
  }, [filteredExpenses]);

  const approvedAmount = useMemo(() => {
    return filteredExpenses
      .filter((e) => !!e.ap)
      .reduce((sum, e) => sum + e.invoiceTotal, 0);
  }, [filteredExpenses]);

  const handleApprove = async (id: number) => {
    const today = getIstDateString();
    const currentUser = useAuthStore.getState().user;
    const approverName = currentUser?.fullName ? `${currentUser.fullName} (${currentUser.role ? currentUser.role.replace(/_/g, " ") : "Admin"})` : "Admin";
    const target = inwardExpenses.find((e) => e.id === id);
    if (!target) return;

    try {
      let apObj = { by: approverName, date: today, at: new Date().toISOString() };
      if (target.expenseType !== "Purchase (Stock Inward)") {
        const res = await approveExpenseInApi(id);
        apObj = {
          by: res.approved_by,
          date: res.approved_at ? res.approved_at.slice(0, 10) : today,
          at: res.approved_at || new Date().toISOString(),
        };
      } else {
        await addExpenseToApi(
          {
            date: target.date || today,
            cat: "Procurement",
            sub: "Stock Inward",
            amt: target.invoiceTotal,
            paymentType: "Credit",
            paidTo: target.vendorName,
            billNo: target.invoiceNo,
            remarks: `Purchase invoice ${target.invoiceNo} · ${target.vendorName}`,
            ap: apObj,
          },
          true
        );
      }
      setInwardExpenses((prev) => prev.map((e) => (e.id === id ? { ...e, ap: apObj } : e)));
      toast.success("Inward expense approved and saved to database!");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to approve inward expense on server");
    }
  };

  const handleExport = () => {
    if (!filteredExpenses.length) {
      toast.error("No inward expenses found to export in this date range");
      return;
    }
    const headers = [
      "Sl No",
      "Date",
      "Invoice No",
      "Invoice Total",
      "Status",
      "Approved By",
      "Approved On",
      "Vendor Name",
      "Expenses Type",
    ];
    const rows = filteredExpenses.map((e, idx) => [
      idx + 1,
      e.date,
      e.invoiceNo,
      e.invoiceTotal,
      e.ap ? "Approved" : "Pending",
      e.ap?.by || "-",
      e.ap?.date || "-",
      e.vendorName,
      e.expenseType,
    ]);
    downloadCsv(`Inward_Expenses_${fromDate}_to_${toDate}`, headers, rows);
    toast.success(`Exported ${filteredExpenses.length} Inward Expenses to CSV!`);
  };

  const handleSubmitDate = (e: React.FormEvent) => {
    e.preventDefault();
    toast.success(`Inward expenses loaded for ${fromDate} to ${toDate}`);
  };

  // Dedicated 2nd Page: If viewing inward expense, render full page
  if (viewExpense) {
    return (
      <WholesaleInwardExpenseDetailView
        expense={viewExpense}
        onBack={() => setViewExpense(null)}
        onApprove={(id) => {
          handleApprove(id);
          setViewExpense(null);
        }}
      />
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Top Bar with Back Button & Date Filter & Export matching Screenshot 2 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md transition-colors shadow-sm cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>

          <form onSubmit={handleSubmitDate} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-gray-600 font-medium">From</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1 bg-white border border-gray-300 rounded text-xs focus:ring-1 focus:ring-blue-500 font-mono"
            />
            <span className="text-gray-600 font-medium">To</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2.5 py-1 bg-white border border-gray-300 rounded text-xs focus:ring-1 focus:ring-blue-500 font-mono"
            />
            <button
              type="submit"
              className="px-3.5 py-1 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded transition-colors shadow-sm cursor-pointer"
            >
              Submit
            </button>
          </form>
        </div>

        {canExportInward && (
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-full transition-colors shadow-sm cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export
        </button>
        )}
      </div>

      {/* Page Title & Subtitle matching Screenshot 2 */}
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-[#0d1b4c]">
          Inward expenses
        </h1>
        <p className="text-xs text-gray-500 mt-1 leading-relaxed">
          Every purchase entry comes here automatically as a Purchase expense. Approve it once the invoice is checked / paid.
        </p>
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

      {/* 2 Blue KPI Cards matching Screenshot 2 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Card 1: Pending approval */}
        <div className="bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] text-white rounded-2xl p-5 shadow-xs space-y-2">
          <div className="flex items-center gap-2 text-xs md:text-sm font-semibold opacity-90">
            <span className="text-base">⏳</span>
            Pending approval
          </div>
          <div>
            <div className="text-xs opacity-75 font-medium">Amount</div>
            <div className="text-2xl md:text-3xl font-extrabold tracking-tight mt-0.5 font-mono">
              ₹{pendingAmount.toLocaleString("en-IN")}
            </div>
          </div>
        </div>

        {/* Card 2: Approved in range */}
        <div className="bg-gradient-to-r from-[#1d4ed8] to-[#1e40af] text-white rounded-2xl p-5 shadow-xs space-y-2">
          <div className="flex items-center gap-2 text-xs md:text-sm font-semibold opacity-90">
            <span className="text-base">✓</span>
            Approved in range
          </div>
          <div>
            <div className="text-xs opacity-75 font-medium">Amount</div>
            <div className="text-2xl md:text-3xl font-extrabold tracking-tight mt-0.5 font-mono">
              ₹{approvedAmount.toLocaleString("en-IN")}
            </div>
          </div>
        </div>
      </div>

      {/* Inward Expenses Table matching Screenshot 2 with fixed 7-8 rows scroll */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto max-h-[440px] overflow-y-auto">
          <table className="w-full text-left text-xs md:text-sm border-collapse">
            <thead className="sticky top-0 z-10 shadow-sm">
              <tr className="bg-[#2563eb] text-white font-bold">
                <th className="py-2.5 px-3.5">Date</th>
                <th className="py-2.5 px-3.5 font-mono">Invoice no</th>
                <th className="py-2.5 px-3.5 text-right">Invoice Total</th>
                <th className="py-2.5 px-3.5 text-center">Approve</th>
                <th className="py-2.5 px-3.5 min-w-[200px]">Vendor name</th>
                <th className="py-2.5 px-3.5">Expenses type</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-gray-500 font-medium bg-gray-50/50">
                    <p className="text-sm font-semibold text-gray-700">No inward purchase expenses recorded in this date range.</p>
                    <p className="text-xs text-gray-400 mt-1">Select another date range or submit purchase entries in the Purchase module.</p>
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((e) => (
                  <tr
                    key={e.id}
                    onClick={() => setViewExpense(e)}
                    className="hover:bg-gray-50/80 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-3.5 text-gray-700 font-medium whitespace-nowrap">
                      {e.date}
                    </td>
                    <td className="py-3 px-3.5 font-mono font-bold text-blue-700">
                      {e.invoiceNo}
                    </td>
                    <td className="py-3 px-3.5 text-right font-bold text-gray-900 font-mono">
                      ₹{e.invoiceTotal.toLocaleString("en-IN")}
                    </td>
                    <td className="py-3 px-3.5 text-center" onClick={(evt) => evt.stopPropagation()}>
                      {e.ap ? (
                        <div>
                          <span className="inline-block bg-emerald-100 text-emerald-800 text-[11px] font-bold px-2.5 py-0.5 rounded border border-emerald-200">
                            Approved
                          </span>
                          <div className="text-[10px] text-gray-400 mt-0.5">
                            {e.ap.by.split(" ")[0]} · {e.ap.date}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleApprove(e.id)}
                          className="px-2.5 py-1 text-xs font-bold text-white bg-[#10b981] hover:bg-[#059669] rounded transition-colors inline-flex items-center gap-1 shadow-xs cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve
                        </button>
                      )}
                    </td>
                    <td className="py-3 px-3.5 font-bold text-gray-900">
                      {e.vendorName}
                    </td>
                    <td className="py-3 px-3.5 text-gray-600">
                      {e.expenseType}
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

