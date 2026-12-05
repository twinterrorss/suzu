// Turns a list saved from 1C to Excel («Ещё → Вывести список», or a report such as «Остатки товаров»)
// into Suzu records: finds the header row, matches columns by the names 1C uses, checks every row and
// says per row what will happen. Pure functions, so the rules are testable without a browser.
import type { Cell } from './xlsx';

export type ImportKind = 'clients' | 'inventory' | 'employees';

export interface FieldSpec { key: string; label: string; required?: boolean; synonyms: string[] }

/** Column names as 1C writes them in Kazakhstan configurations (2.0 and 3.0), lower case. */
export const FIELDS: Record<ImportKind, FieldSpec[]> = {
  clients: [
    { key: 'name', label: 'Наименование', required: true, synonyms: ['наименование', 'контрагент', 'полное наименование', 'наименование полное', 'название', 'покупатель', 'поставщик'] },
    { key: 'bin_iin', label: 'БИН/ИИН', required: true, synonyms: ['бин/иин', 'иин/бин', 'бин', 'иин', 'бин / иин', 'иин / бин', 'идентификационный номер', 'рнн/бин', 'бин (иин)', 'иин (бин)'] },
    { key: 'kind', label: 'Вид (юр./физ. лицо)', synonyms: ['юр./физ. лицо', 'юр. / физ. лицо', 'юридическое / физическое лицо', 'юридическое/физическое лицо', 'вид контрагента', 'вид', 'тип контрагента', 'юр/физ лицо'] },
    { key: 'phone', label: 'Телефон', synonyms: ['телефон', 'телефоны', 'контактный телефон', 'телефон контрагента'] },
    { key: 'email', label: 'Email', synonyms: ['email', 'e-mail', 'электронная почта', 'адрес электронной почты', 'эл. почта'] },
    { key: 'address', label: 'Адрес', synonyms: ['юридический адрес', 'адрес', 'фактический адрес', 'юр. адрес'] },
    { key: 'contact_person', label: 'Контактное лицо', synonyms: ['контактное лицо', 'руководитель', 'основное контактное лицо'] },
    { key: 'notes', label: 'Комментарий', synonyms: ['комментарий', 'примечание', 'дополнительная информация'] },
  ],
  inventory: [
    { key: 'name', label: 'Номенклатура', required: true, synonyms: ['номенклатура', 'наименование', 'товар', 'наименование полное', 'полное наименование', 'товар, материал'] },
    { key: 'code', label: 'Код или артикул', synonyms: ['код', 'артикул', 'код номенклатуры'] },
    { key: 'category', label: 'Группа', synonyms: ['группа', 'группа номенклатуры', 'вид номенклатуры', 'родитель', 'категория', 'номенклатурная группа'] },
    { key: 'quantity', label: 'Количество (остаток)', synonyms: ['количество', 'остаток', 'конечный остаток', 'количество конечный остаток', 'кол-во', 'количество остаток', 'остаток количество', 'кон. остаток', 'количество на конец'] },
    { key: 'price', label: 'Цена', synonyms: ['цена', 'учетная цена', 'учётная цена', 'себестоимость единицы', 'цена за единицу'] },
    { key: 'sum', label: 'Сумма (стоимость остатка)', synonyms: ['сумма', 'стоимость', 'сумма конечный остаток', 'конечный остаток сумма', 'сумма остаток', 'остаток сумма', 'стоимость остатка', 'сумма на конец'] },
  ],
  employees: [
    { key: 'name', label: 'ФИО', required: true, synonyms: ['фио', 'сотрудник', 'физическое лицо', 'работник', 'наименование', 'ф.и.о.', 'ф. и. о.'] },
    { key: 'position', label: 'Должность', synonyms: ['должность', 'занимаемая должность'] },
    { key: 'hireDate', label: 'Дата приёма', synonyms: ['дата приема', 'дата приёма', 'принят', 'дата начала работы', 'дата поступления'] },
    { key: 'salary', label: 'Оклад', synonyms: ['оклад', 'тариф', 'тарифная ставка', 'размер оклада', 'оклад (тариф)', 'оклад / тариф', 'начисление'] },
    { key: 'employmentType', label: 'Вид занятости', synonyms: ['вид занятости', 'вид занятости сотрудника', 'занятость'] },
    { key: 'dismissed', label: 'Дата увольнения', synonyms: ['дата увольнения', 'уволен'] },
  ],
};

export const KIND_TITLES: Record<ImportKind, string> = { clients: 'Контрагенты', inventory: 'Номенклатура и остатки', employees: 'Сотрудники' };

const norm = (value: Cell) => String(value ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[\s\u00a0]+/g, ' ').replace(/\s*([/().,])\s*/g, '$1').trim();
const normalizedSynonyms = (spec: FieldSpec) => spec.synonyms.map(s => norm(s));

/** The header is the row among the first 40 that names the most known columns, including a required one. */
export function findHeader(rows: Cell[][], kind: ImportKind): number {
  let best = -1, bestScore = 0;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const cells = new Set(rows[i].map(norm));
    let score = 0, hasRequired = false;
    for (const spec of FIELDS[kind]) if (normalizedSynonyms(spec).some(s => cells.has(s))) { score++; if (spec.required) hasRequired = true; }
    if (hasRequired && score > bestScore) { best = i; bestScore = score; }
  }
  return best;
}

export type Mapping = Record<string, number | null>;

/** Each field gets the first column whose name is one of its synonyms; earlier synonyms win. */
export function autoMap(header: Cell[], kind: ImportKind): Mapping {
  const names = header.map(norm);
  const used = new Set<number>();
  const mapping: Mapping = {};
  for (const spec of FIELDS[kind]) {
    mapping[spec.key] = null;
    for (const synonym of normalizedSynonyms(spec)) {
      const index = names.findIndex((name, i) => name === synonym && !used.has(i));
      if (index >= 0) { mapping[spec.key] = index; used.add(index); break; }
    }
  }
  return mapping;
}

/** "1 234 567,89", "1234567.89", 1234567.89 → 1234567.89; empty → null; anything else → NaN. */
export function parseNumber(value: Cell): number | null {
  if (value === null || value === '') return null;
  if (typeof value === 'number') return value;
  const text = value.replace(/[\s\u00a0\u202f]/g, '').replace(/(тг|тенге|₸|kzt)$/i, '');
  if (!text) return null;
  // 1C writes a decimal comma; whichever separator comes last is the decimal one.
  const comma = text.lastIndexOf(',');
  const normalized = comma > text.lastIndexOf('.') ? text.slice(0, comma).replace(/[.,]/g, '') + '.' + text.slice(comma + 1) : text.replace(/,/g, '');
  return /^-?\d+(\.\d+)?$/.test(normalized) ? Number(normalized) : NaN;
}

/** "15.01.2024", "15.01.2024 0:00:00", "2024-01-15" → "2024-01-15"; empty → null; invalid → "". */
export function parseDate(value: Cell): string | null {
  if (value === null || value === '') return null;
  const text = String(value).trim();
  let y: number, m: number, d: number;
  let match = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?:\s|$)/);
  if (match) { d = +match[1]; m = +match[2]; y = +match[3] < 100 ? 2000 + +match[3] : +match[3]; }
  else if ((match = text.match(/^(\d{4})-(\d{2})-(\d{2})/))) { y = +match[1]; m = +match[2]; d = +match[3]; }
  else return '';
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d || y < 1900 || y > 2100) return '';
  return date.toISOString().slice(0, 10);
}

const text = (value: Cell) => value === null ? '' : String(value).replace(/\s+/g, ' ').trim();
const digits = (value: Cell) => text(value).replace(/\D/g, '');
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Legal form from the name ("ТОО «Ромашка»") or from 1C's legal/natural person column. */
export function clientType(name: string, kind: string): { type: 'too' | 'ip' | 'ao' | 'private' | 'other'; other_type: string } {
  const n = name.toLowerCase();
  if (/^(тоо|жшс)[\s«"']|товарищество с ограниченной|жауапкершілігі шектеулі/.test(n)) return { type: 'too', other_type: '' };
  if (/^(ао|ақ|оао|зао|пао)[\s«"']|акционерное общество|акционерлік қоғам/.test(n)) return { type: 'ao', other_type: '' };
  if (/^(ип|жк)[\s«"']|индивидуальный предприниматель|жеке кәсіпкер/.test(n)) return { type: 'ip', other_type: '' };
  // Russian and other CIS limited companies (non-residents): no such form in Kazakhstan.
  if (/^ооо[\s«"']|^общество с ограниченной ответственностью/.test(n)) return { type: 'other', other_type: 'ООО' };
  const k = kind.toLowerCase();
  if (/физ/.test(k)) return { type: 'private', other_type: '' };
  if (/юр/.test(k)) return { type: 'other', other_type: 'Юридическое лицо' };
  return { type: 'other', other_type: 'Из 1С' };
}

export type RowAction = 'add' | 'update' | 'skip' | 'error';
export interface PlannedRow<T> { row: number; action: RowAction; message?: string; record?: T; name: string }

export interface ClientRecord {
  type: string; other_type: string; name: string; bin_iin: string; phone: string | null; email: string | null; address: string | null; contact_person: string | null; notes: string | null;
  /** ISO 3166 alpha-2 country (KZ for residents) and, for a non-resident, the tax number there; bin_iin is then ''. */
  country?: string; foreign_tax_id?: string;
}

/** The key of a client without БИН/ИИН (a non-resident) among existing ones: country and name. */
export const nonresidentKey = (country: string, name: string) => `${country}|${nameKey(name)}`;

/** Keys of the clients already in Suzu for Existing.clientBins. */
export const clientKeys = (rows: readonly { bin_iin: string; name: string; country?: string | null }[]) =>
  new Set(rows.map(c => c.bin_iin || nonresidentKey(c.country ?? '', c.name)));
export interface InventoryRecord { id: string; code: string; name: string; category: string; quantity: number; price: number; value: number; color: string; status: 'В наличии' | 'Мало' | 'Нет в наличии' }
export interface EmployeeRecord { id: string; name: string; position: string; employmentType: string; salary: number; hireDate: string; avatarText: string }

/** clientBins holds the БИН/ИИН of existing clients and, for non-residents, their nonresidentKey. */
export interface Existing { clientBins: Set<string>; inventory: InventoryRecord[]; employeeNames: Set<string> }

const isBlank = (cells: Cell[]) => cells.every(c => c === null || String(c).trim() === '');
/** 1C reports end with «Итого» and group rows; they are not records. */
const isTotal = (name: string) => /^(итого|всего|итог)(?![а-яё])/i.test(name);

const inventoryStatus = (quantity: number): InventoryRecord['status'] => quantity === 0 ? 'Нет в наличии' : quantity <= 5 ? 'Мало' : 'В наличии';
export const nameKey = (name: string) => name.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

/** Checks every data row below the header and says what importing it would do. */
export function planImport(kind: ImportKind, rows: Cell[][], headerIndex: number, mapping: Mapping, existing: Existing, newId: () => string = () => crypto.randomUUID()): PlannedRow<ClientRecord | InventoryRecord | EmployeeRecord>[] {
  const result: PlannedRow<ClientRecord | InventoryRecord | EmployeeRecord>[] = [];
  const cell = (cells: Cell[], key: string) => { const index = mapping[key]; return index === null || index === undefined ? null : cells[index] ?? null; };
  const seen = new Set<string>();
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const cells = rows[i] ?? [];
    if (isBlank(cells)) continue;
    const row = i + 1;
    const name = text(cell(cells, 'name'));
    if (!name) { result.push({ row, name: '', action: 'skip', message: 'Нет наименования' }); continue; }
    if (isTotal(name)) { result.push({ row, name, action: 'skip', message: 'Строка итогов' }); continue; }

    if (kind === 'clients') {
      const bin = digits(cell(cells, 'bin_iin'));
      if (!bin) { result.push({ row, name, action: 'error', message: 'Не указан БИН/ИИН' }); continue; }
      if (bin.length !== 12) { result.push({ row, name, action: 'error', message: `БИН/ИИН должен состоять из 12 цифр, а здесь ${bin.length}` }); continue; }
      if (existing.clientBins.has(bin)) { result.push({ row, name, action: 'skip', message: 'Такой БИН/ИИН уже есть в Suzu' }); continue; }
      if (seen.has(bin)) { result.push({ row, name, action: 'skip', message: 'Повтор БИН/ИИН в файле' }); continue; }
      seen.add(bin);
      const email = text(cell(cells, 'email'));
      result.push({ row, name, action: 'add', record: {
        ...clientType(name, text(cell(cells, 'kind'))), name, bin_iin: bin,
        phone: text(cell(cells, 'phone')) || null,
        email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
        address: text(cell(cells, 'address')) || null,
        contact_person: text(cell(cells, 'contact_person')) || null,
        notes: [text(cell(cells, 'notes')), email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? 'Email из 1С: ' + email : ''].filter(Boolean).join('\n') || null,
      } });
    } else if (kind === 'inventory') {
      const quantityValue = parseNumber(cell(cells, 'quantity'));
      const priceValue = parseNumber(cell(cells, 'price'));
      const sumValue = parseNumber(cell(cells, 'sum'));
      if ([quantityValue, priceValue, sumValue].some(n => Number.isNaN(n))) { result.push({ row, name, action: 'error', message: 'Количество, цена или сумма — не число' }); continue; }
      const quantity = quantityValue ?? 0;
      if (quantity < 0) { result.push({ row, name, action: 'error', message: 'Отрицательный остаток: проверьте учёт в 1С' }); continue; }
      const price = round2(priceValue ?? (sumValue !== null && quantity > 0 ? sumValue / quantity : 0));
      if (!(price > 0)) { result.push({ row, name, action: 'error', message: 'Нет цены: укажите колонку «Цена» или «Сумма» вместе с количеством' }); continue; }
      const code = text(cell(cells, 'code'));
      const key = code ? 'code:' + code.toLowerCase() : 'name:' + nameKey(name);
      if (seen.has(key)) { result.push({ row, name, action: 'skip', message: 'Повтор в файле' }); continue; }
      seen.add(key);
      const match = existing.inventory.find(item => code ? item.code.toLowerCase() === code.toLowerCase() : nameKey(item.name) === nameKey(name));
      const record: InventoryRecord = {
        id: match?.id ?? newId(), code: code || match?.code || '', name, category: text(cell(cells, 'category')) || match?.category || 'Без группы',
        quantity, price, value: round2(quantity * price), color: match?.color ?? 'Не указан', status: inventoryStatus(quantity),
      };
      result.push({ row, name, action: match ? 'update' : 'add', message: match ? `Остаток ${match.quantity} → ${quantity}` : undefined, record });
    } else {
      if (text(cell(cells, 'dismissed')) && parseDate(cell(cells, 'dismissed'))) { result.push({ row, name, action: 'skip', message: 'Уволен' }); continue; }
      const key = nameKey(name);
      if (existing.employeeNames.has(key)) { result.push({ row, name, action: 'skip', message: 'Такой сотрудник уже есть в Suzu' }); continue; }
      if (seen.has(key)) { result.push({ row, name, action: 'skip', message: 'Повтор в файле' }); continue; }
      const hireDate = parseDate(cell(cells, 'hireDate'));
      if (hireDate === null) { result.push({ row, name, action: 'error', message: 'Не указана дата приёма' }); continue; }
      if (hireDate === '') { result.push({ row, name, action: 'error', message: 'Дата приёма не распознана' }); continue; }
      const salaryValue = parseNumber(cell(cells, 'salary'));
      if (Number.isNaN(salaryValue) || (salaryValue ?? 0) < 0) { result.push({ row, name, action: 'error', message: 'Оклад — не число' }); continue; }
      seen.add(key);
      const employment = text(cell(cells, 'employmentType')).toLowerCase();
      result.push({ row, name, action: 'add', record: {
        id: newId(), name, position: text(cell(cells, 'position')),
        employmentType: /совмест|частич|неполн/.test(employment) ? 'Частичная занятость' : /договор|гпх|контракт/.test(employment) ? 'Контракт' : 'Полная ставка',
        salary: round2(salaryValue ?? 0), hireDate,
        avatarText: name.split(/\s+/).map(part => part[0] ?? '').join('').toUpperCase().slice(0, 2),
      } });
    }
  }
  return result;
}

export function summarize(plan: PlannedRow<unknown>[]) {
  const counts: Record<RowAction, number> = { add: 0, update: 0, skip: 0, error: 0 };
  for (const row of plan) counts[row.action]++;
  return counts;
}
