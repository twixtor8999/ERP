import { useState, useMemo, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Search,
  Download,
  Plus,
  CheckCircle2,
  CreditCard,
  Banknote,
} from "lucide-react";
import { toast } from "sonner";
import { getIstDateString, isDateInRange } from "@/lib/utilities/istTime";
import { useAuthStore } from "@/stores/auth.store";
import {
  getStoredExpenses,
  saveStoredExpenses,
  loadExpensesFromApi,
  approveExpenseInApi,
  fetchExpenseSummary,
  type ExpenseSummary,
  addExpenseToApi,
  type ExpenseRecord,
} from "../data/mockExpenses";
import { WholesaleExpenseDetailView } from "./WholesaleExpenseDetailView";
import { downloadExcelXlsx } from "@/lib/utilities/excelExport";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { EXPENSE_ACTION_CODES } from "@/features/roles/constants";
import { loadVehiclesFromApi } from "@/features/vehicles/data/mockVehicles";

export function WholesaleExpensesView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canAddExpense = hasActionPermission(currentUser, EXPENSE_ACTION_CODES.ADD_EXPENSE);
  const canExportExpense = hasActionPermission(currentUser, EXPENSE_ACTION_CODES.EXPENSE_EXPORT);
  const canDeleteExpense = hasActionPermission(currentUser, EXPENSE_ACTION_CODES.DELETE_EXPENSE);
  const todayIso = getIstDateString();
  const [fromDate, setFromDate] = useState(todayIso);
  const [toDate, setToDate] = useState(todayIso);
  const [searchQuery, setSearchQuery] = useState("");

  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() => getStoredExpenses());
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [viewExpense, setViewExpense] = useState<ExpenseRecord | null>(null);

  // Load from Railway backend on mount
  useEffect(() => {
    loadExpensesFromApi().then((data) => {
      if (data && data.length > 0) {
        setExpenses(data);
        saveStoredExpenses(data);
      }
    }).catch(() => { /* keep memory */ });
    loadVehiclesFromApi().catch(() => []);
  }, []);

  // Form State matching client Cash Ledger form
  const [cat, setCat] = useState("Office Expenses");
  const [sub, setSub] = useState("Rent");
  const [amt, setAmt] = useState("");
  const [paymentType, setPaymentType] = useState<"Cash" | "Credit">("Cash");
  const [spentDate, setSpentDate] = useState(todayIso);
  const [vehicleNo, setVehicleNo] = useState("");
  const [paidTo, setPaidTo] = useState("");
  const [accountNo, setAccountNo] = useState("");
  const [bankName, setBankName] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [phone, setPhone] = useState("");
  const [billNo, setBillNo] = useState("");
  const [remarks, setRemarks] = useState("");

  const [vehicles, setVehicles] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    loadVehiclesFromApi()
      .then((list) => {
        if (!active) return;
        setVehicles(list.map((v) => v.no.trim()).filter(Boolean));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Client EXC444 Categories
  const CATEGORIES: Record<string, string[]> = {
    "Office Expenses": [
      "Rent",
      "Electricity",
      "Water",
      "Internet / Phone",
      "Stationery & Printing",
      "Tea & Snacks",
      "Cleaning",
      "Repairs & Maintenance",
    ],
    Transportation: [
      "Vehicle Rent",
      "Diesel / Fuel",
      "Toll",
      "Parking",
      "Driver Bata",
      "Vehicle Repair",
      "Auto / Taxi",
    ],
    "Loading & Unloading": [
      "Sales loading",
      "Purchase Unloading",
      "Inter DC loading",
      "Inter DC Unloading",
      "Hamali / Coolie",
    ],
    Warehouse: [
      "Sales loading",
      "Inter DC loading",
      "Food expenses",
      "Inter DC Unloading",
      "Purchase Unloading",
      "Market purchase",
      "Security",
      "Maintenance",
    ],
    HR: [
      "Salary Advance",
      "Staff Welfare",
      "Food expenses",
      "Recruitment",
      "Incentive / Bonus",
    ],
    Purchase: ["Market purchase", "Local purchase", "Packing Material", "Consumables"],
    "Other Expenses": [
      "Miscellaneous",
      "Bank Charges",
      "Government Fees",
      "Donation",
      "Gifts",
    ],
  };

  // Filtered expenses based on date & search
  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (!isDateInRange(e.date, fromDate, toDate)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const match =
          (e.cat || "").toLowerCase().includes(q) ||
          (e.sub && e.sub.toLowerCase().includes(q)) ||
          (e.paidTo && e.paidTo.toLowerCase().includes(q)) ||
          (e.remarks && e.remarks.toLowerCase().includes(q)) ||
          (e.paymentType || "").toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [expenses, fromDate, toDate, searchQuery]);

  // Cash / Credit balances are computed on the server so the opening balance includes pending
  // expenses from before the selected range (yesterday's closing = today's opening).
  const [summary, setSummary] = useState<ExpenseSummary | null>(null);
  const refreshSummary = useCallback(() => {
    if (!fromDate || !toDate || toDate < fromDate) return;
    fetchExpenseSummary(fromDate, toDate)
      .then(setSummary)
      .catch(() => setSummary(null));
  }, [fromDate, toDate]);
  useEffect(() => {
    refreshSummary();
  }, [refreshSummary, expenses]);

  const zeroRow = { opening: 0, today: 0, total: 0, approved: 0, closing: 0 };
  const cashRow = summary?.cash ?? zeroRow;
  const creditRow = summary?.credit ?? zeroRow;
  const totalRow = summary?.total ?? zeroRow;
  const openingCash = cashRow.opening;
  const openingCredit = creditRow.opening;
  const cashExpensesToday = cashRow.today;
  const creditExpensesToday = creditRow.today;
  const totalCashExp = cashRow.total;
  const totalCreditExp = creditRow.total;
  const closingCash = cashRow.closing;
  const closingCredit = creditRow.closing;
  const totalOpening = totalRow.opening;
  const totalToday = totalRow.today;
  const grandTotalExp = totalRow.total;
  const grandClosing = totalRow.closing;

  const [approvingId, setApprovingId] = useState<number | null>(null);
  const handleApprove = async (id: number) => {
    if (approvingId !== null) return;
    setApprovingId(id);
    try {
      const res = await approveExpenseInApi(id);
      const updated = expenses.map((e) =>
        e.id === id
          ? { ...e, ap: { by: res.approved_by, date: (res.approved_at || "").slice(0, 10), at: res.approved_at } }
          : e
      );
      setExpenses(updated);
      saveStoredExpenses(updated);
      toast.success("Expense approved successfully!");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not approve the expense");
    } finally {
      setApprovingId(null);
    }
  };

  const handleAddExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountVal = parseFloat(amt);
    if (!amountVal || amountVal <= 0) {
      toast.error("Please enter a valid expense amount.");
      return;
    }

    const currentUser = useAuthStore.getState().user;
    const approverName = currentUser?.fullName ? `${currentUser.fullName} (${currentUser.role ? currentUser.role.replace(/_/g, " ") : "Admin"})` : "Admin";

    const bankParts = [
      bankName.trim() ? `Bank: ${bankName.trim()}` : "",
      accountNo.trim() ? `A/C: ${accountNo.trim()}` : "",
      ifsc.trim() ? `IFSC: ${ifsc.trim().toUpperCase()}` : "",
      phone.trim() ? `Ph: ${phone.trim()}` : "",
    ].filter(Boolean);
    const combinedRemarks = [remarks.trim(), ...bankParts].filter(Boolean).join(" | ");

    const payload: Omit<ExpenseRecord, "id"> = {
      date: spentDate,
      cat,
      sub: sub.trim() || undefined,
      amt: amountVal,
      paymentType,
      paidTo: paidTo.trim() || undefined,
      veh: vehicleNo && vehicleNo !== "None" ? vehicleNo : undefined,
      billNo: billNo.trim() || undefined,
      remarks: combinedRemarks || undefined,
      ap: {
        by: approverName,
        date: spentDate,
        at: new Date().toISOString(),
      },
    };

    let saved: ExpenseRecord;
    try {
      saved = await addExpenseToApi(payload, false);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      if (err?.response?.status === 409 && confirm(`${detail}\n\nDo you still want to log this as a separate expense?`)) {
        try {
          saved = await addExpenseToApi(payload, true);
        } catch (retryErr: any) {
          toast.error(retryErr?.response?.data?.detail || "Failed to save expense to server");
          return;
        }
      } else {
        toast.error(detail || "Failed to save expense to server");
        return;
      }
    }

    setExpenses((prev) => [saved, ...prev]);
    if (spentDate) {
      setFromDate((prev) => (spentDate < prev ? spentDate : prev));
      setToDate((prev) => (spentDate > prev ? spentDate : prev));
    }
    toast.success(`Expense ₹${amountVal.toLocaleString()} logged and approved!`);

    // Reset Form
    setSub(CATEGORIES[cat]?.[0] || "");
    setAmt("");
    setVehicleNo("");
    setPaidTo("");
    setAccountNo("");
    setBankName("");
    setIfsc("");
    setPhone("");
    setBillNo("");
    setRemarks("");
    setIsAddModalOpen(false);
  };

  const handleExport = () => {
    if (!filteredExpenses.length) {
      toast.error("No expenses found to export in this date range");
      return;
    }
    try {
      const cleanCell = (v: unknown) =>
        String(v ?? "").replace(/[\r\n\t]+/g, " ").trim() || "-";
      const headers = [
        "Sl No",
        "Date",
        "Category",
        "Sub Category",
        "Amount",
        "Payment Mode",
        "Paid To",
        "Vehicle No",
        "Bill / Invoice No",
        "Status",
        "Approved By",
        "Remarks",
      ];
      let totalAmt = 0;
      const rows: Array<Array<string | number>> = filteredExpenses.map((e, idx) => {
        const amtNum = Number(e.amt || 0);
        totalAmt += amtNum;
        return [
          idx + 1,
          cleanCell(e.date),
          cleanCell(e.cat),
          cleanCell(e.sub),
          amtNum,
          cleanCell(e.paymentType || "Cash"),
          cleanCell(e.paidTo),
          cleanCell(e.veh),
          cleanCell(e.billNo),
          e.ap ? "Approved" : "Pending",
          cleanCell(e.ap?.by),
          cleanCell(e.remarks),
        ];
      });
      const summaryRow: Array<string | number> = [
        "",
        "TOTAL",
        "",
        "",
        Math.round(totalAmt * 100) / 100,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ];
      downloadExcelXlsx(`Expenses_${fromDate}_to_${toDate}.xlsx`, "Expenses", headers, rows, summaryRow);
      toast.success(`Exported ${filteredExpenses.length} Expenses to Excel!`);
    } catch {
      toast.error("Failed to export expenses. Please try again.");
    }
  };

  const handleSubmitDate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const data = await loadExpensesFromApi(fromDate, toDate);
      setExpenses(data);
      saveStoredExpenses(data);
      toast.success(`Expenses loaded for ${fromDate} to ${toDate}`);
    } catch {
      toast.error("Failed to load expenses for selected date range");
    }
  };

  // Dedicated 2nd Page: When an expense voucher is clicked for View
  if (viewExpense) {
    return (
      <WholesaleExpenseDetailView
        expense={viewExpense}
        onBack={() => setViewExpense(null)}
        onDelete={canDeleteExpense ? (id) => {
          const next = expenses.filter((e) => e.id !== id);
          setExpenses(next);
          saveStoredExpenses(next);
          setViewExpense(null);
          toast.success("Expense voucher deleted");
        } : undefined}
      />
    );
  }

  if (isAddModalOpen) {
    return (
      <div className="p-4 md:p-6 space-y-5 max-w-4xl mx-auto">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setIsAddModalOpen(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md transition-colors shadow-sm cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Expenses
          </button>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-200 bg-[#0d1b4c] text-white">
            <h2 className="font-bold text-base">Cash Ledger · Add Expense</h2>
            <p className="text-xs text-blue-100 mt-0.5">
              Record a new cash or credit expense entry.
            </p>
          </div>

          <form onSubmit={handleAddExpenseSubmit} className="p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Category *
                </label>
                <select
                  value={cat}
                  onChange={(e) => {
                    const newCat = e.target.value;
                    setCat(newCat);
                    setSub(CATEGORIES[newCat]?.[0] || "");
                  }}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                >
                  {Object.keys(CATEGORIES).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  {cat} Type *
                </label>
                <select
                  value={sub}
                  onChange={(e) => setSub(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                >
                  {(CATEGORIES[cat] || []).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Payment Type *
                </label>
                <select
                  value={paymentType}
                  onChange={(e) => setPaymentType(e.target.value as any)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                >
                  <option value="Cash">Cash Payment</option>
                  <option value="Credit">Credit Payment</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Amount (₹) *
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={amt}
                  onChange={(e) => setAmt(e.target.value)}
                  onKeyDown={(e) => {
                    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                  }}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-sm font-bold border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Cash Spent On *
                </label>
                <input
                  type="date"
                  required
                  value={spentDate}
                  onChange={(e) => setSpentDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                />
              </div>
            </div>

            {(cat === "Transportation" || cat === "Logistics") && (
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Vehicle
                </label>
                <select
                  value={vehicleNo}
                  onChange={(e) => setVehicleNo(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                >
                  <option value="None">None</option>
                  {vehicles.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="border-t border-gray-100 pt-3 space-y-3">
              <span className="text-xs font-bold text-gray-500 uppercase">Paid To Details</span>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Account Holder / Person Name
                  </label>
                  <input
                    type="text"
                    value={paidTo}
                    onChange={(e) => setPaidTo(e.target.value)}
                    placeholder="e.g. Om Sai Tea Stall / Basappa"
                    className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Contact Number (optional)
                  </label>
                  <input
                    type="tel"
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                    placeholder="10-digit mobile"
                    className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Bank Name
                  </label>
                  <input
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g. SBI, HDFC"
                    className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Account Number
                  </label>
                  <input
                    type="text"
                    value={accountNo}
                    onChange={(e) => setAccountNo(e.target.value)}
                    placeholder="optional"
                    className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    IFSC Code
                  </label>
                  <input
                    type="text"
                    value={ifsc}
                    onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                    placeholder="e.g. SBIN0001234"
                    className="w-full px-3 py-1.5 text-sm uppercase font-mono border border-gray-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Bill / Receipt No (Optional)
                </label>
                <input
                  type="text"
                  value={billNo}
                  onChange={(e) => setBillNo(e.target.value)}
                  placeholder="e.g. PET-9912"
                  className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                Remarks / Note
              </label>
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="What was this expense for?"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-lg shadow-sm cursor-pointer"
              >
                Save Expense
              </button>
            </div>
          </form>
        </div>
      </div>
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
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1 bg-white border border-gray-300 rounded text-xs focus:ring-1 focus:ring-blue-500"
            />
            <span className="text-gray-600 font-medium">To</span>
            <input
              type="date"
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

        {canExportExpense && (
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

      {/* Page Title & Subtitle matching Screenshot 1 */}
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-[#0d1b4c]">
          Expenses
        </h1>
        <p className="text-xs text-gray-500 mt-1 leading-relaxed">
          Total Exp&apos;s = Opening Balance + Today&apos;s Exp&apos;s. Closing Balance = Total Exp&apos;s − approved expenses. Today&apos;s closing balance is tomorrow&apos;s opening balance.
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

      {/* Top Balance Summary Table matching Screenshot 1 */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs md:text-sm border-collapse">
            <thead>
              <tr className="bg-[#2563eb] text-white">
                <th className="py-2.5 px-4 font-bold">Type</th>
                <th className="py-2.5 px-4 font-bold text-right">Opening Balance</th>
                <th className="py-2.5 px-4 font-bold text-right">Today&apos;s Exp&apos;s</th>
                <th className="py-2.5 px-4 font-bold text-right">Total Exp&apos;s</th>
                <th className="py-2.5 px-4 font-bold text-right">Closing Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium">
              <tr className="hover:bg-gray-50/80">
                <td className="py-2.5 px-4 flex items-center gap-2 font-bold text-gray-900">
                  <Banknote className="w-4 h-4 text-emerald-600" />
                  Cash
                </td>
                <td className="py-2.5 px-4 text-right font-semibold text-gray-800 font-mono">
                  {openingCash.toLocaleString("en-IN")}
                </td>
                <td className="py-2.5 px-4 text-right font-semibold text-gray-800 font-mono">
                  {cashExpensesToday.toLocaleString("en-IN")}
                </td>
                <td className="py-2.5 px-4 text-right font-semibold text-gray-800 font-mono">
                  {totalCashExp.toLocaleString("en-IN")}
                </td>
                <td className="py-2.5 px-4 text-right font-bold text-gray-900 font-mono">
                  {closingCash.toLocaleString("en-IN")}
                </td>
              </tr>
              <tr className="hover:bg-gray-50/80">
                <td className="py-2.5 px-4 flex items-center gap-2 font-bold text-gray-900">
                  <CreditCard className="w-4 h-4 text-blue-600" />
                  Credit
                </td>
                <td className="py-2.5 px-4 text-right font-semibold text-gray-800 font-mono">
                  {openingCredit.toLocaleString("en-IN")}
                </td>
                <td className="py-2.5 px-4 text-right font-semibold text-gray-800 font-mono">
                  {creditExpensesToday.toLocaleString("en-IN")}
                </td>
                <td className="py-2.5 px-4 text-right font-semibold text-gray-800 font-mono">
                  {totalCreditExp.toLocaleString("en-IN")}
                </td>
                <td className="py-2.5 px-4 text-right font-bold text-gray-900 font-mono">
                  {closingCredit.toLocaleString("en-IN")}
                </td>
              </tr>
              <tr className="bg-gray-50 font-bold border-t border-gray-200">
                <td className="py-2.5 px-4 text-gray-900 font-extrabold">Total</td>
                <td className="py-2.5 px-4 text-right font-extrabold text-gray-900 font-mono">
                  {totalOpening.toLocaleString("en-IN")}
                </td>
                <td className="py-2.5 px-4 text-right font-extrabold text-gray-900 font-mono">
                  {totalToday.toLocaleString("en-IN")}
                </td>
                <td className="py-2.5 px-4 text-right font-extrabold text-gray-900 font-mono">
                  {grandTotalExp.toLocaleString("en-IN")}
                </td>
                <td className="py-2.5 px-4 text-right font-extrabold text-gray-900 font-mono">
                  {grandClosing.toLocaleString("en-IN")}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Action Button: + Add expense matching Screenshot 1 */}
      {canAddExpense && (
      <div>
        <button
          type="button"
          onClick={() => setIsAddModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs md:text-sm font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-lg shadow-sm transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add expense
        </button>
      </div>
      )}

      {/* Sub-section Title matching Screenshot 1 */}
      <div className="flex items-center gap-2 pt-1 border-l-4 border-[#2563eb] pl-2.5">
        <h2 className="text-base font-bold text-gray-900">Expenses</h2>
      </div>

      {/* Expenses Table matching Screenshot 1 with fixed 7-8 rows scroll */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto max-h-[440px] overflow-y-auto">
          <table className="w-full text-left text-xs md:text-sm border-collapse">
            <thead className="sticky top-0 z-10 shadow-sm">
              <tr className="bg-[#2563eb] text-white font-bold">
                <th className="py-2.5 px-3.5">Date</th>
                <th className="py-2.5 px-3.5 min-w-[200px]">Category / Type</th>
                <th className="py-2.5 px-3.5 text-right">Amount</th>
                <th className="py-2.5 px-3.5 text-center">Approve</th>
                <th className="py-2.5 px-3.5 text-center">Payment</th>
                <th className="py-2.5 px-3.5 min-w-[160px]">Paid to</th>
                <th className="py-2.5 px-3.5 min-w-[200px]">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-gray-500 font-medium bg-gray-50/50">
                    <p className="text-sm font-semibold text-gray-700">No expenses recorded in this date range.</p>
                    <p className="text-xs text-gray-400 mt-1">Select another date range or click "+ Add expense" to create a new expense entry.</p>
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
                    <td className="py-3 px-3.5 font-bold text-gray-900">
                      {e.cat}
                      {e.sub && <span className="text-xs font-normal text-gray-500 block"> · {e.sub}</span>}
                    </td>
                    <td className="py-3 px-3.5 text-right font-bold text-gray-900 font-mono">
                      ₹{e.amt.toLocaleString("en-IN")}
                    </td>
                    <td className="py-3 px-3.5 text-center" onClick={(evt) => evt.stopPropagation()}>
                      {e.ap ? (
                        <div>
                          <span className="inline-block bg-emerald-100 text-emerald-800 text-[11px] font-bold px-2 py-0.5 rounded border border-emerald-200">
                            Approved
                          </span>
                          <div className="text-[10px] text-gray-400 mt-0.5">
                            {e.ap.by.split(" ")[0]} · {e.ap.date}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleApprove(e.id)}
                          disabled={approvingId !== null}
                          className="px-2.5 py-1 text-xs font-bold text-white bg-[#10b981] hover:bg-[#059669] disabled:opacity-60 rounded transition-colors inline-flex items-center gap-1 shadow-xs cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {approvingId === e.id ? "Approving..." : "Approve"}
                        </button>
                      )}
                    </td>
                    <td className="py-3 px-3.5 text-center">
                      <span className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-gray-100 text-gray-700">
                        {e.paymentType}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 text-gray-800 font-medium">
                      {e.paidTo || "—"}
                    </td>
                    <td className="py-3 px-3.5 text-gray-600 text-xs">
                      {e.remarks || "—"}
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
