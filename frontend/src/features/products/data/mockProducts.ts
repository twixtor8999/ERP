import { apiClient } from "@/lib/api/client";
import { fetchRealtimeInventory } from "@/lib/api/apiService";

export interface SkuProduct {
  id: number;
  name: string;
  kannadaName?: string;
  code: string;
  category: string;
  hsn: string;
  gst: number;
  cost: number; // GRN price (incl. GST)
  price: number; // Selling rate (incl. GST)
  mrp?: number;
  stock: number;
  min: number;
  status: "Active" | "Inactive";
  added: string; // date YYYY-MM-DD
  image?: string;
  variantId?: string; // backend product_variant id (batch margins, stock lookups)
}

export const INITIAL_SKUS: SkuProduct[] = [];

let _memProductSkus: SkuProduct[] = [];

export function getStoredSkus(): SkuProduct[] {
  return _memProductSkus;
}

export function saveStoredSkus(skus: SkuProduct[]): void {
  _memProductSkus = Array.isArray(skus) ? skus : [];
}

export function getStoredSkuProducts(): SkuProduct[] {
  return getStoredSkus();
}

export function saveStoredSkuProducts(skus: SkuProduct[]): void {
  saveStoredSkus(skus);
}

export function daysBetween(dateStr: string): number {
  if (!dateStr) return 0;
  const d = new Date(dateStr).getTime();
  const now = Date.now();
  const diffDays = Math.floor((now - d) / (1000 * 3600 * 24));
  return Math.max(0, diffDays);
}

/**
 * Fetch live SKUs from Railway PostgreSQL (/api/v1/admin/products + /inventory/realtime)
 * and cache them in _memProductSkus so all SKU tabs work on browser refresh.
 */
export async function fetchLiveSkuProducts(): Promise<SkuProduct[]> {
  const [prodRes, rtRows] = await Promise.all([
    apiClient.get<any[]>("/api/v1/admin/products"),
    fetchRealtimeInventory().catch(() => []),
  ]);

  const rtByVariantId = new Map<string, any>();
  const rtByName = new Map<string, any>();
  for (const r of rtRows) {
    if (r.variantId) rtByVariantId.set(String(r.variantId), r);
    if (r.name) rtByName.set(String(r.name).trim().toLowerCase(), r);
  }

  const list = Array.isArray(prodRes.data) ? prodRes.data : [];
  const mapped: SkuProduct[] = list.map((p: any, idx: number) => {
    const v = Array.isArray(p.variants) && p.variants.length > 0 ? p.variants[0] : null;
    const rt =
      (v?.id ? rtByVariantId.get(String(v.id)) : undefined) ||
      rtByName.get(String(p.display_name || p.name || "").trim().toLowerCase());
    const stock = rt
      ? Number(rt.closing ?? 0)
      : Number(p.stock ?? v?.stock_quantity ?? p.stock_quantity ?? 0);
    const gstRaw = p.gst_rate ?? p.tax_rate ?? 0;
    // Accept fraction (0.05), percent (5) or legacy double-multiplied (500) -> always percent
    const gstNum = Math.max(0, Number(gstRaw) || 0);
    const gst = gstNum > 100 ? gstNum / 100 : gstNum > 0 && gstNum < 1 ? Math.round(gstNum * 10000) / 100 : gstNum;
    // Aging = days since stock was last received (purchase / transfer / split), else SKU creation date
    const rawAdded = p.last_received_at || p.created_at || p.added || "";
    const added = rawAdded ? String(rawAdded).slice(0, 10) : new Date().toISOString().slice(0, 10);

    return {
      id: Number(String(p.id).replace(/\D/g, "").slice(0, 12)) || idx + 1,
      name: p.display_name || p.name || "Item",
      kannadaName: p.name_kn || p.kannada_name || undefined,
      code: v?.sku || p.code || `SKU-${idx + 1}`,
      category: rt?.category || p.category || "General",
      hsn: p.hsn_code || "",
      gst,
      cost: Number(rt?.cost ?? v?.cost_price ?? p.cost_price ?? 0),
      price: Number(rt?.price ?? v?.selling_price ?? p.selling_price ?? 0),
      mrp: Number(v?.mrp ?? p.mrp ?? 0),
      stock: Math.max(0, stock),
      min: Number(p.min_stock ?? rt?.minStock ?? 0) || 0,
      image: p.image_url || undefined,
      variantId: v?.id ? String(v.id) : undefined,
      status: p.is_active === false || stock <= 0 ? "Inactive" : "Active",
      added,
    };
  });

  if (mapped.length > 0) {
    saveStoredSkuProducts(mapped);
  }
  return mapped;
}
