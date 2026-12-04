import React, { useState } from "react";
import { ArrowLeft, Printer, Download, CheckCircle2, Trash2, FileText, Building2, Calendar, Package, Receipt, IndianRupee, Truck, ShieldCheck } from "lucide-react";
import { PurchaseRecord, PurchaseLine } from "../data/mockPurchases";
import { apiClient } from "@/lib/api/client";
import { openPurchaseVoucherWindow, PurchaseVoucherData } from "../utils/purchaseVoucherPrinter";
import { toast } from "sonner";

interface Props {
  purchase: PurchaseRecord;
  onBack: () => void;
  onApprove: (id: number) => void;
  onDelete?: (id: number, invoiceNo: string) => void;
}

interface ComputedLine {
  slNo: number;
  skuName: string;
  qty: number;
  rateExclGst: number;
  taxableValue: number;
  gstPercent: number;
  cgst: number;
  sgst: number;
  igst: number;
  netAmount: number;
  grnPrice: number;
  expiryDate: string;
  unloadingPerUnit: number;
  landingCost: number;
  sellPrice: number;
}

export const WholesalePurchaseInvoiceDetailView: React.FC<Props> = ({
  purchase,
  onBack,
  onApprove,
  onDelete,
}) => {
  const [isPrinting, setIsPrinting] = useState(false);
  const isInterState = Boolean(purchase.isInterState);

  // Reconcile and calculate exact metrics for every row with complete decimal safety
  const computedLines: ComputedLine[] = (purchase.lines || []).map((l: PurchaseLine, idx: number) => {
    const qty = Math.max(0, Number(l.qty) || 0);
    const gstPercent = Math.max(0, Number(l.gstPercent) || 0);
    const grnPrice = Math.max(0, Number(l.grnPrice) || 0);

    // Rate excluding GST
    let rateExclGst = Number(l.rateExclGst);
    if (!rateExclGst || rateExclGst <= 0) {
      rateExclGst = gstPercent > 0
        ? Math.round((grnPrice / (1 + gstPercent / 100)) * 100) / 100
        : grnPrice;
    }

    // Taxable value
    const taxableValue = l.taxableValue !== undefined && l.taxableValue > 0
      ? l.taxableValue
      : Math.round(qty * rateExclGst * 100) / 100;

    // GST calculations
    const totalGst = Math.round(taxableValue * (gstPercent / 100) * 100) / 100;
    const cgst = isInterState ? 0 : (l.cgst !== undefined ? l.cgst : Math.round((totalGst / 2) * 100) / 100);
    const sgst = isInterState ? 0 : (l.sgst !== undefined ? l.sgst : Math.round((totalGst - cgst) * 100) / 100);
    const igst = isInterState ? (l.igst !== undefined ? l.igst : totalGst) : 0;

    // Net Amount
    const netAmount = l.netAmount !== undefined && l.netAmount > 0
      ? l.netAmount
      : Math.round((taxableValue + totalGst) * 100) / 100;

    // GRN Price (Rate + GST per unit)
    const grnPriceCalculated = grnPrice > 0
      ? grnPrice
      : Math.round(rateExclGst * (1 + gstPercent / 100) * 100) / 100;

    // Unloading charges
    const unloadingPerUnit = Math.max(0, Number(l.unloadingPerUnit) || 0);

    // Landing Cost
    const landingCost = l.landingCost !== undefined && l.landingCost > 0
      ? l.landingCost
      : Math.round((grnPriceCalculated + unloadingPerUnit) * 100) / 100;

    // Selling Rate
    const sellPrice = l.sellPrice !== undefined && l.sellPrice > 0
      ? l.sellPrice
      : Math.round(grnPriceCalculated * 1.05 * 100) / 100;

    return {
      slNo: idx + 1,
      skuName: l.skuName || "Unknown SKU",
      qty,
      rateExclGst,
      taxableValue,
      gstPercent,
      cgst,
      sgst,
      igst,
      netAmount,
      grnPrice: grnPriceCalculated,
      expiryDate: l.expiryDate || "—",
      unloadingPerUnit,
      landingCost,
      sellPrice,
    };
  });

  // Aggregate financial metrics
  const totalQty = computedLines.reduce((sum, l) => sum + l.qty, 0);
  const totalTaxable = purchase.taxableValue !== undefined && purchase.taxableValue > 0
    ? purchase.taxableValue
    : Math.round(computedLines.reduce((sum, l) => sum + l.taxableValue, 0) * 100) / 100;

  const totalCgst = purchase.cgst !== undefined
    ? purchase.cgst
    : Math.round(computedLines.reduce((sum, l) => sum + l.cgst, 0) * 100) / 100;

  const totalSgst = purchase.sgst !== undefined
    ? purchase.sgst
    : Math.round(computedLines.reduce((sum, l) => sum + l.sgst, 0) * 100) / 100;

  const totalIgst = purchase.igst !== undefined
    ? purchase.igst
    : Math.round(computedLines.reduce((sum, l) => sum + l.igst, 0) * 100) / 100;

  const totalGst = isInterState ? totalIgst : Math.round((totalCgst + totalSgst) * 100) / 100;

  const itemsNetAmount = purchase.itemsNetAmount !== undefined && purchase.itemsNetAmount > 0
    ? purchase.itemsNetAmount
    : Math.round(computedLines.reduce((sum, l) => sum + l.netAmount, 0) * 100) / 100;

  const transportationCharges = purchase.transportCharges || 0;
  const roundUp = purchase.roundUp || 0;

  const grandNetAmount = purchase.totalAmount > 0
    ? purchase.totalAmount
    : Math.round((itemsNetAmount + transportationCharges + roundUp) * 100) / 100;

  const totalUnloading = purchase.unloadingTotal !== undefined
    ? purchase.unloadingTotal
    : Math.round(computedLines.reduce((sum, l) => sum + (l.qty * l.unloadingPerUnit), 0) * 100) / 100;

  const netLandingAmount = purchase.netLandingAmount !== undefined && purchase.netLandingAmount > 0
    ? purchase.netLandingAmount
    : Math.round((grandNetAmount + totalUnloading) * 100) / 100;

  const handlePrint = async () => {
    if (isPrinting) return;
    setIsPrinting(true);
    try {
      let voucherData: PurchaseVoucherData | null = null;
      try {
        const res = await apiClient.get<PurchaseVoucherData>(
          `/api/v1/admin/purchases/${encodeURIComponent(String(purchase.id))}/voucher`
        );
        if (res.data && Array.isArray(res.data.items)) {
          voucherData = { ...res.data, is_inter_state: res.data.is_inter_state ?? isInterState };
        }
      } catch {
        // Fall back to local purchase props if record is unsaved/offline
      }

      if (!voucherData) {
        voucherData = {
          id: purchase.id,
          po_number: purchase.invoiceNo,
          po_date: purchase.date,
          received_date: purchase.createdAt,
          status: purchase.status,
          is_inter_state: isInterState,
          vendor: { name: purchase.vendorName },
          items: computedLines.map((l) => ({
            product_name: l.skuName,
            quantity: l.qty,
            unit_price: l.rateExclGst,
            tax_rate: l.gstPercent,
            tax_amount: l.cgst + l.sgst + l.igst,
            total_amount: l.netAmount,
          })),
        };
      }

      if (!openPurchaseVoucherWindow(voucherData)) {
        toast.error("Please allow pop-ups to print the purchase voucher.");
      }
    } finally {
      setIsPrinting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "Sl No",
      "SKU Name",
      "GRN Qty",
      "Rate (excl. GST)",
      "Taxable Value",
      "GST %",
      isInterState ? "IGST" : "CGST",
      isInterState ? "—" : "SGST",
      "Net Amount",
      "GRN Price",
      "Expiry Date",
      "Unloading Charges",
      "Landing Cost",
      "Selling Rate (incl. GST)",
    ];

    const rows = computedLines.map((l) => [
      l.slNo,
      `"${l.skuName.replace(/"/g, '""')}"`,
      l.qty,
      l.rateExclGst.toFixed(2),
      l.taxableValue.toFixed(2),
      `${l.gstPercent}%`,
      isInterState ? l.igst.toFixed(2) : l.cgst.toFixed(2),
      isInterState ? "" : l.sgst.toFixed(2),
      l.netAmount.toFixed(2),
      l.grnPrice.toFixed(2),
      `"${l.expiryDate}"`,
      l.unloadingPerUnit.toFixed(2),
      l.landingCost.toFixed(2),
      l.sellPrice.toFixed(2),
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Purchase_GRN_${purchase.invoiceNo}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Complete GRN table exported to CSV");
  };

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-[1700px] mx-auto text-[#0f172a]">
      {/* Top Navigation & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md transition-colors shadow-sm cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Purchases List
        </button>

        <div className="flex items-center gap-2">
          {purchase.status !== "approved" && (
            <button
              type="button"
              onClick={() => onApprove(purchase.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors shadow-2xs cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Approve Entry
            </button>
          )}
          <button
            type="button"
            onClick={handlePrint}
            disabled={isPrinting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md transition-colors shadow-2xs cursor-pointer disabled:opacity-60"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            {isPrinting ? "Preparing..." : "Print Voucher"}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors shadow-2xs cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(purchase.id, purchase.invoiceNo)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-md transition-colors shadow-2xs cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
          )}
        </div>
      </div>

      {/* Invoice Header */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight font-mono">
              Invoice #{purchase.invoiceNo}
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                purchase.status === "approved"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {purchase.status === "approved" ? "Approved" : "Pending Approval"}
            </span>
            {isInterState && (
              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-bold border border-indigo-200">
                Inter-State (IGST)
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 font-medium">
            Vendor: <span className="font-bold text-slate-900">{purchase.vendorName}</span> · Date: <span className="font-mono">{purchase.date}</span>
            {purchase.att && (
              <span className="ml-2 text-slate-500">· Attachment: <span className="underline">{purchase.att}</span></span>
            )}
          </p>
        </div>

        <div className="text-right">
          <span className="text-xs text-slate-500 font-semibold block">Total Invoiced Amount</span>
          <span className="text-2xl sm:text-3xl font-black text-blue-700 font-mono">
            ₹{grandNetAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>
      </div>

      {/* 8 Complete Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 shadow-2xs space-y-1">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Building2 className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold uppercase tracking-wider block">Vendor</span>
          </div>
          <p className="text-xs font-black text-slate-900 truncate" title={purchase.vendorName}>
            {purchase.vendorName}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 shadow-2xs space-y-1">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Calendar className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold uppercase tracking-wider block">Date</span>
          </div>
          <p className="text-xs font-black text-slate-900 font-mono">
            {purchase.date}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 shadow-2xs space-y-1">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Package className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold uppercase tracking-wider block">SKUs / Units</span>
          </div>
          <p className="text-xs font-black text-slate-900 font-mono">
            {computedLines.length} lines ({totalQty} units)
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 shadow-2xs space-y-1 bg-blue-50/30">
          <div className="flex items-center gap-1.5 text-blue-600">
            <IndianRupee className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold uppercase tracking-wider block">Grand Total</span>
          </div>
          <p className="text-sm font-black text-blue-700 font-mono">
            ₹{grandNetAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 shadow-2xs space-y-1">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Receipt className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold uppercase tracking-wider block">Taxable Value</span>
          </div>
          <p className="text-xs font-black text-slate-900 font-mono">
            ₹{totalTaxable.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 shadow-2xs space-y-1">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Receipt className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold uppercase tracking-wider block">Total GST</span>
          </div>
          <p className="text-xs font-black text-slate-900 font-mono">
            ₹{totalGst.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 shadow-2xs space-y-1">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Truck className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold uppercase tracking-wider block">Unloading</span>
          </div>
          <p className="text-xs font-black text-slate-900 font-mono">
            ₹{totalUnloading.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-emerald-200 p-3.5 shadow-2xs space-y-1 bg-emerald-50/30">
          <div className="flex items-center gap-1.5 text-emerald-700">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold uppercase tracking-wider block">Landing Amt</span>
          </div>
          <p className="text-sm font-black text-emerald-800 font-mono">
            ₹{netLandingAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
      </div>

      {/* Complete GRN Line Items Table (14 Columns in exact order) */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-blue-600" />
            Purchased Line Items ({computedLines.length})
          </h2>
          <span className="text-xs font-bold text-slate-600 font-mono">
            Total Qty: {totalQty} · Invoiced: ₹{grandNetAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#1e5ad7] text-white font-semibold">
                <th className="py-2.5 px-2.5 text-center whitespace-nowrap w-12">Sl No</th>
                <th className="py-2.5 px-3 min-w-[220px] whitespace-nowrap">SKU Name</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">GRN Qty</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Rate (excl. GST)</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Taxable Value</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">GST Rate</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{isInterState ? "IGST" : "CGST"}</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{isInterState ? "—" : "SGST"}</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  <div>Net Amount</div>
                  <div className="text-[10px] font-normal text-blue-100">Qty × (Rate+CGST+SGST)</div>
                </th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  <div>GRN Price</div>
                  <div className="text-[10px] font-normal text-blue-100">Rate+CGST+SGST</div>
                </th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Expiry Date</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">
                  <div>Unloading Charges</div>
                  <div className="text-[10px] font-normal text-blue-100">₹ per unit</div>
                </th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  <div>Landing Cost</div>
                  <div className="text-[10px] font-normal text-blue-100">GRN Price + Unloading</div>
                </th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Selling rate (incl. GST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {computedLines.map((l) => (
                <tr key={l.slNo} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-2.5 px-2.5 text-center font-mono text-slate-500">{l.slNo}</td>
                  <td className="py-2.5 px-3 font-bold text-slate-900">{l.skuName}</td>
                  <td className="py-2.5 px-2 text-center font-black text-slate-900 font-mono">{l.qty}</td>
                  <td className="py-2.5 px-2 text-center font-mono text-slate-700">₹{l.rateExclGst.toFixed(2)}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono text-slate-800 font-medium">₹{l.taxableValue.toFixed(2)}</td>
                  <td className="py-2.5 px-2 text-center font-mono text-slate-700">{l.gstPercent}%</td>
                  <td className="py-2.5 px-2.5 text-right font-mono text-slate-700">
                    {isInterState ? `₹${l.igst.toFixed(2)}` : `₹${l.cgst.toFixed(2)}`}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono text-slate-700">
                    {isInterState ? "—" : `₹${l.sgst.toFixed(2)}`}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono font-bold text-slate-900">₹{l.netAmount.toFixed(2)}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono text-slate-800">₹{l.grnPrice.toFixed(2)}</td>
                  <td className="py-2.5 px-2 text-center font-mono text-slate-600">{l.expiryDate}</td>
                  <td className="py-2.5 px-2 text-center font-mono text-slate-700">₹{l.unloadingPerUnit.toFixed(2)}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono font-bold text-slate-900">₹{l.landingCost.toFixed(2)}</td>
                  <td className="py-2.5 px-2 text-center font-mono font-semibold text-emerald-700">₹{l.sellPrice.toFixed(2)}</td>
                </tr>
              ))}
              {computedLines.length === 0 && (
                <tr>
                  <td colSpan={14} className="py-8 text-center text-slate-400 font-medium">
                    No items in this invoice.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 font-bold border-t-2 border-slate-300 text-slate-900">
                <td colSpan={2} className="py-3 px-3 text-right uppercase text-[11px] text-slate-600">
                  Total Items / Quantity:
                </td>
                <td className="py-3 px-2 text-center font-black text-slate-900 font-mono text-xs">
                  {totalQty}
                </td>
                <td></td>
                <td className="py-3 px-2.5 text-right font-mono text-slate-900">
                  ₹{totalTaxable.toFixed(2)}
                </td>
                <td></td>
                <td className="py-3 px-2.5 text-right font-mono text-slate-900">
                  {isInterState ? `₹${totalIgst.toFixed(2)}` : `₹${totalCgst.toFixed(2)}`}
                </td>
                <td className="py-3 px-2.5 text-right font-mono text-slate-900">
                  {isInterState ? "—" : `₹${totalSgst.toFixed(2)}`}
                </td>
                <td className="py-3 px-2.5 text-right font-mono font-black text-blue-700 text-sm">
                  ₹{itemsNetAmount.toFixed(2)}
                </td>
                <td colSpan={4}></td>
                <td className="py-3 px-2 text-center font-mono text-emerald-800 text-xs">
                  ₹{netLandingAmount.toFixed(2)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Purchase Financial Summary (Bottom Reconciled Summary Panel) */}
      <div className="flex flex-col md:flex-row justify-end items-start gap-4">
        <div className="w-full md:w-96 bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-blue-600" />
              Purchase Financial Summary
            </h3>
          </div>
          <div className="p-4 space-y-2.5 text-xs">
            <div className="flex justify-between items-center text-slate-600">
              <span>Taxable Value</span>
              <span className="font-mono font-medium text-slate-900">
                ₹{totalTaxable.toFixed(2)}
              </span>
            </div>

            {!isInterState ? (
              <>
                <div className="flex justify-between items-center text-slate-600">
                  <span>CGST</span>
                  <span className="font-mono font-medium text-slate-900">
                    ₹{totalCgst.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-600">
                  <span>SGST</span>
                  <span className="font-mono font-medium text-slate-900">
                    ₹{totalSgst.toFixed(2)}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex justify-between items-center text-slate-600">
                <span>IGST</span>
                <span className="font-mono font-medium text-slate-900">
                  ₹{totalIgst.toFixed(2)}
                </span>
              </div>
            )}

            <div className="flex justify-between items-center text-slate-700 font-semibold pt-1 border-t border-slate-100">
              <span>Items Net Amount</span>
              <span className="font-mono text-slate-900">
                ₹{itemsNetAmount.toFixed(2)}
              </span>
            </div>

            <div className="flex justify-between items-center text-slate-600">
              <span>Transportation Charges</span>
              <span className="font-mono font-medium text-slate-900">
                ₹{transportationCharges.toFixed(2)}
              </span>
            </div>

            <div className="flex justify-between items-center text-slate-600">
              <span>Round Up</span>
              <span className="font-mono font-medium text-slate-900">
                ₹{roundUp.toFixed(2)}
              </span>
            </div>

            <div className="flex justify-between items-center text-blue-700 font-bold text-sm pt-2 border-t border-slate-200">
              <span>Net Amount</span>
              <span className="font-mono text-base">
                ₹{grandNetAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            <div className="flex justify-between items-center text-slate-600 pt-1">
              <span>Total Unloading Charges</span>
              <span className="font-mono font-medium text-slate-900">
                ₹{totalUnloading.toFixed(2)}
              </span>
            </div>

            <div className="flex justify-between items-center text-emerald-800 font-black text-sm pt-2 border-t border-emerald-100 bg-emerald-50/50 -mx-4 -mb-4 p-4 rounded-b-xl">
              <span>Net Landing Amount</span>
              <span className="font-mono text-base">
                ₹{netLandingAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
