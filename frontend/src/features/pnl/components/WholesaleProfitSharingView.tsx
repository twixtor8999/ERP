import { useState, useMemo, useEffect } from 'react';
import { ArrowLeft, Download, Users, SlidersHorizontal, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PnlReportResponse } from '../types';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/stores/auth.store';
import { hasActionPermission } from '@/lib/permissions/screenAccess';
import { PNL_ACTION_CODES } from '@/features/roles/constants';

interface WholesaleProfitSharingViewProps {
  fromDate: string;
  toDate: string;
  report?: PnlReportResponse | null;
  onFromChange: (val: string) => void;
  onToChange: (val: string) => void;
  onSubmit: () => void;
}

interface PartnerConfig {
  id: string;
  name: string;
  percent: number;
}

const DEFAULT_PARTNERS: PartnerConfig[] = [
  { id: 'p1', name: 'Prashant Kalamadi', percent: 40 },
  { id: 'p2', name: 'Arun Patil', percent: 40 },
  { id: 'p3', name: 'Vijaykumar Shantagiri', percent: 20 },
];

export function WholesaleProfitSharingView({
  fromDate,
  toDate,
  report,
  onFromChange,
  onToChange,
  onSubmit,
}: WholesaleProfitSharingViewProps) {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canManagePartners = hasActionPermission(currentUser, PNL_ACTION_CODES.PLS_SAVE_PARTNER);
  const canExportSharing = hasActionPermission(currentUser, PNL_ACTION_CODES.PLS_EXPORT);
  const [partners, setPartners] = useState<PartnerConfig[]>(DEFAULT_PARTNERS);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [editPartners, setEditPartners] = useState<PartnerConfig[]>(partners);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<PartnerConfig[]>('/api/v1/admin/profit-sharing')
      .then((res) => {
        if (cancelled) return;
        const remote = res.data;
        if (Array.isArray(remote) && remote.length > 0) {
          setPartners(remote);
          setEditPartners(remote);
        }
      })
      .catch(() => {
        // Keep default fallback when API is unreachable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Generate list of ISO dates between fromDate and toDate
  const daysList = useMemo(() => {
    const list: string[] = [];
    if (!fromDate || !toDate) return list;
    const start = new Date(fromDate);
    const end = new Date(toDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return list;

    // Loop backwards so newest day appears first
    const cur = new Date(end);
    while (cur >= start) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      list.push(`${y}-${m}-${d}`);
      cur.setDate(cur.getDate() - 1);
    }
    return list;
  }, [fromDate, toDate]);

  // Compute daily profit sharing rows from backend dailySummary
  const rows = useMemo(() => {
    const daily = report?.dailySummary || [];
    if (daily.length > 0) {
      return daily.map((d) => ({
        date: d.date,
        sales: d.sales,
        cogs: d.cogs,
        grossProfit: d.grossProfit,
        expenses: d.expenses,
        vehicleExp: d.vehicleExp,
        totalProfit: d.totalProfit,
        shares: partners.map((p) => ({
          partnerId: p.id,
          amount: Math.round(d.totalProfit * (p.percent / 100) * 100) / 100,
        })),
      }));
    }
    return daysList.map((day) => ({
      date: day,
      sales: 0,
      cogs: 0,
      grossProfit: 0,
      expenses: 0,
      vehicleExp: 0,
      totalProfit: 0,
      shares: partners.map((p) => ({ partnerId: p.id, amount: 0 })),
    }));
  }, [report, daysList, partners]);

  // Totals
  const totals = useMemo(() => {
    let sales = 0;
    let cogs = 0;
    let gross = 0;
    let expenses = 0;
    let vehicle = 0;
    let profit = 0;
    const partnerTotals: Record<string, number> = {};
    partners.forEach((p) => {
      partnerTotals[p.id] = 0;
    });

    for (const r of rows) {
      sales += r.sales;
      cogs += r.cogs;
      gross += r.grossProfit;
      expenses += r.expenses;
      vehicle += r.vehicleExp;
      profit += r.totalProfit;
      r.shares.forEach((s) => {
        partnerTotals[s.partnerId] = (partnerTotals[s.partnerId] || 0) + s.amount;
      });
    }

    return {
      sales: Math.round(sales * 100) / 100,
      cogs: Math.round(cogs * 100) / 100,
      gross: Math.round(gross * 100) / 100,
      expenses: Math.round(expenses * 100) / 100,
      vehicle: Math.round(vehicle * 100) / 100,
      profit: Math.round(profit * 100) / 100,
      partnerTotals,
    };
  }, [rows, partners]);

  const formatMoney = (val: number) =>
    val.toLocaleString('en-IN', {
      maximumFractionDigits: 2,
      minimumFractionDigits: 0,
    });

  const handleSavePartners = async () => {
    const sum = editPartners.reduce((acc, p) => acc + (Number(p.percent) || 0), 0);
    if (Math.abs(sum - 100) > 0.01) {
      toast.error(`Partner percentages must add up to 100% (currently ${sum}%)`);
      return;
    }
    setPartners(editPartners);
    setIsConfigOpen(false);
    try {
      await apiClient.put('/api/v1/admin/profit-sharing', { items: editPartners });
      toast.success('Partner profit sharing ratios updated');
    } catch {
      toast.error('Saved locally, but failed to sync partner ratios to server');
    }
  };

  const exportCsv = () => {
    const headers = [
      'Sl',
      'Date',
      'Sales (Delivered)',
      'COGS',
      'Gross Profit',
      'Expenses',
      'Vehicle Costs',
      'Total Net Profit',
      ...partners.map((p) => `${p.name} (${p.percent}%)`),
    ];

    const dataRows = rows.map((r, idx) => [
      idx + 1,
      r.date,
      r.sales,
      r.cogs,
      r.grossProfit,
      r.expenses,
      r.vehicleExp,
      r.totalProfit,
      ...r.shares.map((s) => s.amount),
    ]);

    const totalRow = [
      'Total',
      `${fromDate} to ${toDate}`,
      totals.sales,
      totals.cogs,
      totals.gross,
      totals.expenses,
      totals.vehicle,
      totals.profit,
      ...partners.map((p) => totals.partnerTotals[p.id] || 0),
    ];

    const csv = [headers, ...dataRows, totalRow]
      .map((row) => row.map((c) => `"${c}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `profit-sharing-${fromDate}-to-${toDate}.csv`;
    a.click();
    toast.success('Profit sharing report exported to CSV');
  };

  return (
    <div className="space-y-4">
      {/* Top Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 md:p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-full transition shadow-2xs cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Profit Sharing (AISB v5.09)</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1">
            <span className="text-slate-500 font-medium">From:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => onFromChange(e.target.value)}
              className="bg-transparent font-semibold text-slate-800 focus:outline-none text-xs"
            />
            <span className="text-slate-500 font-medium ml-1">To:</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => onToChange(e.target.value)}
              className="bg-transparent font-semibold text-slate-800 focus:outline-none text-xs"
            />
          </div>

          <button
            type="button"
            onClick={onSubmit}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-2xs cursor-pointer transition"
          >
            Submit
          </button>

          {canManagePartners && (
          <button
            type="button"
            onClick={() => {
              setEditPartners(partners);
              setIsConfigOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg shadow-2xs cursor-pointer transition"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Partners & %
          </button>
          )}

          {canExportSharing && (
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0d1b4c] hover:bg-[#1a2d6d] text-white text-xs font-semibold rounded-lg shadow-2xs cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Total Net Profit
          </div>
          <div
            className={`text-lg md:text-xl font-black mt-1 ${
              totals.profit >= 0 ? 'text-emerald-700' : 'text-rose-600'
            }`}
          >
            ₹{formatMoney(totals.profit)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {rows.length} day(s) · {fromDate} to {toDate}
          </div>
        </div>

        {partners.map((p) => {
          const pAmt = totals.partnerTotals[p.id] || 0;
          return (
            <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">
                {p.name} ({p.percent}%)
              </div>
              <div
                className={`text-lg md:text-xl font-black mt-1 ${
                  pAmt >= 0 ? 'text-blue-700' : 'text-rose-600'
                }`}
              >
                ₹{formatMoney(pAmt)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Share: {p.percent}% of Net Profit
              </div>
            </div>
          );
        })}
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0f2d59] text-white text-[11px] font-bold">
                <th className="py-2.5 px-3">SL</th>
                <th className="py-2.5 px-3">DATE</th>
                <th className="py-2.5 px-3 text-right">SALES</th>
                <th className="py-2.5 px-3 text-right">COGS</th>
                <th className="py-2.5 px-3 text-right">EXPENSES</th>
                <th className="py-2.5 px-3 text-right font-black">TOTAL PROFIT</th>
                {partners.map((p) => (
                  <th key={p.id} className="py-2.5 px-3 text-right">
                    {p.name.split(' ')[0]} ({p.percent}%)
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={6 + partners.length}
                    className="py-8 text-center text-slate-400 text-xs"
                  >
                    No sales or profit records found in this date range.
                  </td>
                </tr>
              ) : (
                rows.map((r, idx) => {
                  const isLoss = r.totalProfit < 0;
                  return (
                    <tr
                      key={r.date}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        isLoss ? 'bg-rose-50/30' : ''
                      }`}
                    >
                      <td className="py-2 px-3 text-slate-400 font-medium">{idx + 1}</td>
                      <td className="py-2 px-3 font-semibold text-slate-800">{r.date}</td>
                      <td className="py-2 px-3 text-right text-slate-700">₹{formatMoney(r.sales)}</td>
                      <td className="py-2 px-3 text-right text-slate-500">₹{formatMoney(r.cogs)}</td>
                      <td className="py-2 px-3 text-right text-slate-500">₹{formatMoney(r.expenses)}</td>
                      <td
                        className={`py-2 px-3 text-right font-bold ${
                          isLoss ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        ₹{formatMoney(r.totalProfit)}
                      </td>
                      {r.shares.map((s) => (
                        <td
                          key={s.partnerId}
                          className={`py-2 px-3 text-right font-semibold ${
                            s.amount < 0 ? 'text-rose-600' : 'text-blue-900'
                          }`}
                        >
                          ₹{formatMoney(s.amount)}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100/90 font-bold text-slate-900 border-t border-slate-300">
                  <td className="py-2.5 px-3" colSpan={2}>
                    Total ({rows.length} days)
                  </td>
                  <td className="py-2.5 px-3 text-right">₹{formatMoney(totals.sales)}</td>
                  <td className="py-2.5 px-3 text-right">₹{formatMoney(totals.cogs)}</td>
                  <td className="py-2.5 px-3 text-right">₹{formatMoney(totals.expenses)}</td>
                  <td
                    className={`py-2.5 px-3 text-right font-black ${
                      totals.profit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    ₹{formatMoney(totals.profit)}
                  </td>
                  {partners.map((p) => {
                    const pAmt = totals.partnerTotals[p.id] || 0;
                    return (
                      <td
                        key={p.id}
                        className={`py-2.5 px-3 text-right font-black ${
                          pAmt >= 0 ? 'text-blue-950' : 'text-rose-600'
                        }`}
                      >
                        ₹{formatMoney(pAmt)}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Partners & % Modal */}
      {isConfigOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-blue-600" />
                <span>Configure Partners & Profit Shares</span>
              </div>
              <button
                type="button"
                onClick={() => setIsConfigOpen(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <p className="text-xs text-slate-500">
                Adjust partner names and percentages. Total percentage must equal 100%.
              </p>

              <div className="space-y-2.5">
                {editPartners.map((p, idx) => (
                  <div key={p.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={p.name}
                      onChange={(e) => {
                        const next = [...editPartners];
                        if (next[idx]) {
                          next[idx] = { ...next[idx], name: e.target.value };
                          setEditPartners(next);
                        }
                      }}
                      className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
                      placeholder="Partner Name"
                    />
                    <div className="relative w-24">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        value={p.percent}
                        onChange={(e) => {
                          const next = [...editPartners];
                          if (next[idx]) {
                            next[idx] = { ...next[idx], percent: Number(e.target.value) || 0 };
                            setEditPartners(next);
                          }
                        }}
                        className="w-full pl-3 pr-6 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-bold text-right"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold">
                        %
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-2 flex items-center justify-between text-xs font-bold">
                <span className="text-slate-600">Total Percentage:</span>
                <span
                  className={
                    Math.abs(editPartners.reduce((s, p) => s + p.percent, 0) - 100) < 0.01
                      ? 'text-emerald-700'
                      : 'text-rose-600'
                  }
                >
                  {editPartners.reduce((s, p) => s + p.percent, 0)}%
                </span>
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsConfigOpen(false)}
                className="px-4 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSavePartners}
                className="px-4 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-2xs"
              >
                Save Ratios
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
