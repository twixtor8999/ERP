import { VehicleDenominationRecord } from '../types/denomination';

export const INITIAL_DENOMINATIONS: VehicleDenominationRecord[] = [
  {
    id: 'DEN-101',
    date: '24-11-2026',
    vehicleNo: 'KA28AB3425',
    driverName: 'Basavaraj Hiremath',
    ordersCount: 14,
    netSales: 42800,
    qrAmount: 18500,
    cashAmount: 24300,
    diff: 0,
    counts: {
      n500: 42, // 21,000
      n200: 12, // 2,400
      n100: 7,  // 700
      n50: 3,   // 150
      n20: 2,   // 40
      n10: 1,   // 10
      coins: 0,
    },
    settledBy: 'Vijaykumar Shantagiri',
    settledAt: '24-11-2026 07:45 PM',
    status: 'settled',
  },
  {
    id: 'DEN-102',
    date: '23-11-2026',
    vehicleNo: 'KA28C8912',
    driverName: 'Mallappa Pujari',
    ordersCount: 11,
    netSales: 35400,
    qrAmount: 14200,
    cashAmount: 21150,
    diff: -50, // Short 50
    counts: {
      n500: 36, // 18,000
      n200: 14, // 2,800
      n100: 3,  // 300
      n50: 1,   // 50
      n20: 0,
      n10: 0,
      coins: 0,
    },
    settledBy: 'Vijaykumar Shantagiri',
    settledAt: '23-11-2026 08:10 PM',
    notes: 'Shortage of ₹50 waived by owner',
    status: 'settled',
  },
  {
    id: 'DEN-103',
    date: '22-11-2026',
    vehicleNo: 'KA28AB3425',
    driverName: 'Basavaraj Hiremath',
    ordersCount: 16,
    netSales: 51200,
    qrAmount: 26000,
    cashAmount: 25200,
    diff: 0,
    counts: {
      n500: 46, // 23,000
      n200: 9,  // 1,800
      n100: 3,  // 300
      n50: 2,   // 100
      n20: 0,
      n10: 0,
      coins: 0,
    },
    settledBy: 'Vijaykumar Shantagiri',
    settledAt: '22-11-2026 07:30 PM',
    status: 'settled',
  },
  {
    id: 'DEN-104',
    date: '21-11-2026',
    vehicleNo: 'KA28D5540',
    driverName: 'Ramesh Biradar',
    ordersCount: 9,
    netSales: 28900,
    qrAmount: 12000,
    cashAmount: 16920,
    diff: 20, // Excess 20
    counts: {
      n500: 30, // 15,000
      n200: 8,  // 1,600
      n100: 3,  // 300
      n50: 0,
      n20: 1,   // 20
      n10: 0,
      coins: 0,
    },
    settledBy: 'Pushpa Patil',
    settledAt: '21-11-2026 06:50 PM',
    notes: 'Customer gave ₹20 tip/excess rounded',
    status: 'settled',
  },
];

export const PENDING_DENOMINATIONS: VehicleDenominationRecord[] = [];

let _memDenominations: VehicleDenominationRecord[] = [];

export function getStoredDenominations(): VehicleDenominationRecord[] {
  return _memDenominations;
}

export function saveStoredDenominations(records: VehicleDenominationRecord[]): void {
  _memDenominations = Array.isArray(records) ? records : [];
}
