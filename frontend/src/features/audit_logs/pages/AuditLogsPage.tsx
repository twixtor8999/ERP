import { useState, useEffect, useCallback } from "react";
import { ShieldCheck, Clock, User, Terminal, Loader2, RefreshCw, Search } from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

interface AuditLogItem {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  user_name: string;
  branch_name?: string;
  old_values?: Record<string, any> | null;
  new_values?: Record<string, any> | null;
  ip_address: string | null;
  created_at: string | null;
}

const getTodayIso = () => new Date().toLocaleDateString("en-CA");

const formatDetails = (log: AuditLogItem): string => {
  const nv = log.new_values || {};
  const parts: string[] = [];
  if (nv.ref) parts.push(String(nv.ref));
  if (nv.from && nv.to) parts.push(`${nv.from} → ${nv.to}`);
  if (nv.customer) parts.push(String(nv.customer));
  if (nv.vendor) parts.push(String(nv.vendor));
  if (nv.vehicle) parts.push(`Veh: ${nv.vehicle}`);
  if (nv.amount !== undefined) parts.push(`₹${Number(nv.amount).toLocaleString("en-IN")}`);
  if (nv.items !== undefined) parts.push(`${nv.items} items`);
  if (nv.category) parts.push(String(nv.category));
  if (parts.length > 0) return parts.join(" · ");
  const raw = JSON.stringify(nv);
  return raw && raw !== "{}" ? raw.slice(0, 90) : log.entity_id ? log.entity_id.slice(0, 12) : "—";
};

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState(getTodayIso);
  const [endDate, setEndDate] = useState(getTodayIso);
  const [moduleFilter, setModuleFilter] = useState("all");
  const [search, setSearch] = useState("");

  const loadLogs = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get<AuditLogItem[]>("/api/v1/admin/audit-logs", {
        params: {
          limit: 200,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          entity_type: moduleFilter !== "all" ? moduleFilter : undefined,
          search: search.trim() || undefined,
        },
      });
      setLogs(Array.isArray(res.data) ? res.data : []);
    } catch {
      toast.error("Failed to load activity logs");
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, moduleFilter, search]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-600" />
            Activity Log
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 font-medium">
            Track orders, stage changes, purchases, expenses, and staff actions across branches.
          </p>
        </div>
        <button
          type="button"
          onClick={loadLogs}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#132038] hover:bg-[#1c2e4f] text-white text-xs font-bold cursor-pointer self-start"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5 font-semibold text-slate-600">
          From
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="border border-slate-200 rounded-md px-2 py-1 text-slate-800"
          />
        </label>
        <label className="flex items-center gap-1.5 font-semibold text-slate-600">
          To
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="border border-slate-200 rounded-md px-2 py-1 text-slate-800"
          />
        </label>
        <label className="flex items-center gap-1.5 font-semibold text-slate-600">
          Module
          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="border border-slate-200 rounded-md px-2 py-1 text-slate-800 bg-white"
          >
            <option value="all">All Modules</option>
            <option value="order">Orders</option>
            <option value="purchase">Purchases</option>
            <option value="expense">Expenses</option>
            <option value="inventory">Inventory</option>
            <option value="user">Users / Auth</option>
          </select>
        </label>
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
          <input
            type="text"
            placeholder="Search order no, staff, vehicle..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1 border border-slate-200 rounded-md text-slate-800"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin mb-2" />
            <span>Loading activity logs...</span>
          </div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <Terminal className="w-8 h-8 mx-auto mb-2 text-slate-300" />
            <p className="font-semibold">No activity logs found for this filter</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-3">Timestamp</th>
                  <th className="py-2.5 px-3">Staff</th>
                  <th className="py-2.5 px-3">Branch</th>
                  <th className="py-2.5 px-3">Module</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {log.created_at
                          ? new Date(log.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
                          : "Recent"}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-900 font-semibold whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <User className="w-3 h-3 text-slate-400" />
                        {log.user_name}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      {log.branch_name || "All / Org"}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 font-mono uppercase text-[11px]">
                      {log.entity_type}
                    </td>
                    <td className="py-2.5 px-3">
                      <Badge className="bg-blue-50 text-blue-700 border-blue-200 font-mono text-[11px]">
                        {log.action}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {formatDetails(log)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

