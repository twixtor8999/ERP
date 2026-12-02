import { HsnGstRecord } from '../types';

export const INITIAL_HSN_CODES: HsnGstRecord[] = [];

let _memHsnCodes: HsnGstRecord[] = [];

export function getStoredHsnCodes(): HsnGstRecord[] {
  return _memHsnCodes;
}

export function saveStoredHsnCodes(codes: HsnGstRecord[]): void {
  _memHsnCodes = Array.isArray(codes) ? codes : [];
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
