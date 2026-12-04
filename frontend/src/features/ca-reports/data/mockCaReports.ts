import { getAllMergedPnlOrders } from '@/features/pnl/data/pnlEngine';
import { PNL_SKUS } from '@/features/pnl/data/mockPnlData';
import { getStoredCustomers } from '@/features/customers/data/mockCustomers';
import {
  getStoredPurchases,
  getStoredVendors,
  getStoredDebitNotes,
  type PurchaseRecord,
  type VendorRecord,
  type DebitNoteRecord,
} from '@/features/purchases/data/mockPurchases';
import { getStoredExpenses } from '@/features/expenses/data/mockExpenses';
import { getStoredSkuProducts } from '@/features/products/data/mockProducts';
import { getStoredHsnCodes } from '@/features/hsn-gst/data/mockHsnData';
import { getStoredStockSplits } from '@/features/stock-split/data/mockStockSplits';

export interface GstReturnSummary {
  period: string;
  dueDate: string;
  kpis: { label: string; value: string | number }[];
  note?: string;
}

export interface RegisterRow {
  [key: string]: any;
}

export interface RegisterConfig {
  id: string;
  title: string;
  subtitle: string;
  columns: string[];
  moneyCols?: number[];
  kpis?: { label: string; value: string | number }[];
  defaultRowCountLabel?: string;
}

export interface BackupSalesReturn {
  id: number | string;
  date: string;
  orderNo: string;
  invoiceNo: string;
  customerName: string;
  gstin: string;
  skuId: number | string;
  itemName: string;
  returnQty: number;
  returnAmount: number;
  reason: string;
}

export const BACKUP_SALES_RETURNS: BackupSalesReturn[] = [];

function getAllCombinedSalesReturns(): BackupSalesReturn[] {
  const customers = getStoredCustomers();
  const custByName = new Map(
    customers.map((c) => [String(c.name || '').trim().toLowerCase(), c])
  );
  const skus = getStoredSkuProducts();
  const skuById = new Map(skus.map((s) => [String(s.id), s]));

  const liveReturns: BackupSalesReturn[] = [];
  const orders = getAllMergedPnlOrders();

  for (const o of orders) {
    const items = Array.isArray(o.items) ? o.items : [];
    const orderTotal = items.reduce((s, it) => s + Number(it.q || 1) * Number(it.p || 0), 0);
    const isFullRet = o.st === 'return' || o.st === 'returned';
    const retAmt = isFullRet && !(Number(o.returnAmount) > 0) ? orderTotal : Number(o.returnAmount || 0);
    if (!isFullRet && retAmt <= 0) continue;

    const cust = custByName.get(String(o.custName || '').trim().toLowerCase());
    const gstin = String(cust?.gstin || 'URP').trim().toUpperCase() || 'URP';
    const rDate = String(o.dsp || o.date || '').slice(0, 10);

    if (items.length === 0) {
      liveReturns.push({
        id: `${o.id}-ret`,
        date: rDate,
        orderNo: o.no,
        invoiceNo: o.inv || o.no,
        customerName: o.custName || 'Customer',
        gstin,
        skuId: 0,
        itemName: 'Order Return',
        returnQty: 1,
        returnAmount: Math.round(retAmt * 100) / 100,
        reason: isFullRet ? 'Full Return' : 'Partial Return',
      });
      continue;
    }

    const ratio = isFullRet || orderTotal <= 0 ? 1 : Math.min(1, retAmt / orderTotal);
    items.forEach((it, idx) => {
      const lineGross = Number(it.q || 1) * Number(it.p || 0);
      const lineRet = isFullRet ? lineGross : Math.round(lineGross * ratio * 100) / 100;
      if (lineRet <= 0) return;
      const sku = skuById.get(String(it.s));
      liveReturns.push({
        id: `${o.id}-ret-${idx}`,
        date: rDate,
        orderNo: o.no,
        invoiceNo: o.inv || o.no,
        customerName: o.custName || 'Customer',
        gstin,
        skuId: it.s,
        itemName: it.name || sku?.name || `SKU-${it.s}`,
        returnQty: isFullRet ? Number(it.q || 1) : Math.max(1, Math.round(Number(it.q || 1) * ratio)),
        returnAmount: lineRet,
        reason: isFullRet ? 'Full Return' : 'Partial Return',
      });
    });
  }

  return liveReturns;
}

export const CA_REPORT_CONFIGS: Record<string, RegisterConfig> = {
  carsal: {
    id: 'carsal',
    title: 'Sales Register',
    subtitle: 'Every sales invoice with taxable value and GST. Computed from live orders & backup master.',
    columns: [
      'Date',
      'Invoice No',
      'Customer',
      'GSTIN',
      'Place of Supply',
      'Taxable Value',
      'CGST',
      'SGST',
      'IGST',
      'Invoice Total',
      'Received',
      'Balance',
    ],
    moneyCols: [5, 6, 7, 8, 9, 10, 11],
  },
  carpur: {
    id: 'carpur',
    title: 'Purchase Register',
    subtitle: 'Every purchase bill with taxable value and input GST. Computed from live & backup bills.',
    columns: [
      'Date',
      'Bill No',
      'Vendor',
      'GSTIN',
      'State',
      'Taxable Value',
      'CGST',
      'SGST',
      'IGST',
      'Bill Total',
    ],
    moneyCols: [5, 6, 7, 8, 9],
  },
  carcdn: {
    id: 'carcdn',
    title: 'Credit / Debit Notes',
    subtitle: 'Credit notes = sales returns. Debit notes = purchase returns to vendors.',
    columns: [
      'Date',
      'Type',
      'Note No',
      'Party',
      'GSTIN',
      'Against Invoice / Bill',
      'Item',
      'Qty',
      'Total',
    ],
  },
  carexp: {
    id: 'carexp',
    title: 'Expense Register',
    subtitle: 'All expenses including salary, with payment mode and approval.',
    columns: [
      'Date',
      'Category',
      'Details',
      'Amount',
      'Payment Mode',
      'Paid by',
      'Vehicle / Remarks',
    ],
    moneyCols: [3],
  },
  carhsn: {
    id: 'carhsn',
    title: 'HSN Summary',
    subtitle: 'HSN-wise outward summary from real orders.',
    columns: [
      'HSN',
      'Description',
      'UQC',
      'Total Qty',
      'GST Rate',
      'Total Value',
      'Taxable Value',
      'IGST',
      'CGST',
      'SGST',
    ],
    moneyCols: [5, 6, 7, 8, 9],
  },
  cargsm: {
    id: 'cargsm',
    title: 'GST Summary (month wise)',
    subtitle: 'Month wise Output GST, Input GST (ITC) and Net GST payable.',
    columns: ['Month', 'Sales Taxable', 'Output Tax', 'Purchases Taxable', 'Input ITC', 'Net Payable'],
    moneyCols: [1, 2, 3, 4, 5],
  },
  carven: {
    id: 'carven',
    title: 'Vendor wise Purchases',
    subtitle: 'Supplier wise purchase bills, ITC & net totals.',
    columns: ['Vendor', 'GSTIN', 'State', 'Bills', 'Taxable', 'Input Tax', 'Purchase Total', 'Returns', 'Net Purchase'],
    moneyCols: [4, 5, 6, 7, 8],
  },
  carstk: {
    id: 'carstk',
    title: 'Stock Summary',
    subtitle: 'Current SKU closing stock & value at GRN price across live catalog.',
    columns: [
      'SKU',
      'HSN',
      'Purchase Qty',
      'Sales Qty',
      'Sales Return',
      'Splits',
      'Closing Qty',
      'Rate (GRN)',
      'Closing Value',
    ],
    moneyCols: [7, 8],
  },
  carday: {
    id: 'carday',
    title: 'Day Book',
    subtitle: 'Every transaction date wise: sales invoices, purchases, returns and expenses.',
    columns: ['Date', 'Type', 'Ref No', 'Party', 'Mode', 'Amount'],
    moneyCols: [5],
  },
};

function fmtDmy(iso: string): string {
  if (!iso) return '';
  if (/^\d{2}-\d{2}-\d{4}$/.test(iso)) return iso;
  const p = iso.slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}-${p[1]}-${p[0]}` : iso;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getSampleRowsForRegister(id: string): any[][] {
  const orders = getAllMergedPnlOrders().filter((o) => o.st !== 'cancelled');
  const customers = getStoredCustomers();
  const custMap = new Map(customers.map((c) => [String(c.id), c]));
  const skus = getStoredSkuProducts();
  const skuById = new Map(skus.map((s) => [String(s.id), s]));
  const pnlSkuById = new Map(PNL_SKUS.map((s) => [String(s.id), s]));
  const purchases: PurchaseRecord[] = getStoredPurchases();
  const vendors: VendorRecord[] = getStoredVendors();
  const vendorMap = new Map<string, VendorRecord>(vendors.map((v) => [String(v.id), v]));
  const expenses = getStoredExpenses();
  const returns = getAllCombinedSalesReturns();
  const debitNotes: DebitNoteRecord[] = getStoredDebitNotes();
  const hsnMaster = getStoredHsnCodes();
  const hsnDescMap = new Map(hsnMaster.map((h) => [h.code, h.desc]));

  switch (id) {
    case 'carsal': {
      return orders.map((o) => {
        const cust = custMap.get(String(o.cust));
        const gstin = cust?.gstin || 'URP';
        const state = cust?.state || 'Karnataka';
        const isInterstate = gstin !== 'URP' && !gstin.startsWith('29') && state.toLowerCase() !== 'karnataka';
        let taxable = 0;
        let tax = 0;
        for (const it of o.items || []) {
          const sku = skuById.get(String(it.s)) || pnlSkuById.get(String(it.s));
          const gstRate = Number(sku?.gst ?? 5);
          const lineGross = Number(it.q || 0) * Number(it.p || 0);
          const base = lineGross / (1 + gstRate / 100);
          taxable += base;
          tax += lineGross - base;
        }
        const total = taxable + tax;
        const cgst = isInterstate ? 0 : tax / 2;
        const sgst = isInterstate ? 0 : tax / 2;
        const igst = isInterstate ? tax : 0;
        const isDelivered = o.st === 'completed' || o.st === 'delivered';
        return [
          fmtDmy(o.dsp || o.date),
          o.inv || o.no,
          o.custName || cust?.shop || cust?.name || 'Customer',
          gstin,
          state,
          round2(taxable),
          round2(cgst),
          round2(sgst),
          round2(igst),
          round2(total),
          isDelivered ? round2(total) : 0,
          isDelivered ? 0 : round2(total),
        ];
      });
    }

    case 'carpur': {
      return purchases.map((p) => {
        const vend = vendorMap.get(String(p.vendorId));
        const gstin = vend?.gstin || 'URP';
        const state = vend?.state || 'Karnataka';
        const isInterstate = gstin !== 'URP' && !gstin.startsWith('29') && state.toLowerCase() !== 'karnataka';
        let taxable = 0;
        let tax = 0;
        for (const l of p.lines || []) {
          const base = (l.qty * l.grnPrice) / (1 + (l.gstPercent || 0) / 100);
          taxable += base;
          tax += l.qty * l.grnPrice - base;
        }
        const total = p.totalAmount || taxable + tax;
        if (taxable === 0 && total > 0) {
          taxable = total / 1.05;
          tax = total - taxable;
        }
        return [
          fmtDmy(p.date),
          p.invoiceNo,
          p.vendorName,
          gstin,
          state,
          round2(taxable),
          isInterstate ? 0 : round2(tax / 2),
          isInterstate ? 0 : round2(tax / 2),
          isInterstate ? round2(tax) : 0,
          round2(total),
        ];
      });
    }

    case 'carcdn': {
      const cnRows = returns.map((r, idx) => [
        fmtDmy(r.date),
        'Credit note (sales return)',
        `CN-${String(idx + 1).padStart(3, '0')}`,
        r.customerName || 'Customer',
        r.gstin || 'URP',
        r.invoiceNo || r.orderNo,
        r.itemName,
        r.returnQty,
        round2(r.returnAmount),
      ]);
      const dnRows = debitNotes.map((d) => [
        fmtDmy(d.date),
        'Debit note (purchase return)',
        d.debitNoteNo,
        d.vendorName,
        'URP',
        d.invoiceNo,
        `${d.lines?.length || 0} item(s)`,
        d.lines?.reduce((s, x) => s + x.returnQty, 0) || 0,
        round2(d.amount),
      ]);
      return [...cnRows, ...dnRows];
    }

    case 'carexp': {
      return expenses.map((e) => [
        fmtDmy(e.date),
        e.cat,
        e.sub || e.paidTo || '-',
        round2(e.amt),
        e.paymentType || 'Cash',
        e.ap?.by || 'Admin',
        [e.veh, e.remarks].filter(Boolean).join(' · ') || '-',
      ]);
    }

    case 'carhsn': {
      const buckets = new Map<string, { desc: string; qty: number; rate: number; total: number; taxable: number; tax: number }>();
      for (const o of orders) {
        for (const it of o.items || []) {
          const sku = skuById.get(String(it.s)) || pnlSkuById.get(String(it.s));
          const hsn = (sku && 'hsn' in sku ? sku.hsn : '') || '2106';
          const rate = Number(sku?.gst ?? 5);
          const qty = Number(it.q || 0);
          const gross = qty * Number(it.p || 0);
          const taxable = gross / (1 + rate / 100);
          const tax = gross - taxable;
          const b = buckets.get(hsn) || {
            desc: hsnDescMap.get(hsn.slice(0, 4)) || sku?.name || 'Goods',
            qty: 0,
            rate,
            total: 0,
            taxable: 0,
            tax: 0,
          };
          b.qty += qty;
          b.total += gross;
          b.taxable += taxable;
          b.tax += tax;
          buckets.set(hsn, b);
        }
      }
      return Array.from(buckets.entries())
        .sort((a, b) => b[1].total - a[1].total)
        .map(([hsn, v]) => [
          hsn,
          v.desc,
          'NOS',
          v.qty,
          `${v.rate}%`,
          round2(v.total),
          round2(v.taxable),
          0,
          round2(v.tax / 2),
          round2(v.tax / 2),
        ]);
    }

    case 'cargsm': {
      const months = new Map<string, { salTaxable: number; outTax: number; purTaxable: number; inTax: number }>();
      for (const o of orders) {
        const mKey = (o.dsp || o.date || '').slice(0, 7) || '2026-11';
        const bucket = months.get(mKey) || { salTaxable: 0, outTax: 0, purTaxable: 0, inTax: 0 };
        for (const it of o.items || []) {
          const sku = skuById.get(String(it.s)) || pnlSkuById.get(String(it.s));
          const rate = Number(sku?.gst ?? 5);
          const gross = Number(it.q || 0) * Number(it.p || 0);
          const taxable = gross / (1 + rate / 100);
          bucket.salTaxable += taxable;
          bucket.outTax += gross - taxable;
        }
        months.set(mKey, bucket);
      }
      for (const p of purchases) {
        const mKey = (p.date || '').slice(0, 7) || '2026-11';
        const bucket = months.get(mKey) || { salTaxable: 0, outTax: 0, purTaxable: 0, inTax: 0 };
        for (const l of p.lines || []) {
          const base = (l.qty * l.grnPrice) / (1 + (l.gstPercent || 0) / 100);
          bucket.purTaxable += base;
          bucket.inTax += l.qty * l.grnPrice - base;
        }
        months.set(mKey, bucket);
      }
      return Array.from(months.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([m, v]) => [
          m,
          round2(v.salTaxable),
          round2(v.outTax),
          round2(v.purTaxable),
          round2(v.inTax),
          round2(Math.max(0, v.outTax - v.inTax)),
        ]);
    }

    case 'carven': {
      const vStats = new Map<number, { bills: number; taxable: number; tax: number; total: number }>();
      for (const p of purchases) {
        const cur = vStats.get(p.vendorId) || { bills: 0, taxable: 0, tax: 0, total: 0 };
        cur.bills += 1;
        let txb = 0;
        let tx = 0;
        for (const l of p.lines || []) {
          const base = (l.qty * l.grnPrice) / (1 + (l.gstPercent || 0) / 100);
          txb += base;
          tx += l.qty * l.grnPrice - base;
        }
        cur.taxable += txb || p.totalAmount / 1.05;
        cur.tax += tx;
        cur.total += p.totalAmount;
        vStats.set(p.vendorId, cur);
      }
      return vendors.map((v) => {
        const st = vStats.get(v.id) || { bills: 0, taxable: 0, tax: 0, total: 0 };
        const ret = debitNotes.filter((d) => d.vendorId === v.id).reduce((s, d) => s + d.amount, 0);
        return [
          v.name,
          v.gstin || 'URP',
          v.state,
          st.bills,
          round2(st.taxable),
          round2(st.tax),
          round2(st.total),
          round2(ret),
          round2(st.total - ret),
        ];
      });
    }

    case 'carstk': {
      const purQty = new Map<string, number>();
      const salQty = new Map<string, number>();
      const retQty = new Map<string, number>();
      const splitQty = new Map<string, number>();
      for (const p of purchases) {
        for (const l of p.lines || []) {
          purQty.set(String(l.skuId), (purQty.get(String(l.skuId)) || 0) + l.qty);
        }
      }
      for (const o of orders) {
        for (const it of o.items || []) {
          salQty.set(String(it.s), (salQty.get(String(it.s)) || 0) + Number(it.q || 0));
        }
      }
      for (const r of returns) {
        retQty.set(String(r.skuId), (retQty.get(String(r.skuId)) || 0) + Number(r.returnQty || 0));
      }
      for (const sp of getStoredStockSplits()) {
        splitQty.set(String(sp.parentSkuId), (splitQty.get(String(sp.parentSkuId)) || 0) + Number(sp.splitQty || 0));
      }
      return skus.map((s) => {
        const idStr = String(s.id);
        const rateExcl = s.cost / (1 + (s.gst || 0) / 100);
        return [
          s.name,
          s.hsn || '-',
          purQty.get(idStr) || 0,
          salQty.get(idStr) || 0,
          retQty.get(idStr) || 0,
          splitQty.get(idStr) || 0,
          s.stock,
          round2(rateExcl),
          round2(s.stock * rateExcl),
        ];
      });
    }

    case 'carday': {
      const rows: any[][] = [];
      for (const o of orders) {
        const tot = (o.items || []).reduce((s, it) => s + Number(it.q || 0) * Number(it.p || 0), 0);
        rows.push([fmtDmy(o.date), 'Sales invoice', o.inv || o.no, o.custName || 'Customer', 'Sale', round2(tot)]);
      }
      for (const p of purchases) {
        rows.push([fmtDmy(p.date), 'Purchase', p.invoiceNo, p.vendorName, 'Purchase', round2(p.totalAmount)]);
      }
      for (const e of expenses) {
        rows.push([fmtDmy(e.date), 'Expense', e.billNo || `EXP-${String(e.id).slice(-4)}`, e.cat, e.paymentType, round2(e.amt)]);
      }
      for (const r of returns) {
        rows.push([fmtDmy(r.date), 'Sales return', r.invoiceNo || r.orderNo, r.customerName, 'Credit Note', round2(r.returnAmount)]);
      }
      return rows;
    }

    default:
      return [];
  }
}

export function computeGstReturnData(returnMonth: string, financialYear: string) {
  const orders = getAllMergedPnlOrders().filter((o) => o.st !== 'cancelled');
  const customers = getStoredCustomers();
  const custMap = new Map(customers.map((c) => [String(c.id), c]));
  const skus = getStoredSkuProducts();
  const skuById = new Map(skus.map((s) => [String(s.id), s]));
  const pnlSkuById = new Map(PNL_SKUS.map((s) => [String(s.id), s]));
  const purchases: PurchaseRecord[] = getStoredPurchases();
  const vendors: VendorRecord[] = getStoredVendors();
  const vendorMap = new Map<string, VendorRecord>(vendors.map((v) => [String(v.id), v]));
  const returns = getAllCombinedSalesReturns();

  const monthOrders = orders.filter((o) => (o.dsp || o.date || '').startsWith(returnMonth));
  const monthPurchases = purchases.filter((p) => (p.date || '').startsWith(returnMonth));
  const monthReturns = returns.filter((r) => (r.date || '').startsWith(returnMonth));

  let salesTaxable = 0;
  let salesCgst = 0;
  let salesSgst = 0;
  let salesIgst = 0;
  const b2bRows: any[] = [];

  for (const o of monthOrders) {
    const cust = custMap.get(String(o.cust));
    const gstin = (cust?.gstin || '').trim();
    const state = cust?.state || 'Karnataka';
    const isInterstate = gstin.length >= 10 && !gstin.startsWith('29') && state.toLowerCase() !== 'karnataka';
    let oTaxable = 0;
    let oTax = 0;
    for (const it of o.items || []) {
      const sku = skuById.get(String(it.s)) || pnlSkuById.get(String(it.s));
      const rate = Number(sku?.gst ?? 5);
      const gross = Number(it.q || 0) * Number(it.p || 0);
      const base = gross / (1 + rate / 100);
      oTaxable += base;
      oTax += gross - base;
    }
    salesTaxable += oTaxable;
    if (isInterstate) salesIgst += oTax;
    else {
      salesCgst += oTax / 2;
      salesSgst += oTax / 2;
    }
    if (gstin.length >= 10) {
      b2bRows.push({
        invoiceNo: o.inv || o.no,
        date: fmtDmy(o.dsp || o.date),
        customer: o.custName || cust?.shop || 'Customer',
        gstin,
        taxable: round2(oTaxable),
        tax: round2(oTax),
        total: round2(oTaxable + oTax),
      });
    }
  }

  let purTaxable = 0;
  let purCgst = 0;
  let purSgst = 0;
  let purIgst = 0;
  const itcByRate = new Map<number, { taxable: number; igst: number; cgst: number; sgst: number; totalTax: number }>();

  for (const p of monthPurchases) {
    const vend = vendorMap.get(String(p.vendorId));
    const gstin = (vend?.gstin || '').trim();
    const state = vend?.state || 'Karnataka';
    const isInterstate = gstin.length >= 10 && !gstin.startsWith('29') && state.toLowerCase() !== 'karnataka';
    for (const l of p.lines || []) {
      const rate = Number(l.gstPercent || 0);
      const gross = l.qty * l.grnPrice;
      const base = gross / (1 + rate / 100);
      const tax = gross - base;
      purTaxable += base;
      const ig = isInterstate ? tax : 0;
      const cg = isInterstate ? 0 : tax / 2;
      const sg = isInterstate ? 0 : tax / 2;
      purIgst += ig;
      purCgst += cg;
      purSgst += sg;

      const cur = itcByRate.get(rate) || { taxable: 0, igst: 0, cgst: 0, sgst: 0, totalTax: 0 };
      cur.taxable += base;
      cur.igst += ig;
      cur.cgst += cg;
      cur.sgst += sg;
      cur.totalTax += tax;
      itcByRate.set(rate, cur);
    }
  }

  const fyOrders = orders;
  let fyTurnover = 0;
  let fyOutputTax = 0;
  for (const o of fyOrders) {
    for (const it of o.items || []) {
      const sku = skuById.get(String(it.s)) || pnlSkuById.get(String(it.s));
      const rate = Number(sku?.gst ?? 5);
      const gross = Number(it.q || 0) * Number(it.p || 0);
      const base = gross / (1 + rate / 100);
      fyTurnover += base;
      fyOutputTax += gross - base;
    }
  }
  let fyItc = 0;
  for (const p of purchases) {
    for (const l of p.lines || []) {
      const rate = Number(l.gstPercent || 0);
      const gross = l.qty * l.grnPrice;
      fyItc += gross - gross / (1 + rate / 100);
    }
  }

  const outputTaxTotal = salesCgst + salesSgst + salesIgst;
  const itcTotal = purCgst + purSgst + purIgst;

  return {
    gstr1: {
      taxableValue: Math.round(salesTaxable),
      igst: Math.round(salesIgst),
      cgst: Math.round(salesCgst),
      sgst: Math.round(salesSgst),
      invoicesCount: monthOrders.length,
      creditNotesCount: monthReturns.length,
      b2bRows,
    },
    gstr2: {
      purchasesTaxable: Math.round(purTaxable),
      itcIgst: Math.round(purIgst),
      itcCgst: Math.round(purCgst),
      itcSgst: Math.round(purSgst),
      netItc: Math.round(itcTotal),
      billsCount: monthPurchases.length,
      rateRows: Array.from(itcByRate.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([rate, v]) => ({
          rate: `${rate}%`,
          taxable: round2(v.taxable),
          igst: round2(v.igst),
          cgst: round2(v.cgst),
          sgst: round2(v.sgst),
          totalTax: round2(v.totalTax),
        })),
    },
    gstr3b: {
      taxableOutward: round2(salesTaxable),
      outputTax: Math.round(outputTaxTotal),
      netItc: Math.round(itcTotal),
      payInCash: Math.max(0, Math.round(outputTaxTotal - itcTotal)),
      itcCarriedForward: Math.max(0, Math.round(itcTotal - outputTaxTotal)),
      cgst: round2(salesCgst),
      sgst: round2(salesSgst),
      igst: round2(salesIgst),
    },
    gstr9: {
      financialYear,
      turnover: Math.round(fyTurnover),
      outputTax: Math.round(fyOutputTax),
      itcAvailed: Math.round(fyItc),
      paidInCash: Math.max(0, Math.round(fyOutputTax - fyItc)),
      ordersCount: fyOrders.length,
    },
  };
}
