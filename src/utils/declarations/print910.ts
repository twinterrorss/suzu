// Printable copy of form 910.00 with appendix 910.01, laid out by the sections of the official blank.
import { escapeHtml as e } from '../exportData';
import { DECLARATION_KINDS, halfLabel, type Declaration910, type Result910 } from './form910';

const day = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('.') : iso;
const code = (value: string) => `<td style="white-space:nowrap">${e(value)}</td>`;
const n = (value: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value);

export function declaration910Html(declaration: Declaration910, result: Result910): string {
  const d = declaration.data;
  const rows = (cells: [string, string][]) => cells.map(([k, v]) => `<tr><td>${e(k)}</td><td>${e(v)}</td></tr>`).join('');
  const social = result.social ? `<h2>Раздел. Исчисление социальных платежей за индивидуального предпринимателя</h2>
<table><thead><tr><th>Код строки</th><th>Наименование</th>${['I','II','III','IV','V','VI'].map(m => `<th class="num">${m} мес</th>`).join('')}<th class="num">VII Итого</th></tr></thead><tbody>
${result.social.map(row => `<tr>${code(row.code)}<td>${e(row.label)}</td>${row.months.map(v => `<td class="num">${n(v)}</td>`).join('')}<td class="num">${n(row.total)}</td></tr>`).join('')}
</tbody></table>` : '';
  return `<h1>Декларация для налогоплательщиков, применяющих специальный налоговый режим на основе упрощённой декларации — форма 910.00</h1>
<p>${e(halfLabel(declaration.year, declaration.period))} · ${e(DECLARATION_KINDS[declaration.kind])}. Черновик для переноса в кабинет налогоплательщика; суммы в тенге.</p>
<h2>Раздел. Общая информация о налогоплательщике</h2><table><tbody>${rows(result.header)}</tbody></table>
<h2>Раздел. Исчисленные налоги</h2>
<table><thead><tr><th>Код строки</th><th>Наименование</th><th class="num">Сумма</th></tr></thead><tbody>
${result.lines.map(line => `<tr>${code(line.code)}<td>${e(line.label)}</td><td class="num">${n(line.value)}</td></tr>`).join('')}
</tbody></table>
${social}
<h2>Раздел. Ответственность налогоплательщика</h2><table><tbody>${rows([
    ['ФИО руководителя', d.director], ['Дата подачи декларации', day(d.submitDate)],
    ['Код органа государственных доходов по месту нахождения', d.ogdLocation],
    ['Код органа государственных доходов по месту жительства', d.ogdResidence],
  ])}</tbody></table>
<h2>Приложение 910.01. Информация о месте осуществления деятельности</h2>
<table><thead><tr><th>A №</th><th>B код УГД</th><th>C город (село, посёлок)</th><th>D улица</th><th>E дом</th><th>F квартира (офис)</th></tr></thead><tbody>
${result.appendix.map(r => `<tr><td>${r.n}</td><td>${e(r.place.ugd)}</td><td>${e(r.place.city)}</td><td>${e(r.place.street)}</td><td>${e(r.place.house)}</td><td>${e(r.place.flat)}</td></tr>`).join('')}
</tbody></table>
<h2>Приложение 910.01. Исчисленные налоги</h2>
<p>910.01.001 Сумма, подлежащая уменьшению в соответствии с пунктом 1 статьи 724 Налогового кодекса: <b>${n(result.appendixReduction)}</b></p>
<table><thead><tr><th>A №</th><th class="num">G Ставка, %</th><th class="num">H Доход</th><th class="num">I Удельный вес, %</th><th class="num">J Сумма к уменьшению</th><th class="num">K Доход для ИПН/КПН</th><th class="num">L ИПН/КПН</th></tr></thead><tbody>
${result.appendix.map(r => `<tr><td>${r.n}</td><td class="num">${n(r.place.rate)}</td><td class="num">${n(r.income)}</td><td class="num">${r.share.toFixed(1).replace('.', ',')}</td><td class="num">${n(r.reduction)}</td><td class="num">${n(r.base)}</td><td class="num">${n(r.tax)}</td></tr>`).join('')}
</tbody></table>
${result.errors.length ? `<h2>Перед подачей исправьте</h2><ul>${result.errors.map(x => `<li>${e(x)}</li>`).join('')}</ul>` : ''}`;
}
