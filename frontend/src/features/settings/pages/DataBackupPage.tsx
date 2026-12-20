import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Database, FileSpreadsheet, FileJson, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { useBranchStore } from "@/stores/branch.store";
import { useAuthStore } from "@/stores/auth.store";
import { getIstDateString } from "@/lib/utilities/istTime";

export function DataBackupPage() {
  const navigate = useNavigate();
  const activeBranch = useBranchStore((s) => s.activeBranch);
  const user = useAuthStore((s) => s.user);
  const isSuperAdmin = ["super_admin", "business_owner"].includes((user?.role || "").toLowerCase());
  const [scope, setScope] = useState<"branch" | "all">("branch");
  const [downloading, setDownloading] = useState<"xlsx" | "json" | null>(null);

  const handleDownload = async (format: "xlsx" | "json") => {
    setDownloading(format);
    try {
      const res = await apiClient.get("/api/v1/admin/backup/export", {
        params: { format, scope: isSuperAdmin ? scope : "branch" },
        responseType: "blob",
      });
      const disp = String(res.headers?.["content-disposition"] || "");
      const match = disp.match(/filename="([^"]+)"/i);
      const fallbackName = `ERP_Backup_${getIstDateString()}.${format}`;
      const filename = match?.[1] || fallbackName;

      const blob = new Blob([res.data], {
        type:
          format === "xlsx"
            ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            : "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast.success(`Downloaded ${filename}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to download backup");
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-5 text-slate-800">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate("/dashboard")}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#1e40af] hover:bg-blue-800 rounded-md shadow-2xs transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
        <div>
          <h1 className="text-xl font-bold text-[#0f2d59] flex items-center gap-2">
            <Database className="w-5 h-5 text-blue-600" /> App Data Backup
          </h1>
          <p className="text-xs text-slate-500">
            Download a complete read-only copy of your store data to your computer (Railway also keeps daily automatic cloud backups).
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2 text-xs text-emerald-700 font-semibold">
            <ShieldCheck className="w-4 h-4" />
            Active Branch: {scope === "all" && isSuperAdmin ? "All Branches" : activeBranch?.name || "Main Branch"}
          </div>
          {isSuperAdmin && (
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setScope("branch")}
                className={`px-3 py-1 rounded-md font-semibold border transition cursor-pointer ${
                  scope === "branch"
                    ? "bg-[#0f2d59] text-white border-[#0f2d59]"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                Current Branch Only
              </button>
              <button
                type="button"
                onClick={() => setScope("all")}
                className={`px-3 py-1 rounded-md font-semibold border transition cursor-pointer ${
                  scope === "all"
                    ? "bg-[#0f2d59] text-white border-[#0f2d59]"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                All Branches
              </button>
            </div>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3 bg-slate-50/50">
            <div>
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                Excel Workbook (.xlsx)
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Multi-sheet Excel file with Customers, SKUs & Stock, Orders, Purchases, Expenses, and Settlements.
              </p>
            </div>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => handleDownload("xlsx")}
              className="w-full py-2 px-3 rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer"
            >
              {downloading === "xlsx" ? "Preparing Excel..." : "Download Excel Backup (.xlsx)"}
            </button>
          </div>

          <div className="border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3 bg-slate-50/50">
            <div>
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                <FileJson className="w-4 h-4 text-blue-600" />
                Full JSON Snapshot (.json)
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Complete structured JSON archive of all store records for long-term offline storage.
              </p>
            </div>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => handleDownload("json")}
              className="w-full py-2 px-3 rounded-md bg-[#0f2d59] hover:bg-slate-900 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer"
            >
              {downloading === "json" ? "Preparing JSON..." : "Download Full JSON (.json)"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
