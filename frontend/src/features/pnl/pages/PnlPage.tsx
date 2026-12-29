import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Calendar } from 'lucide-react';
import { WholesalePnlSummaryView } from '../components/WholesalePnlSummaryView';
import { WholesaleOrderWiseProfitView } from '../components/WholesaleOrderWiseProfitView';
import { WholesaleCrmWiseProfitView } from '../components/WholesaleCrmWiseProfitView';
import { WholesaleVehicleWiseProfitView } from '../components/WholesaleVehicleWiseProfitView';
import { WholesaleProfitSharingView } from '../components/WholesaleProfitSharingView';
import { WholesaleItemWiseProfitView } from '../components/WholesaleItemWiseProfitView';
import { PnlReportResponse, PnlTab } from '../types';
import { getIstDateString } from '@/lib/utilities/istTime';
import { useRealtimeStream } from '@/lib/realtime/useRealtimeStream';
import { apiClient } from '@/lib/api/client';
import { toast } from 'sonner';

export function PnlPage() {
  const [searchParams] = useSearchParams();

  // Tab state
  const tabParam = (searchParams.get('tab') || 'pl') as PnlTab;
  const [activeTab, setActiveTab] = useState<PnlTab>(
    ['pl', 'plo', 'plc', 'plv', 'pls', 'pli'].includes(tabParam) ? tabParam : 'pl'
  );

  // Per-tab independent date ranges (each tab keeps its own From/To/Period)
  const todayIst = getIstDateString();
  const [datesByTab, setDatesByTab] = useState<Record<string, { from: string; to: string; period: string }>>({});
  const curDates = datesByTab[activeTab] || { from: todayIst, to: todayIst, period: 'today' };
  const fromDate = curDates.from;
  const toDate = curDates.to;
  const selectedPeriod = curDates.period;
  const updateTabDates = (patch: Partial<{ from: string; to: string; period: string }>) => {
    setDatesByTab((prev) => ({
      ...prev,
      [activeTab]: { ...(prev[activeTab] || { from: todayIst, to: todayIst, period: 'today' }), ...patch },
    }));
  };
  const setFromDate = (from: string) => updateTabDates({ from });
  const setToDate = (to: string) => updateTabDates({ to });
  const setSelectedPeriod = (period: string) => updateTabDates({ period });
  const [pnlReport, setPnlReport] = useState<PnlReportResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const includePendingForTab = activeTab === 'plc' || activeTab === 'pli';

  const fetchPnlReport = useCallback(async (dFrom: string, dTo: string, includePending = includePendingForTab) => {
    setIsLoading(true);
    try {
      const res = await apiClient.get<PnlReportResponse>('/api/v1/admin/pnl/report', {
        params: { date_from: dFrom, date_to: dTo, include_pending: includePending },
      });
      if (res.data) setPnlReport(res.data);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to load P&L report from server');
    } finally {
      setIsLoading(false);
    }
  }, [includePendingForTab]);

  useEffect(() => {
    fetchPnlReport(fromDate, toDate, includePendingForTab);
  }, [fromDate, toDate, includePendingForTab, fetchPnlReport]);

  useRealtimeStream({
    onEvent: (ev) => {
      const t = (ev.type || ev.event_type || '').toUpperCase();
      if (t.includes('ORDER') || t.includes('INVENTORY') || t.includes('PURCHASE') || t.includes('EXPENSE')) {
        fetchPnlReport(fromDate, toDate, includePendingForTab);
      }
    },
  });

  useEffect(() => {
    if (tabParam && ['pl', 'plo', 'plc', 'plv', 'pls', 'pli'].includes(tabParam)) {
      setActiveTab(tabParam as PnlTab);
    }
  }, [tabParam]);

  const handlePeriodChange = (period: string) => {
    setSelectedPeriod(period);
    const parts = todayIst.split('-').map(Number);
    const y = parts[0] || 2026;
    const m = parts[1] || 11;
    const d = parts[2] || 26;
    const todayObj = new Date(y, m - 1, d);

    if (period === 'today') {
      setFromDate(todayIst);
      setToDate(todayIst);
    } else if (period === 'yesterday') {
      const yDate = new Date(todayObj);
      yDate.setDate(todayObj.getDate() - 1);
      const yStr = `${yDate.getFullYear()}-${String(yDate.getMonth() + 1).padStart(2, '0')}-${String(yDate.getDate()).padStart(2, '0')}`;
      setFromDate(yStr);
      setToDate(yStr);
    } else if (period === 'last7') {
      const past7 = new Date(todayObj);
      past7.setDate(todayObj.getDate() - 7);
      const p7Str = `${past7.getFullYear()}-${String(past7.getMonth() + 1).padStart(2, '0')}-${String(past7.getDate()).padStart(2, '0')}`;
      setFromDate(p7Str);
      setToDate(todayIst);
    } else if (period === 'this_month') {
      const mStartStr = `${y}-${String(m).padStart(2, '0')}-01`;
      setFromDate(mStartStr);
      setToDate(todayIst);
    } else if (period === 'all') {
      setFromDate('2026-10-01');
      setToDate(todayIst);
    }
  };

  const formatPresetLabel = (type: 'today' | 'yesterday' | 'month') => {
    const parts = todayIst.split('-').map(Number);
    const y = parts[0] || 2026;
    const m = parts[1] || 11;
    const d = parts[2] || 26;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (type === 'today') {
      return `Today (${d} ${months[m - 1] || ''})`;
    }
    if (type === 'yesterday') {
      const yDate = new Date(y, m - 1, d - 1);
      return `Yesterday (${yDate.getDate()} ${months[yDate.getMonth()] || ''})`;
    }
    return `This Month (${months[m - 1] || ''})`;
  };

  const handleSubmit = () => {
    fetchPnlReport(fromDate, toDate);
    toast.success(`Updated P&L statement from ${fromDate} to ${toDate}`);
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12">
      {/* Range Quick Presets */}
      <div className="flex flex-wrap items-center justify-end gap-3 bg-white p-2.5 rounded-lg border border-slate-200 shadow-2xs">
        {/* Quick Date Presets */}
        <div className="flex items-center gap-1 text-xs">
          <Calendar className="w-3.5 h-3.5 text-slate-400 mr-1" />
          <span className="text-slate-500 font-medium mr-1 hidden sm:inline">Range:</span>
          {[
            { id: 'today', label: formatPresetLabel('today') },
            { id: 'yesterday', label: formatPresetLabel('yesterday') },
            { id: 'last7', label: 'Last 7 Days' },
            { id: 'this_month', label: formatPresetLabel('month') },
          ].map((p) => (
            <button
              key={p.id}
              onClick={() => handlePeriodChange(p.id)}
              className={`px-2.5 py-1 rounded text-2xs font-semibold transition ${
                selectedPeriod === p.id
                  ? 'bg-[#0f2d59] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUB-TAB VIEWS */}
      {isLoading && (
        <div className="text-xs font-medium text-slate-500 px-1">Loading live P&L data…</div>
      )}
      {activeTab === 'pl' && (
        <WholesalePnlSummaryView
          fromDate={fromDate}
          toDate={toDate}
          report={pnlReport}
          onFromChange={setFromDate}
          onToChange={setToDate}
          onSubmit={handleSubmit}
        />
      )}

      {activeTab === 'plo' && (
        <WholesaleOrderWiseProfitView
          fromDate={fromDate}
          toDate={toDate}
          report={pnlReport}
          onFromChange={setFromDate}
          onToChange={setToDate}
          onSubmit={handleSubmit}
        />
      )}

      {activeTab === 'plc' && (
        <WholesaleCrmWiseProfitView
          fromDate={fromDate}
          toDate={toDate}
          report={pnlReport}
          onFromChange={setFromDate}
          onToChange={setToDate}
          onSubmit={handleSubmit}
        />
      )}

      {activeTab === 'plv' && (
        <WholesaleVehicleWiseProfitView
          fromDate={fromDate}
          toDate={toDate}
          report={pnlReport}
          onFromChange={setFromDate}
          onToChange={setToDate}
          onSubmit={handleSubmit}
        />
      )}

      {activeTab === 'pls' && (
        <WholesaleProfitSharingView
          fromDate={fromDate}
          toDate={toDate}
          report={pnlReport}
          onFromChange={setFromDate}
          onToChange={setToDate}
          onSubmit={handleSubmit}
        />
      )}

      {activeTab === 'pli' && (
        <WholesaleItemWiseProfitView
          fromDate={fromDate}
          toDate={toDate}
          report={pnlReport}
          onFromChange={setFromDate}
          onToChange={setToDate}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
