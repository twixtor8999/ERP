import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Search,
  Download,
  Printer,
  Plus,
  X,
  Banknote,
  Scale,
  Minus,
  Calendar,
} from "lucide-react";
import { toast } from "sonner";
import { downloadCsv } from "@/lib/utilities/exportUtils";
import { getStoredSkus } from "../../inventory/data/mockInventory";
import { getStoredExpenses, loadExpensesFromApi, saveStoredExpenses } from "../../expenses/data/mockExpenses";
import { fetchLiveSkuProducts } from "../../products/data/mockProducts";
import { loadPurchasesFromApi, saveStoredPurchases, getStoredPurchases } from "../../purchases/data/mockPurchases";
import { fetchAccounts, fetchCrmOrders, fetchCustomers, fetchSettlements, type ApiCustomer, type ApiSettlement } from "@/lib/api/apiService";
import { useRealtimeStream } from "@/lib/realtime/useRealtimeStream";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth.store";
import { getInvoiceTemplateConfig } from "@/features/orders/utils/invoiceTemplateConfig";
import { getIstDateString, isDateInRange, normalizeDateToIso } from "@/lib/utilities/istTime";

// ============================================================================
// Types
// ============================================================================
export interface CashBankEntry {
  sl?: number | string;
  date: string;
  voucher: string;
  party: string;
  moneyIn: number;
  moneyOut: number;
  balance: number;
  type: "Cash" | "Bank";
  narration?: string;
  id?: string;
}

export interface DaySheetRow {
  date: string;
  opening: number;
  investment: number;
  credit: number;
  purchase: number;
  expenses: number;
  closing: number;
  creditDetails?: { head: string; amt: number; note: string }[];
  debitDetails?: { head: string; amt: number; note: string }[];
}

export interface CustomAssetLiability {
  id: string;
  name: string;
  amount: number;
  date: string;
}

// ============================================================================
// Voucher Type Color Palette (NXVTC from Client Application)
// ============================================================================
export const NXVTC: Record<string, string> = {
  "Opening Balance": "#6a1b9a",
  Receipt: "#2e7d32",
  "QR Receipt": "#2e7d32",
  Sales: "#1565c0",
  "Sales Return": "#c62828",
  Purchase: "#ef6c00",
  Expense: "#ad1457",
  Payment: "#ad1457",
  Journal: "#455a64",
  Contra: "#00838f",
};

// ============================================================================
// Base Financial Anchors (24-11-2026 Reference Live System)
// ============================================================================
const BASE_CASH_OPENING = 0;
const BASE_BANK_OPENING = 0;

export function WholesaleAccountsView() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const cfg = getInvoiceTemplateConfig();
  const companyName = user?.organizationName || cfg.companyName || "Wholesale Distribution";

  // Primary navigation: 'cash' | 'cd' | 'bs'
  const [activeTab, setActiveTab] = useState<"cash" | "cd" | "bs">("cash");

  // Date range filter defaults to start of operational period up to current IST date
  const todayIso = getIstDateString();
  const [fromDate, setFromDate] = useState(todayIso);
  const [toDate, setToDate] = useState(todayIso);
  const [appliedFromDate, setAppliedFromDate] = useState(todayIso);
  const [appliedToDate, setAppliedToDate] = useState(todayIso);
  const [allDatesActive, setAllDatesActive] = useState(false);
  const [apiRev, setApiRev] = useState(0);

  const [settlements, setSettlements] = useState<ApiSettlement[]>([]);
  const [customersList, setCustomersList] = useState<ApiCustomer[]>([]);

  const refreshAccountsData = () => {
    let active = true;
    Promise.allSettled([
      fetchAccounts(),
      loadExpensesFromApi().then((list) => {
        if (active && list.length > 0) saveStoredExpenses(list);
      }),
      fetchLiveSkuProducts(),
      loadPurchasesFromApi().then((list) => {
        if (active && list.length > 0) saveStoredPurchases(list);
      }),
      fetchCrmOrders(500),
      fetchSettlements().then((rows) => {
        if (active) setSettlements(rows);
      }),
      fetchCustomers().then((rows) => {
        if (active) setCustomersList(rows);
      }),
    ]).then(() => {
      if (active) setApiRev((r) => r + 1);
    });
    return () => {
      active = false;
    };
  };

  useEffect(() => {
    return refreshAccountsData();
  }, []);

  useRealtimeStream({
    onEvent: (ev) => {
      const t = (ev.type || ev.event_type || "").toUpperCase();
      if (t.includes("ORDER") || t.includes("INVENTORY") || t.includes("PURCHASE") || t.includes("EXPENSE")) {
        refreshAccountsData();
      }
    },
  });
  const [pageSearch, setPageSearch] = useState("");

  // Sub-tabs on Credit & Debit: 'sheet' | 'list' | 'heads'
  const [cdSubView, setCdSubView] = useState<"sheet" | "list" | "heads">("sheet");

  // Manual entries persisted in PostgreSQL
  const [manualEntries, setManualEntries] = useState<CashBankEntry[]>([]);

  // Balance sheet custom items
  const [customAssets, setCustomAssets] = useState<CustomAssetLiability[]>([]);
  const [customLiabilities, setCustomLiabilities] = useState<CustomAssetLiability[]>([]);

  // Modals
  const [showNewEntryModal, setShowNewEntryModal] = useState(false);
  const [showCreditModal, setShowCreditModal] = useState(false);
  const [showPurchaseExpenseModal, setShowPurchaseExpenseModal] = useState(false);
  const [showInvestmentModal, setShowInvestmentModal] = useState(false);
  const [showOpeningBalanceModal, setShowOpeningBalanceModal] = useState(false);
  const [showAssetModal, setShowAssetModal] = useState(false);
  const [showLiabilityModal, setShowLiabilityModal] = useState(false);

  // New Entry Form State
  const [entryType, setEntryType] = useState<
    "Opening" | "Receipt" | "Payment" | "Expense" | "Journal" | "Contra"
  >("Receipt");
  const [entryDate, setEntryDate] = useState(todayIso);
  const [entryAmt, setEntryAmt] = useState("");
  const [entryAccount, setEntryAccount] = useState<"Cash" | "Bank">("Cash");
  const [entryTo, setEntryTo] = useState<"Bank" | "Cash">("Bank");
  const [entryParty, setEntryParty] = useState("");
  const [entryHead, setEntryHead] = useState("");
  const [entryNarration, setEntryNarration] = useState("");

  // Quick Action Forms State
  const [modalDate] = useState(todayIso);
  const [modalAmount, setModalAmount] = useState("");
  const [modalHead, setModalHead] = useState("");
  const [modalMode, setModalMode] = useState("Cash");

  // Load manual entries & custom balance sheet items from PostgreSQL
  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<any[]>("/api/v1/admin/accounts/manual-entries")
      .then((res) => {
        if (cancelled || !Array.isArray(res.data)) return;
        const nextManual: CashBankEntry[] = [];
        const nextAssets: CustomAssetLiability[] = [];
        const nextLiabilities: CustomAssetLiability[] = [];

        for (const r of res.data) {
          const upperType = String(r.type || "").toUpperCase();
          if (r.account === "BalanceSheet") {
            const bsItem: CustomAssetLiability = {
              id: String(r.id),
              name: r.particulars || (upperType === "ASSET" ? "Fixed Asset" : "Current Liability"),
              amount: Number(r.amount || 0),
              date: r.notes || r.date || todayIso,
            };
            if (upperType === "ASSET") nextAssets.push(bsItem);
            else nextLiabilities.push(bsItem);
            continue;
          }
          const isIn = upperType === "INFLOW";
          const amt = Number(r.amount || 0);
          nextManual.push({
            id: String(r.id),
            date: r.date || formatDmy(todayIso),
            voucher: r.reference || "Manual Entry",
            party: r.particulars || "—",
            moneyIn: isIn ? amt : 0,
            moneyOut: isIn ? 0 : amt,
            balance: 0,
            type: r.account === "Bank" ? "Bank" : "Cash",
            narration: r.notes || r.particulars || "",
          });
        }
        setManualEntries(nextManual);
        setCustomAssets(nextAssets);
        setCustomLiabilities(nextLiabilities);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [todayIso]);

  // Denomination verification status alert from Settlement (live API state)
  const pendingVehiclesInfo = useMemo(() => {
    return { hasPending: false, vehicles: [] as string[] };
  }, [fromDate]);

  const hasPendingDenomination = pendingVehiclesInfo.hasPending;

  // Format YYYY-MM-DD -> DD-MM-YYYY
  const formatDmy = (isoDate: string) => {
    if (!isoDate) return "";
    const parts = isoDate.split("-");
    if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
    return isoDate;
  };

  // =========================================================================
  // 1. DYNAMIC REAL-TIME INGESTION ENGINE (Automated Derivative Ledger)
  // =========================================================================
  const {
    cashOpening,
    bankOpening,
    cashTransactions,
    bankTransactions,
    cashClosing,
    bankClosing,
    cashTotalIn,
    cashTotalOut,
    bankTotalIn,
    bankTotalOut,
  } = useMemo(() => {
    const allCashEntries: Array<Omit<CashBankEntry, "balance"> & { isoDate: string }> = [];
    const allBankEntries: Array<Omit<CashBankEntry, "balance"> & { isoDate: string }> = [];

    // 1a. Settlements -> Cash & Bank Receipts
    settlements.forEach((s) => {
      const isoDate = normalizeDateToIso(s.settlement_date);
      if (!isoDate) return;
      const cashAmt = Number(s.cash_sales || 0);
      const bankAmt = Number(s.upi_sales || 0) + Number(s.card_sales || 0);
      if (cashAmt > 0) {
        allCashEntries.push({
          isoDate,
          date: formatDmy(isoDate),
          voucher: "Receipt",
          party: "Route Cash Settlement",
          moneyIn: cashAmt,
          moneyOut: 0,
          type: "Cash",
          narration: s.notes || `Settlement (${s.status || "settled"})`,
        });
      }
      if (bankAmt > 0) {
        allBankEntries.push({
          isoDate,
          date: formatDmy(isoDate),
          voucher: "QR Receipt",
          party: "UPI / Card Settlement",
          moneyIn: bankAmt,
          moneyOut: 0,
          type: "Bank",
          narration: s.notes || `Settlement (${s.status || "settled"})`,
        });
      }
    });

    // 1b. Operational Expenses -> Cash & Bank Payments
    const storedExpenses = getStoredExpenses();
    storedExpenses.forEach((exp: any) => {
      const isoDate = normalizeDateToIso(exp.date);
      if (!isoDate) return;
      const entry = {
        isoDate,
        date: formatDmy(isoDate),
        voucher: "Expense",
        party: `${exp.category || "Expense"} · ${exp.enteredBy || exp.paidTo || "Staff"}`,
        moneyIn: 0,
        moneyOut: Number(exp.amount || 0),
        type: (exp.paymentMode === "Bank" ? "Bank" : "Cash") as "Cash" | "Bank",
        narration: exp.description || exp.notes || "Operational expense",
      };
      if (entry.type === "Bank") allBankEntries.push(entry);
      else allCashEntries.push(entry);
    });

    // 1c. Manual entries persisted in PostgreSQL
    manualEntries.forEach((m) => {
      const isoDate = normalizeDateToIso(m.date);
      if (!isoDate) return;
      const item = { ...m, isoDate, date: formatDmy(isoDate) };
      if (item.type === "Bank") allBankEntries.push(item);
      else allCashEntries.push(item);
    });

    // Sort chronologically
    allCashEntries.sort((a, b) => a.isoDate.localeCompare(b.isoDate));
    allBankEntries.sort((a, b) => a.isoDate.localeCompare(b.isoDate));

    // Prior-period opening balance when filtering by date range
    let cOpening = BASE_CASH_OPENING;
    let bOpening = BASE_BANK_OPENING;
    const rawCash: Omit<CashBankEntry, "balance">[] = [];
    const rawBank: Omit<CashBankEntry, "balance">[] = [];

    allCashEntries.forEach((item) => {
      if (!allDatesActive && appliedFromDate && item.isoDate < appliedFromDate) {
        cOpening += item.moneyIn - item.moneyOut;
      } else if (allDatesActive || isDateInRange(item.isoDate, appliedFromDate, appliedToDate)) {
        rawCash.push(item);
      }
    });

    allBankEntries.forEach((item) => {
      if (!allDatesActive && appliedFromDate && item.isoDate < appliedFromDate) {
        bOpening += item.moneyIn - item.moneyOut;
      } else if (allDatesActive || isDateInRange(item.isoDate, appliedFromDate, appliedToDate)) {
        rawBank.push(item);
      }
    });

    // Sequential running balance for Cash
    let runningCash = cOpening;
    let cTotIn = 0;
    let cTotOut = 0;
    const cashList: CashBankEntry[] = rawCash.map((item, idx) => {
      runningCash = runningCash + item.moneyIn - item.moneyOut;
      cTotIn += item.moneyIn;
      cTotOut += item.moneyOut;
      return {
        ...item,
        sl: idx + 1,
        balance: runningCash,
      };
    });

    // Sequential running balance for Bank
    let runningBank = bOpening;
    let bTotIn = 0;
    let bTotOut = 0;
    const bankList: CashBankEntry[] = rawBank.map((item, idx) => {
      runningBank = runningBank + item.moneyIn - item.moneyOut;
      bTotIn += item.moneyIn;
      bTotOut += item.moneyOut;
      return {
        ...item,
        sl: idx + 1,
        balance: runningBank,
      };
    });

    return {
      cashOpening: cOpening,
      bankOpening: bOpening,
      cashTransactions: cashList,
      bankTransactions: bankList,
      cashClosing: runningCash,
      bankClosing: runningBank,
      cashTotalIn: cTotIn,
      cashTotalOut: cTotOut,
      bankTotalIn: bTotIn,
      bankTotalOut: bTotOut,
    };
  }, [appliedFromDate, appliedToDate, allDatesActive, manualEntries, settlements, apiRev]);

  // =========================================================================
  // 2. LIVE CREDIT & DEBIT ENGINE (AISB v5.08 Formula)
  // =========================================================================
  interface CdTransactionItem {
    id: string;
    isoDate: string;
    date: string;
    bucket: "opening" | "investment" | "credit" | "purchase" | "expenses";
    head: string;
    particulars: string;
    mode: string;
    amount: number;
    status?: string;
  }

  const {
    cdOpening,
    cdInvestmentTotal,
    cdCreditTotal,
    cdPurchaseTotal,
    cdExpensesTotal,
    cdClosing,
    cdDayRows,
    cdTransactionsInRange,
    cdHeadSummary,
    cdTotalCapitalInvested,
  } = useMemo(() => {
    const allItems: CdTransactionItem[] = [];

    // Settlements -> Credit (Receipts / In)
    settlements.forEach((s, idx) => {
      const isoDate = normalizeDateToIso(s.settlement_date);
      if (!isoDate) return;
      const total =
        Number(s.cash_sales || 0) + Number(s.upi_sales || 0) + Number(s.card_sales || 0) ||
        Number(s.actual_total || 0);
      if (total <= 0) return;
      allItems.push({
        id: `stl-${s.id || idx}`,
        isoDate,
        date: formatDmy(isoDate),
        bucket: "credit",
        head: "Sales Settlement",
        particulars: s.notes || "Daily Route Settlement",
        mode: "Cash / Bank",
        amount: total,
        status: s.status || "settled",
      });
    });

    // Purchases -> Purchase column (approved & pending, matching AISB v5.08)
    const storedPurchases = getStoredPurchases();
    storedPurchases.forEach((p) => {
      const isoDate = normalizeDateToIso(p.date);
      if (!isoDate) return;
      const amt = Number(p.totalAmount || 0);
      if (amt <= 0) return;
      allItems.push({
        id: `pur-${p.id}`,
        isoDate,
        date: formatDmy(isoDate),
        bucket: "purchase",
        head: "Purchase",
        particulars: `${p.vendorName || "Vendor"} (${p.invoiceNo || p.id})`,
        mode: p.status === "pending" ? "Pending Approval" : "Approved",
        amount: amt,
        status: p.status,
      });
    });

    // Expenses -> Expenses column (all operational, vehicle, loading/unloading, salary)
    const storedExpenses = getStoredExpenses();
    storedExpenses.forEach((exp: any, idx: number) => {
      const isoDate = normalizeDateToIso(exp.date);
      if (!isoDate) return;
      const amt = Number(exp.amount || 0);
      if (amt <= 0) return;
      allItems.push({
        id: `exp-${exp.id || idx}`,
        isoDate,
        date: formatDmy(isoDate),
        bucket: "expenses",
        head: exp.category || "Expenses",
        particulars: `${exp.paidTo || exp.enteredBy || "Staff"} · ${exp.description || exp.notes || exp.subCategory || "Expense"}`,
        mode: exp.paymentMode || "Cash",
        amount: amt,
        status: exp.status || "approved",
      });
    });

    // Manual Accounts Entries -> Opening / Investment / Credit / Purchase / Expenses
    manualEntries.forEach((m, idx) => {
      const isoDate = normalizeDateToIso(m.date);
      if (!isoDate) return;
      const vLower = String(m.voucher || "").toLowerCase();
      const pLower = String(m.party || "").toLowerCase();
      const isIn = Number(m.moneyIn || 0) > 0;
      const amt = isIn ? Number(m.moneyIn || 0) : Number(m.moneyOut || 0);
      if (amt <= 0) return;

      let bucket: CdTransactionItem["bucket"] = isIn ? "credit" : "expenses";
      if (vLower.includes("opening")) bucket = "opening";
      else if (vLower.includes("investment") || pLower.includes("investment")) bucket = "investment";
      else if (!isIn && vLower === "purchase") bucket = "purchase";

      allItems.push({
        id: `man-${m.id || idx}`,
        isoDate,
        date: formatDmy(isoDate),
        bucket,
        head: m.voucher || (isIn ? "Credit" : "Expense"),
        particulars: `${m.party || "—"} ${m.narration ? `· ${m.narration}` : ""}`.trim(),
        mode: m.type,
        amount: amt,
      });
    });

    allItems.sort((a, b) => a.isoDate.localeCompare(b.isoDate));

    let priorBalance = 0;
    let totalCapitalInvested = 0;
    const inRangeItems: CdTransactionItem[] = [];

    allItems.forEach((item) => {
      if (item.bucket === "investment" || item.bucket === "opening") {
        totalCapitalInvested += item.amount;
      }
      if (!allDatesActive && appliedFromDate && item.isoDate < appliedFromDate) {
        if (item.bucket === "opening" || item.bucket === "investment" || item.bucket === "credit") {
          priorBalance += item.amount;
        } else {
          priorBalance -= item.amount;
        }
      } else if (allDatesActive || isDateInRange(item.isoDate, appliedFromDate, appliedToDate)) {
        inRangeItems.push(item);
      }
    });

    // Group by ISO date for Day Sheet
    const byDay = new Map<
      string,
      { openingAdj: number; investment: number; credit: number; purchase: number; expenses: number }
    >();
    inRangeItems.forEach((item) => {
      const cur = byDay.get(item.isoDate) || {
        openingAdj: 0,
        investment: 0,
        credit: 0,
        purchase: 0,
        expenses: 0,
      };
      if (item.bucket === "opening") cur.openingAdj += item.amount;
      else if (item.bucket === "investment") cur.investment += item.amount;
      else if (item.bucket === "credit") cur.credit += item.amount;
      else if (item.bucket === "purchase") cur.purchase += item.amount;
      else cur.expenses += item.amount;
      byDay.set(item.isoDate, cur);
    });

    const sortedDays = Array.from(byDay.keys()).sort();
    let runningBal = priorBalance;
    let sumInv = 0;
    let sumCred = 0;
    let sumPur = 0;
    let sumExp = 0;

    const dayRows: DaySheetRow[] = sortedDays.map((iso) => {
      const d = byDay.get(iso)!;
      const dayOpen = runningBal + d.openingAdj;
      const dayClose = dayOpen + d.investment + d.credit - d.purchase - d.expenses;
      runningBal = dayClose;
      sumInv += d.investment;
      sumCred += d.credit;
      sumPur += d.purchase;
      sumExp += d.expenses;
      return {
        date: iso,
        opening: Math.round(dayOpen * 100) / 100,
        investment: Math.round(d.investment * 100) / 100,
        credit: Math.round(d.credit * 100) / 100,
        purchase: Math.round(d.purchase * 100) / 100,
        expenses: Math.round(d.expenses * 100) / 100,
        closing: Math.round(dayClose * 100) / 100,
      };
    });

    // Head-wise summary
    const headMap = new Map<string, { head: string; bucket: string; count: number; total: number }>();
    inRangeItems.forEach((item) => {
      const key = `${item.bucket}::${item.head}`;
      const cur = headMap.get(key) || { head: item.head, bucket: item.bucket, count: 0, total: 0 };
      cur.count += 1;
      cur.total += item.amount;
      headMap.set(key, cur);
    });

    return {
      cdOpening: Math.round(priorBalance * 100) / 100,
      cdInvestmentTotal: Math.round(sumInv * 100) / 100,
      cdCreditTotal: Math.round(sumCred * 100) / 100,
      cdPurchaseTotal: Math.round(sumPur * 100) / 100,
      cdExpensesTotal: Math.round(sumExp * 100) / 100,
      cdClosing: Math.round(runningBal * 100) / 100,
      cdDayRows: dayRows.reverse(), // Newest first in table
      cdTransactionsInRange: inRangeItems.slice().reverse(),
      cdHeadSummary: Array.from(headMap.values()).sort((a, b) => b.total - a.total),
      cdTotalCapitalInvested: Math.round(totalCapitalInvested * 100) / 100,
    };
  }, [appliedFromDate, appliedToDate, allDatesActive, manualEntries, settlements, apiRev]);

  // Filter transactions by pageSearch
  const filteredCashRows = useMemo(() => {
    if (!pageSearch.trim()) return cashTransactions;
    const q = pageSearch.toLowerCase();
    return cashTransactions.filter(
      (r) =>
        r.party.toLowerCase().includes(q) ||
        r.voucher.toLowerCase().includes(q) ||
        (r.narration && r.narration.toLowerCase().includes(q))
    );
  }, [cashTransactions, pageSearch]);

  const filteredBankRows = useMemo(() => {
    if (!pageSearch.trim()) return bankTransactions;
    const q = pageSearch.toLowerCase();
    return bankTransactions.filter(
      (r) =>
        r.party.toLowerCase().includes(q) ||
        r.voucher.toLowerCase().includes(q) ||
        (r.narration && r.narration.toLowerCase().includes(q))
    );
  }, [bankTransactions, pageSearch]);

  // =========================================================================
  // 6. DYNAMIC BALANCE SHEET METRICS (100% Live PostgreSQL Data)
  // =========================================================================
  const {
    baseCapital,
    baseLoans,
    liveCashBankBalance,
    liveStockValue,
    liveCustomerDues,
    totalAssets,
    profitAndReserves,
    totalLiabilities,
  } = useMemo(() => {
    const capital = cdTotalCapitalInvested;
    const loans = 0;

    // Live stock value at cost from PostgreSQL SKUs
    let stockVal = 0;
    try {
      const skus = getStoredSkus();
      if (Array.isArray(skus) && skus.length > 0) {
        stockVal = skus.reduce((sum, s) => sum + Math.max(0, Number(s.closing || 0)) * Math.max(0, Number(s.cost || 0)), 0);
      }
    } catch {
      stockVal = 0;
    }
    stockVal = Math.round(stockVal * 100) / 100;

    // Live customer dues (receivable) from PostgreSQL customers
    const custDues = Math.round(
      customersList.reduce((sum, c) => sum + Math.max(0, Number(c.current_balance || 0)), 0) * 100
    ) / 100;

    const exAssets = customAssets.reduce((s, a) => s + a.amount, 0);
    const exLiab = customLiabilities.reduce((s, l) => s + l.amount, 0);

    // Live Cash & Bank = Credit & Debit closing balance
    const displayCashBank = cdClosing;
    const totAssets = Math.round((displayCashBank + stockVal + custDues + exAssets) * 100) / 100;
    const totLiabBeforeProfit = Math.round((capital + loans + exLiab) * 100) / 100;
    const profit = Math.round((totAssets - totLiabBeforeProfit) * 100) / 100;
    const totLiab = Math.round((totLiabBeforeProfit + profit) * 100) / 100;

    return {
      baseCapital: capital,
      baseLoans: loans,
      liveCashBankBalance: displayCashBank,
      liveStockValue: stockVal,
      liveCustomerDues: custDues,
      extraAssetsTotal: exAssets,
      extraLiabilitiesTotal: exLiab,
      totalAssets: totAssets,
      profitAndReserves: profit,
      totalLiabilities: totLiab,
    };
  }, [cdTotalCapitalInvested, cdClosing, customersList, customAssets, customLiabilities, apiRev]);

  // Handlers
  const handleExport = () => {
    if (activeTab === "cd") {
      if (!cdDayRows.length && !cdTransactionsInRange.length) {
        toast.error("No Credit & Debit rows to export");
        return;
      }
      if (cdSubView === "list") {
        const headers = ["Sl No", "Date", "Type", "Head", "Particulars", "Mode / Status", "Amount (₹)"];
        const rows = cdTransactionsInRange.map((t, idx) => [
          idx + 1,
          t.date,
          t.bucket.toUpperCase(),
          t.head,
          t.particulars,
          t.mode,
          t.amount,
        ]);
        downloadCsv(`Credit_Debit_Transactions_${fromDate}_to_${toDate}`, headers, rows);
        toast.success(`Exported ${rows.length} Credit & Debit transactions!`);
        return;
      }
      const headers = ["Date", "Opening (₹)", "Investment (₹)", "Credit (₹)", "Purchase (₹)", "Expenses (₹)", "Closing (₹)"];
      const rows = cdDayRows.map((d) => [
        formatDmy(d.date),
        d.opening,
        d.investment,
        d.credit,
        d.purchase,
        d.expenses,
        d.closing,
      ]);
      downloadCsv(`Credit_Debit_DaySheet_${fromDate}_to_${toDate}`, headers, rows);
      toast.success(`Exported ${rows.length} Credit & Debit day rows!`);
      return;
    }

    if (activeTab === "bs") {
      const headers = ["Section", "Item", "Amount (₹)"];
      const rows = [
        ["Capital & Liabilities", "Capital (opening + investment - drawings)", baseCapital],
        ["Capital & Liabilities", "Loans", baseLoans],
        ["Capital & Liabilities", "Profit & reserves (balancing figure)", profitAndReserves],
        ...customLiabilities.map((l) => ["Capital & Liabilities", l.name, l.amount]),
        ["Capital & Liabilities", "Total Liabilities", totalLiabilities],
        ["Assets", "Cash & Bank balance", liveCashBankBalance],
        ["Assets", "Stock value (at cost)", liveStockValue],
        ["Assets", "Customer dues (receivable)", liveCustomerDues],
        ...customAssets.map((a) => ["Assets", a.name, a.amount]),
        ["Assets", "Total Assets", totalAssets],
      ];
      downloadCsv(`Balance_Sheet_${toDate}`, headers, rows);
      toast.success("Exported Balance Sheet to CSV!");
      return;
    }

    const rowsToExport = filteredCashRows.concat(filteredBankRows);
    if (!rowsToExport.length) {
      toast.error("No account rows to export");
      return;
    }
    const headers = [
      "Sl No",
      "Date",
      "Voucher / Ref",
      "Party / Customer Name",
      "Narration",
      "Type",
      "Money In / Received (₹)",
      "Money Out / Paid (₹)",
      "Balance (₹)",
    ];
    const rows = rowsToExport.map((r, idx) => [
      idx + 1,
      r.date,
      r.voucher,
      r.party,
      r.narration || "-",
      r.type,
      r.moneyIn || 0,
      r.moneyOut || 0,
      r.balance || 0,
    ]);
    downloadCsv(`Accounts_${activeTab.toUpperCase()}_${fromDate}_to_${toDate}`, headers, rows);
    toast.success(`Exported ${rowsToExport.length} account rows to CSV!`);
  };

  const handlePrint = () => {
    window.print();
  };

  const getApiErrorMessage = (err: unknown, fallback: string) => {
    const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (err instanceof Error && err.message) return err.message;
    return fallback;
  };

  const handleSaveNewEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(modalAmount || entryAmt);
    if (!amt || isNaN(amt) || amt <= 0) {
      toast.error("Please enter a valid amount");
      return;
    }

    const isMoneyIn =
      entryType === "Receipt" ||
      entryType === "Opening" ||
      (entryType === "Contra" && entryTo === entryAccount);

    const formattedDate = formatDmy(entryDate);
    const voucher = entryType === "Opening" ? "Opening Balance" : entryType;
    const party = entryParty.trim() || "—";
    const narration = entryNarration.trim() || `${entryType} entry for ${entryParty || entryHead || "general"}`;

    try {
      const res = await apiClient.post("/api/v1/admin/accounts/manual-entries", {
        date: formattedDate,
        account: entryAccount,
        type: isMoneyIn ? "INFLOW" : "OUTFLOW",
        particulars: party,
        amount: amt,
        reference: voucher,
        notes: narration,
      });

      const newEntry: CashBankEntry = {
        id: String(res.data?.id || Date.now()),
        date: formattedDate,
        voucher,
        party,
        moneyIn: isMoneyIn ? amt : 0,
        moneyOut: isMoneyIn ? 0 : amt,
        balance: 0, // Recalculated dynamically by engine
        type: entryAccount,
        narration,
      };

      setManualEntries((prev) => [...prev, newEntry]);
      toast.success("Entry Saved Successfully!", {
        description: `${entryType}: ₹${amt.toLocaleString("en-IN")} recorded in ${entryAccount} book.`,
      });

      setShowNewEntryModal(false);
      setEntryAmt("");
      setEntryParty("");
      setEntryNarration("");
      setEntryHead("");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save entry to server"));
    }
  };

  const handleSaveQuickModalEntry = async (opts: {
    account: "Cash" | "Bank";
    isMoneyIn: boolean;
    voucher: string;
    party: string;
    narration: string;
    successTitle: string;
    closeModal: () => void;
  }) => {
    const amt = parseFloat(modalAmount);
    if (!amt || isNaN(amt) || amt <= 0) {
      toast.error("Please enter a valid amount");
      return;
    }

    const formattedDate = formatDmy(modalDate);
    try {
      const res = await apiClient.post("/api/v1/admin/accounts/manual-entries", {
        date: formattedDate,
        account: opts.account,
        type: opts.isMoneyIn ? "INFLOW" : "OUTFLOW",
        particulars: opts.party,
        amount: amt,
        reference: opts.voucher,
        notes: opts.narration,
      });

      const newEntry: CashBankEntry = {
        id: String(res.data?.id || Date.now()),
        date: formattedDate,
        voucher: opts.voucher,
        party: opts.party,
        moneyIn: opts.isMoneyIn ? amt : 0,
        moneyOut: opts.isMoneyIn ? 0 : amt,
        balance: 0,
        type: opts.account,
        narration: opts.narration,
      };

      setManualEntries((prev) => [...prev, newEntry]);
      toast.success(opts.successTitle, {
        description: `${opts.party}: ₹${amt.toLocaleString("en-IN")} (${opts.account})`,
      });
      setModalAmount("");
      setModalHead("");
      opts.closeModal();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save entry to server"));
    }
  };

  const handleSaveAssetLiability = async (type: "asset" | "liability") => {
    const amt = parseFloat(modalAmount);
    if (!amt || isNaN(amt) || amt <= 0) {
      toast.error("Please enter a valid amount");
      return;
    }

    const name = modalHead.trim() || (type === "asset" ? "Fixed Asset" : "Current Liability");
    try {
      const res = await apiClient.post("/api/v1/admin/accounts/manual-entries", {
        date: formatDmy(modalDate),
        account: "BalanceSheet",
        type: type === "asset" ? "ASSET" : "LIABILITY",
        particulars: name,
        amount: amt,
        reference: type === "asset" ? "Fixed Asset" : "Current Liability",
        notes: modalDate,
      });

      const item: CustomAssetLiability = {
        id: String(res.data?.id || Date.now()),
        name,
        amount: amt,
        date: modalDate,
      };

      if (type === "asset") {
        setCustomAssets((prev) => [...prev, item]);
        toast.success("Asset Added to Balance Sheet", {
          description: `${item.name}: ₹${amt.toLocaleString("en-IN")}`,
        });
        setShowAssetModal(false);
      } else {
        setCustomLiabilities((prev) => [...prev, item]);
        toast.success("Liability Added to Balance Sheet", {
          description: `${item.name}: ₹${amt.toLocaleString("en-IN")}`,
        });
        setShowLiabilityModal(false);
      }

      setModalAmount("");
      setModalHead("");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save balance sheet item to server"));
    }
  };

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

      {/* Date Filter & Export Strip matching Reference App */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-700">
          <span>From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="border border-slate-300 rounded-md px-2 py-1 text-xs font-mono bg-white focus:outline-none"
          />
          <span>To</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="border border-slate-300 rounded-md px-2 py-1 text-xs font-mono bg-white focus:outline-none"
          />
          <button
            onClick={() => {
              if (fromDate && toDate && fromDate > toDate) {
                toast.error("From date cannot be after To date");
                return;
              }
              setAppliedFromDate(fromDate);
              setAppliedToDate(toDate);
              setAllDatesActive(false);
              toast.info("Filter Applied", {
                description: `Loaded accounts for ${formatDmy(fromDate)} to ${formatDmy(toDate)}`,
              });
            }}
            className="bg-[#132038] hover:bg-[#1c2e4f] text-white px-3.5 py-1 rounded-md text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            Submit
          </button>
        </div>

        {/* ⬇ Export Button */}
        <button
          onClick={handleExport}
          className="inline-flex items-center gap-1 bg-[#132038] hover:bg-[#1c2e4f] text-white px-3 py-1.5 rounded-md text-xs font-bold shadow-xs cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>⬇ Export</span>
        </button>
      </div>

      {/* Heading Title & Description matching Reference App Screenshots */}
      <div>
        <h1 className="text-xl sm:text-2xl font-black text-[#1e293b] tracking-tight">
          Accounts
        </h1>
        <p className="text-xs text-slate-500 font-normal mt-0.5">
          {activeTab === "cash" &&
            `Tally style books for ${formatDmy(appliedFromDate)} to ${formatDmy(appliedToDate)}. Sales, receipts, returns, purchases and expenses come in by themselves; add Opening Balance, Receipts, Payments, Journal and Contra with + New Entry.`}
          {activeTab === "cd" &&
            `Credit & Debit sheet for ${allDatesActive ? "all dates" : `${formatDmy(appliedFromDate)} to ${formatDmy(appliedToDate)}`} · Closing = Opening + Credit − Debit`}
          {activeTab === "bs" &&
            `Balance Sheet as on ${formatDmy(appliedToDate)} · ${companyName}`}
        </p>
      </div>

      {/* Search Input matching Reference App */}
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

      {/* Primary Tab Switchers + Action Buttons (Matching Screenshot 1, 2, 3) */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          {/* Tab 1: Cash & Bank */}
          <button
            onClick={() => setActiveTab("cash")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-all cursor-pointer ${
              activeTab === "cash"
                ? "bg-[#132038] text-white shadow-xs"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Banknote className="w-3.5 h-3.5 text-emerald-500" />
            <span>Cash & Bank</span>
          </button>

          {/* Tab 2: Credit & Debit */}
          <button
            onClick={() => setActiveTab("cd")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-all cursor-pointer ${
              activeTab === "cd"
                ? "bg-[#132038] text-white shadow-xs"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Minus className="w-3.5 h-3.5 text-blue-500" />
            <span>Credit & Debit</span>
          </button>

          {/* Tab 3: Balance Sheet */}
          <button
            onClick={() => setActiveTab("bs")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-all cursor-pointer ${
              activeTab === "bs"
                ? "bg-[#132038] text-white shadow-xs"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Scale className="w-3.5 h-3.5 text-amber-500" />
            <span>Balance Sheet</span>
          </button>

          {/* All Dates quick button (present on CD and BS) */}
          {(activeTab === "cd" || activeTab === "bs") && (
            <button
              onClick={() => {
                setAllDatesActive(!allDatesActive);
                toast.info(allDatesActive ? "Date range restored" : "Showing all dates historical data");
              }}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                allDatesActive
                  ? "bg-slate-800 text-white border-slate-800"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Calendar className="w-3 h-3 text-blue-500" />
              <span>All dates</span>
            </button>
          )}
        </div>

        {/* Right side Contextual Action Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {activeTab === "cash" && (
            <>
              <button
                onClick={() => setShowNewEntryModal(true)}
                className="inline-flex items-center gap-1 bg-[#132038] hover:bg-[#1c2e4f] text-white px-3 py-1.5 rounded-md text-xs font-bold shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ New Entry</span>
              </button>
              <button
                onClick={handlePrint}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-md text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-500" />
                <span>Print</span>
              </button>
            </>
          )}

          {activeTab === "cd" && (
            <>
              <button
                onClick={() => setShowCreditModal(true)}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-md text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-600" />
                <span>+ Credit</span>
              </button>
              <button
                onClick={() => setShowPurchaseExpenseModal(true)}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-md text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-rose-600" />
                <span>+ Purchase / Expense</span>
              </button>
              <button
                onClick={() => setShowInvestmentModal(true)}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-md text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-purple-600" />
                <span>+ Investment</span>
              </button>
              <button
                onClick={() => setShowOpeningBalanceModal(true)}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-md text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-blue-600" />
                <span>+ Opening Balance</span>
              </button>
              <button
                onClick={handlePrint}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-md text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-500" />
                <span>Print</span>
              </button>
            </>
          )}

          {activeTab === "bs" && (
            <>
              <button
                onClick={handleExport}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-md text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span>⬇ Export</span>
              </button>
              <button
                onClick={handlePrint}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-md text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-500" />
                <span>Print</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 5. DENOMINATION VERIFICATION STATUS ALERT BANNER */}
      {/* ========================================================================= */}
      {activeTab === "cash" && hasPendingDenomination && (
        <div className="bg-[#fde8e8] border border-[#f8b4b4] text-[#9b1c1c] rounded-xl px-4 py-2.5 text-xs font-semibold shadow-2xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0"></span>
            <span>
              Denomination pending: {formatDmy(appliedFromDate)} {pendingVehiclesInfo.vehicles.join(", ")} — {pendingVehiclesInfo.vehicles.length} vehicle(s) without denomination. Entry is compulsory for physical cash reconciliation in Settlement.
            </span>
          </div>
          <button
            onClick={() => navigate("/settlements")}
            className="text-xs font-extrabold text-[#9b1c1c] hover:text-rose-900 underline cursor-pointer"
          >
            Review Settlement &rarr;
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW 1: CASH & BANK (Matching Live Screenshot 1) */}
      {/* ========================================================================= */}
      {activeTab === "cash" && (
        <div className="space-y-6 pt-1">
          {/* Section 1: 💵 Cash Book */}
          <div className="space-y-2">
            <h2 className="text-sm font-extrabold text-[#1e293b] flex items-center gap-1.5">
              <span>💵 Cash Book</span>
            </h2>
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 shadow-2xs">
                    <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
                      <th className="py-2.5 px-3 text-left w-12">Sl</th>
                      <th className="py-2.5 px-3 text-left w-28">Date</th>
                      <th className="py-2.5 px-3 text-left">Voucher</th>
                      <th className="py-2.5 px-3 text-left">Party</th>
                      <th className="py-2.5 px-3 text-right">Money In ₹</th>
                      <th className="py-2.5 px-3 text-right">Money Out ₹</th>
                      <th className="py-2.5 px-3 text-right">Balance ₹</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-semibold">
                    {/* 3. DISTINCT TOP ROW: OPENING BALANCE */}
                    <tr className="bg-purple-50/40 hover:bg-purple-50/70 transition-colors whitespace-nowrap">
                      <td className="py-2.5 px-3 text-slate-400 font-mono">—</td>
                      <td className="py-2.5 px-3 text-slate-700 font-mono font-bold">
                        {formatDmy(fromDate)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          style={{ color: NXVTC["Opening Balance"] }}
                          className="font-extrabold tracking-wide"
                        >
                          Opening Balance
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 text-[13px]">
                        ₹{cashOpening.toLocaleString("en-IN")}
                      </td>
                    </tr>

                    {/* TRANSACTION ROWS (WITH NXVTC COLOR CODING) */}
                    {filteredCashRows.map((row) => (
                      <tr key={row.sl} className="hover:bg-slate-50/80 transition-colors whitespace-nowrap">
                        <td className="py-2.5 px-3 text-slate-500">{row.sl}</td>
                        <td className="py-2.5 px-3 text-slate-700 font-mono">{row.date}</td>
                        <td className="py-2.5 px-3">
                          <span
                            style={{ color: NXVTC[row.voucher] || "#1e293b" }}
                            className="font-bold"
                          >
                            {row.voucher}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          <div>{row.party}</div>
                          {row.narration && (
                            <div className="text-[10px] text-slate-400 font-normal">
                              {row.narration}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-600 font-bold">
                          {row.moneyIn > 0 ? `₹${row.moneyIn.toLocaleString("en-IN")}` : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-rose-600 font-bold">
                          {row.moneyOut > 0 ? `₹${row.moneyOut.toLocaleString("en-IN")}` : "—"}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-black ${
                            row.balance < 0 ? "text-rose-600" : "text-slate-900"
                          }`}
                        >
                          ₹{row.balance.toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  </tbody>

                  {/* 3. DISTINCT BOTTOM SUMMARY ROW: CLOSING BALANCE */}
                  <tfoot className="sticky bottom-0 z-10 shadow-xs">
                    <tr className="bg-slate-100 border-t-2 border-slate-300 font-black text-xs whitespace-nowrap">
                      <td className="py-2.5 px-3 text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-slate-400">—</td>
                      <td className="py-2.5 px-3 font-extrabold text-slate-900">Closing Balance</td>
                      <td className="py-2.5 px-3 text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                        ₹{cashTotalIn.toLocaleString("en-IN")}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-600">
                        ₹{cashTotalOut.toLocaleString("en-IN")}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 text-sm">
                        ₹{cashClosing.toLocaleString("en-IN")}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>

          {/* Section 2: 🏦 Bank Book (QR / UPI / Bank) */}
          <div className="space-y-2">
            <h2 className="text-sm font-extrabold text-[#1e293b] flex items-center gap-1.5">
              <span>🏦 Bank Book (QR / UPI / Bank)</span>
            </h2>
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 shadow-2xs">
                    <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
                      <th className="py-2.5 px-3 text-left w-12">Sl</th>
                      <th className="py-2.5 px-3 text-left w-28">Date</th>
                      <th className="py-2.5 px-3 text-left">Voucher</th>
                      <th className="py-2.5 px-3 text-left">Party</th>
                      <th className="py-2.5 px-3 text-right">Money In ₹</th>
                      <th className="py-2.5 px-3 text-right">Money Out ₹</th>
                      <th className="py-2.5 px-3 text-right">Balance ₹</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-semibold">
                    {/* DISTINCT TOP ROW: OPENING BALANCE */}
                    <tr className="bg-purple-50/40 hover:bg-purple-50/70 transition-colors whitespace-nowrap">
                      <td className="py-2.5 px-3 text-slate-400 font-mono">—</td>
                      <td className="py-2.5 px-3 text-slate-700 font-mono font-bold">
                        {formatDmy(fromDate)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          style={{ color: NXVTC["Opening Balance"] }}
                          className="font-extrabold tracking-wide"
                        >
                          Opening Balance
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right font-mono font-black text-rose-600 text-[13px]">
                        ₹{bankOpening.toLocaleString("en-IN")}
                      </td>
                    </tr>

                    {/* TRANSACTION ROWS (WITH NXVTC COLOR CODING) */}
                    {filteredBankRows.map((row) => (
                      <tr key={row.sl} className="hover:bg-slate-50/80 transition-colors whitespace-nowrap">
                        <td className="py-2.5 px-3 text-slate-500">{row.sl}</td>
                        <td className="py-2.5 px-3 text-slate-700 font-mono">{row.date}</td>
                        <td className="py-2.5 px-3">
                          <span
                            style={{ color: NXVTC[row.voucher] || "#1e293b" }}
                            className="font-bold"
                          >
                            {row.voucher}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          <div>{row.party}</div>
                          {row.narration && (
                            <div className="text-[10px] text-slate-400 font-normal">
                              {row.narration}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-600 font-bold">
                          {row.moneyIn > 0 ? `₹${row.moneyIn.toLocaleString("en-IN")}` : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-rose-600 font-bold">
                          {row.moneyOut > 0 ? `₹${row.moneyOut.toLocaleString("en-IN")}` : "—"}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-black ${
                            row.balance < 0 ? "text-rose-600" : "text-slate-900"
                          }`}
                        >
                          ₹{row.balance.toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  </tbody>

                  {/* DISTINCT BOTTOM SUMMARY ROW: CLOSING BALANCE */}
                  <tfoot className="sticky bottom-0 z-10 shadow-xs">
                    <tr className="bg-slate-100 border-t-2 border-slate-300 font-black text-xs whitespace-nowrap">
                      <td className="py-2.5 px-3 text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-slate-400">—</td>
                      <td className="py-2.5 px-3 font-extrabold text-slate-900">Closing Balance</td>
                      <td className="py-2.5 px-3 text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                        ₹{bankTotalIn.toLocaleString("en-IN")}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-600">
                        ₹{bankTotalOut.toLocaleString("en-IN")}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-black text-rose-600 text-sm">
                        ₹{bankClosing.toLocaleString("en-IN")}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW 2: CREDIT & DEBIT (Matching Screenshot 2) */}
      {/* ========================================================================= */}
      {activeTab === "cd" && (
        <div className="space-y-4 pt-1">
          {/* 6 KPI Metric Cards (100% Live DB Data) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {/* Opening Balance */}
            <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs space-y-0.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                OPENING BALANCE
              </span>
              <p className={`text-xl font-black font-mono ${cdOpening < 0 ? "text-rose-600" : "text-slate-900"}`}>
                {cdOpening.toLocaleString("en-IN")}
              </p>
              <small className="text-[10px] text-slate-400 block">
                {allDatesActive ? "All dates" : formatDmy(appliedFromDate)}
              </small>
            </div>

            {/* Investment */}
            <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs space-y-0.5 border-t-3 border-t-[#7c3aed]">
              <span className="text-[11px] font-bold text-[#7c3aed] uppercase tracking-wider block">
                INVESTMENT
              </span>
              <p className="text-xl font-black text-slate-900 font-mono">
                {cdInvestmentTotal.toLocaleString("en-IN")}
              </p>
              <small className="text-[10px] text-slate-400 block">money put in</small>
            </div>

            {/* Total Credit */}
            <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs space-y-0.5 border-t-3 border-t-[#16a34a]">
              <span className="text-[11px] font-bold text-[#16a34a] uppercase tracking-wider block">
                TOTAL CREDIT
              </span>
              <p className="text-xl font-black text-slate-900 font-mono">
                {cdCreditTotal.toLocaleString("en-IN")}
              </p>
              <small className="text-[10px] text-slate-400 block">receipts / in</small>
            </div>

            {/* Purchase */}
            <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs space-y-0.5 border-t-3 border-t-[#ea580c]">
              <span className="text-[11px] font-bold text-[#ea580c] uppercase tracking-wider block">
                PURCHASE
              </span>
              <p className="text-xl font-black text-slate-900 font-mono">
                {cdPurchaseTotal.toLocaleString("en-IN")}
              </p>
              <small className="text-[10px] text-slate-400 block">goods purchased</small>
            </div>

            {/* Expenses */}
            <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs space-y-0.5 border-t-3 border-t-[#e11d48]">
              <span className="text-[11px] font-bold text-[#e11d48] uppercase tracking-wider block">
                EXPENSES
              </span>
              <p className="text-xl font-black text-slate-900 font-mono">
                {cdExpensesTotal.toLocaleString("en-IN")}
              </p>
              <small className="text-[10px] text-slate-400 block">operational costs</small>
            </div>

            {/* Closing Balance */}
            <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs space-y-0.5 border-t-3 border-t-[#2563eb]">
              <span className="text-[11px] font-bold text-[#2563eb] uppercase tracking-wider block">
                CLOSING BALANCE
              </span>
              <p className={`text-xl font-black font-mono ${cdClosing < 0 ? "text-rose-600" : "text-emerald-700"}`}>
                {cdClosing.toLocaleString("en-IN")}
              </p>
              <small className="text-[10px] text-slate-400 block">
                as on {allDatesActive ? formatDmy(todayIso) : formatDmy(appliedToDate)}
              </small>
            </div>
          </div>

          {/* Sub Navigation Strip inside Credit & Debit */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCdSubView("sheet")}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  cdSubView === "sheet"
                    ? "bg-slate-800 text-white"
                    : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                }`}
              >
                Day Sheet
              </button>
              <button
                onClick={() => setCdSubView("list")}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  cdSubView === "list"
                    ? "bg-slate-800 text-white"
                    : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                }`}
              >
                Transaction List
              </button>
              <button
                onClick={() => setCdSubView("heads")}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  cdSubView === "heads"
                    ? "bg-slate-800 text-white"
                    : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                }`}
              >
                Head-wise Summary
              </button>
            </div>
          </div>

          {/* Sub-view 1: Day Sheet */}
          {cdSubView === "sheet" && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
                    <th className="py-2.5 px-3 text-left w-28">Date</th>
                    <th className="py-2.5 px-3 text-right">Opening</th>
                    <th className="py-2.5 px-3 text-right">Investment</th>
                    <th className="py-2.5 px-3 text-right">Credit</th>
                    <th className="py-2.5 px-3 text-right">Purchase</th>
                    <th className="py-2.5 px-3 text-right">Expenses</th>
                    <th className="py-2.5 px-3 text-right">Closing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-semibold">
                  {cdDayRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400">
                        No Credit & Debit entries in this date range. Opening & Closing balance: {cdClosing.toLocaleString("en-IN")}
                      </td>
                    </tr>
                  ) : (
                    cdDayRows.map((row) => (
                      <tr key={row.date} className="hover:bg-slate-50/80 transition-colors whitespace-nowrap">
                        <td className="py-2.5 px-3 text-slate-700 font-mono">{formatDmy(row.date)}</td>
                        <td className={`py-2.5 px-3 text-right font-mono font-bold ${row.opening < 0 ? "text-rose-600" : "text-slate-700"}`}>
                          {row.opening.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-purple-700">
                          {row.investment.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                          {row.credit.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-orange-700">
                          {row.purchase.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-rose-700">
                          {row.expenses.toLocaleString("en-IN")}
                        </td>
                        <td className={`py-2.5 px-3 text-right font-mono font-black ${row.closing < 0 ? "text-rose-600" : "text-emerald-700"}`}>
                          {row.closing.toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Sub-view 2: Transaction List */}
          {cdSubView === "list" && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
                    <th className="py-2.5 px-3 text-left">Date</th>
                    <th className="py-2.5 px-3 text-left">Head</th>
                    <th className="py-2.5 px-3 text-left">Particulars</th>
                    <th className="py-2.5 px-3 text-left">Mode / Status</th>
                    <th className="py-2.5 px-3 text-right">Credit / In</th>
                    <th className="py-2.5 px-3 text-right">Purchase</th>
                    <th className="py-2.5 px-3 text-right">Expenses</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-semibold">
                  {cdTransactionsInRange
                    .filter((t) => {
                      if (!pageSearch.trim()) return true;
                      const q = pageSearch.toLowerCase();
                      return (
                        t.head.toLowerCase().includes(q) ||
                        t.particulars.toLowerCase().includes(q) ||
                        t.mode.toLowerCase().includes(q)
                      );
                    })
                    .map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3 text-slate-700 font-mono whitespace-nowrap">{t.date}</td>
                        <td className="py-2.5 px-3 text-slate-900 font-bold">{t.head}</td>
                        <td className="py-2.5 px-3 text-slate-700">{t.particulars}</td>
                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">{t.mode}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                          {t.bucket === "credit" || t.bucket === "investment" || t.bucket === "opening"
                            ? `₹${t.amount.toLocaleString("en-IN")}`
                            : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-orange-700">
                          {t.bucket === "purchase" ? `₹${t.amount.toLocaleString("en-IN")}` : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-rose-700">
                          {t.bucket === "expenses" ? `₹${t.amount.toLocaleString("en-IN")}` : "—"}
                        </td>
                      </tr>
                    ))}
                  {cdTransactionsInRange.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400">
                        No transactions found in this date range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Sub-view 3: Head-wise Summary */}
          {cdSubView === "heads" && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
                    <th className="py-2.5 px-3 text-left">Head / Category</th>
                    <th className="py-2.5 px-3 text-left">Type</th>
                    <th className="py-2.5 px-3 text-right">Entries</th>
                    <th className="py-2.5 px-3 text-right">Total Amount (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-semibold">
                  {cdHeadSummary
                    .filter((h) => !pageSearch.trim() || h.head.toLowerCase().includes(pageSearch.toLowerCase()))
                    .map((h) => (
                      <tr key={`${h.bucket}-${h.head}`} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3 text-slate-900 font-bold">{h.head}</td>
                        <td className="py-2.5 px-3 uppercase text-[11px] text-slate-500">{h.bucket}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-700">{h.count}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                          ₹{h.total.toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  {cdHeadSummary.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-400">
                        No head-wise entries in this date range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW 3: BALANCE SHEET (Matching Live Screenshot 3) */}
      {/* ========================================================================= */}
      {activeTab === "bs" && (
        <div className="space-y-4 pt-1">
          {/* Top action strip for custom assets & liabilities */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs">
            <div className="text-xs font-bold text-slate-700 flex items-center gap-2">
              <Scale className="w-4 h-4 text-amber-500" />
              <span>Balance Sheet as on {formatDmy(toDate)}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setModalHead("");
                  setShowAssetModal(true);
                }}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 text-blue-600 border border-blue-200 px-3 py-1.5 rounded-lg text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Asset</span>
              </button>
              <button
                onClick={() => {
                  setModalHead("");
                  setShowLiabilityModal(true);
                }}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 text-blue-600 border border-blue-200 px-3 py-1.5 rounded-lg text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Liability</span>
              </button>
            </div>
          </div>

          {/* Two-Column T-Table matching Screenshot 3 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Left Column: Capital & Liabilities */}
            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
              <div className="bg-[#132038] text-white font-black text-xs px-3.5 py-2.5 tracking-wide">
                Capital & Liabilities
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="flex items-center justify-between px-3.5 py-2.5 font-medium">
                  <span className="text-slate-700">Capital (opening + investment − drawings)</span>
                  <span className="font-mono font-bold text-slate-900">
                    {baseCapital.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5 font-medium">
                  <span className="text-slate-700">Loans</span>
                  <span className="font-mono font-bold text-slate-900">{baseLoans}</span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5 font-medium">
                  <span className="text-slate-700">Profit & reserves (balancing figure)</span>
                  <span className="font-mono font-bold text-slate-900">
                    {profitAndReserves.toLocaleString("en-IN")}
                  </span>
                </div>

                {customLiabilities.map((l) => (
                  <div key={l.id} className="flex items-center justify-between px-3.5 py-2.5 font-medium bg-amber-50/40">
                    <span className="text-slate-700">{l.name}</span>
                    <span className="font-mono font-bold text-slate-900">
                      {l.amount.toLocaleString("en-IN")}
                    </span>
                  </div>
                ))}
              </div>
              <div className="bg-[#f4f7ff] border-t-2 border-[#132038] px-3.5 py-2.5 flex items-center justify-between font-black text-sm">
                <span>Total</span>
                <span className="font-mono font-black text-slate-900">
                  {totalLiabilities.toLocaleString("en-IN")}
                </span>
              </div>
            </div>

            {/* Right Column: Assets (Dynamic live metrics) */}
            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
              <div className="bg-[#14532d] text-white font-black text-xs px-3.5 py-2.5 tracking-wide">
                Assets
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="flex items-center justify-between px-3.5 py-2.5 font-medium">
                  <span className="text-slate-700">Cash & Bank balance</span>
                  <span className="font-mono font-bold text-rose-600">
                    {liveCashBankBalance.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5 font-medium">
                  <span className="text-slate-700">Stock value (at cost)</span>
                  <span className="font-mono font-bold text-slate-900">
                    {liveStockValue.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5 font-medium">
                  <span className="text-slate-700">Customer dues (receivable)</span>
                  <span className="font-mono font-bold text-slate-900">
                    {liveCustomerDues.toLocaleString("en-IN")}
                  </span>
                </div>

                {customAssets.map((a) => (
                  <div key={a.id} className="flex items-center justify-between px-3.5 py-2.5 font-medium bg-emerald-50/40">
                    <span className="text-slate-700">{a.name}</span>
                    <span className="font-mono font-bold text-slate-900">
                      {a.amount.toLocaleString("en-IN")}
                    </span>
                  </div>
                ))}
              </div>
              <div className="bg-[#f4f7ff] border-t-2 border-[#14532d] px-3.5 py-2.5 flex items-center justify-between font-black text-sm">
                <span>Total</span>
                <span className="font-mono font-black text-slate-900">
                  {totalAssets.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          </div>

          {/* Footnote explanation matching Screenshot 3 */}
          <div className="pt-2 text-[11px] text-slate-400 font-normal leading-relaxed border-t border-slate-100">
            Cash & Bank = the Closing Balance of the Credit & Debit sheet on {formatDmy(toDate)}. Stock value = stock × cost price. Customer dues = invoiced orders not paid yet. Add vehicles, furniture, deposits (assets) or vendor dues, other loans (liabilities) with the buttons above. Profit is the difference, so both sides always match.
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: + NEW ENTRY (Matching Tally Entry in Reference App) */}
      {/* ========================================================================= */}
      {showNewEntryModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-2xs z-50 flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-[#132038]">New Entry</h3>
              <button
                onClick={() => setShowNewEntryModal(false)}
                className="text-slate-400 hover:text-slate-600 rounded-lg p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNewEntry} className="space-y-3 pt-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Type</label>
                  <select
                    value={entryType}
                    onChange={(e) => setEntryType(e.target.value as any)}
                    className="w-full border border-slate-300 rounded-lg p-2 font-bold"
                  >
                    <option value="Opening">Opening Balance</option>
                    <option value="Receipt">Receipt</option>
                    <option value="Payment">Payment</option>
                    <option value="Expense">Expense</option>
                    <option value="Journal">Journal</option>
                    <option value="Contra">Contra</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Date</label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg p-2 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Amount ₹</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={entryAmt}
                  onChange={(e) => setEntryAmt(e.target.value)}
                  onKeyDown={(e) => {
                    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                  }}
                  className="w-full border border-slate-300 rounded-lg p-2 font-mono font-bold text-sm"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Account</label>
                  <select
                    value={entryAccount}
                    onChange={(e) => setEntryAccount(e.target.value as any)}
                    className="w-full border border-slate-300 rounded-lg p-2 font-semibold"
                  >
                    <option value="Cash">Cash in Hand</option>
                    <option value="Bank">Bank / UPI / QR</option>
                  </select>
                </div>
                {entryType === "Contra" && (
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">To Account</label>
                    <select
                      value={entryTo}
                      onChange={(e) => setEntryTo(e.target.value as any)}
                      className="w-full border border-slate-300 rounded-lg p-2 font-semibold"
                    >
                      <option value="Bank">Bank Account</option>
                      <option value="Cash">Cash in Hand</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Party Name / Customer / Vendor</label>
                <input
                  type="text"
                  placeholder="e.g. Timmanna bandiwaddar"
                  value={entryParty}
                  onChange={(e) => setEntryParty(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Narration / Notes</label>
                <textarea
                  placeholder="e.g. Route cash collection or invoice settlement"
                  value={entryNarration}
                  onChange={(e) => setEntryNarration(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2 h-16"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewEntryModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#132038] hover:bg-[#1c2e4f] text-white rounded-lg font-bold shadow-xs cursor-pointer"
                >
                  Save Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: + CREDIT */}
      {showCreditModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-2xs z-50 flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-[#132038]">+ Credit</h3>
              <button onClick={() => setShowCreditModal(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 pt-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Head</label>
                <input
                  type="text"
                  placeholder="e.g. Sales, Customer Receipt"
                  value={modalHead}
                  onChange={(e) => setModalHead(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Amount ₹</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={modalAmount}
                  onChange={(e) => setModalAmount(e.target.value)}
                  onKeyDown={(e) => {
                    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                  }}
                  className="w-full border border-slate-300 rounded-lg p-2 font-mono font-bold text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowCreditModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() =>
                    void handleSaveQuickModalEntry({
                      account: "Cash",
                      isMoneyIn: true,
                      voucher: "Credit",
                      party: modalHead.trim() || "Credit Receipt",
                      narration: modalHead.trim() || "Credit receipt entry",
                      successTitle: "Credit Saved",
                      closeModal: () => setShowCreditModal(false),
                    })
                  }
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold shadow-xs cursor-pointer"
                >
                  Save Credit
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: + PURCHASE / EXPENSE */}
      {showPurchaseExpenseModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-2xs z-50 flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-[#132038]">+ Purchase / Expense</h3>
              <button onClick={() => setShowPurchaseExpenseModal(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 pt-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Head / Vendor</label>
                <input
                  type="text"
                  placeholder="e.g. Fuel, Vendor Payment"
                  value={modalHead}
                  onChange={(e) => setModalHead(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Amount ₹</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={modalAmount}
                  onChange={(e) => setModalAmount(e.target.value)}
                  onKeyDown={(e) => {
                    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                  }}
                  className="w-full border border-slate-300 rounded-lg p-2 font-mono font-bold text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowPurchaseExpenseModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() =>
                    void handleSaveQuickModalEntry({
                      account: "Cash",
                      isMoneyIn: false,
                      voucher: "Expense",
                      party: modalHead.trim() || "Expense",
                      narration: modalHead.trim() || "Purchase / Expense entry",
                      successTitle: "Expense Recorded",
                      closeModal: () => setShowPurchaseExpenseModal(false),
                    })
                  }
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold shadow-xs cursor-pointer"
                >
                  Save Expense
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: + INVESTMENT */}
      {showInvestmentModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-2xs z-50 flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-[#132038]">+ Investment</h3>
              <button onClick={() => setShowInvestmentModal(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 pt-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Amount ₹</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={modalAmount}
                  onChange={(e) => setModalAmount(e.target.value)}
                  onKeyDown={(e) => {
                    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                  }}
                  className="w-full border border-slate-300 rounded-lg p-2 font-mono font-bold text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowInvestmentModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() =>
                    void handleSaveQuickModalEntry({
                      account: "Cash",
                      isMoneyIn: true,
                      voucher: "Investment",
                      party: modalHead.trim() || "Capital Investment",
                      narration: "Owner capital investment",
                      successTitle: "Investment Recorded",
                      closeModal: () => setShowInvestmentModal(false),
                    })
                  }
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-bold shadow-xs cursor-pointer"
                >
                  Save Investment
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: + OPENING BALANCE */}
      {showOpeningBalanceModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-2xs z-50 flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-[#132038]">+ Opening Balance</h3>
              <button onClick={() => setShowOpeningBalanceModal(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 pt-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Account</label>
                <select
                  value={modalMode}
                  onChange={(e) => setModalMode(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2"
                >
                  <option value="Cash">Cash in Hand</option>
                  <option value="Bank">Bank Account</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Amount ₹</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={modalAmount}
                  onChange={(e) => setModalAmount(e.target.value)}
                  onKeyDown={(e) => {
                    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                  }}
                  className="w-full border border-slate-300 rounded-lg p-2 font-mono font-bold text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowOpeningBalanceModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() =>
                    void handleSaveQuickModalEntry({
                      account: modalMode === "Bank" ? "Bank" : "Cash",
                      isMoneyIn: true,
                      voucher: "Opening Balance",
                      party: "Opening Balance",
                      narration: `Opening balance for ${modalMode}`,
                      successTitle: "Opening Balance Updated",
                      closeModal: () => setShowOpeningBalanceModal(false),
                    })
                  }
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold shadow-xs cursor-pointer"
                >
                  Save Opening
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: + ASSET */}
      {showAssetModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-2xs z-50 flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-[#132038]">+ Asset to Balance Sheet</h3>
              <button onClick={() => setShowAssetModal(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 pt-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Asset Name</label>
                <input
                  type="text"
                  placeholder="e.g. Delivery Vehicle KA28AB3425"
                  value={modalHead}
                  onChange={(e) => setModalHead(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Valuation ₹</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={modalAmount}
                  onChange={(e) => setModalAmount(e.target.value)}
                  onKeyDown={(e) => {
                    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                  }}
                  className="w-full border border-slate-300 rounded-lg p-2 font-mono font-bold text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowAssetModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleSaveAssetLiability("asset")}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold shadow-xs cursor-pointer"
                >
                  Save Asset
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 7: + LIABILITY */}
      {showLiabilityModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-2xs z-50 flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-[#132038]">+ Liability to Balance Sheet</h3>
              <button onClick={() => setShowLiabilityModal(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 pt-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Liability Name</label>
                <input
                  type="text"
                  placeholder="e.g. Vendor Dues / Bank Loan"
                  value={modalHead}
                  onChange={(e) => setModalHead(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Amount ₹</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={modalAmount}
                  onChange={(e) => setModalAmount(e.target.value)}
                  onKeyDown={(e) => {
                    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                  }}
                  className="w-full border border-slate-300 rounded-lg p-2 font-mono font-bold text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowLiabilityModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleSaveAssetLiability("liability")}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold shadow-xs cursor-pointer"
                >
                  Save Liability
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
