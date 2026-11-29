import type { SkuProduct } from "../data/mockProducts";

function norm(str?: string | null): string {
  if (!str) return "";
  return String(str).toLowerCase().replace(/[^a-z0-9]/g, "");
}

export interface GenericOrderItem {
  id?: string | number;
  product_name?: string;
  name?: string;
  sku?: string;
  code?: string;
  s?: string | number;
  skuId?: string | number;
  variant_id?: string | number;
  product_variant_id?: string | number;
  quantity?: number;
  q?: number;
  unit_price?: number;
  price?: number;
  p?: number;
  total_amount?: number;
  amount?: number;
  category?: string;
}

export interface SkuMatcher {
  match: (item: GenericOrderItem) => SkuProduct | null;
}

export function createSkuMatcher(skus: SkuProduct[]): SkuMatcher {
  const idMap = new Map<string, SkuProduct>();
  const codeNormMap = new Map<string, SkuProduct>();
  const digitSuffixList: Array<{ digits: string; sku: SkuProduct }> = [];
  const nameNormMap = new Map<string, SkuProduct>();
  const substringCandidates: Array<{
    nameNorm: string;
    kannadaNorm: string;
    sku: SkuProduct;
  }> = [];

  for (const s of skus) {
    if (s.id !== undefined && s.id !== null) {
      idMap.set(String(s.id), s);
    }

    const cNorm = norm(s.code);
    if (cNorm) {
      codeNormMap.set(cNorm, s);
      const digits = cNorm.replace(/[^0-9]/g, "");
      if (digits) {
        digitSuffixList.push({ digits, sku: s });
      }
    }

    const nNorm = norm(s.name);
    if (nNorm) {
      nameNormMap.set(nNorm, s);
    }

    const knNorm = norm(s.kannadaName);
    if (knNorm) {
      nameNormMap.set(knNorm, s);
    }

    substringCandidates.push({
      nameNorm: nNorm,
      kannadaNorm: knNorm,
      sku: s,
    });
  }

  return {
    match(item: GenericOrderItem): SkuProduct | null {
      // 1. Direct ID / SKU id match
      const rawId = item.s ?? item.skuId ?? item.product_variant_id ?? item.variant_id ?? item.id;
      if (rawId !== undefined && rawId !== null && rawId !== "") {
        const found = idMap.get(String(rawId));
        if (found) return found;
      }

      // 2. Code match
      const rawCode = item.sku ?? item.code;
      const cNorm = norm(rawCode);
      if (cNorm) {
        const found = codeNormMap.get(cNorm);
        if (found) return found;

        const digits = cNorm.replace(/[^0-9]/g, "");
        if (digits) {
          for (const cand of digitSuffixList) {
            if (cand.digits.endsWith(digits) || digits.endsWith(cand.digits)) {
              return cand.sku;
            }
          }
        }
      }

      // 3. Exact normalized name match (English or Kannada)
      const rawName = item.product_name ?? item.name;
      const nNorm = norm(rawName);
      if (nNorm) {
        const found = nameNormMap.get(nNorm);
        if (found) return found;
      }

      // 4. Substring containment match
      if (nNorm && nNorm.length >= 4) {
        for (const cand of substringCandidates) {
          if (
            (cand.nameNorm && (cand.nameNorm.includes(nNorm) || nNorm.includes(cand.nameNorm))) ||
            (cand.kannadaNorm && (cand.kannadaNorm.includes(nNorm) || nNorm.includes(cand.kannadaNorm)))
          ) {
            return cand.sku;
          }
        }
      }

      return null;
    },
  };
}
