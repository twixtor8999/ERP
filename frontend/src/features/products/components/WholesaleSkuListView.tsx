import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, Plus, Search, Edit3, Scissors, Upload, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { fileToCompressedDataUrl } from "@/lib/utilities/imageUpload";
import { useAuthStore } from "@/stores/auth.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { PRODUCT_ACTION_CODES } from "@/features/roles/constants";
import {
  getStoredSkuProducts,
  saveStoredSkuProducts,
  type SkuProduct,
} from "../data/mockProducts";

export function WholesaleSkuListView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canSaveSku = hasActionPermission(currentUser, PRODUCT_ACTION_CODES.SAVE_SKU);
  const canExportSkus = hasActionPermission(currentUser, PRODUCT_ACTION_CODES.LIST_EXPORT);
  const [skus, setSkus] = useState<SkuProduct[]>(() => getStoredSkuProducts());
  const backendIdByNumRef = useRef<Map<number, string>>(new Map());

  const loadProductsFromApi = useCallback(() => {
    let cancelled = false;
    apiClient
      .get<any[]>("/api/v1/admin/products")
      .then((res) => {
        if (cancelled || !Array.isArray(res.data) || res.data.length === 0) return;
        const mapped: SkuProduct[] = [];
        res.data.forEach((p: any, idx: number) => {
          const v = Array.isArray(p.variants) && p.variants.length > 0 ? p.variants[0] : null;
          const stock = Number(v?.stock_on_hand ?? p.stock_on_hand ?? 0);
          const rawGst = Number(p.tax_rate ?? 5);
          const gst = rawGst > 100 ? rawGst / 100 : rawGst;
          const numId = Number(String(p.id).replace(/\D/g, "").slice(0, 12)) || idx + 1;
          if (p.id) backendIdByNumRef.current.set(numId, String(p.id));
          const rawDisplay = String(p.display_name || p.name || "");
          const knMatch = rawDisplay.match(/^(.*?)\s*\(([^()]*[\u0C80-\u0CFF][^()]*)\)\s*$/);
          const cleanName = knMatch ? (knMatch[1] ?? "").trim() : rawDisplay;
          const extractedKn = p.kannada_name || p.name_kn || (knMatch ? (knMatch[2] ?? "").trim() : undefined);
          mapped.push({
            id: numId,
            name: cleanName,
            kannadaName: extractedKn || undefined,
            code: v?.sku || p.code || `SKU-${idx + 1}`,
            category: p.category || "General",
            hsn: p.hsn_code || "",
            gst,
            cost: Number(v?.cost_price ?? p.cost_price ?? 0),
            price: Number(v?.selling_price ?? p.selling_price ?? 0),
            mrp: Number(v?.mrp ?? p.mrp ?? 0),
            stock: Math.max(0, stock),
            min: Number(p.min_stock ?? 0) || 0,
            status: p.is_active === false || stock <= 0 ? "Inactive" : "Active",
            added: String(p.last_received_at || p.created_at || new Date().toISOString()).slice(0, 10),
            image: p.image_url || undefined,
          });
        });
        setSkus(mapped);
        saveStoredSkuProducts(mapped);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return loadProductsFromApi();
  }, [loadProductsFromApi]);
  const [filterMode, setFilterMode] = useState<"active" | "inactive" | "all">("active");
  const [searchQuery, setSearchQuery] = useState("");
  const [unitIncentives, setUnitIncentives] = useState<Record<string, number>>({});

  const handleIncentiveChange = (skuKey: string, val: string) => {
    const num = Math.max(0, Number(val) || 0);
    setUnitIncentives((prev) => ({ ...prev, [skuKey]: num }));
  };

  // Edit Modal State
  const [editingSku, setEditingSku] = useState<SkuProduct | null>(null);
  const [editName, setEditName] = useState("");
  const [editKannadaName, setEditKannadaName] = useState("");
  const [editHsn, setEditHsn] = useState("");
  const [editGst, setEditGst] = useState("5");
  const [editPrice, setEditPrice] = useState("");
  const [editCost, setEditCost] = useState("");
  const [editMin, setEditMin] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editMrp, setEditMrp] = useState("");
  const [editStock, setEditStock] = useState("");
  const [editImage, setEditImage] = useState<string | undefined>(undefined);
  const [editImageName, setEditImageName] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const categoryOptions = useMemo(
    () => Array.from(new Set(skus.map((s) => s.category).filter((c) => c && c !== "General"))).sort(),
    [skus]
  );

  const activeCount = useMemo(() => skus.filter((s) => s.stock > 0).length, [skus]);
  const inactiveCount = useMemo(() => skus.filter((s) => s.stock <= 0).length, [skus]);

  const filteredSkus = useMemo(() => {
    return skus.filter((s) => {
      if (filterMode === "active" && s.stock <= 0) return false;
      if (filterMode === "inactive" && s.stock > 0) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          s.name.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q) ||
          s.hsn.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [skus, filterMode, searchQuery]);

  const handleToggleStatus = async (skuId: number) => {
    const target = skus.find((s) => s.id === skuId);
    if (!target) return;
    const newStatus: "Active" | "Inactive" = target.status === "Active" ? "Inactive" : "Active";
    const apiId = backendIdByNumRef.current.get(skuId) || String(skuId);
    try {
      await apiClient.put(`/api/v1/admin/products/${apiId}`, {
        is_active: newStatus === "Active",
      });
      const updated = skus.map((s) => (s.id === skuId ? { ...s, status: newStatus } : s));
      setSkus(updated);
      saveStoredSkuProducts(updated);
      toast.success(`${target.name} marked as ${newStatus}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to update SKU status on server");
    }
  };

  const handleDelete = async (skuId: number, skuName: string) => {
    if (!confirm(`Delete SKU "${skuName}"?`)) return;
    const apiId = backendIdByNumRef.current.get(skuId) || String(skuId);
    try {
      await apiClient.delete(`/api/v1/admin/products/${apiId}`);
      const updated = skus.filter((s) => s.id !== skuId);
      setSkus(updated);
      saveStoredSkuProducts(updated);
      toast.success(`SKU "${skuName}" deleted`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to delete SKU on server");
    }
  };

  const handleOpenEdit = (sku: SkuProduct) => {
    setEditingSku(sku);
    setEditName(sku.name);
    setEditKannadaName(sku.kannadaName || "");
    setEditHsn(sku.hsn || "");
    setEditGst(String(sku.gst ?? 5));
    setEditPrice(String(sku.price));
    setEditCost(String(sku.cost));
    setEditMin(String(sku.min || 0));
    setEditCategory(sku.category && sku.category !== "General" ? sku.category : "");
    setEditMrp(sku.mrp ? String(sku.mrp) : "");
    setEditStock(String(sku.stock ?? 0));
    setEditImage(sku.image);
    setEditImageName("");
  };

  const handleEditImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setEditImage(await fileToCompressedDataUrl(file));
      setEditImageName(file.name);
    } catch (err: any) {
      toast.error(err?.message || "Could not use this image");
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSku || isSavingEdit) return;

    const p = parseFloat(editPrice) || 0;
    const c = parseFloat(editCost) || 0;
    const m = Math.max(0, parseInt(editMin) || 0);
    const g = Number.isFinite(parseInt(editGst, 10)) ? parseInt(editGst, 10) : 0;
    const mrpNum = editMrp.trim() ? parseFloat(editMrp) : NaN;
    const newStock = parseFloat(editStock);
    const trimmedName = editName.trim();
    const trimmedKn = editKannadaName.trim();
    const trimmedCat = editCategory.trim();

    if (p <= 0 || c <= 0) {
      toast.error("Enter a valid GRN price and selling rate");
      return;
    }
    if (Number.isFinite(mrpNum) && mrpNum < p) {
      toast.error("MRP cannot be lower than the selling rate");
      return;
    }
    if (!Number.isFinite(newStock) || newStock < 0) {
      toast.error("Stock cannot be negative");
      return;
    }
    const stockDelta = Math.round((newStock - (editingSku.stock || 0)) * 10000) / 10000;

    const apiId = backendIdByNumRef.current.get(editingSku.id) || String(editingSku.id);
    setIsSavingEdit(true);
    try {
      await apiClient.put(`/api/v1/admin/products/${apiId}`, {
        name: trimmedName,
        kannada_name: trimmedKn,
        hsn_code: editHsn,
        tax_rate: g,
        selling_price: p,
        cost_price: c,
        min_stock: m,
        ...(trimmedCat ? { category_name: trimmedCat } : {}),
        ...(Number.isFinite(mrpNum) ? { mrp: mrpNum } : {}),
        ...(stockDelta !== 0 ? { stock_adjustment: stockDelta } : {}),
        ...(editImage && editImage !== editingSku.image ? { image_url: editImage } : {}),
      });
      const updated = skus.map((s) =>
        s.id === editingSku.id
          ? {
              ...s,
              name: trimmedName,
              kannadaName: trimmedKn || undefined,
              category: trimmedCat || s.category,
              hsn: editHsn,
              gst: g,
              price: p,
              cost: c,
              mrp: Number.isFinite(mrpNum) ? mrpNum : Math.max(s.mrp || 0, p),
              stock: newStock,
              min: m,
              image: editImage,
            }
          : s
      );
      setSkus(updated);
      saveStoredSkuProducts(updated);
      if (stockDelta !== 0) window.dispatchEvent(new Event("inventory_updated"));
      toast.success(`SKU ${trimmedName} updated successfully`);
      setEditingSku(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to update SKU on server");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleExport = () => {
    if (filteredSkus.length === 0) {
      toast.error("No SKUs to export");
      return;
    }
    const csvRows = [
      [
        "SKU Name",
        "Category",
        "Status",
        "GRN Price (incl. GST)",
        "Selling Price (incl. GST)",
        "Margin (₹ / unit)",
        "Margin %",
        "HSN",
        "GST %",
        "Current Stock",
        "Min Stock",
      ],
      ...filteredSkus.map((s) => {
        const margin = s.price - s.cost;
        const marginPc = s.price > 0 ? ((margin / s.price) * 100).toFixed(1) + "%" : "0%";
        return [
          s.name,
          s.category,
          s.status,
          s.cost,
          s.price,
          margin.toFixed(2),
          marginPc,
          s.hsn,
          s.gst + "%",
          s.stock,
          s.min,
        ];
      }),
    ];

    const csvContent = "data:text/csv;charset=utf-8," + csvRows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `SKU_List_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("SKU list exported");
  };

  const editLabelCls = "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5";
  const editInputCls =
    "w-full bg-white border border-slate-300 rounded-lg px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500 focus:outline-none font-medium";

  // Dedicated 2nd Page: Edit SKU (0 overlay modals)
  if (editingSku) {
    return (
      <div className="p-4 md:p-6 space-y-5 max-w-4xl mx-auto font-sans antialiased text-slate-800 animate-in fade-in duration-150 pb-16">
        <div className="flex items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <button
            type="button"
            onClick={() => setEditingSku(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md transition-colors shadow-sm cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to SKU List
          </button>
          <span className="text-xs text-slate-500 font-mono">SKU ID: {editingSku.id}</span>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="bg-[#0f2d59] px-6 py-4 text-white flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold tracking-tight">Edit SKU – {editingSku.name}</h2>
              <p className="text-xs text-slate-300 mt-0.5">
                Update product specifications, tax rates, GRN cost, and selling price
              </p>
            </div>
            <span className="px-2.5 py-1 text-xs font-bold bg-white/20 rounded-md font-mono">
              {editingSku.code || "SKU"}
            </span>
          </div>

          <form onSubmit={handleSaveEdit} className="p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={editLabelCls}>
                  SKU Name <span className="text-rose-500">*</span>
                </label>
                <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className={editInputCls} />
              </div>
              <div>
                <label className={editLabelCls}>Kannada Name (ಕನ್ನಡ ಹೆಸರು)</label>
                <input
                  type="text"
                  value={editKannadaName}
                  onChange={(e) => setEditKannadaName(e.target.value)}
                  placeholder="Optional Kannada name"
                  className={editInputCls}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={editLabelCls}>SKU Image (shows in cart)</label>
                <div className="flex items-center gap-3">
                  {editImage ? (
                    <img src={editImage} alt="SKU" className="w-12 h-12 rounded-md object-cover border border-slate-300 bg-white" />
                  ) : (
                    <div className="w-12 h-12 rounded-md border border-dashed border-slate-300 bg-slate-50" />
                  )}
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-800 rounded-lg text-xs font-semibold border border-slate-300 transition">
                    <Upload className="w-3.5 h-3.5" />
                    {editImage ? "Change Image" : "Choose Image"}
                    <input type="file" accept="image/*" onChange={handleEditImageChange} className="hidden" />
                  </label>
                  <span className="text-xs text-slate-600 truncate max-w-[140px]">{editImageName}</span>
                </div>
              </div>
              <div>
                <label className={editLabelCls}>Category</label>
                <input
                  list="edit-sku-categories"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  placeholder="Pick or type a category"
                  className={editInputCls}
                />
                <datalist id="edit-sku-categories">
                  {categoryOptions.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={editLabelCls}>HSN Code</label>
                <input type="text" value={editHsn} onChange={(e) => setEditHsn(e.target.value)} className={`${editInputCls} font-mono`} />
              </div>
              <div>
                <label className={editLabelCls}>GST Rate (%)</label>
                <select value={editGst} onChange={(e) => setEditGst(e.target.value)} className={editInputCls}>
                  {[0, 3, 5, 12, 18, 28, 40].map((g) => (
                    <option key={g} value={g}>
                      {g}% GST
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className={editLabelCls}>
                  GRN Price (incl. GST) <span className="text-rose-500">*</span>
                </label>
                <input type="number" step="any" min="0" required value={editCost} onChange={(e) => setEditCost(e.target.value)} className={`${editInputCls} font-mono`} />
              </div>
              <div>
                <label className={editLabelCls}>
                  Selling Rate (incl. GST) <span className="text-rose-500">*</span>
                </label>
                <input type="number" step="any" min="0" required value={editPrice} onChange={(e) => setEditPrice(e.target.value)} className={`${editInputCls} font-mono font-bold text-blue-700`} />
              </div>
              <div>
                <label className={editLabelCls}>MRP</label>
                <input type="number" step="any" min="0" value={editMrp} onChange={(e) => setEditMrp(e.target.value)} placeholder="Enter MRP" className={`${editInputCls} font-mono`} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={editLabelCls}>Current Stock</label>
                <input type="number" step="any" min="0" value={editStock} onChange={(e) => setEditStock(e.target.value)} className={`${editInputCls} font-mono`} />
                <p className="text-[11px] text-slate-500 mt-1">Changing this records an audited stock adjustment.</p>
              </div>
              <div>
                <label className={editLabelCls}>Minimum Stock Alert</label>
                <input type="number" min="0" value={editMin} onChange={(e) => setEditMin(e.target.value)} className={`${editInputCls} font-mono`} />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingSku(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-5 py-2 bg-[#0f2d59] hover:bg-[#1a3d6d] disabled:opacity-60 text-white rounded-lg text-xs font-bold transition shadow-sm cursor-pointer"
              >
                {isSavingEdit ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-12">
      {/* Top Bar with Back and Export */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
        <button
          onClick={() => navigate("/dashboard")}
          className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white text-xs font-semibold rounded shadow-sm transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={() => navigate("/stock-split?tab=add")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded shadow-sm transition cursor-pointer"
            title="Open Stock Split module"
          >
            <Scissors className="w-3.5 h-3.5" />
            Stock Split
          </button>
          {canExportSkus && (
          <button
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white text-xs font-semibold rounded shadow-sm transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
          )}
        </div>
      </div>

      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#0f2d59]">SKU List</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          All items, A to Z. GRN price and selling price both include GST. Margin % = (selling price − GRN
          price) ÷ selling price. GST % and HSN as per your SKU file.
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

      {/* Filter Tabs & Create SKU Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Active (stock) */}
          <button
            onClick={() => setFilterMode("active")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
              filterMode === "active"
                ? "bg-[#1d4ed8] text-white border-[#1d4ed8]"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block"></span>
            Active (stock) <b>{activeCount}</b>
          </button>

          {/* Inactive (no stock) */}
          <button
            onClick={() => setFilterMode("inactive")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
              filterMode === "inactive"
                ? "bg-[#1d4ed8] text-white border-[#1d4ed8]"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-slate-300 inline-block"></span>
            Inactive (no stock) <b>{inactiveCount}</b>
          </button>

          {/* All */}
          <button
            onClick={() => setFilterMode("all")}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
              filterMode === "all"
                ? "bg-[#1d4ed8] text-white border-[#1d4ed8]"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            All <b>{skus.length}</b>
          </button>
        </div>

        {canSaveSku && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate("/products?tab=bulk-add")}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white hover:bg-slate-50 text-[#0f2d59] border border-[#0f2d59]/30 text-xs font-semibold rounded-lg shadow-xs transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Bulk Add
          </button>
          <button
            onClick={() => navigate("/products?tab=create")}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 bg-[#0f2d59] hover:bg-[#1a3d6d] text-white text-xs font-semibold rounded-lg shadow-sm transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Create new SKU
          </button>
        </div>
        )}
      </div>

      {/* Main Table with 7-8 visible rows internal scroll */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto max-h-[440px] overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#1e40af] text-white uppercase text-[10px] tracking-wider font-semibold sticky top-0 z-10 shadow-xs">
              <tr>
                <th className="py-2.5 px-3 border-r border-blue-700/50 min-w-[220px]">SKU Name</th>
                <th className="py-2.5 px-3 border-r border-blue-700/50 text-center w-28">Status</th>
                <th className="py-2.5 px-3 border-r border-blue-700/50 min-w-[180px]">Category</th>
                <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-right">
                  GRN Price
                  <div className="text-[9px] font-normal lowercase">incl. GST</div>
                </th>
                <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-right">
                  Selling Price
                  <div className="text-[9px] font-normal lowercase">incl. GST</div>
                </th>
                <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-center">HSN</th>
                <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-center">GST</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right">Stock</th>
                <th className="py-2.5 px-2 border-r border-blue-700/50 text-right">Min</th>
                <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-right">
                  Margin
                  <div className="text-[9px] font-normal">per unit (₹)</div>
                </th>
                <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-right">Margin %</th>
                <th className="py-2.5 px-2.5 border-r border-blue-700/50 text-center">Incentive ₹ / unit</th>
                <th className="py-2.5 px-2.5 text-center w-36">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {filteredSkus.length === 0 ? (
                <tr>
                  <td colSpan={13} className="py-10 text-center text-slate-400">
                    No SKUs found.
                  </td>
                </tr>
              ) : (
                filteredSkus.map((s) => {
                  const margin = s.price - s.cost;
                  const marginPc = s.price > 0 ? (margin / s.price) * 100 : 0;
                  const isActive = s.status === "Active";

                  return (
                    <tr key={s.id} className="hover:bg-blue-50/40 transition">
                      <td className="py-2 px-3 border-r border-slate-100 font-semibold text-slate-900">
                        {s.name}
                        {s.kannadaName && (
                          <span className="block text-[11px] text-slate-400 font-normal">
                            {s.kannadaName}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {s.status}
                        </span>
                        <button
                          onClick={() => handleToggleStatus(s.id)}
                          className="block mx-auto mt-1 text-[10px] text-blue-600 hover:text-blue-800 font-semibold underline"
                        >
                          {isActive ? "Make Inactive" : "Make Active"}
                        </button>
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 text-slate-600">
                        {s.category}
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 text-right font-medium text-slate-800 whitespace-nowrap">
                        ₹{s.cost.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 text-right font-semibold text-slate-900 whitespace-nowrap">
                        ₹{s.price.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 text-center font-mono text-slate-500">
                        {s.hsn || "—"}
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 text-center">
                        {s.gst}%
                      </td>
                      <td className="py-2 px-2 border-r border-slate-100 text-right font-bold text-slate-800">
                        {s.stock}
                      </td>
                      <td className="py-2 px-2 border-r border-slate-100 text-right text-slate-500">
                        {s.min}
                      </td>
                      <td
                        className={`py-2 px-2.5 border-r border-slate-100 text-right font-mono font-semibold ${
                          margin <= 0 ? "text-rose-600" : "text-slate-800"
                        }`}
                      >
                        {Number(margin.toFixed(2)).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                      </td>
                      <td
                        className={`py-2 px-2.5 border-r border-slate-100 text-right font-bold ${
                          marginPc <= 0 ? "text-rose-600" : "text-emerald-700"
                        }`}
                      >
                        {marginPc.toFixed(1)}%
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 text-center">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={unitIncentives[s.code || s.name] ?? 0}
                          onChange={(e) => handleIncentiveChange(s.code || s.name, e.target.value)}
                          className="w-16 px-2 py-1 text-xs border border-slate-300 rounded font-mono text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </td>
                      <td className="py-2 px-2.5 text-center">
                        <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
                          {canSaveSku && (
                          <button
                            onClick={() => handleOpenEdit(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-semibold border border-slate-300 transition cursor-pointer"
                            title="Edit SKU"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                          )}
                          <button
                            onClick={() => navigate(`/stock-split?tab=add&skuId=${s.id}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded text-xs font-semibold border border-amber-300 transition cursor-pointer"
                            title="Split bulk box/bag into packets/pieces"
                          >
                            <Scissors className="w-3 h-3" />
                            Add Split
                          </button>
                          {canSaveSku && (
                          <button
                            onClick={() => handleDelete(s.id, s.name)}
                            className="inline-flex items-center gap-1 px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded text-xs font-semibold border border-rose-300 transition cursor-pointer"
                            title="Delete SKU"
                          >
                            <Trash2 className="w-3 h-3" />
                            Delete
                          </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* End of SKU Table */}
    </div>
  );
}
