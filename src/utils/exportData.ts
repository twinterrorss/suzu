export type ExportCell = string | number | null | undefined;
export interface ExportTable { title: string; headers: string[]; rows: ExportCell[][] }
const escapeHtml = (value: ExportCell) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function downloadCsv(table: ExportTable) {
  const cell = (value: ExportCell) => {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g,'""') + '"';
  };
  const text = '\uFEFF' + [table.headers, ...table.rows].map(row => row.map(cell).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], {type:'text/csv;charset=utf-8'}));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = table.title.replace(/[<>:"/\\|?*]/g,'_') + '.csv'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** Uses the browser's Unicode fonts and paginated printing; the user can select Save as PDF. */
export function printTable(table: ExportTable) {
  const frame = document.createElement('iframe'); frame.style.cssText='position:fixed;left:-10000px;width:1000px;height:800px';
  frame.title=table.title;
  frame.onload=()=>{frame.contentWindow?.focus();frame.contentWindow?.print();};
  frame.srcdoc=`<!doctype html><html lang="ru"><meta charset="utf-8"><title>${escapeHtml(table.title)}</title><style>@page{size:A4 landscape;margin:12mm}body{font:12px Arial,sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #aaa;padding:6px;text-align:left;overflow-wrap:anywhere}tr{break-inside:avoid}thead{display:table-header-group}</style><h1>${escapeHtml(table.title)}</h1><table><thead><tr>${table.headers.map(h=>'<th>'+escapeHtml(h)+'</th>').join('')}</tr></thead><tbody>${table.rows.map(row=>'<tr>'+row.map(c=>'<td>'+escapeHtml(c)+'</td>').join('')+'</tr>').join('')}</tbody></table></html>`;
  document.body.appendChild(frame);
  setTimeout(()=>frame.remove(),60000);
}
