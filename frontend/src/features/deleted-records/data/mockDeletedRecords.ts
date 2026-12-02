import { DeletedRecord } from '../types';

export const INITIAL_DELETED_RECORDS: DeletedRecord[] = [];

let _memDeletedRecords: DeletedRecord[] = INITIAL_DELETED_RECORDS;

export function getStoredDeletedRecords(): DeletedRecord[] {
  return _memDeletedRecords;
}

export function saveStoredDeletedRecords(records: DeletedRecord[]): void {
  _memDeletedRecords = Array.isArray(records) ? records : [];
}

export function addDeletedRecord(
  entityType: DeletedRecord['entityType'],
  originalId: string | number,
  title: string,
  identifier: string,
  details: string,
  amount: number = 0,
  reason: string = 'User requested delete'
): void {
  const current = getStoredDeletedRecords();
  const d = new Date();
  const dStr = `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  const newRec: DeletedRecord = {
    id: `DEL-${Date.now().toString().slice(-7)}`,
    originalId,
    entityType,
    title,
    identifier,
    details,
    amount,
    deletedAt: dStr,
    deletedBy: 'Vijaykumar Shantagiri',
    reason,
    status: 'deleted',
  };
  saveStoredDeletedRecords([newRec, ...current]);
}
