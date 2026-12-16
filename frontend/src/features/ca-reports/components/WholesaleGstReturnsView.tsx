import React, { useState, useEffect } from 'react';
import { ArrowLeft, Download, Printer, Search, CheckCircle } from 'lucide-react';
import { useAuthStore } from '@/stores/auth.store';
import { getInvoiceTemplateConfig } from '@/features/orders/utils/invoiceTemplateConfig';
import { apiClient } from '@/lib/api/client';
import { downloadExcelXlsx } from '@/lib/utilities/excelExport';
import { toast } from 'sonner';

interface GstReturnsData {
  gstr1: {
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    invoicesCount: number;
    creditNotesCount: number;
    b2bRows: Array<{
      invoiceNo: string;
      date: string;
      customer: string;
      gstin: string;
      taxable: number;
      tax: number;
      total: number;
    }>;
  };
  gstr2: {
    purchasesTaxable: number;
    itcIgst: number;
    itcCgst: number;
    itcSgst: number;
    netItc: number;
    billsCount: number;
    rateRows: Array<{
      rate: number;
      taxable: number;
      igst: number;
      cgst: number;
      sgst: number;
      totalTax: number;
    }>;
  };
  gstr3b: {
    taxableOutward: number;
    igst: number;
    cgst: number;
    sgst: number;
    outputTax: number;
    netItc: number;
    payInCash: number;
    itcCarriedForward: number;
  };
  gstr9: {
    ordersCount: number;
    turnover: number;
    outputTax: number;
    itcAvailed: number;
    paidInCash: number;
  };
}

const EMPTY_GST_DATA: GstReturnsData = {
  gstr1: { taxableValue: 0, igst: 0, cgst: 0, sgst: 0, invoicesCount: 0, creditNotesCount: 0, b2bRows: [] },
  gstr2: { purchasesTaxable: 0, itcIgst: 0, itcCgst: 0, itcSgst: 0, netItc: 0, billsCount: 0, rateRows: [] },
  gstr3b: { taxableOutward: 0, igst: 0, cgst: 0, sgst: 0, outputTax: 0, netItc: 0, payInCash: 0, itcCarriedForward: 0 },
  gstr9: { ordersCount: 0, turnover: 0, outputTax: 0, itcAvailed: 0, paidInCash: 0 },
};

interface Props {
  initialReturnTab?: '1' | '2' | '3b' | '9';
  onNavigateToReport: (reportId: string) => void;
  onBack?: () => void;
}

export const WholesaleGstReturnsView: React.FC<Props> = ({
  initialReturnTab = '1',
  onNavigateToReport,
  onBack,
}) => {
  const [returnType, setReturnType] = useState<'1' | '2' | '3b' | '9'>(initialReturnTab);
  useEffect(() => {
    setReturnType(initialReturnTab);
  }, [initialReturnTab]);
  const [filingMode, setFilingMode] = useState('Monthly');
  const [returnMonth, setReturnMonth] = useState(() => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 7));
  const [financialYear, setFinancialYear] = useState('FY 2025-26');
  const [searchTerm, setSearchTerm] = useState('');

  const user = useAuthStore((s) => s.user);
  const cfg = getInvoiceTemplateConfig();
  const companyName = user?.organizationName || cfg.companyName || 'My Wholesale Distribution';
  const companyGstin = cfg.gstin || '29ABCDE1234F1Z5';

  const [gstData, setGstData] = useState<GstReturnsData>(EMPTY_GST_DATA);

  useEffect(() => {
    let active = true;
    apiClient
      .get<GstReturnsData>('/api/v1/admin/ca-reports/gst-returns', {
        params: { return_month: returnMonth, financial_year: financialYear },
      })
      .then((res) => {
        if (active && res.data?.gstr1) setGstData(res.data);
      })
      .catch(() => {
        if (active) toast.error('Failed to load GST returns from server');
      });
    return () => {
      active = false;
    };
  }, [returnMonth, financialYear]);

  const periodLabel =
    returnType === '9'
      ? financialYear
      : new Date(`${returnMonth}-01T00:00:00`).toLocaleDateString('en-IN', {
          month: 'long',
          year: 'numeric',
        });
  const dueDateLabel = returnType === '1'
    ? '11th of next month'
    : returnType === '2'
    ? 'Generated on the portal on the 14th — match these bills before filing GSTR-3B'
    : returnType === '3b'
    ? '20th of next month'
    : '31-12-2026';

  const fmtRs = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

  // Subtitles per GSTR tab matching screenshots 1-4
  const SUBTITLES: Record<string, string> = {
    '1': "GSTR-1 · Sales return — B2B, B2C, credit notes, HSN, documents. CGST / SGST / IGST is split on every sale from the customer's GSTIN (or state). Please let your CA check before filing on the GST portal.",
    '2': "GSTR-2 · Inward supplies and ITC — to match with GSTR-2B. CGST / SGST / IGST is split on every sale from the customer's GSTIN (or state). Please let your CA check before filing on the GST portal.",
    '3b': "GSTR-3B · Monthly summary and tax payment. CGST / SGST / IGST is split on every sale from the customer's GSTIN (or state). Please let your CA check before filing on the GST portal.",
    '9': "GSTR-9 · Annual return for the financial year. CGST / SGST / IGST is split on every sale from the customer's GSTIN (or state). Please let your CA check before filing on the GST portal.",
  };

  const handleExport = () => {
    const periodSlug = returnType === '9' ? financialYear.replace(/\s+/g, '_') : returnMonth;
    if (returnType === '1') {
      if (gstData.gstr1.b2bRows.length > 0) {
        downloadExcelXlsx(
          `GSTR1_B2B_${periodSlug}.xlsx`,
          'b2b',
          ['Date', 'Invoice No', 'Customer', 'GSTIN', 'Taxable Value', 'Tax', 'Total'],
          gstData.gstr1.b2bRows.map((r) => [
            r.date,
            r.invoiceNo,
            r.customer,
            r.gstin,
            r.taxable,
            r.tax,
            r.total,
          ]),
          undefined,
          { plainNumbers: true }
        );
      } else {
        downloadExcelXlsx(
          `GSTR1_Summary_${periodSlug}.xlsx`,
          'GSTR-1 Summary',
          ['Period', 'Company', 'GSTIN', 'Taxable Value', 'IGST', 'CGST', 'SGST', 'Invoices', 'Credit Notes'],
          [[
            periodLabel,
            companyName,
            companyGstin,
            gstData.gstr1.taxableValue,
            gstData.gstr1.igst,
            gstData.gstr1.cgst,
            gstData.gstr1.sgst,
            gstData.gstr1.invoicesCount,
            gstData.gstr1.creditNotesCount,
          ]],
          undefined,
          { plainNumbers: true }
        );
      }
    } else if (returnType === '2') {
      downloadExcelXlsx(
        `GSTR2_ITC_${periodSlug}.xlsx`,
        'GSTR-2 ITC',
        ['Rate', 'Taxable Value', 'IGST', 'CGST', 'SGST', 'Total Tax'],
        gstData.gstr2.rateRows.map((rr) => [
          rr.rate,
          rr.taxable,
          rr.igst,
          rr.cgst,
          rr.sgst,
          rr.totalTax,
        ]),
        undefined,
        { plainNumbers: true }
      );
    } else if (returnType === '3b') {
      downloadExcelXlsx(
        `GSTR3B_${periodSlug}.xlsx`,
        '3.1',
        ['Nature of Supplies', 'Total Taxable Value', 'Integrated Tax', 'Central Tax', 'State/UT Tax', 'Cess'],
        [
          [
            '(a) Outward taxable supplies (other than zero rated, nil rated and exempted)',
            gstData.gstr3b.taxableOutward,
            gstData.gstr3b.igst,
            gstData.gstr3b.cgst,
            gstData.gstr3b.sgst,
            0,
          ],
          ['(b) Outward taxable supplies (zero rated)', 0, 0, 0, 0, 0],
          ['(c) Other outward supplies (nil rated, exempted)', 0, 0, 0, 0, 0],
          ['(d) Inward supplies (liable to reverse charge)', 0, 0, 0, 0, 0],
          ['(e) Non-GST outward supplies', 0, 0, 0, 0, 0],
        ],
        undefined,
        { plainNumbers: true }
      );
    } else {
      downloadExcelXlsx(
        `GSTR9_${periodSlug}.xlsx`,
        'GSTR-9',
        ['Financial Year', 'Company', 'GSTIN', 'Invoices', 'Taxable Turnover', 'Total Output Tax', 'Total ITC Availed', 'Net Tax Paid in Cash'],
        [[
          financialYear,
          companyName,
          companyGstin,
          gstData.gstr9.ordersCount,
          gstData.gstr9.turnover,
          gstData.gstr9.outputTax,
          gstData.gstr9.itcAvailed,
          gstData.gstr9.paidInCash,
        ]],
        undefined,
        { plainNumbers: true }
      );
    }
    toast.success(`Exported GSTR-${returnType.toUpperCase()} Excel (.xlsx)`);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4 text-slate-800">
      {/* Top action row */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-lg border border-slate-200 shadow-2xs">
        <button
          onClick={onBack}
          className="bg-[#1e40af] hover:bg-blue-800 text-white px-3.5 py-1.5 rounded flex items-center gap-1.5 font-bold text-xs transition shadow-2xs"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
      </div>

      {/* Title & Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">GST Returns</h2>
          <p className="text-xs text-slate-500 mt-0.5 max-w-4xl leading-relaxed">
            {SUBTITLES[returnType]}
          </p>
        </div>

        <button
          onClick={handleExport}
          className="bg-[#0f2d59] hover:bg-slate-900 text-white px-3.5 py-1.5 rounded text-xs font-bold flex items-center gap-1.5 transition shadow-2xs"
        >
          <Download className="w-3.5 h-3.5" /> Export
        </button>
      </div>

      {/* Search Input */}
      <div>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search in this page..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-white border border-slate-200 rounded-md pl-9 pr-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* 4 Big GSTR Selector Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { id: '1', title: 'GSTR-1', sub: 'Monthly' },
          { id: '2', title: 'GSTR-2', sub: 'Purchases' },
          { id: '3b', title: 'GSTR-3B', sub: 'Monthly' },
          { id: '9', title: 'GSTR-9', sub: 'Yearly' },
        ].map((card) => {
          const isSelected = returnType === card.id;
          return (
            <button
              key={card.id}
              onClick={() => setReturnType(card.id as any)}
              className={`p-3.5 rounded-xl border text-center transition flex flex-col items-center justify-center ${
                isSelected
                  ? 'bg-[#0f4d4a] text-white border-[#0f4d4a] shadow-sm'
                  : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              <span className="text-base font-black tracking-wide">{card.title}</span>
              <span
                className={`text-xs mt-0.5 ${
                  isSelected ? 'text-teal-200' : 'text-slate-500'
                }`}
              >
                {card.sub}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter Row: Filing, Return month / Financial year, Print */}
      <div className="flex flex-wrap items-center gap-4 bg-white p-3 rounded-lg border border-slate-200 shadow-2xs text-xs">
        {returnType !== '9' ? (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-slate-600 font-semibold">Filing</span>
              <select
                value={filingMode}
                onChange={(e) => setFilingMode(e.target.value)}
                className="border border-slate-300 rounded px-2.5 py-1 text-xs bg-white text-slate-700 min-w-[120px]"
              >
                <option value="Monthly">Monthly</option>
                <option value="Quarterly">Quarterly (QRMP)</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-slate-600 font-semibold">Return month</span>
              <input
                type="month"
                value={returnMonth}
                onChange={(e) => setReturnMonth(e.target.value)}
                className="border border-slate-300 rounded px-2.5 py-1 text-xs bg-white text-slate-700"
              />
            </label>
          </>
        ) : (
          <label className="flex flex-col gap-1">
            <span className="text-slate-600 font-semibold">Financial year</span>
            <select
              value={financialYear}
              onChange={(e) => setFinancialYear(e.target.value)}
              className="border border-slate-300 rounded px-2.5 py-1 text-xs bg-white text-slate-700 min-w-[140px]"
            >
              <option value="FY 2025-26">FY 2025-26</option>
              <option value="FY 2024-25">FY 2024-25</option>
              <option value="FY 2023-24">FY 2023-24</option>
            </select>
          </label>
        )}

        <button
          onClick={handlePrint}
          className="mt-auto px-3.5 py-1.5 border border-slate-300 rounded text-xs font-bold text-slate-700 bg-slate-50 hover:bg-slate-100 flex items-center gap-1.5 transition"
        >
          <Printer className="w-3.5 h-3.5" /> Print
        </button>
      </div>

      {/* Quick link pills to Other CA reports */}
      <div className="space-y-1.5">
        <span className="text-xs font-bold text-slate-600 block">Other CA reports</span>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'carsal', label: 'Sales Register' },
            { id: 'carpur', label: 'Purchase Register' },
            { id: 'carcdn', label: 'Credit / Debit Notes' },
            { id: 'carhsn', label: 'HSN Summary' },
            { id: 'cargsm', label: 'GST Summary (month wise)' },
            { id: 'carven', label: 'Vendor wise Purchases' },
            { id: 'carstk', label: 'Stock Summary' },
            { id: 'carexp', label: 'Expense Register' },
            { id: 'carday', label: 'Day Book' },
          ].map((pill) => (
            <button
              key={pill.id}
              onClick={() => onNavigateToReport(pill.id)}
              className="px-3 py-1 text-xs font-medium rounded-full bg-slate-50 hover:bg-blue-50 hover:text-blue-800 text-slate-700 border border-slate-200 transition"
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* Business Details Card (4 Columns) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white p-3 rounded-xl border border-slate-200 text-xs shadow-2xs">
        <div>
          <span className="text-slate-500 block">Business</span>
          <b className="text-slate-900 font-bold text-sm">{companyName}</b>
        </div>
        <div>
          <span className="text-slate-500 block">GSTIN</span>
          <b className="text-slate-900 font-mono font-bold text-sm">{companyGstin}</b>
        </div>
        <div>
          <span className="text-slate-500 block">Period</span>
          <b className="text-slate-900 font-bold text-sm">
            {periodLabel}
          </b>
        </div>
        <div>
          <span className="text-slate-500 block">
            {returnType === '1'
              ? 'GSTR-1 due'
              : returnType === '2'
              ? 'GSTR-2B'
              : returnType === '3b'
              ? 'GSTR-3B due'
              : 'GSTR 9 due'}
          </span>
          <b className="text-slate-900 font-bold text-sm">
            {dueDateLabel}
          </b>
          {returnType === '9' && (
            <small className="block text-slate-500 text-[10px] mt-0.5">
              Note: Optional when yearly turnover is up to ₹2 crore — confirm with your CA
            </small>
          )}
        </div>
      </div>

      {/* KPI Tiles Container */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
        {returnType === '1' && (
          <>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">Taxable value</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr1.taxableValue)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">IGST</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr1.igst)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">CGST</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr1.cgst)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">SGST</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr1.sgst)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">Invoices</span>
              <b className="text-base font-bold text-teal-800">{gstData.gstr1.invoicesCount}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">Credit notes</span>
              <b className="text-base font-bold text-teal-800">{gstData.gstr1.creditNotesCount}</b>
            </div>
          </>
        )}

        {returnType === '2' && (
          <>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">Purchases taxable</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr2.purchasesTaxable)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">ITC IGST</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr2.itcIgst)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">ITC CGST</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr2.itcCgst)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">ITC SGST</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr2.itcSgst)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">Net ITC (after returns)</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr2.netItc)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5">
              <span className="text-xs text-slate-600 block">Bills</span>
              <b className="text-base font-bold text-teal-800">{gstData.gstr2.billsCount}</b>
            </div>
          </>
        )}

        {returnType === '3b' && (
          <>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5 sm:col-span-1.5">
              <span className="text-xs text-slate-600 block">Output tax</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr3b.outputTax)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5 sm:col-span-1.5">
              <span className="text-xs text-slate-600 block">Net ITC</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr3b.netItc)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5 sm:col-span-1.5">
              <span className="text-xs text-slate-600 block">Pay in cash</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr3b.payInCash)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5 sm:col-span-1.5">
              <span className="text-xs text-slate-600 block">ITC carried forward</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr3b.itcCarriedForward)}</b>
            </div>
          </>
        )}

        {returnType === '9' && (
          <>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5 sm:col-span-1.5">
              <span className="text-xs text-slate-600 block">Turnover (4N + 5)</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr9.turnover)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5 sm:col-span-1.5">
              <span className="text-xs text-slate-600 block">Output tax</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr9.outputTax)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5 sm:col-span-1.5">
              <span className="text-xs text-slate-600 block">ITC availed</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr9.itcAvailed)}</b>
            </div>
            <div className="bg-teal-50/50 border border-teal-200/60 rounded-xl p-2.5 sm:col-span-1.5">
              <span className="text-xs text-slate-600 block">Paid in cash</span>
              <b className="text-base font-bold text-teal-800">{fmtRs(gstData.gstr9.paidInCash)}</b>
            </div>
          </>
        )}
      </div>

      {/* Status banner */}
      <div className="bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-2 text-xs flex items-center gap-2 text-amber-900 font-medium">
        <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
        <span>Computed directly from live orders, purchase bills &amp; SKU HSN rates for {periodLabel}</span>
      </div>

      {/* Return Table Content Section */}
      <div className="space-y-2">
        {returnType === '1' && (
          <div className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-2xs">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-xs text-slate-800">
                4A · B2B invoices Customers with GSTIN — one row per invoice
              </span>
              <span className="text-xs text-slate-500">{gstData.gstr1.b2bRows.length} row(s) · sheet &quot;b2b&quot;</span>
            </div>
            {gstData.gstr1.b2bRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                All {gstData.gstr1.invoicesCount} invoice(s) in {periodLabel} are B2C / unregistered retail shops (reported in B2CS summary).
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#1e40af] text-white font-semibold">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Invoice No</th>
                      <th className="py-2 px-3">Customer</th>
                      <th className="py-2 px-3">GSTIN</th>
                      <th className="py-2 px-3 text-right">Taxable</th>
                      <th className="py-2 px-3 text-right">Tax</th>
                      <th className="py-2 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {gstData.gstr1.b2bRows.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono">{r.date}</td>
                        <td className="py-2 px-3 font-mono font-bold">{r.invoiceNo}</td>
                        <td className="py-2 px-3">{r.customer}</td>
                        <td className="py-2 px-3 font-mono">{r.gstin}</td>
                        <td className="py-2 px-3 text-right font-mono">₹{r.taxable.toLocaleString('en-IN')}</td>
                        <td className="py-2 px-3 text-right font-mono">₹{r.tax.toLocaleString('en-IN')}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">₹{r.total.toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {returnType === '2' && (
          <div className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-2xs">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-xs text-slate-800">
                ITC summary by rate From purchase bills — match each bill in GSTR-2B
              </span>
              <span className="text-xs text-slate-500">{gstData.gstr2.rateRows.length} row(s)</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#1e40af] text-white font-semibold">
                  <tr>
                    <th className="py-2.5 px-4">Rate</th>
                    <th className="py-2.5 px-4">Taxable Value</th>
                    <th className="py-2.5 px-4">IGST</th>
                    <th className="py-2.5 px-4">CGST</th>
                    <th className="py-2.5 px-4">SGST</th>
                    <th className="py-2.5 px-4">Total Tax</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {gstData.gstr2.rateRows.length === 0 ? (
                    <tr><td colSpan={6} className="py-6 text-center text-slate-500">No purchase bills in this month.</td></tr>
                  ) : (
                    gstData.gstr2.rateRows.map((rr) => (
                      <tr key={rr.rate} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-bold">{rr.rate}</td>
                        <td className="py-2.5 px-4 font-mono">₹{rr.taxable.toLocaleString('en-IN')}</td>
                        <td className="py-2.5 px-4 font-mono">₹{rr.igst.toLocaleString('en-IN')}</td>
                        <td className="py-2.5 px-4 font-mono">₹{rr.cgst.toLocaleString('en-IN')}</td>
                        <td className="py-2.5 px-4 font-mono">₹{rr.sgst.toLocaleString('en-IN')}</td>
                        <td className="py-2.5 px-4 font-mono font-bold text-teal-800">₹{rr.totalTax.toLocaleString('en-IN')}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {returnType === '3b' && (
          <div className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-2xs">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-xs text-slate-800">
                3.1 · Outward and inward supplies liable to reverse charge
              </span>
              <span className="text-xs text-slate-500">5 row(s) · sheet &quot;3.1&quot;</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#1e40af] text-white font-semibold">
                  <tr>
                    <th className="py-2.5 px-4">Nature of Supplies</th>
                    <th className="py-2.5 px-4 text-right">Total Taxable Value</th>
                    <th className="py-2.5 px-4 text-right">Integrated Tax</th>
                    <th className="py-2.5 px-4 text-right">Central Tax</th>
                    <th className="py-2.5 px-4 text-right">State/UT Tax</th>
                    <th className="py-2.5 px-4 text-right">Cess</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-slate-800">(a) Outward taxable supplies (other than zero rated, nil rated and exempted)</td>
                    <td className="py-2.5 px-4 text-right font-mono">{gstData.gstr3b.taxableOutward.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{gstData.gstr3b.igst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{gstData.gstr3b.cgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{gstData.gstr3b.sgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-slate-800">(b) Outward taxable supplies (zero rated)</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-slate-800">(c) Other outward supplies (nil rated, exempted)</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-slate-800">(d) Inward supplies (liable to reverse charge)</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-slate-800">(e) Non-GST outward supplies</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                    <td className="py-2.5 px-4 text-right font-mono">0.00</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {returnType === '9' && (
          <div className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-2xs">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-xs text-slate-800">
                Pt II · Annual Return Summary ({financialYear})
              </span>
              <span className="text-xs text-slate-500">{gstData.gstr9.ordersCount} invoices</span>
            </div>
            <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <div className="text-slate-500">Taxable Turnover</div>
                <div className="font-bold text-slate-900 text-sm mt-0.5">{fmtRs(gstData.gstr9.turnover)}</div>
              </div>
              <div>
                <div className="text-slate-500">Total Output Tax</div>
                <div className="font-bold text-slate-900 text-sm mt-0.5">{fmtRs(gstData.gstr9.outputTax)}</div>
              </div>
              <div>
                <div className="text-slate-500">Total ITC Availed</div>
                <div className="font-bold text-slate-900 text-sm mt-0.5">{fmtRs(gstData.gstr9.itcAvailed)}</div>
              </div>
              <div>
                <div className="text-slate-500">Net Tax Paid in Cash</div>
                <div className="font-bold text-slate-900 text-sm mt-0.5">{fmtRs(gstData.gstr9.paidInCash)}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
