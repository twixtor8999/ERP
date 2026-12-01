import { HsnGstRecord } from '../types';

export const INITIAL_HSN_CODES: HsnGstRecord[] = [];

const STORAGE_KEY = 'erp_hsn_gst_master_matrix_v3';

export function getStoredHsnCodes(): HsnGstRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredHsnCodes(codes: HsnGstRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(codes));
  } catch (e) {
    console.error('Failed to save HSN codes', e);
  }
}

export function resolveGstForHsn(hsn: string, hsnList: HsnGstRecord[] = getStoredHsnCodes()): number {
  if (!hsn) return 5;
  const clean = hsn.replace(/[^0-9]/g, '');
  const sorted = [...hsnList].sort((a, b) => b.code.length - a.code.length);
  for (const item of sorted) {
    if (clean.startsWith(item.code)) {
      return item.gst;
    }
  }
  return 5;
}
