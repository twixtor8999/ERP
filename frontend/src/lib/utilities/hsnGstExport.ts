import { apiClient } from '@/lib/api/client';
import { downloadExcelXlsx } from '@/lib/utilities/excelExport';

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
  downloadExcelXlsx(
    `BJPR_GST_HSN_REPORT_${dateFrom}_TO_${dateTo}.xlsx`,
    'data',
    HSN_EXPORT_HEADERS,
    rows,
    undefined,
    { plainNumbers: true }
  );
  return rows.length;
}
