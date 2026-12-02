import { SuperAuditItem, ApprovedSuperAuditReport } from '../types/superAudit';
import { getStoredSkus } from './mockInventory';
import { computeLiveRealtimeSkus } from '../utils/liveInventory';
import { getIstDateString } from '@/lib/utilities/istTime';

export function getInitialSuperAuditItems(): SuperAuditItem[] {
  const todayIso = getIstDateString();
  const liveSkus = computeLiveRealtimeSkus(getStoredSkus(), todayIso);
  return liveSkus.map((s) => ({
    skuId: s.id,
    skuName: s.name,
    category: s.category || 'General FMCG',
    unit: 'Unit',
    grnCost: s.cost || 0,
    bookStock: s.closing,
    physicalStock: s.closing,
    varianceQty: 0,
    varianceValue: 0,
  }));
}

export const INITIAL_SUPER_AUDIT_HISTORY: ApprovedSuperAuditReport[] = [];

let _memSuperAuditItems: SuperAuditItem[] | null = null;
let _memSuperAuditHistory: ApprovedSuperAuditReport[] | null = null;

export function getStoredSuperAuditItems(): SuperAuditItem[] {
  if (!_memSuperAuditItems) {
    _memSuperAuditItems = getInitialSuperAuditItems();
  }
  return _memSuperAuditItems;
}

export function saveStoredSuperAuditItems(items: SuperAuditItem[]): void {
  _memSuperAuditItems = Array.isArray(items) ? items : [];
}

export function getStoredSuperAuditHistory(): ApprovedSuperAuditReport[] {
  if (!_memSuperAuditHistory) {
    _memSuperAuditHistory = INITIAL_SUPER_AUDIT_HISTORY;
  }
  return _memSuperAuditHistory;
}

export function saveStoredSuperAuditHistory(history: ApprovedSuperAuditReport[]): void {
  _memSuperAuditHistory = Array.isArray(history) ? history : [];
}
