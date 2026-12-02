import { RollItem, RollUsageLog } from '../types';

export const INITIAL_ROLLS: RollItem[] = [];

export const INITIAL_USAGE_LOGS: RollUsageLog[] = [];

let _memRolls: RollItem[] = INITIAL_ROLLS;
let _memUsageLogs: RollUsageLog[] = INITIAL_USAGE_LOGS;

export function getStoredRolls(): RollItem[] {
  return _memRolls;
}

export function saveStoredRolls(rolls: RollItem[]): void {
  _memRolls = Array.isArray(rolls) ? rolls : [];
}

export function getStoredUsageLogs(): RollUsageLog[] {
  return _memUsageLogs;
}

export function saveStoredUsageLogs(logs: RollUsageLog[]): void {
  _memUsageLogs = Array.isArray(logs) ? logs : [];
}
