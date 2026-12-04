import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  Search,
  Download,
} from 'lucide-react';
import { TargetStatusRow } from '../data/mockIncentives';
import { apiClient } from '@/lib/api/client';
import { normalizeDateToIso } from '@/lib/utilities/istTime';
import { toast } from 'sonner';
import { useAuthStore } from '@/stores/auth.store';
import { hasActionPermission } from '@/lib/permissions/screenAccess';
import { INCENTIVE_ACTION_CODES } from '@/features/roles/constants';

interface Props {
  onBack?: () => void;
}

const KIND_LABELS: Record<TargetStatusRow['kind'], string> = {
  sku: 'SKU Target',
  sale: 'Sales Target',
  cust: 'Customer Target',
  newc: 'New Customer Target',
  vill: 'Village Target',
  ord: 'Order Target',
};

export const WholesaleTargetStatusView: React.FC<Props> = ({ onBack }) => {
  const currentUser = useAuthStore((s) => s.user);
  const canExportStatus = hasActionPermission(currentUser, INCENTIVE_ACTION_CODES.STATUS_EXPORT);
  const [liveSchemes, setLiveSchemes] = useState<any[]>([]);
  const [liveOrders, setLiveOrders] = useState<any[]>([]);
  const [liveCustomers, setLiveCustomers] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      apiClient.get('/api/v1/admin/incentives'),
      apiClient.get('/api/v1/admin/crm/orders?limit=2000'),
      apiClient.get('/api/v1/admin/customers?limit=2000'),
    ]).then(([incRes, ordRes, custRes]) => {
      if (cancelled) return;
      if (incRes.status === 'fulfilled' && Array.isArray(incRes.value.data)) setLiveSchemes(incRes.value.data);
      if (ordRes.status === 'fulfilled' && Array.isArray(ordRes.value.data)) setLiveOrders(ordRes.value.data);
      if (custRes.status === 'fulfilled' && Array.isArray(custRes.value.data)) setLiveCustomers(custRes.value.data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = useMemo<TargetStatusRow[]>(() => {
    const out: TargetStatusRow[] = [];
    const BASIS_TO_KIND: Record<string, TargetStatusRow['kind']> = {
      SKU_UNIT: 'sku',
      GROSS_SALES: 'sale',
      CUSTOMER_COUNT: 'cust',
      NEW_CUSTOMER_COUNT: 'newc',
      VILLAGE_COUNT: 'vill',
      ORDER_COUNT: 'ord',
    };
    const validOrders = liveOrders.filter((o) => {
      const st = String(o.status || '').toUpperCase();
      return st !== 'CANCELLED' && st !== 'RETURNED';
    });
    const staffNames = Array.from(
      new Set(validOrders.map((o) => String(o.created_by || 'Staff').trim()).filter(Boolean))
    );
    if (staffNames.length === 0) staffNames.push('All CRM staff');

    let rowId = 1;
    for (const sc of liveSchemes) {
      if (sc.is_active === false) continue;
      const kind = BASIS_TO_KIND[String(sc.calculation_basis || '').toUpperCase()];
      if (!kind) continue;
      const f = sc.start_date ? String(sc.start_date).slice(0, 10) : '';
      const t = sc.end_date ? String(sc.end_date).slice(0, 10) : '';
      const target = Number(sc.min_target) || 0;
      const fixedBonus = Number(sc.fixed_bonus) || 0;
      const rewardStr = String(sc.reward || '');
      const pctMatch = rewardStr.match(/([\d.]+)%/);
      const pctVal = pctMatch && pctMatch[1] ? Number(pctMatch[1]) : 0;
      const isPct = String(sc.scheme_type || '').toUpperCase() === 'SLAB_PERCENTAGE' && pctVal > 0;

      const inWinOrders = validOrders.filter((o) => {
        const d = normalizeDateToIso(o.order_date || '');
        return (!f || d >= f) && (!t || d <= t);
      });

      if (kind === 'newc') {
        const ach = liveCustomers.filter((c) => {
          if (c.is_active === false || c.status === 'inactive') return false;
          const d = normalizeDateToIso(String(c.created_at || '').slice(0, 10));
          return (!f || d >= f) && (!t || d <= t);
        }).length;
        const ok = target > 0 && ach >= target;
        const gap = Math.max(0, target - ach);
        const pot = isPct ? Math.round((target * pctVal) / 100) : fixedBonus;
        const earn = ok ? (isPct ? Math.round((ach * pctVal) / 100) : fixedBonus) : 0;
        out.push({ id: rowId++, by: 'All CRM staff', kind, schemeName: String(sc.name || 'Scheme'), f, t, target, ach, gap, ok, earn, pot });
        continue;
      }

      for (const emp of staffNames) {
        const empOrders = emp === 'All CRM staff' ? inWinOrders : inWinOrders.filter((o) => String(o.created_by || 'Staff').trim() === emp);
        let ach = 0;
        let salesVal = 0;
        if (kind === 'sku') {
          const sName = String(sc.name || '').trim().toLowerCase();
          for (const o of empOrders) {
            for (const it of o.items || []) {
              const itName = String(it.product_name || it.name || '').trim().toLowerCase();
              if (itName.includes(sName) || sName.includes(itName)) {
                ach += Number(it.quantity ?? it.qty) || 0;
              }
            }
          }
        } else if (kind === 'sale') {
          salesVal = empOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
          ach = Math.round(salesVal);
        } else if (kind === 'cust') {
          ach = new Set(empOrders.map((o) => String(o.customer_name || o.shop_name || '')).filter(Boolean)).size;
        } else if (kind === 'vill') {
          ach = new Set(empOrders.map((o) => String(o.village || '')).filter(Boolean)).size;
        } else if (kind === 'ord') {
          ach = empOrders.length;
        }
        const ok = target > 0 && ach >= target;
        const gap = Math.max(0, target - ach);
        const pot = kind === 'sku' ? Math.max(target, ach) * fixedBonus : isPct ? Math.round((Math.max(target, salesVal) * pctVal) / 100) : fixedBonus;
        const earn = ok ? (kind === 'sku' ? ach * fixedBonus : isPct ? Math.round((salesVal * pctVal) / 100) : fixedBonus) : 0;
        out.push({ id: rowId++, by: emp, kind, schemeName: String(sc.name || 'Scheme'), f, t, target, ach, gap, ok, earn, pot });
      }
    }
    return out;
  }, [liveSchemes, liveOrders, liveCustomers]);

  // Unique employees
  const employeesList = useMemo(() => {
    return Array.from(new Set(rows.map((r) => r.by))).sort();
  }, [rows]);

  // Filtered rows
  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rows.filter((r) => {
      if (selectedEmployee && r.by !== selectedEmployee) return false;
      if (!q) return true;
      return (
        r.by.toLowerCase().includes(q) ||
        r.schemeName.toLowerCase().includes(q) ||
        KIND_LABELS[r.kind].toLowerCase().includes(q)
      );
    });
  }, [rows, searchTerm, selectedEmployee]);

  // 3 KPI Cards (matching Screenshot 7)
  const eligibleCount = useMemo(() => rows.filter((r) => r.ok).length, [rows]);
  const notYetCount = useMemo(() => rows.filter((r) => !r.ok).length, [rows]);
  const totalEarned = useMemo(
    () => rows.filter((r) => r.ok).reduce((sum, r) => sum + r.earn, 0),
    [rows]
  );

  const handleExport = () => {
    if (filtered.length === 0) {
      toast.error('No target status rows to export');
      return;
    }
    const csvRows = [
      ['Employee', 'Type', 'Scheme', 'From', 'To', 'Target', 'Achieved', 'Gap', 'Status', 'Incentive (₹)'],
      ...filtered.map((r) => [
        `"${r.by}"`,
        `"${KIND_LABELS[r.kind]}"`,
        `"${r.schemeName}"`,
        r.f,
        r.t,
        r.target,
        r.ach,
        r.ok ? 0 : r.gap,
        r.ok ? 'Eligible' : 'Not yet',
        r.ok ? r.earn : 0,
      ]),
    ];
    const csvContent = 'data:text/csv;charset=utf-8,' + csvRows.map((e) => e.join(',')).join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `Target_Status_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success('Target status exported to CSV');
  };

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-navy-900 text-white hover:bg-navy-800 text-sm font-semibold shadow-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
          )}
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-navy-950">Target Status</h1>
            <p className="text-xs text-gray-500 mt-0.5">
              Running schemes today: what each employee has reached and the gap to become eligible.
            </p>
          </div>
        </div>

        {canExportStatus && (
        <button
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-navy-900 text-white hover:bg-navy-800 text-sm font-semibold shadow-sm transition-colors"
        >
          <Download className="w-4 h-4" />
          <span>Export</span>
        </button>
        )}
      </div>

      {/* Search Input Bar */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search in this page..."
          className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
        />
      </div>

      {/* Employee Filter Dropdown */}
      <div className="flex items-center gap-2 text-xs">
        <label className="font-bold text-navy-950">Employee:</label>
        <select
          value={selectedEmployee}
          onChange={(e) => setSelectedEmployee(e.target.value)}
          className="px-3 py-1.5 border border-gray-200 rounded-lg bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 text-navy-900"
        >
          <option value="">All employees</option>
          {employeesList.map((emp) => (
            <option key={emp} value={emp}>
              {emp}
            </option>
          ))}
        </select>
      </div>

      {/* 3 KPI Cards (matching Screenshot 7) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl border border-emerald-200 shadow-sm">
          <div className="text-xs font-semibold text-emerald-700 uppercase tracking-wider mb-1">
            Eligible
          </div>
          <div className="text-3xl font-black text-emerald-600 font-mono">
            {eligibleCount}
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-amber-200 shadow-sm">
          <div className="text-xs font-semibold text-amber-700 uppercase tracking-wider mb-1">
            Not yet
          </div>
          <div className="text-3xl font-black text-amber-600 font-mono">
            {notYetCount}
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">
            Earned
          </div>
          <div className="text-3xl font-black text-navy-950 font-mono">
            ₹{totalEarned.toLocaleString('en-IN')}
          </div>
        </div>
      </div>

      {/* Table (matching Screenshot 7) */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-blue-600 text-white font-semibold text-xs tracking-wider">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-4">Scheme</th>
                <th className="py-3 px-3">Period</th>
                <th className="py-3 px-3">Target</th>
                <th className="py-3 px-3">Achieved</th>
                <th className="py-3 px-3 text-center">Gap</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-4 text-right">Incentive</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-gray-400">
                    No target records found matching your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-blue-50/40 transition-colors">
                    <td className="py-3 px-4 font-bold text-navy-950">{item.by}</td>
                    <td className="py-3 px-3">
                      <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                        {KIND_LABELS[item.kind]}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-medium text-gray-800">{item.schemeName}</td>
                    <td className="py-3 px-3 text-xs text-gray-600 whitespace-nowrap">
                      {item.f} to {item.t}
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-gray-700">
                      {item.kind === 'sale' ? `₹${item.target.toLocaleString('en-IN')}` : item.target}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-gray-900">
                      {item.kind === 'sale' ? `₹${item.ach.toLocaleString('en-IN')}` : item.ach}
                    </td>
                    <td className="py-3 px-3 text-center font-mono">
                      {item.ok ? (
                        <span className="text-gray-400">—</span>
                      ) : (
                        <span className="font-bold text-amber-600">
                          {item.kind === 'sale' ? `₹${item.gap.toLocaleString('en-IN')}` : item.gap}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                          item.ok
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {item.ok ? '✔ Eligible' : 'Not yet'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono">
                      {item.ok ? (
                        <span className="font-black text-emerald-700">₹{item.earn}</span>
                      ) : (
                        <span className="text-xs text-gray-400">
                          ₹{item.pot} on reaching
                        </span>
                      )}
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
};
