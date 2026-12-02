import type { Cell } from 'write-excel-file/universal';
import { trackExport } from '@/lib/analytics';

export type ExportCell = string | number | null | undefined;
export interface ExportTable { title: string; headers: string[]; rows: ExportCell[][] }
export const escapeHtml = (value: ExportCell) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const fileName = (title: string) => title.replace(/[<>:"/\\|?*]/g, '_');
function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function downloadCsv(table: ExportTable) {
  const cell = (value: ExportCell) => {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g,'""') + '"';
  };
  const text = '\uFEFF' + [table.headers, ...table.rows].map(row => row.map(cell).join(';')).join('\r\n');
  downloadBlob(new Blob([text], {type:'text/csv;charset=utf-8'}), fileName(table.title) + '.csv');
  trackExport('csv');
}
/** Real OOXML workbook. Text stays text, including values that look like formulas. */
export async function downloadExcel(table: ExportTable, dateColumns: number[] = []) {
  // The universal entry point works with the app's CSP without a blob-backed worker.
  const { default: writeExcelFile } = await import('write-excel-file/universal');
  const rows: Cell[][] = [
    table.headers.map(value => ({ value, type: String, fontWeight: 'bold', wrap: true })),
    ...table.rows.map(row => row.map((value, column): Cell => {
      if (typeof value === 'number') return { value, type: Number, format: '#,##0.00' };
      if (dateColumns.includes(column) && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const date = new Date(value + 'T00:00:00Z');
        if (Number.isFinite(date.getTime())) return { value: date, type: Date, format: 'dd.mm.yyyy' };
      }
      return { value: String(value ?? ''), type: String, format: '@', wrap: true };
    })),
  ];
  const columns = table.headers.map((header, column) => ({
    width: Math.min(48, table.rows.reduce((width, row) => Math.max(width, String(row[column] ?? '').length + 2), Math.max(14, header.length + 2))),
  }));
  const blob = await writeExcelFile(rows, { sheet: 'Операции', columns, stickyRowsCount: 1 }).toBlob();
  downloadBlob(blob, fileName(table.title) + '.xlsx');
  trackExport('xlsx');
}
/** Prints a complete HTML document through a hidden frame. `body` must already be escaped. */
export function printHtml(title: string, body: string, page = 'A4 landscape') {
  const frame = document.createElement('iframe'); frame.style.cssText='position:fixed;left:-10000px;width:1000px;height:800px';
  frame.title=title;
  frame.onload=()=>{frame.contentWindow?.focus();frame.contentWindow?.print();};
  frame.srcdoc=`<!doctype html><html lang="ru"><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>@page{size:${page};margin:12mm}body{font:12px Arial,sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #aaa;padding:6px;text-align:left;overflow-wrap:anywhere}tr{break-inside:avoid}thead{display:table-header-group}h2{font-size:14px;background:#222;color:#fff;padding:4px 8px;margin:16px 0 8px}.num{text-align:right;white-space:nowrap}</style>${body}</html>`;
  document.body.appendChild(frame);
  trackExport('print');
  setTimeout(()=>frame.remove(),60000);
}

/** Uses the browser's Unicode fonts and paginated printing; the user can select Save as PDF. */
export function printTable(table: ExportTable) {
  printHtml(table.title, `<h1>${escapeHtml(table.title)}</h1><table><thead><tr>${table.headers.map(h=>'<th>'+escapeHtml(h)+'</th>').join('')}</tr></thead><tbody>${table.rows.map(row=>'<tr>'+row.map(c=>'<td>'+escapeHtml(c)+'</td>').join('')+'</tr>').join('')}</tbody></table>`);
}
