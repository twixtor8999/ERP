import { apiClient } from '@/lib/api/client';
import { downloadMultiSheetExcelXlsx, type XlsxSheetInput } from '@/lib/utilities/excelExport';

export const HSN_EXPORT_HEADERS = [
  'Sl No',
  'Dc Name',
  'Sku No',
  'Order Created On',
  'UUID',
  'Date',
  'Order No.',
  'Invoice No.',
  'E Way Bill Number',
  'IRN Number',
  'empID',
  'Order Taken By',
  'Order Taken Email',
  'Main Category',
  'Brand',
  'Customer Name',
  'Party GSTIN',
  'HSN Code',
  'Item Name',
  'Local Name',
  'UOM',
  'Quantity',
  'Return Qty',
  'Net Qty',
  'Return Amount',
  'Move Back',
  'Prime Qty',
  'Total Prime Qty',
  'GST Rate',
  'CESS Rate',
  'Tax Amount',
  'Taxable Value',
  'SGST Amount',
  'CGST Amount',
  'CESS',
  'IGST Amount',
  'Net Amount',
  'Cash Received',
  'Bank Name',
  'Bank Paid',
  'Partial Return Remarks',
  'Reason for Partial Return Remarks',
  'Full Return Remarks',
  'Reason for Full Return Remarks',
  'Route',
  'Pincode',
  'ShopName',
  'Village',
  'Taluk',
  'R-V',
  'R-V-C',
  'Source',
];

export async function exportHsnGstReportXlsx(dateFrom: string, dateTo: string): Promise<number> {
  const res = await apiClient.get<Array<Record<string, any>>>('/api/v1/admin/hsn-gst/export-report', {
    params: { date_from: dateFrom, date_to: dateTo },
  });
  const dataRows = Array.isArray(res.data) ? res.data : [];
  if (dataRows.length === 0) {
    return 0;
  }
  const rows = dataRows.map((rec) =>
    HSN_EXPORT_HEADERS.map((h) => (rec[h] !== undefined && rec[h] !== null ? rec[h] : ''))
  );

  const returnRowsRaw = dataRows.filter(
    (rec) => Number(rec['Return Qty'] || 0) > 0 || Number(rec['Return Amount'] || 0) > 0
  );
  const returnHeaders = [
    'Sl No',
    'Dc Name',
    'Date',
    'Order No.',
    'Invoice No.',
    'Customer Name',
    'Party GSTIN',
    'HSN Code',
    'Item Name',
    'UOM',
    'Ordered Qty',
    'Return Qty',
    'Return Reason',
    'GST Rate',
    'Return Taxable Value',
    'Return SGST',
    'Return CGST',
    'Return Amount',
    'Source',
  ];
  const returnRows: Array<Array<string | number>> = returnRowsRaw.map((rec, i) => [
    i + 1,
    rec['Dc Name'] ?? '',
    rec['Date'] ?? '',
    rec['Order No.'] ?? '',
    rec['Invoice No.'] ?? '',
    rec['Customer Name'] ?? '',
    rec['Party GSTIN'] ?? '',
    rec['HSN Code'] ?? '',
    rec['Item Name'] ?? '',
    rec['UOM'] ?? '',
    Number(rec['Quantity'] || 0),
    Number(rec['Return Qty'] || 0),
    rec['Return Reason'] ?? '',
    Number(rec['GST Rate'] || 0),
    Number(rec['Return Taxable Value'] || 0),
    Number(rec['Return SGST Amount'] || 0),
    Number(rec['Return CGST Amount'] || 0),
    Number(rec['Return Amount'] || 0),
    rec['Source'] ?? '',
  ]);

  const sheets: XlsxSheetInput[] = [
    {
      sheetName: 'data',
      headers: HSN_EXPORT_HEADERS,
      rows,
    },
  ];
  if (returnRows.length > 0) {
    const totOrdQty = returnRows.reduce((s, r) => s + Number(r[10] || 0), 0);
    const totRetQty = returnRows.reduce((s, r) => s + Number(r[11] || 0), 0);
    const totTaxable = Math.round(returnRows.reduce((s, r) => s + Number(r[14] || 0), 0) * 100) / 100;
    const totSgst = Math.round(returnRows.reduce((s, r) => s + Number(r[15] || 0), 0) * 100) / 100;
    const totCgst = Math.round(returnRows.reduce((s, r) => s + Number(r[16] || 0), 0) * 100) / 100;
    const totRetAmt = Math.round(returnRows.reduce((s, r) => s + Number(r[17] || 0), 0) * 100) / 100;
    sheets.push({
      sheetName: 'Sales Returns',
      headers: returnHeaders,
      rows: returnRows,
      summaryRow: [
        '',
        'TOTAL',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        totOrdQty,
        totRetQty,
        '',
        '',
        totTaxable,
        totSgst,
        totCgst,
        totRetAmt,
        '',
      ],
    });
  }

  downloadMultiSheetExcelXlsx(
    `BJPR_GST_HSN_REPORT_${dateFrom}_TO_${dateTo}.xlsx`,
    sheets,
    { plainNumbers: true }
  );
  return rows.length;
}
