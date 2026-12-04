import { useState, useMemo, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Search, CheckCircle, Plus } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/auth.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { INVENTORY_ACTION_CODES } from "@/features/roles/constants";
import { type SavedAudit } from "../data/mockInventory";
import { getIstDisplayDate, getIstTimeString } from "@/lib/utilities/istTime";
import { apiClient } from "@/lib/api/client";
import { fetchRealtimeInventory, type ApiRealtimeSku } from "@/lib/api/apiService";

export function WholesalePhysicalStocksView() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const canPhysicalApprove = hasActionPermission(user, INVENTORY_ACTION_CODES.PHYSICAL_APPROVE);
  const auditorName = user?.fullName || "Owner / Auditor";
  const auditorRole = user?.role ? user.role.replace(/_/g, " ") : "Owner";

  const [superAudits, setSuperAudits] = useState<SavedAudit[]>([]);
  const [selectedAuditId, setSelectedAuditId] = useState<string>(""); // "" = Live Railway DB Stock
  const [searchQuery, setSearchQuery] = useState("");
  const [skus, setSkus] = useState<ApiRealtimeSku[]>([]);

  const syncPhysical = useCallback(async () => {
    try {
      const [live, auditRes] = await Promise.all([
        fetchRealtimeInventory(),
        apiClient.get<any[]>("/api/v1/admin/inventory/audits?audit_type=physical"),
      ]);
      setSkus(live);
      if (Array.isArray(auditRes.data)) {
        setSuperAudits(
          auditRes.data.map((a) => ({
            id: a.id,
            date: a.date,
            time: a.time,
            auditor: a.auditor,
            role: a.role,
            status: a.status === "approved" ? "approved" : "saved",
            netSales: Number(a.netSales || 0),
            inventoryClosingValue: Number(a.inventoryClosingValue || 0),
            lines: Array.isArray(a.payload?.lines) ? a.payload.lines : [],
          }))
        );
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const bump = () => void syncPhysical();
    window.addEventListener("crm_order_placed", bump);
    window.addEventListener("settlements_updated", bump);
    window.addEventListener("inventory_updated", bump);
    window.addEventListener("focus", bump);
    void syncPhysical();
    return () => {
      window.removeEventListener("crm_order_placed", bump);
      window.removeEventListener("settlements_updated", bump);
      window.removeEventListener("inventory_updated", bump);
      window.removeEventListener("focus", bump);
    };
  }, [syncPhysical]);

  const activeAudit = useMemo(() => {
    if (!selectedAuditId) return null;
    return superAudits.find((a) => a.id === selectedAuditId) || null;
  }, [superAudits, selectedAuditId]);

  const filteredLines = useMemo(() => {
    const baseLines = activeAudit
      ? activeAudit.lines
      : skus.map((s) => ({
          skuId: s.id,
          name: s.name,
          code: s.code,
          category: s.category,
          closing: s.closing,
          phys: s.closing,
          diff: 0,
          grn: s.cost,
          diffAmount: 0,
          remarks: "Matched" as const,
        }));
    if (!searchQuery.trim()) return baseLines;
    const q = searchQuery.toLowerCase().trim();
    return baseLines.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q)
    );
  }, [activeAudit, skus, searchQuery]);

  // Create/Approve physical super audit from live closing stock and persist to PostgreSQL
  const handleApproveSampleSuperAudit = async () => {
    const todayNetSales = skus.reduce(
      (sum, s) => sum + Math.max(0, (s.sales || 0) - (s.salesReturn || 0)) * (s.price || s.cost || 0),
      0
    );
    const lines = skus.map((s) => ({
      skuId: s.id,
      name: s.name,
      code: s.code,
      category: s.category,
      closing: s.closing,
      phys: s.closing,
      diff: 0,
      grn: s.cost,
      diffAmount: 0,
      remarks: "Matched" as const,
    }));
    const newSuperAudit: SavedAudit = {
      id: "SUP-" + Date.now().toString(36).toUpperCase(),
      date: getIstDisplayDate(),
      time: getIstTimeString(),
      auditor: auditorName,
      role: auditorRole,
      status: "approved",
      netSales: todayNetSales,
      inventoryClosingValue: skus.reduce((a, b) => a + b.closing * b.cost, 0),
      lines,
    };

    try {
      await apiClient.post("/api/v1/admin/inventory/audits", {
        id: newSuperAudit.id,
        audit_type: "physical",
        date: newSuperAudit.date,
        time: newSuperAudit.time,
        auditor: newSuperAudit.auditor,
        role: newSuperAudit.role,
        status: "approved",
        net_sales: newSuperAudit.netSales,
        inventory_closing_value: newSuperAudit.inventoryClosingValue,
        payload: { lines },
      });
    } catch {
      toast.error("Failed to save audit to server");
      return;
    }

    const updated = [newSuperAudit, ...superAudits];
    setSuperAudits(updated);
    setSelectedAuditId(newSuperAudit.id);
    toast.success("Super stock audit approved & saved to PostgreSQL");
  };

  return (
    <div className="space-y-4 pb-12">
      {/* Top Bar with Back Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
        <button
          onClick={() => navigate("/dashboard")}
          className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white text-xs font-semibold rounded shadow-sm transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>

        {superAudits.length === 0 ? (
          canPhysicalApprove ? (
            <button
              onClick={handleApproveSampleSuperAudit}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white text-xs font-semibold rounded shadow-sm transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Approve Current Stock Audit
            </button>
          ) : null
        ) : (
          <span className="text-xs text-slate-500 font-medium">
            Approved by: <b className="text-slate-800">{auditorName}</b>
          </span>
        )}
      </div>

      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#0f2d59]">Physical Stocks</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          {activeAudit
            ? `SKU-wise physical stock from the Super Stock Audit approved on ${activeAudit.date} ${activeAudit.time} by ${activeAudit.auditor}.`
            : "SKU-wise physical stock from the approved Super Stock Audit."}
        </p>
      </div>

      {/* Search Input */}
      <div className="relative bg-white p-2.5 rounded-lg border border-slate-200 shadow-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-5 top-4" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search in this page..."
          className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded text-xs text-slate-800 focus:ring-1 focus:ring-blue-500"
        />
      </div>

      {/* Audit Picker */}
      <div className="flex items-center gap-2 bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
        <label className="text-xs font-bold text-slate-700 whitespace-nowrap">Audit</label>
        <select
          value={selectedAuditId}
          onChange={(e) => setSelectedAuditId(e.target.value)}
          className="border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-800 focus:ring-1 focus:ring-blue-500"
        >
          <option value="">Live Railway DB Stock ({skus.length} SKU)</option>
          {superAudits.map((a) => (
            <option key={a.id} value={a.id}>
              {a.date} {a.time} · Approved · {a.lines.length} SKU
            </option>
          ))}
        </select>
      </div>

      {/* Main Content Area */}
      {filteredLines.length === 0 && superAudits.length === 0 ? (
        <div className="bg-white rounded-lg border border-slate-200 p-8 text-center shadow-sm">
          <p className="text-sm font-medium text-slate-500">No super stock audit approved yet.</p>
          <p className="text-xs text-slate-400 mt-1">
            Super stock audits require Owner approval in Daily Stock Audit before physical stock replaces closing
            stock.
          </p>
          {canPhysicalApprove && (
            <button
              onClick={handleApproveSampleSuperAudit}
              className="mt-4 px-4 py-1.5 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white rounded text-xs font-semibold shadow-sm transition inline-flex items-center gap-1.5"
            >
              <CheckCircle className="w-3.5 h-3.5" />
              Simulate Approve Super Stock Audit
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto max-h-[440px] overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#1e40af] text-white uppercase text-[10px] tracking-wider font-semibold sticky top-0 z-10 shadow-xs">
                <tr>
                  <th className="py-2.5 px-2.5 border-r border-blue-700/50 w-10 text-center">Sl</th>
                  <th className="py-2.5 px-3 border-r border-blue-700/50 min-w-[200px]">SKU Name</th>
                  <th className="py-2.5 px-2.5 border-r border-blue-700/50">SKU Code</th>
                  <th className="py-2.5 px-2.5 border-r border-blue-700/50">Category</th>
                  <th className="py-2.5 px-2 border-r border-blue-700/50 text-right">Closing Stock</th>
                  <th className="py-2.5 px-2 border-r border-blue-700/50 text-right">Physical Stock</th>
                  <th className="py-2.5 px-2 border-r border-blue-700/50 text-right">Difference</th>
                  <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-right">GRN Price</th>
                  <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-right">Physical Value</th>
                  <th className="py-2.5 px-2 text-right">Stock Now</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {filteredLines.map((l, idx) => {
                  const s = skus.find((item) => item.id === l.skuId);
                  const stockNow = s ? s.closing : l.phys;
                  const pv = l.phys * l.grn;

                  return (
                    <tr key={l.skuId} className="hover:bg-blue-50/40 transition">
                      <td className="py-2 px-2.5 border-r border-slate-100 text-center text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 font-medium text-slate-900">
                        {l.name}
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 text-slate-500 font-mono text-[11px]">
                        {l.code}
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 text-slate-600">{l.category}</td>
                      <td className="py-2 px-2 border-r border-slate-100 text-right">{l.closing}</td>
                      <td className="py-2 px-2 border-r border-slate-100 text-right font-bold text-slate-900">
                        {l.phys}
                      </td>
                      <td
                        className={`py-2 px-2 border-r border-slate-100 text-right font-bold ${
                          l.diff < 0 ? "text-rose-600" : l.diff > 0 ? "text-emerald-700" : "text-slate-500"
                        }`}
                      >
                        {l.diff > 0 ? `+${l.diff}` : l.diff}
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 text-right whitespace-nowrap">
                        ₹{l.grn.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 text-right font-medium whitespace-nowrap">
                        ₹{pv.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-emerald-700">{stockNow}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
