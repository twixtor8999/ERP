import {
  PnlOrder,
  PnlSku,
  PnlCoreResult,
  PnlSkuBatchRow,
  OrderProfitRow,
  CrmProfitRow,
  VehicleProfitRow,
} from '../types';
import {
  PNL_ORDERS,
  PNL_SKUS,
  PNL_VEHICLES,
  PNL_TRIPS,
  PNL_EXPENSES,
  PNL_CUSTOMERS,
  PNL_ROUTE_CRM_MAP,
} from './mockPnlData';
import { getAllCrmOrders } from '@/features/crm/data/mockCrmReports';
import { getStoredExpenses, type ExpenseRecord } from '@/features/expenses/data/mockExpenses';
import { getStoredTrips, type VehicleRecord, type VehicleTripRecord } from '@/features/vehicles/data/mockVehicles';
import { getStoredSkus } from '@/features/products/data/mockProducts';
import { normalizeDateToIso } from '@/lib/utilities/istTime';

// Lookup dictionaries
const SKU_MAP = new Map<string | number, PnlSku>(
  PNL_SKUS.map((s) => [String(s.id), s])
);
const VEH_MAP = new Map<string | number, string>(
  PNL_VEHICLES.map((v) => [String(v.id), v.no])
);
const CUST_MAP = new Map<string | number, string>(
  PNL_CUSTOMERS.map((c) => [String(c.id), c.name])
);

/**
 * Returns human-readable product name for a given SKU ID.
 * Looks up mockPnlData and active product catalog.
 */
export function getPnlSkuName(skuId: string | number): string {
  if (skuId === undefined || skuId === null || skuId === '') return '—';

  // 1. Check in PnL SKU_MAP
  const pnlSku = SKU_MAP.get(String(skuId));
  if (pnlSku?.name) return pnlSku.name;

  // 2. Check in product catalog
  try {
    const catalogSkus = getStoredSkus();
    const found = catalogSkus.find(
      (s) => String(s.id) === String(skuId) || s.code === String(skuId)
    );
    if (found?.name) return found.name;
  } catch (e) {
    // fallback
  }

  // 3. If skuId is already a readable item name (e.g. text from invoice/order)
  const str = String(skuId).trim();
  if (isNaN(Number(str)) && !str.startsWith('SKU-')) {
    return str;
  }

  return `SKU #${str}`;
}

// Standardize date into YYYY-MM-DD
function normalizeDateStr(d: string): string {
  if (!d) return '';
  return normalizeDateToIso(d) || d.slice(0, 10);
}

// Get all orders by combining PNL_ORDERS with live CRM orders
export function getAllMergedPnlOrders(): PnlOrder[] {
  const merged: PnlOrder[] = [...PNL_ORDERS];
  const existingOrderNos = new Set<string>(merged.map((o) => (o.no || '').toLowerCase()));

  try {
    const liveCrmOrders = getAllCrmOrders();
    const catalogSkus = getStoredSkus();
    const catalogByName = new Map(
      catalogSkus.map((s) => [String(s.name || '').trim().toLowerCase(), s])
    );

    for (const co of liveCrmOrders) {
      if (existingOrderNos.has(co.orderNo.toLowerCase())) continue;

      const normDate = normalizeDateStr(co.orderDate);
      const items = (co.items || []).map((it, idx) => {
        const itNameLower = String(it.name || '').trim().toLowerCase();
        const matchedSku = PNL_SKUS.find((s) =>
          s.name.toLowerCase().includes(itNameLower) ||
          itNameLower.includes(s.name.toLowerCase())
        );
        const matchedCatalog = !matchedSku ? catalogByName.get(itNameLower) : undefined;
        const skuId = matchedSku ? matchedSku.id : matchedCatalog ? matchedCatalog.id : `sku-${idx + 1}`;
        const unitCost = matchedSku
          ? matchedSku.cost
          : matchedCatalog && Number(matchedCatalog.cost) > 0
          ? Number(matchedCatalog.cost)
          : Math.round(it.price * 0.85);

        return {
          s: skuId,
          name: it.name || matchedSku?.name || matchedCatalog?.name || 'Item',
          gst: matchedSku ? Number(matchedSku.gst || 0) : Number((matchedCatalog as any)?.gst || 0),
          q: it.qty || 1,
          p: it.price || 0,
          c: unitCost,
        };
      });

      const realVehNo = (co as any).vehicleNo || '';
      const stLower = String(co.status || '').toLowerCase();
      const totalRet = Number((co as any).totalReturnAmount ?? (co as any).returnAmount ?? 0) || 0;
      const orderTotal = items.reduce((s, it) => s + (it.q || 0) * (it.p || 0), 0);
      const isFullRet = stLower === 'returned' || (orderTotal > 0 && totalRet >= orderTotal);
      const pnlStatus =
        stLower === 'cancelled'
          ? 'cancelled'
          : isFullRet
          ? 'returned'
          : stLower === 'completed' || stLower === 'delivered'
          ? 'delivered'
          : 'pending';
      const delDay =
        co.deliveredTimestamp && co.deliveredTimestamp !== '—'
          ? normalizeDateToIso(co.deliveredTimestamp) || normDate
          : normDate;

      merged.push({
        id: co.id || co.orderNo,
        no: co.orderNo,
        inv: co.orderNo,
        cust: co.shopName || co.customerName || 'Customer',
        custName: `${co.customerName}${co.shopName ? ` (${co.shopName})` : ''}`,
        date: normDate,
        dsp: delDay,
        st: pnlStatus,
        veh: realVehNo,
        vehNo: realVehNo,
        items,
        by: co.staffName || (co as any).createdBy || 'Staff',
        route: co.route || 'Bijapur Route',
        returnAmount: totalRet > 0 ? totalRet : undefined,
      });
      existingOrderNos.add(co.orderNo.toLowerCase());
    }
  } catch (err) {
    console.error('Failed to merge live CRM orders in P&L:', err);
  }

  return merged;
}

export function getDeliveryDay(order: PnlOrder): string {
  return normalizeDateStr(order.dsp || order.date);
}

export function isOrderDelivered(order: PnlOrder): boolean {
  return order.st === 'delivered' || order.st === 'completed';
}

export function calculateOrderTotals(order: PnlOrder): {
  salesExclGst: number;
  tax: number;
  cogsExclGst: number;
  grossProfit: number;
  totalWithGst: number;
} {
  let salesExclGst = 0;
  let tax = 0;
  let cogsExclGst = 0;

  for (const item of order.items || []) {
    const sku = SKU_MAP.get(String(item.s)) || {
      id: item.s,
      name: 'Item',
      gst: 0,
      cost: item.c || 0,
    };
    const gstRate = +(item.gst ?? sku.gst ?? 0);
    const qty = +(item.q || 0);
    const price = +(item.p || 0);
    const cost = +(item.c ?? sku.cost ?? 0);

    const basePrice = (qty * price) / (1 + gstRate / 100);
    salesExclGst += basePrice;
    tax += qty * price - basePrice;
    cogsExclGst += (qty * cost) / (1 + gstRate / 100);
  }

  if (order.returnAmount && order.returnAmount > 0) {
    const grossWithGst = salesExclGst + tax;
    if (grossWithGst > 0) {
      const keepRatio = Math.max(0, 1 - Math.min(1, order.returnAmount / grossWithGst));
      salesExclGst *= keepRatio;
      tax *= keepRatio;
      cogsExclGst *= keepRatio;
    }
  }

  return {
    salesExclGst: Math.round(salesExclGst * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    cogsExclGst: Math.round(cogsExclGst * 100) / 100,
    grossProfit: Math.round((salesExclGst - cogsExclGst) * 100) / 100,
    totalWithGst: Math.round((salesExclGst + tax) * 100) / 100,
  };
}

export function computePnlCore(fromDate: string, toDate: string): PnlCoreResult {
  const allOrders = getAllMergedPnlOrders();
  const inRange = (d: string) => {
    const nd = normalizeDateStr(d);
    return (!fromDate || nd >= fromDate) && (!toDate || nd <= toDate);
  };

  // Delivered orders in range
  const deliveredOrders = allOrders.filter(
    (o) => isOrderDelivered(o) && inRange(getDeliveryDay(o))
  );

  // Pending (billed but not delivered) orders
  const pendingOrders = allOrders.filter(
    (o) => !isOrderDelivered(o) && o.st !== 'cancelled' && o.st !== 'returned' && inRange(o.date)
  );

  const shareMap: Record<string | number, number> = {};
  let totalVehicleExp = 0;
  let vehicleTripsCount = 0;
  let waitingVehicleExp = 0;
  const tripVehicleStatus: Record<string, string> = {};

  // Trips in range (combine PNL_TRIPS with live Vehicle Trips loaded from PostgreSQL)
  const seenTripIds = new Set(PNL_TRIPS.map((t) => String(t.id)));
  const extraLiveTrips = getStoredTrips()
    .filter((t) => !seenTripIds.has(String(t.id)))
    .map((t) => ({
      id: t.id,
      veh: t.vehId || 0,
      date: t.date,
      st: t.status,
      rent: Number(t.fixedRent) || 0,
      cost: (Number(t.dieselCost) || 0) + (Number(t.tollCost) || 0) + (Number(t.otherCost) || 0),
      ords: Array.isArray(t.orders) ? t.orders.map((o) => o.id) : [],
    }));
  const allTrips = [...PNL_TRIPS, ...extraLiveTrips];

  for (const trip of allTrips) {
    if (!inRange(trip.date)) continue;
    const tripTotal =
      (trip.st === 'closed' ? +(trip.rent || 0) : 0) + +(trip.cost || 0);

    const tripOrderIds = new Set(trip.ords.map(String));
    const tripDeliveredOrders = deliveredOrders.filter((o) =>
      tripOrderIds.has(String(o.id))
    );

    const status =
      trip.ords.length > 0 && tripDeliveredOrders.length === 0 ? 'wait' : 'ok';
    tripVehicleStatus[`${trip.veh}|${trip.date}`] = status;

    if (status === 'wait') {
      waitingVehicleExp += tripTotal;
      continue;
    }

    totalVehicleExp += tripTotal;
    vehicleTripsCount++;

    const tripSalesSum = tripDeliveredOrders.reduce(
      (sum, o) => sum + Math.max(0, calculateOrderTotals(o).salesExclGst),
      0
    );

    for (const o of tripDeliveredOrders) {
      const oSales = Math.max(0, calculateOrderTotals(o).salesExclGst);
      const allocated =
        tripSalesSum > 0
          ? (tripTotal * oSales) / tripSalesSum
          : tripTotal / (tripDeliveredOrders.length || 1);
      shareMap[o.id] = (shareMap[o.id] || 0) + allocated;
    }
  }

  // Operating Expenses (backup master + any newly added live expenses)
  const seenExpIds = new Set(PNL_EXPENSES.map((e) => String(e.id)));
  const extraLiveExpenses = getStoredExpenses()
    .filter((e) => !seenExpIds.has(String(e.id)))
    .map((e) => ({
      id: e.id,
      date: e.date,
      cat: e.cat,
      sub: e.sub,
      amt: e.amt,
      veh: 0,
      trip: '',
      note: e.remarks,
    }));
  const allExpenses = [...PNL_EXPENSES, ...extraLiveExpenses];

  const categoryExpenses: Record<string, number> = {};
  let otherExpenses = 0;

  for (const exp of allExpenses) {
    if (!inRange(exp.date)) continue;
    const amt = +(exp.amt || 0);

    if (exp.veh) {
      const status = tripVehicleStatus[`${exp.veh}|${exp.date}`];
      if (status === 'wait') {
        waitingVehicleExp += amt;
        continue;
      }
      totalVehicleExp += amt;
      continue;
    }

    const cat = exp.cat || 'General';
    categoryExpenses[cat] = (categoryExpenses[cat] || 0) + amt;
    otherExpenses += amt;
  }

  // Sales and COGS
  let totalSales = 0;
  let totalCogs = 0;
  for (const o of deliveredOrders) {
    const { salesExclGst, cogsExclGst } = calculateOrderTotals(o);
    totalSales += salesExclGst;
    totalCogs += cogsExclGst;
  }

  let pendingSales = 0;
  for (const o of pendingOrders) {
    pendingSales += calculateOrderTotals(o).salesExclGst;
  }

  totalSales = Math.round(totalSales * 100) / 100;
  totalCogs = Math.round(totalCogs * 100) / 100;
  const grossProfit = Math.round((totalSales - totalCogs) * 100) / 100;
  const netProfit =
    Math.round((grossProfit - totalVehicleExp - otherExpenses) * 100) / 100;

  return {
    orders: deliveredOrders,
    sales: totalSales,
    cogs: totalCogs,
    grossProfit,
    vehicleExp: Math.round(totalVehicleExp * 100) / 100,
    vehicleTripsCount,
    waitingVehicleExp: Math.round(waitingVehicleExp * 100) / 100,
    categoryExpenses,
    otherExpenses: Math.round(otherExpenses * 100) / 100,
    netProfit,
    pendingOrdersCount: pendingOrders.length,
    pendingSales: Math.round(pendingSales * 100) / 100,
    shareMap,
  };
}

export function computePnlSkuBatches(
  fromDate: string,
  toDate: string
): {
  rows: PnlSkuBatchRow[];
  skusSold: number;
  multiBatchSkus: number;
  totalSales: number;
  totalProfit: number;
} {
  const allOrders = getAllMergedPnlOrders();
  const inRange = (d: string) => {
    const nd = normalizeDateStr(d);
    return (!fromDate || nd >= fromDate) && (!toDate || nd <= toDate);
  };
  const deliveredOrders = allOrders.filter(
    (o) => isOrderDelivered(o) && inRange(getDeliveryDay(o))
  );

  interface BatchAgg {
    c: number;
    p: number;
    q: number;
    t: number;
    k: number;
    orderIds: Set<string | number>;
  }

  const skuMap: Record<
    string | number,
    {
      sku: PnlSku;
      batches: Record<string, BatchAgg>;
    }
  > = {};

  const catalogById = new Map(getStoredSkus().map((s) => [String(s.id), s]));

  for (const o of deliveredOrders) {
    let keepRatio = 1;
    if (o.returnAmount && o.returnAmount > 0) {
      const grossWithGst = (o.items || []).reduce(
        (sum, it) => sum + +(it.q || 0) * +(it.p || 0),
        0
      );
      if (grossWithGst > 0) {
        keepRatio = Math.max(0, 1 - Math.min(1, o.returnAmount / grossWithGst));
      }
    }
    if (keepRatio <= 0) continue;

    for (const item of o.items || []) {
      const cat = catalogById.get(String(item.s));
      const fallbackName = item.name || cat?.name || `Item ${item.s}`;
      const sku: PnlSku = SKU_MAP.get(String(item.s)) || {
        id: item.name ? `name:${fallbackName.trim().toLowerCase()}` : item.s,
        name: fallbackName,
        gst: Number(item.gst ?? (cat as any)?.gst ?? 0),
        cost: Number(item.c ?? cat?.cost ?? 0),
      };

      const q = +(item.q || 0) * keepRatio;
      if (!(q > 0)) continue;

      const gstFactor = 1 + +(sku.gst || 0) / 100;
      const price = +(item.p || 0);
      const cost = +(item.c ?? sku.cost ?? 0);

      const entry = (skuMap[sku.id] = skuMap[sku.id] || { sku, batches: {} });
      const batchKey = `${Math.round(cost * 100) / 100}|${Math.round(price * 100) / 100}`;
      const batch = (entry.batches[batchKey] = entry.batches[batchKey] || {
        c: Math.round(cost * 100) / 100,
        p: Math.round(price * 100) / 100,
        q: 0,
        t: 0,
        k: 0,
        orderIds: new Set(),
      });

      batch.q += q;
      batch.t += (q * price) / gstFactor;
      batch.k += (q * cost) / gstFactor;
      batch.orderIds.add(o.id);
    }
  }

  const sortedSkus = Object.values(skuMap).sort((a, b) =>
    a.sku.name.localeCompare(b.sku.name)
  );

  const rows: PnlSkuBatchRow[] = [];
  let skusSold = 0;
  let multiBatchSkus = 0;
  let grandTotalQty = 0;
  let grandTotalSales = 0;
  let grandTotalCost = 0;

  for (const s of sortedSkus) {
    const batches = Object.values(s.batches).sort(
      (a, b) => a.c - b.c || a.p - b.p
    );
    if (!batches.length) continue;

    skusSold++;
    if (batches.length > 1) multiBatchSkus++;

    let subQty = 0;
    let subSales = 0;
    let subCost = 0;

    batches.forEach((b, idx) => {
      subQty += b.q;
      subSales += b.t;
      subCost += b.k;

      const profit = b.t - b.k;
      const margin = b.t > 0 ? ((profit / b.t) * 100).toFixed(1) + '%' : '—';

      rows.push({
        sl: idx === 0 ? skusSold : '',
        skuName: idx === 0 ? s.sku.name : '',
        batch: batches.length > 1 ? `Batch ${idx + 1}` : '—',
        grnPrice: b.c,
        sellingPrice: b.p,
        qty: Math.round(b.q * 100) / 100,
        ordersCount: b.orderIds.size,
        sales: Math.round(b.t * 100) / 100,
        cost: Math.round(b.k * 100) / 100,
        profit: Math.round(profit * 100) / 100,
        margin,
      });
    });

    if (batches.length > 1) {
      const subProfit = subSales - subCost;
      const subMargin =
        subSales > 0 ? ((subProfit / subSales) * 100).toFixed(1) + '%' : '—';
      rows.push({
        sl: '',
        skuName: `Total ${s.sku.name}`,
        batch: '',
        grnPrice: 0,
        sellingPrice: 0,
        qty: Math.round(subQty * 100) / 100,
        ordersCount: 0,
        sales: Math.round(subSales * 100) / 100,
        cost: Math.round(subCost * 100) / 100,
        profit: Math.round(subProfit * 100) / 100,
        margin: subMargin,
        isTotal: true,
      });
    }

    grandTotalQty += subQty;
    grandTotalSales += subSales;
    grandTotalCost += subCost;
  }

  const grandProfit = grandTotalSales - grandTotalCost;
  const grandMargin =
    grandTotalSales > 0
      ? ((grandProfit / grandTotalSales) * 100).toFixed(1) + '%'
      : '—';

  if (rows.length > 0) {
    rows.push({
      sl: '',
      skuName: 'Grand Total',
      batch: '',
      grnPrice: 0,
      sellingPrice: 0,
      qty: Math.round(grandTotalQty * 100) / 100,
      ordersCount: 0,
      sales: Math.round(grandTotalSales * 100) / 100,
      cost: Math.round(grandTotalCost * 100) / 100,
      profit: Math.round(grandProfit * 100) / 100,
      margin: grandMargin,
      isGrandTotal: true,
    });
  }

  return {
    rows,
    skusSold,
    multiBatchSkus,
    totalSales: Math.round(grandTotalSales * 100) / 100,
    totalProfit: Math.round(grandProfit * 100) / 100,
  };
}

export function computeOrderWiseProfit(
  fromDate: string,
  toDate: string
): {
  rows: OrderProfitRow[];
  totalSales: number;
  totalCost: number;
  totalGrossProfit: number;
  totalVehicleExp: number;
  totalProfitAfterVehicle: number;
  overallMargin: string;
} {
  const core = computePnlCore(fromDate, toDate);
  const rows: OrderProfitRow[] = [];

  let sumSales = 0;
  let sumCost = 0;
  let sumGrossProfit = 0;
  let sumVehExp = 0;
  let sumProfitAfterVeh = 0;

  const sortedOrders = [...core.orders].sort((a, b) =>
    getDeliveryDay(b).localeCompare(getDeliveryDay(a))
  );

  for (const o of sortedOrders) {
    const { salesExclGst, cogsExclGst, grossProfit } = calculateOrderTotals(o);
    const vehExp = Math.round((core.shareMap[o.id] || 0) * 100) / 100;
    const profitAfterVeh = Math.round((grossProfit - vehExp) * 100) / 100;
    const margin =
      salesExclGst > 0
        ? ((profitAfterVeh / salesExclGst) * 100).toFixed(1) + '%'
        : '—';

    sumSales += salesExclGst;
    sumCost += cogsExclGst;
    sumGrossProfit += grossProfit;
    sumVehExp += vehExp;
    sumProfitAfterVeh += profitAfterVeh;

    rows.push({
      id: o.id,
      orderNo: o.inv || o.no,
      deliveryDate: getDeliveryDay(o),
      customerName: o.custName || CUST_MAP.get(String(o.cust)) || 'Customer',
      vehicleNo: o.vehNo || VEH_MAP.get(String(o.veh)) || '—',
      sales: salesExclGst,
      cost: cogsExclGst,
      grossProfit,
      vehicleExp: vehExp,
      profitAfterVehicle: profitAfterVeh,
      margin,
      rawOrder: o,
    });
  }

  sumSales = Math.round(sumSales * 100) / 100;
  sumCost = Math.round(sumCost * 100) / 100;
  sumGrossProfit = Math.round(sumGrossProfit * 100) / 100;
  sumVehExp = Math.round(sumVehExp * 100) / 100;
  sumProfitAfterVeh = Math.round(sumProfitAfterVeh * 100) / 100;

  const overallMargin =
    sumSales > 0 ? ((sumProfitAfterVeh / sumSales) * 100).toFixed(1) + '%' : '—';

  return {
    rows,
    totalSales: sumSales,
    totalCost: sumCost,
    totalGrossProfit: sumGrossProfit,
    totalVehicleExp: sumVehExp,
    totalProfitAfterVehicle: sumProfitAfterVeh,
    overallMargin,
  };
}

export function computeCrmWiseProfit(
  fromDate: string,
  toDate: string
): {
  rows: CrmProfitRow[];
  totalCrmsCount: number;
  totalSales: number;
  totalProfit: number;
  overallMargin: string;
} {
  const allOrders = getAllMergedPnlOrders();
  const inRange = (d: string) => {
    const nd = normalizeDateStr(d);
    return (!fromDate || nd >= fromDate) && (!toDate || nd <= toDate);
  };

  // Delivered orders in range (matching Summary, Order Wise, Vehicle Wise, and Item Wise P&L)
  const billedOrders = allOrders.filter(
    (o) => isOrderDelivered(o) && inRange(getDeliveryDay(o))
  );

  const crmOrdersMap: Record<string, PnlOrder[]> = {};
  const crmRoutesMap: Record<string, Set<string>> = {};

  for (const o of billedOrders) {
    const route = o.route || 'Vijayapura Main';
    const assignedCrm =
      PNL_ROUTE_CRM_MAP[route] || o.by || 'Not assigned';

    const crmName = assignedCrm || 'Not assigned';
    (crmOrdersMap[crmName] = crmOrdersMap[crmName] || []).push(o);
    (crmRoutesMap[crmName] = crmRoutesMap[crmName] || new Set()).add(route);
  }

  const crmKeys = Object.keys(crmOrdersMap).sort((a, b) =>
    a === 'Not assigned' ? 1 : b === 'Not assigned' ? -1 : a.localeCompare(b)
  );

  const rows: CrmProfitRow[] = [];
  let grandSales = 0;
  let grandCost = 0;
  let grandProfit = 0;

  for (const crm of crmKeys) {
    const orders = crmOrdersMap[crm] || [];
    const uniqueCusts = new Set(orders.map((o) => o.cust));
    const routesStr = Array.from(crmRoutesMap[crm] || []).join(', ');

    let sales = 0;
    let cost = 0;
    let profit = 0;

    for (const o of orders) {
      const totals = calculateOrderTotals(o);
      sales += totals.salesExclGst;
      cost += totals.cogsExclGst;
      profit += totals.grossProfit;
    }

    sales = Math.round(sales * 100) / 100;
    cost = Math.round(cost * 100) / 100;
    profit = Math.round(profit * 100) / 100;
    const margin = sales > 0 ? ((profit / sales) * 100).toFixed(1) + '%' : '—';

    grandSales += sales;
    grandCost += cost;
    grandProfit += profit;

    rows.push({
      crm,
      routes: routesStr,
      customersCount: uniqueCusts.size,
      ordersCount: orders.length,
      sales,
      cost,
      profit,
      margin,
      orders,
    });
  }

  grandSales = Math.round(grandSales * 100) / 100;
  grandCost = Math.round(grandCost * 100) / 100;
  grandProfit = Math.round(grandProfit * 100) / 100;
  const overallMargin =
    grandSales > 0 ? ((grandProfit / grandSales) * 100).toFixed(1) + '%' : '—';

  return {
    rows,
    totalCrmsCount: crmKeys.filter((k) => k !== 'Not assigned').length,
    totalSales: grandSales,
    totalProfit: grandProfit,
    overallMargin,
  };
}

export function computeVehicleWiseProfit(
  fromDate: string,
  toDate: string,
  live?: {
    vehicles?: VehicleRecord[];
    trips?: VehicleTripRecord[];
    expenses?: ExpenseRecord[];
  }
): {
  rows: VehicleProfitRow[];
  totalVehicles: number;
  totalTrips: number;
  totalSales: number;
  totalGrossProfit: number;
  totalTripCost: number;
  totalVehExp: number;
  totalNetProfit: number;
  overallMargin: string;
} {
  const allOrders = getAllMergedPnlOrders();
  const inRange = (d: string) => {
    const nd = normalizeDateStr(d);
    return (!fromDate || nd >= fromDate) && (!toDate || nd <= toDate);
  };
  const normVeh = (v: unknown) => String(v || '').trim().toUpperCase();
  const rows: VehicleProfitRow[] = [];

  let sumSales = 0;
  let sumCost = 0;
  let sumGrossProfit = 0;
  let sumTripCost = 0;
  let sumVehExp = 0;
  let sumNetProfit = 0;
  let sumTrips = 0;

  const vehiclesSource =
    live?.vehicles && live.vehicles.length > 0
      ? live.vehicles.map((v) => {
          const vNo = normVeh(v.no);
          const known = PNL_VEHICLES.find((pv) => normVeh(pv.no) === vNo);
          return {
            id: v.id,
            no: v.no,
            dr: v.dr || (v as any).driver || (v as any).own || known?.dr || 'Driver',
          };
        })
      : PNL_VEHICLES;

  const liveTrips = live?.trips || [];
  const liveExpenses = live?.expenses && live.expenses.length > 0 ? live.expenses : getStoredExpenses();

  // Map each order ID / orderNo to its trip's vehicle so an order is never double-counted across two vehicles
  const tripOrderToVeh = new Map<string, string>();
  for (const t of liveTrips) {
    if (!inRange(t.date)) continue;
    const tVeh = normVeh(t.vehNo);
    if (!tVeh) continue;
    for (const o of t.orders || []) {
      if (o.id) tripOrderToVeh.set(String(o.id), tVeh);
      if (o.no) tripOrderToVeh.set(String(o.no).trim().toUpperCase(), tVeh);
    }
  }
  const countedOrderKeys = new Set<string>();

  for (const v of vehiclesSource) {
    const vNoNorm = normVeh(v.no);
    // Trips in range: combine live API trips (matched by vehicle number) and legacy PNL_TRIPS
    const matchedLiveTrips = liveTrips.filter(
      (t) => (normVeh(t.vehNo) === vNoNorm || String(t.vehId) === String(v.id)) && inRange(t.date)
    );
    const matchedLegacyTrips = PNL_TRIPS.filter(
      (t) =>
        (String(t.veh) === String(v.id) || normVeh(VEH_MAP.get(String(t.veh))) === vNoNorm) &&
        inRange(t.date)
    );

    const tripOrderIds = new Set<string>();
    const tripOrderNos = new Set<string>();
    let tripCost = 0;
    let tripsCount = 0;

    if (matchedLiveTrips.length > 0) {
      tripsCount = matchedLiveTrips.length;
      for (const t of matchedLiveTrips) {
        tripCost += +(t.totalRent || t.fixedRent + (t.dieselCost || 0) + (t.tollCost || 0) + (t.otherCost || 0));
        for (const o of t.orders || []) {
          if (o.id) tripOrderIds.add(String(o.id));
          if (o.no) tripOrderNos.add(String(o.no).trim().toUpperCase());
        }
      }
    } else {
      tripsCount = matchedLegacyTrips.length;
      for (const t of matchedLegacyTrips) {
        tripCost += (t.st === 'closed' ? +(t.rent || 0) : 0) + +(t.cost || 0);
        for (const oId of t.ords || []) {
          tripOrderIds.add(String(oId));
        }
      }
    }

    // Delivered orders for this vehicle in range (each order counted once: trip vehicle takes priority)
    const vOrders = allOrders.filter((o) => {
      if (!isOrderDelivered(o) || !inRange(getDeliveryDay(o))) return false;
      const oIdKey = String(o.id);
      const oNoKey = String(o.no || '').trim().toUpperCase();
      const assignedTripVeh = tripOrderToVeh.get(oIdKey) || tripOrderToVeh.get(oNoKey);
      const matchesVehicle = assignedTripVeh
        ? assignedTripVeh === vNoNorm
        : tripOrderIds.has(oIdKey) ||
          tripOrderNos.has(oNoKey) ||
          normVeh(o.veh) === vNoNorm ||
          String(o.veh) === String(v.id) ||
          normVeh(o.vehNo) === vNoNorm ||
          normVeh((o as any).vehicleNo) === vNoNorm;
      if (!matchesVehicle) return false;
      const dedupKey = oNoKey || oIdKey;
      if (countedOrderKeys.has(dedupKey)) return false;
      countedOrderKeys.add(dedupKey);
      return true;
    });

    let sales = 0;
    let cost = 0;
    let orderGrossProfit = 0;

    for (const o of vOrders) {
      const totals = calculateOrderTotals(o);
      sales += totals.salesExclGst;
      cost += totals.cogsExclGst;
      orderGrossProfit += totals.grossProfit;
    }

    // Vehicle specific expenses in range (live expenses matched by vehicle_no + legacy PNL_EXPENSES)
    const liveVehExp = liveExpenses
      .filter((e) => normVeh(e.veh) === vNoNorm && inRange(e.date))
      .reduce((a, e) => a + +(e.amt || 0), 0);
    const seenLiveExpIds = new Set(liveExpenses.map((e) => String(e.id)));
    const legacyVehExp = PNL_EXPENSES.filter(
      (e) =>
        !seenLiveExpIds.has(String(e.id)) &&
        (String(e.veh) === String(v.id) || normVeh(VEH_MAP.get(String(e.veh))) === vNoNorm) &&
        inRange(e.date)
    ).reduce((a, e) => a + +(e.amt || 0), 0);
    const vehExpenses = liveVehExp + legacyVehExp;

    sales = Math.round(sales * 100) / 100;
    cost = Math.round(cost * 100) / 100;
    orderGrossProfit = Math.round(orderGrossProfit * 100) / 100;
    tripCost = Math.round(tripCost * 100) / 100;
    const vehExpTotal = Math.round(vehExpenses * 100) / 100;
    const netProfit = Math.round((orderGrossProfit - tripCost - vehExpTotal) * 100) / 100;
    const margin = sales > 0 ? ((netProfit / sales) * 100).toFixed(1) + '%' : '—';

    sumSales += sales;
    sumCost += cost;
    sumGrossProfit += orderGrossProfit;
    sumTripCost += tripCost;
    sumVehExp += vehExpTotal;
    sumNetProfit += netProfit;
    sumTrips += tripsCount;

    rows.push({
      vehicleId: v.id,
      vehicleNo: v.no,
      driverName: v.dr || 'Driver',
      tripsCount,
      ordersCount: vOrders.length,
      sales,
      cost,
      orderProfit: orderGrossProfit,
      tripCost,
      vehicleExpenses: vehExpTotal,
      netProfit,
      margin,
    });
  }

  sumSales = Math.round(sumSales * 100) / 100;
  sumGrossProfit = Math.round(sumGrossProfit * 100) / 100;
  sumTripCost = Math.round(sumTripCost * 100) / 100;
  sumVehExp = Math.round(sumVehExp * 100) / 100;
  sumNetProfit = Math.round(sumNetProfit * 100) / 100;
  const overallMargin = sumSales > 0 ? ((sumNetProfit / sumSales) * 100).toFixed(1) + '%' : '—';

  return {
    rows,
    totalVehicles: vehiclesSource.length,
    totalTrips: sumTrips,
    totalSales: sumSales,
    totalGrossProfit: sumGrossProfit,
    totalTripCost: sumTripCost,
    totalVehExp: sumVehExp,
    totalNetProfit: sumNetProfit,
    overallMargin,
  };
}
