import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { useBranchStore } from "@/stores/branch.store";

export interface BulkSkuDraftRow {
  name: string;
  category: string;
  cost_price: string;
  selling_price: string;
  hsn: string;
  gst: string;
  stock: string;
}

const emptyRow = (): BulkSkuDraftRow => ({
  name: "",
  category: "",
  cost_price: "",
  selling_price: "",
  hsn: "",
  gst: "5",
  stock: "0",
});

export function WholesaleBulkAddSkuView() {
  const navigate = useNavigate();
  const { activeBranch } = useBranchStore();
  const isSecondaryBranch = Boolean(activeBranch && !activeBranch.isHeadquarters && activeBranch.code !== "HQ-01");
  const [rows, setRows] = useState<BulkSkuDraftRow[]>(() => [
    emptyRow(),
    emptyRow(),
    emptyRow(),
    emptyRow(),
    emptyRow(),
  ]);
  const [saving, setSaving] = useState(false);

  const updateCell = (idx: number, field: keyof BulkSkuDraftRow, value: string) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: value } : r)));
  };

  const removeRow = (idx: number) => {
    setRows((prev) => (prev.length <= 1 ? [emptyRow()] : prev.filter((_, i) => i !== idx)));
  };

  const handleDownloadSample = () => {
    const csv = [
      "SKU Name,Category,GRN Price,Selling Price,HSN,GST %,Stock",
      "Example Oil 1L Pouch,Edible Oils,120,135,1512,5,50",
      "Example Sugar 50Kg Bag,Sugar,2100,2250,1701,5,20",
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "bulk_sku_template.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = (await file.text()).replace(/^\uFEFF/, "");
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        toast.error("CSV file is empty");
        return;
      }
      const splitCsvLine = (line: string): string[] => {
        const out: string[] = [];
        let cur = "";
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
              cur += '"';
              i++;
            } else {
              inQuotes = !inQuotes;
            }
          } else if (ch === "," && !inQuotes) {
            out.push(cur.trim());
            cur = "";
          } else {
            cur += ch;
          }
        }
        out.push(cur.trim());
        return out;
      };
      const cleanNum = (v: string | undefined, fallback = "0"): string => {
        const s = (v || "").replace(/[₹,%]/g, "").trim();
        return s || fallback;
      };

      const firstCols = splitCsvLine(lines[0]).map((c) => c.toLowerCase().replace(/\s+/g, " "));
      const findCol = (aliases: string[]): number =>
        firstCols.findIndex((h) => aliases.some((a) => h === a || h.startsWith(`${a} `)));

      const idxName = findCol(["sku name", "sku", "name", "item name", "product name"]);
      const hasHeader = idxName >= 0;
      const idxCat = hasHeader ? findCol(["category", "main category"]) : 1;
      const idxCost = hasHeader ? findCol(["grn price", "cost price", "cost"]) : 2;
      const idxSell = hasHeader ? findCol(["selling price", "price", "rate"]) : 3;
      const idxHsn = hasHeader ? findCol(["hsn", "hsn code"]) : 4;
      const idxGst = hasHeader ? findCol(["gst %", "gst", "gst rate"]) : 5;
      const idxStock = hasHeader ? findCol(["stock", "qty", "opening stock"]) : 6;

      const parsed: BulkSkuDraftRow[] = [];
      lines.forEach((line, i) => {
        if (hasHeader && i === 0) return;
        const cols = splitCsvLine(line);
        const name = (cols[hasHeader ? idxName : 0] || "").trim();
        if (!name || name.toLowerCase() === "total") return;
        parsed.push({
          name,
          category: idxCat >= 0 ? cols[idxCat] || "" : "",
          cost_price: idxCost >= 0 ? cleanNum(cols[idxCost], "0") : "0",
          selling_price: idxSell >= 0 ? cleanNum(cols[idxSell], "0") : "0",
          hsn: idxHsn >= 0 ? cols[idxHsn] || "" : "",
          gst: idxGst >= 0 ? cleanNum(cols[idxGst], "5") : "5",
          stock: isSecondaryBranch ? "0" : idxStock >= 0 ? cleanNum(cols[idxStock], "0") : "0",
        });
      });
      if (parsed.length === 0) {
        toast.error("No valid SKU rows found in CSV");
        return;
      }
      setRows(parsed);
      toast.success(`Loaded ${parsed.length} rows from CSV`);
    } catch {
      toast.error("Could not read CSV file");
    }
  };

  const handleSaveAll = async () => {
    const validRows = rows.filter((r) => r.name.trim() !== "");
    if (validRows.length === 0) {
      toast.error("Enter at least one SKU Name");
      return;
    }
    if (!isSecondaryBranch) {
      const invalidPrice = validRows.find((r) => !(Number(r.selling_price) > 0));
      if (invalidPrice) {
        toast.error(`Enter Selling Price > 0 for "${invalidPrice.name}"`);
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        rows: validRows.map((r) => ({
          name: r.name.trim(),
          category: r.category.trim() || undefined,
          cost_price: Number(r.cost_price) || 0,
          selling_price: Math.max(0, Number(r.selling_price) || 0),
          hsn: r.hsn.trim() || undefined,
          gst: Number(r.gst) || 5,
          stock: isSecondaryBranch ? 0 : Number(r.stock) || 0,
        })),
      };
      const res = await apiClient.post<{
        message?: string;
        created?: number;
        updated?: number;
      }>("/api/v1/admin/products/import", payload);
      toast.success(
        res.data?.message ||
          `Imported ${res.data?.created ?? validRows.length} SKUs`
      );
      navigate("/products?tab=list");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to bulk add SKUs");
    } finally {
      setSaving(false);
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.name.toLowerCase().endsWith(".csv")) {
      const dt = new DataTransfer();
      dt.items.add(file);
      await handleCsvUpload({ target: { files: dt.files, value: "" } } as unknown as React.ChangeEvent<HTMLInputElement>);
      return;
    }
    setSaving(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiClient.post<{ message?: string; created?: number; updated?: number }>(
        "/api/v1/admin/products/import-excel",
        formData,
        { headers: { "Content-Type": "multipart/form-data" } }
      );
      toast.success(res.data?.message || `Imported ${res.data?.created || 0} SKUs`);
      navigate("/products?tab=list");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to import SKU Excel file");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/products?tab=list")}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#132038] hover:bg-[#1c2e4f] text-white text-xs font-bold shadow-xs transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Bulk Add SKUs</h1>
            <p className="text-xs text-slate-500">
              Add multiple SKUs in the table below or upload a CSV file
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSecondaryBranch && (
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Import Excel (.xlsx)
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleExcelUpload}
              />
            </label>
          )}
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-blue-600" />
            Upload CSV
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleCsvUpload}
            />
          </label>
          <button
            type="button"
            onClick={handleDownloadSample}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" />
            Sample CSV
          </button>
          <button
            type="button"
            onClick={() => setRows((prev) => [...prev, emptyRow()])}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 hover:bg-blue-100 text-xs font-bold text-blue-700 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Row
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[#1e40af] text-white font-bold">
                <th className="py-2.5 px-3 w-10 text-center">#</th>
                <th className="py-2.5 px-2 min-w-[220px]">SKU Name *</th>
                <th className="py-2.5 px-2 min-w-[150px]">Category</th>
                <th className="py-2.5 px-2 w-28">GRN Price</th>
                <th className="py-2.5 px-2 w-28">Selling Price *</th>
                <th className="py-2.5 px-2 w-28">HSN</th>
                <th className="py-2.5 px-2 w-20">GST %</th>
                <th className="py-2.5 px-2 w-24">Stock</th>
                <th className="py-2.5 px-2 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, idx) => (
                <tr key={idx} className="hover:bg-slate-50/60">
                  <td className="py-2 px-3 text-center text-slate-400 font-mono">
                    {idx + 1}
                  </td>
                  <td className="py-2 px-1.5">
                    <input
                      type="text"
                      value={r.name}
                      onChange={(e) => updateCell(idx, "name", e.target.value)}
                      placeholder="e.g. Sunpure Oil 1L"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-2 px-1.5">
                    <input
                      type="text"
                      value={r.category}
                      onChange={(e) => updateCell(idx, "category", e.target.value)}
                      placeholder="General"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-2 px-1.5">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={r.cost_price}
                      onChange={(e) => updateCell(idx, "cost_price", e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-2 px-1.5">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={r.selling_price}
                      onChange={(e) => updateCell(idx, "selling_price", e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-2 px-1.5">
                    <input
                      type="text"
                      value={r.hsn}
                      onChange={(e) => updateCell(idx, "hsn", e.target.value)}
                      placeholder="HSN"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-2 px-1.5">
                    <input
                      type="number"
                      min={0}
                      value={r.gst}
                      onChange={(e) => updateCell(idx, "gst", e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-2 px-1.5">
                    <input
                      type="number"
                      min={0}
                      value={r.stock}
                      onChange={(e) => updateCell(idx, "stock", e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-2 px-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => removeRow(idx)}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Remove row"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => navigate("/products?tab=list")}
            className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#0f2d59] hover:bg-slate-900 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {saving ? "Saving..." : "Save All SKUs"}
          </button>
        </div>
      </div>
    </div>
  );
}
