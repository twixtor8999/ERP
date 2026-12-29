/**
 * Shared Browser CSV / Excel Export Utility for Siddeshwar ERP
 * Supports UTF-8 with BOM so Excel correctly parses symbols and Hindi/Kannada/Special characters.
 */

export function downloadCsv(filename: string, headers: string[], rows: (string | number | boolean | null | undefined)[][]): void {
  if (!rows || rows.length === 0) {
    return;
  }

  const escapeCell = (cell: string | number | boolean | null | undefined): string => {
    if (cell === null || cell === undefined) return '""';
    const str = String(cell).replace(/[\r\n\t]+/g, ' ');
    return `"${str.replace(/"/g, '""')}"`;
  };

  const headerLine = headers.map(escapeCell).join(',');
  const rowLines = rows.map((r) => r.map(escapeCell).join(',')).join('\r\n');
  const csvContent = '\uFEFF' + headerLine + '\r\n' + rowLines;

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  const safeBase = filename.replace(/[<>:"/\\|?*]+/g, '_');
  const cleanFilename = safeBase.endsWith('.csv') ? safeBase : `${safeBase}.csv`;
  link.setAttribute('download', cleanFilename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Defer revocation so the browser download manager can finish reading the blob
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
