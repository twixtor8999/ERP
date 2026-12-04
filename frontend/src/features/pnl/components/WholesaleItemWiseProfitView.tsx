import { useMemo, useState } from 'react';
import { ArrowLeft, Download, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PnlReportResponse } from '../types';
import { downloadExcelXlsx } from '@/lib/utilities/excelExport';
import { toast } from 'sonner';
import { useAuthStore } from '@/stores/auth.store';
import { hasActionPermission } from '@/lib/permissions/screenAccess';
import { PNL_ACTION_CODES } from '@/features/roles/constants';

interface WholesaleItemWiseProfitViewProps {
  fromDate: string;
  toDate: string;
  report?: PnlReportResponse | null;
  onFromChange: (val: string) => void;
  onToChange: (val: string) => void;
  onSubmit: () => void;
}

export function WholesaleItemWiseProfitView({
  fromDate,
  toDate,
  report,
  onFromChange,
  onToChange,
  onSubmit,
}: WholesaleItemWiseProfitViewProps) {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canExportItemProfit = hasActionPermission(currentUser, PNL_ACTION_CODES.PLI_EXPORT);
  const [searchQuery, setSearchQuery] = useState('');

  const itemData = useMemo(() => {
    const base = report?.skuBatches || {
      rows: [],
      totalSales: 0,
      totalCost: 0,
      totalProfit: 0,
      grandTotal: null,
    };
    const skusSold = new Set(base.rows.map((r) => r.skuName)).size;
    const multiBatchSkus = base.rows.filter((r) => r.isTotal).length;
    return { ...base, skusSold, multiBatchSkus };
  }, [report]);

  const formatMoney = (val: number) =>
    val.toLocaleString('en-IN', {
      maximumFractionDigits: 2,
      minimumFractionDigits: 0,
    });

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return itemData.rows;
    return itemData.rows.filter(
      (r) =>
        !r.isGrandTotal &&
        (r.skuName.toLowerCase().includes(q) || r.batch.toLowerCase().includes(q))
    );
  }, [itemData.rows, searchQuery]);

  const handleExportXlsx = () => {
    const exportRows = filteredRows.filter((r) => !r.isGrandTotal && !r.isTotal);
    if (exportRows.length === 0) {
      toast.error('No item profit rows to export');
      return;
    }
    const rows = exportRows.map((r, idx) => [
      idx + 1,
      r.skuName,
      r.batch,
      r.ordersCount,
      r.qty,
      r.sellingPrice,
      r.grnPrice,
      r.sales,
      r.cost,
      r.profit,
      r.margin,
    ]);
    const totalQty = exportRows.reduce((s, r) => s + r.qty, 0);
    const totalSales = Math.round(exportRows.reduce((s, r) => s + r.sales, 0) * 100) / 100;
    const totalCost = Math.round(exportRows.reduce((s, r) => s + r.cost, 0) * 100) / 100;
    const totalProfit = Math.round((totalSales - totalCost) * 100) / 100;
    const totalMargin =
      totalSales > 0 ? `${((totalProfit / totalSales) * 100).toFixed(1)}%` : '—';

    downloadExcelXlsx(
      `Item_Wise_Profit_${fromDate}_to_${toDate}.xlsx`,
      'Item Wise Profit',
      [
        'Sl',
        'Item / SKU Name',
        'Batch',
        'Orders',
        'Total Qty',
        'Avg Sale Rate',
        'Avg Cost Rate',
        'Total Sales (INR)',
        'Total Cost (INR)',
        'Gross Profit (INR)',
        'Margin %',
      ],
      rows,
      [
        'Total',
        `${exportRows.length} items`,
        '',
        '',
        totalQty,
        '',
        '',
        totalSales,
        totalCost,
        totalProfit,
        totalMargin,
      ],
      { plainNumbers: true }
    );
    toast.success(`Downloaded Item Wise Profit (.xlsx · ${exportRows.length} rows)`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/home')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#132038] hover:bg-[#1c2e4f] text-white text-xs font-bold shadow-xs transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Item Wise Profit</h1>
            <p className="text-xs text-slate-500">
              SKU &amp; batch-level sales, COGS, gross profit, and margin (excl. GST)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => onFromChange(e.target.value)}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => onToChange(e.target.value)}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
          />
          <button
            type="button"
            onClick={onSubmit}
            className="px-3 py-1.5 rounded-lg bg-[#0f2d59] hover:bg-slate-900 text-white text-xs font-bold cursor-pointer"
          >
            Submit
          </button>
          {canExportItemProfit && (
          <button
            type="button"
            onClick={handleExportXlsx}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase">SKUs Sold</div>
          <div className="text-lg font-extrabold text-slate-900 mt-0.5">
            {itemData.skusSold}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase">Multi-Batch SKUs</div>
          <div className="text-lg font-extrabold text-slate-900 mt-0.5">
            {itemData.multiBatchSkus}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase">
            Total Sales (Excl. GST)
          </div>
          <div className="text-lg font-extrabold text-slate-900 mt-0.5 font-mono">
            ₹{formatMoney(itemData.totalSales)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase">Gross Profit</div>
          <div
            className={`text-lg font-extrabold mt-0.5 font-mono ${
              itemData.totalProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'
            }`}
          >
            ₹{formatMoney(itemData.totalProfit)}
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search item or batch..."
          className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
      </div>

      {/* Table (10 rows visible with internal scroll) */}
      {(() => {
        const bodyRows = filteredRows.filter((r) => !r.isGrandTotal);
        const grandTotalRow = filteredRows.find((r) => r.isGrandTotal);
        return (
          <>
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
              <div className="max-h-[410px] overflow-y-auto overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-[#2563eb] text-white font-bold whitespace-nowrap">
                      <th className="py-2.5 px-3 text-center">Sl</th>
                      <th className="py-2.5 px-3">Item / SKU Name</th>
                      <th className="py-2.5 px-3">Batch</th>
                      <th className="py-2.5 px-3 text-center">Orders</th>
                      <th className="py-2.5 px-3 text-right">Total Qty</th>
                      <th className="py-2.5 px-3 text-right">Avg Sale Rate</th>
                      <th className="py-2.5 px-3 text-right">Avg Cost Rate</th>
                      <th className="py-2.5 px-3 text-right">Total Sales (₹)</th>
                      <th className="py-2.5 px-3 text-right">Total Cost (₹)</th>
                      <th className="py-2.5 px-3 text-right">Gross Profit (₹)</th>
                      <th className="py-2.5 px-3 text-right">Margin %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bodyRows.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-8 text-center text-slate-400">
                          No delivered item profit records in this date range.
                        </td>
                      </tr>
                    ) : (
                      bodyRows.map((r, idx) => {
                        const rowCls = r.isTotal
                          ? 'bg-blue-50/60 font-bold text-slate-800'
                          : 'hover:bg-slate-50/70 text-slate-700';
                        return (
                          <tr key={`${r.skuName}-${r.batch}-${idx}`} className={rowCls}>
                            <td className="py-2 px-3 text-center font-mono">{r.sl}</td>
                            <td className="py-2 px-3 font-semibold text-slate-900">{r.skuName}</td>
                            <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{r.batch || '—'}</td>
                            <td className="py-2 px-3 text-center font-mono">
                              {r.ordersCount > 0 ? r.ordersCount : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">{r.qty}</td>
                            <td className="py-2 px-3 text-right font-mono">
                              {r.sellingPrice > 0 ? `₹${formatMoney(r.sellingPrice)}` : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">
                              {r.grnPrice > 0 ? `₹${formatMoney(r.grnPrice)}` : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">
                              ₹{formatMoney(r.sales)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">
                              ₹{formatMoney(r.cost)}
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono font-bold ${
                                r.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              ₹{formatMoney(r.profit)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">{r.margin}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {grandTotalRow && (
              <div className="bg-slate-100 border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
                <table className="w-full text-xs text-left">
                  <tbody>
                    <tr className="font-extrabold text-slate-900 whitespace-nowrap">
                      <td className="py-2.5 px-3 text-center font-mono">{grandTotalRow.sl}</td>
                      <td className="py-2.5 px-3">{grandTotalRow.skuName}</td>
                      <td className="py-2.5 px-3">{grandTotalRow.batch || '—'}</td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {grandTotalRow.ordersCount > 0 ? grandTotalRow.ordersCount : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">Qty: {grandTotalRow.qty}</td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        Sales: ₹{formatMoney(grandTotalRow.sales)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        Cost: ₹{formatMoney(grandTotalRow.cost)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono ${
                          grandTotalRow.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        Gross Profit: ₹{formatMoney(grandTotalRow.profit)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        Margin: {grandTotalRow.margin}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </>
        );
      })()}
    </div>
  );
}
