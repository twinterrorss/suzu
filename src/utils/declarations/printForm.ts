// Printable copy of a declaration built as a FormResult (forms 300.00, 200.00, 100.00).
import { escapeHtml as e } from '../exportData';
import { formatCell, isoToDots, type CommonData, type FormResult } from './common';

export function formResultHtml(result: FormResult, data: CommonData): string {
  const rows = (cells: [string, string][]) => cells.map(([k, v]) => `<tr><td>${e(k)}</td><td>${e(v)}</td></tr>`).join('');
  const sections = result.sections.map(section => `<h2>${e(section.title)}</h2>
<table><thead><tr><th>Код строки</th><th>Наименование</th>${section.columns.map(c => `<th class="num">${e(c)}</th>`).join('')}</tr></thead><tbody>
${section.rows.map(row => `<tr><td style="white-space:nowrap">${e(row.code)}</td><td>${e(row.label)}</td>${row.cells.map(cell => `<td class="num">${e(formatCell(cell))}</td>`).join('')}</tr>`).join('')}
</tbody></table>`).join('');
  return `<h1>${e(result.title)}</h1>
<p>Черновик для переноса в кабинет налогоплательщика; суммы в тенге.</p>
<h2>Раздел. Общая информация о налогоплательщике</h2><table><tbody>${rows(result.header)}</tbody></table>
${sections}
<h2>Раздел. Ответственность налогоплательщика</h2><table><tbody>${rows([
    ['ФИО руководителя', data.director], ['Дата подачи декларации', isoToDots(data.submitDate)], ['Код органа государственных доходов по месту нахождения', data.ogdLocation],
    ...(data.ogdResidence ? [['Код органа государственных доходов по месту жительства', data.ogdResidence] as [string, string]] : []),
  ])}</tbody></table>
${result.errors.length ? `<h2>Перед подачей исправьте</h2><ul>${result.errors.map(x => `<li>${e(x)}</li>`).join('')}</ul>` : ''}`;
}
