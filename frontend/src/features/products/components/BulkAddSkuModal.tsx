import { useState } from "react";
import { Download, Loader2, Plus, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";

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

interface BulkAddSkuModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

export function BulkAddSkuModal({ open, onClose, onImported }: BulkAddSkuModalProps) {
  const [rows, setRows] = useState<BulkSkuDraftRow[]>(() => [
    emptyRow(),
    emptyRow(),
    emptyRow(),
  ]);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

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
    URL.revokeObjectURL(url);
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        toast.error("CSV file is empty");
        return;
      }
      const parsed: BulkSkuDraftRow[] = [];
      lines.forEach((line, i) => {
        const cols = line.split(",").map((c) => c.replace(/^"|"$/g, "").trim());
        if (i === 0 && cols[0]?.toLowerCase().includes("name")) return;
        if (!cols[0]) return;
        parsed.push({
          name: cols[0] || "",
          category: cols[1] || "",
          cost_price: cols[2] || "0",
          selling_price: cols[3] || "0",
          hsn: cols[4] || "",
          gst: cols[5] || "5",
          stock: cols[6] || "0",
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
    const invalidPrice = validRows.find((r) => !(Number(r.selling_price) > 0));
    if (invalidPrice) {
      toast.error(`Enter Selling Price > 0 for "${invalidPrice.name}"`);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        rows: validRows.map((r) => ({
          name: r.name.trim(),
          category: r.category.trim() || undefined,
          cost_price: Number(r.cost_price) || 0,
          selling_price: Number(r.selling_price),
          hsn: r.hsn.trim() || undefined,
          gst: Number(r.gst) || 5,
          stock: Number(r.stock) || 0,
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
      setRows([emptyRow(), emptyRow(), emptyRow()]);
      onImported();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to bulk add SKUs");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 bg-[#0f2d59] text-white flex items-center justify-between">
          <div>
            <h3 className="font-bold text-sm">Bulk Add SKUs</h3>
            <p className="text-[11px] text-slate-300">
              Add multiple SKUs in the table below or upload a CSV file
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer">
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              Sample CSV
            </button>
          </div>
          <button
            type="button"
            onClick={() => setRows((prev) => [...prev, emptyRow()])}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 hover:bg-blue-100 text-xs font-bold text-blue-700 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Row
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                <th className="py-2 px-2 w-8 text-center">#</th>
                <th className="py-2 px-2 min-w-[200px]">SKU Name *</th>
                <th className="py-2 px-2 min-w-[130px]">Category</th>
                <th className="py-2 px-2 w-24">GRN Price</th>
                <th className="py-2 px-2 w-28">Selling Price *</th>
                <th className="py-2 px-2 w-24">HSN</th>
                <th className="py-2 px-2 w-20">GST %</th>
                <th className="py-2 px-2 w-20">Stock</th>
                <th className="py-2 px-2 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, idx) => (
                <tr key={idx}>
                  <td className="py-1.5 px-2 text-center text-slate-400 font-mono">
                    {idx + 1}
                  </td>
                  <td className="py-1.5 px-1">
                    <input
                      type="text"
                      value={r.name}
                      onChange={(e) => updateCell(idx, "name", e.target.value)}
                      placeholder="e.g. Sunpure Oil 1L"
                      className="w-full px-2 py-1 border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-1.5 px-1">
                    <input
                      type="text"
                      value={r.category}
                      onChange={(e) => updateCell(idx, "category", e.target.value)}
                      placeholder="General"
                      className="w-full px-2 py-1 border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-1.5 px-1">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={r.cost_price}
                      onChange={(e) => updateCell(idx, "cost_price", e.target.value)}
                      placeholder="0"
                      className="w-full px-2 py-1 border border-slate-300 rounded text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-1.5 px-1">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={r.selling_price}
                      onChange={(e) => updateCell(idx, "selling_price", e.target.value)}
                      placeholder="0"
                      className="w-full px-2 py-1 border border-slate-300 rounded text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-1.5 px-1">
                    <input
                      type="text"
                      value={r.hsn}
                      onChange={(e) => updateCell(idx, "hsn", e.target.value)}
                      placeholder="HSN"
                      className="w-full px-2 py-1 border border-slate-300 rounded text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-1.5 px-1">
                    <input
                      type="number"
                      min={0}
                      value={r.gst}
                      onChange={(e) => updateCell(idx, "gst", e.target.value)}
                      className="w-full px-2 py-1 border border-slate-300 rounded text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-1.5 px-1">
                    <input
                      type="number"
                      min={0}
                      value={r.stock}
                      onChange={(e) => updateCell(idx, "stock", e.target.value)}
                      className="w-full px-2 py-1 border border-slate-300 rounded text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-1.5 px-1 text-center">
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

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0f2d59] hover:bg-slate-900 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {saving ? "Saving..." : "Save All SKUs"}
          </button>
        </div>
      </div>
    </div>
  );
}
