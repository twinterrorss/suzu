// Turns a read data_dump.zip (src/utils/import1c/dump.ts) into Suzu records for one organization
// (with its branches). The user picks the day accounting starts in Suzu: money and settlements with
// counterparties come over as balances on that day (opening debts are flagged `openingBalance`, so they
// never count as income or expenses in taxes), documents dated from that day as records — sales and
// purchases, bank and cash operations, payroll, powers of attorney, invoices for payment. Stock is the
// current one, at the last entry in 1C, because Suzu keeps only the current quantity. Every record keeps the 1C reference in `source1c` (invoices, an SQL table, are matched by
// number and customer), so loading the same archive again skips what is already there. What has no
// place in Suzu is listed in `notTransferred`. Pure functions, testable without a browser.
import { vatFromGross, type VatRate } from '../vat';
import { newContract, type Contract, type ContractRequisites } from '../contracts';
import { clientType, nameKey, nonresidentKey, type ClientRecord, type EmployeeRecord, type InventoryRecord, type PlannedRow } from './excel';
import { basicDeductionAt, debtAt, moneyAt, stockAt, type DebtKey, type DumpData, type DumpDocument, type DumpDocumentLine, type DumpPayment } from './dump';
import { calculateKazakhstanTaxes } from '../kazakhstanTaxCalculations';
import { MONTHS, payrollPeriod, recalculatePayrolls, type EmployeeSalaryEntry, type PayrollRecord } from '../payroll';
import { isSupportedTaxYear, SUPPORTED_YEARS_LABEL } from '@/lib/taxYears';

export type DumpSection = 'clients' | 'inventory' | 'employees' | 'contracts' | 'debts' | 'sales' | 'expenses' | 'transactions' | 'payroll' | 'attorneys' | 'invoices';
export const DUMP_SECTIONS: Record<DumpSection, string> = {
  clients: 'Контрагенты', inventory: 'Остатки товаров', employees: 'Сотрудники', contracts: 'Договоры', debts: 'Долги на начало учёта', sales: 'Продажи', expenses: 'Поступления (расходы)',
  transactions: 'Банк и касса', payroll: 'Зарплата', attorneys: 'Доверенности', invoices: 'Счета на оплату',
};

export interface Source1c { source1c?: string }
/** A debt on the day accounting starts in Suzu: not income or an expense of the period, so taxes leave it out. */
export interface OpeningBalance { openingBalance?: true; /** A return from the buyer or to the supplier (see lib/returns). */ isReturn?: true }
export interface SaleRecord extends Source1c, OpeningBalance {
  id: string; invoiceNumber: string; client: string; date: string; amount: number;
  status: 'оплачено' | 'ожидание'; paymentMethod: 'Банк' | 'Наличные'; vatRate?: VatRate; vatAmount?: number; contractId?: string;
}
export interface ExpenseRecord extends Source1c, OpeningBalance {
  id: string; title: string; category: string; date: string; amount: number;
  status: 'оплачено' | 'ожидание'; vatRate?: VatRate; vatAmount?: number; contractId?: string;
  /** Import VAT paid at customs or for import from the EAEU (see utils/vat): customsValue is its base. */
  importVat?: true; customsValue?: number;
}
/** An opening debt of a buyer (a sale) or to a supplier (an expense). */
export type DebtRecord = { collection: 'sales'; record: SaleRecord } | { collection: 'expenses'; record: ExpenseRecord };
export interface TransactionRecord extends Source1c {
  id: string; description: string; category: string; date: string; amount: number;
  type: 'income' | 'expense'; paymentMethod: 'Банковский перевод' | 'Наличные'; reference?: string;
}
export type DumpPayroll = PayrollRecord & Source1c;
export interface AttorneyRecord extends Source1c {
  id: string; number: string; recipient: string; goods: string; date: string; expiryDate: string; recipientType: 'individual' | 'organization';
}
/** A row of the SQL table invoices (user_id is added when saving). */
export interface InvoiceRow {
  number: string; client: string; date: string; due_date: null; amount: number; status: 'Не оплачен' | 'Оплачен';
  vat_rate?: VatRate; vat_amount?: number; source1c: string;
}
export type DumpInventory = InventoryRecord & Source1c;
/** basicDeduction: the employee's application for the basic IIT deduction in 1C (absent when 1C has no applications). */
export type DumpEmployee = EmployeeRecord & Source1c & { basicDeduction?: boolean };
export type DumpContract = Contract & Source1c;

export interface DumpExisting {
  clientBins: ReadonlySet<string>;
  inventory: readonly DumpInventory[];
  employees: readonly (Pick<EmployeeRecord, 'name'> & Source1c & { id?: string })[];
  contracts: readonly DumpContract[];
  sales: readonly (Source1c & OpeningBalance)[];
  expenses: readonly (Source1c & OpeningBalance)[];
  transactions?: readonly Source1c[];
  payroll?: readonly DumpPayroll[];
  attorneys?: readonly Source1c[];
  /** Invoices already in Suzu: number, customer and the 1C reference of transferred ones. */
  invoices?: readonly { number: string; client: string; source1c?: string | null }[];
}

export interface DumpOptions {
  /** The head organization chosen by the user; its branches are included. */
  organization: string;
  /** The day accounting starts in Suzu (yyyy-mm-dd): balances at the start of it, documents dated from it. */
  start: string;
  company: ContractRequisites;
  today?: Date;
  newId?: () => string;
}

export interface DumpPlan {
  clients: PlannedRow<ClientRecord>[];
  inventory: PlannedRow<DumpInventory>[];
  employees: PlannedRow<DumpEmployee>[];
  contracts: PlannedRow<DumpContract>[];
  debts: PlannedRow<DebtRecord>[];
  sales: PlannedRow<SaleRecord>[];
  expenses: PlannedRow<ExpenseRecord>[];
  transactions: PlannedRow<TransactionRecord>[];
  payroll: PlannedRow<DumpPayroll>[];
  attorneys: PlannedRow<AttorneyRecord>[];
  invoices: PlannedRow<InvoiceRow>[];
  /** Money in 1C after the last movement (day yyyy-mm-dd): what Suzu shows after the bank and cash transfer. */
  money: { day: string; bank: number; cash: number } | null;
  /** The last day with entries in 1C, at which stock is taken; null without entries. */
  stockDay: string | null;
  /** The start day of balances transferred earlier, when it differs from the chosen one ('' for an unknown day). */
  previousStart: string | null;
  /** Documents with no place in Suzu, with a reason, for the user to know what stays in 1C. */
  notTransferred: { label: string; count: number; reason: string }[];
}

/** The organization and the branches whose head it is. */
export const organizationGroup = (data: Pick<DumpData, 'organizations'>, head: string) =>
  new Set(data.organizations.filter(o => o.ref === head || o.head === head).map(o => o.ref));

/** Head organizations, the ones to choose from; branches go with their head. */
export const headOrganizations = (data: Pick<DumpData, 'organizations'>) =>
  data.organizations.filter(o => o.head === o.ref || !data.organizations.some(h => h.ref === o.head));

/** Goods passed between the head organization and its branch: not a sale or a purchase. */
const isTransfer = (doc: DumpDocument) => /СтруктурномуПодразделению|ОтСтруктурногоПодразделения/.test(doc.operation);
const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const fmt = (n: number) => numberFormat.format(n);
const round2 = (n: number) => Math.round(n * 100) / 100;
const dots = (iso: string) => iso.split('-').reverse().join('.');
const initials = (name: string) => name.split(/\s+/).map(part => part[0] ?? '').join('').toUpperCase().slice(0, 2);
const inventoryStatus = (quantity: number): InventoryRecord['status'] => quantity === 0 ? 'Нет в наличии' : quantity <= 5 ? 'Мало' : 'В наличии';
/** 1C prints numbers without the leading zeros: «ТДЛ00000012» → «ТДЛ-12». */
export const documentNumber = (number: string) => {
  const match = /^(\D*?)0*(\d+)$/.exec(number.trim());
  const prefix = match?.[1].replace(/[\s\-/]+$/, '') ?? '';
  return match ? (prefix ? `${prefix}-${match[2]}` : match[2]) : number.trim();
};

/** One VAT rate of Suzu for the whole document, or null when the lines differ or the rate is not used in Suzu (e.g. 12% before 2022). */
export function documentVat(data: Pick<DumpData, 'vatRates'>, doc: Pick<DumpDocument, 'lines'>): VatRate | null {
  const rates = new Set(doc.lines.map(line => lineRate(data, line)));
  return rates.size === 1 ? [...rates][0] : null;
}

/** The Suzu rate of a document line, or null for a rate Suzu does not use (12% before 2022) or an unknown one. */
function lineRate(data: Pick<DumpData, 'vatRates'>, line: DumpDocumentLine): VatRate | null {
  const rate = data.vatRates.get(line.vatRate);
  if (!rate) return line.vatRate ? null : 'none';
  if (rate.exempt) return 'none';
  const percent = String(rate.rate);
  return percent === '0' || percent === '5' || percent === '10' || percent === '16' ? percent : null;
}

/**
 * Parts of a document with lines at several Suzu rates: one part per rate, in the order of the lines,
 * with the total split by the line amounts (the last part takes the rounding). Null when there is one
 * rate or a line has a rate Suzu does not use.
 */
export function vatParts(data: Pick<DumpData, 'vatRates'>, doc: Pick<DumpDocument, 'lines' | 'vatIncluded'>, total: number): { rate: VatRate; amount: number }[] | null {
  const gross = new Map<VatRate, number>();
  for (const line of doc.lines) {
    const rate = lineRate(data, line);
    if (!rate) return null;
    gross.set(rate, (gross.get(rate) ?? 0) + line.amount + (doc.vatIncluded ? 0 : line.vat));
  }
  const sum = [...gross.values()].reduce((a, b) => a + b, 0);
  if (gross.size < 2 || !(sum > 0)) return null;
  const parts = [...gross].map(([rate, amount]) => ({ rate, amount: round2(total * amount / sum) }));
  parts[parts.length - 1].amount = round2(total - parts.slice(0, -1).reduce((a, p) => a + p.amount, 0));
  return parts.every(p => p.amount > 0) ? parts : null;
}

export function planDump(data: DumpData, existing: DumpExisting, options: DumpOptions): DumpPlan {
  const newId = options.newId ?? (() => crypto.randomUUID());
  const orgs = organizationGroup(data, options.organization);
  const today = options.today ?? new Date();
  const todayIso = today.toISOString().slice(0, 10);
  const counterpartyName = (ref: string) => { const c = data.counterparties.get(ref); return c ? c.fullName || c.name : ''; };

  // ------------------------------------------------------------ counterparties
  const clients: PlannedRow<ClientRecord>[] = [];
  const seenBins = new Set<string>();
  let row = 0;
  for (const c of [...data.counterparties.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'))) {
    row++;
    const name = c.fullName || c.name;
    const country = data.countries.get(c.country);
    // A non-resident without a Kazakhstan БИН/ИИН is kept with its country and foreign tax number.
    const nonresident = Boolean(country && /^[A-Z]{2}$/.test(country.code) && country.code !== 'KZ' && !c.binIin);
    if (!nonresident && !c.binIin) { clients.push({ row, name, action: 'error', message: 'Нет БИН/ИИН. Заполните его в карточке контрагента в 1С, а если это нерезидент — укажите там страну регистрации, и загрузите архив снова' }); continue; }
    if (!nonresident && c.binIin.length !== 12) { clients.push({ row, name, action: 'error', message: `БИН/ИИН должен состоять из 12 цифр, а здесь ${c.binIin.length} (${c.binIin}). Исправьте его в карточке контрагента в 1С или добавьте клиента в Suzu вручную` }); continue; }
    const key = nonresident ? nonresidentKey(country!.code, name) : c.binIin;
    if (existing.clientBins.has(key)) { clients.push({ row, name, action: 'skip', message: nonresident ? 'Такой нерезидент уже есть в Suzu' : 'Такой БИН/ИИН уже есть в Suzu' }); continue; }
    if (seenBins.has(key)) { clients.push({ row, name, action: 'skip', message: nonresident ? 'Повтор нерезидента в 1С' : 'Повтор БИН/ИИН в 1С' }); continue; }
    seenBins.add(key);
    const contact = data.contacts.get(c.ref);
    const email = contact?.emails.find(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) ?? null;
    const kind = c.entrepreneur ? 'ИП' : c.legalForm === 'ФизЛицо' ? 'физ' : 'юр';
    const type = c.entrepreneur ? { type: 'ip' as const, other_type: '' } : clientType(name, kind);
    clients.push({ row, name, action: 'add', message: nonresident ? `Нерезидент: ${country!.name}${c.foreignTaxId ? ', налоговый номер ' + c.foreignTaxId : ''}` : undefined, record: {
      // Every row has the same columns: PostgREST inserts a batch by the union of keys, and a missing one becomes NULL.
      ...type, name, bin_iin: nonresident ? '' : c.binIin, country: nonresident ? country!.code : 'KZ', foreign_tax_id: nonresident ? c.foreignTaxId : '',
      phone: contact?.phones.join(', ') || null, email, address: contact?.addresses[0] ?? null, contact_person: null,
      notes: c.comment || null,
    } });
  }

  // ------------------------------------------------------------ stock
  const inventory: PlannedRow<DumpInventory>[] = [];
  row = 0;
  const stock = data.lastEntry ? stockAt(data, orgs, data.lastEntry.slice(0, 7)) : new Map();
  const items = [...stock].map(([ref, balance]) => ({ item: data.items.get(ref), ref, balance }))
    .sort((a, b) => (a.item?.name ?? '').localeCompare(b.item?.name ?? '', 'ru'));
  for (const { item, ref, balance } of items) {
    row++;
    const name = item?.name ?? `Номенклатура ${ref}`;
    if (!item) { inventory.push({ row, name, action: 'error', message: 'Позиция удалена в 1С, но по ней есть остаток' }); continue; }
    if (balance.quantity < 0 || balance.amount < 0) { inventory.push({ row, name, action: 'error', message: `Отрицательный остаток (${fmt(balance.quantity)}, ${fmt(balance.amount)} ₸): проверьте учёт в 1С` }); continue; }
    if (balance.quantity === 0) { inventory.push({ row, name, action: 'error', message: `Есть сумма ${fmt(balance.amount)} ₸ без количества: проверьте учёт в 1С` }); continue; }
    if (balance.amount === 0) { inventory.push({ row, name, action: 'error', message: 'Есть количество без суммы: нет цены' }); continue; }
    const price = round2(balance.amount / balance.quantity);
    if (!(price > 0)) { inventory.push({ row, name, action: 'error', message: 'Цена меньше тиына' }); continue; }
    const code = item.article || item.code;
    const match = existing.inventory.find(i => i.source1c === ref) ?? existing.inventory.find(i => code && i.code.toLowerCase() === code.toLowerCase());
    const record: DumpInventory = {
      id: match?.id ?? newId(), code, name, category: item.group || match?.category || 'Без группы',
      quantity: balance.quantity, price, value: round2(balance.quantity * price), color: match?.color ?? 'Не указан',
      status: inventoryStatus(balance.quantity), source1c: ref,
    };
    inventory.push({ row, name, action: match ? 'update' : 'add', message: match ? `Остаток ${fmt(match.quantity)} → ${fmt(balance.quantity)}` : `${fmt(balance.quantity)} × ${fmt(price)} ₸`, record });
  }

  // ------------------------------------------------------------ employees
  const employees: PlannedRow<DumpEmployee>[] = [];
  row = 0;
  const knownEmployees = new Set(existing.employees.map(e => e.source1c).filter(Boolean));
  const knownNames = new Set(existing.employees.map(e => nameKey(e.name)));
  const seenNames = new Set<string>();
  // Organizations that take IIT deduction applications in 1C give the basic deduction only by one.
  const takesApplications = data.deductionApplications.some(a => orgs.has(a.organization));
  for (const e of data.employees.filter(e => orgs.has(e.organization)).sort((a, b) => a.name.localeCompare(b.name, 'ru'))) {
    row++;
    if (e.dismissalDate && e.dismissalDate <= todayIso) { employees.push({ row, name: e.name, action: 'skip', message: `Уволен ${dots(e.dismissalDate)}` }); continue; }
    if (knownEmployees.has(e.ref)) { employees.push({ row, name: e.name, action: 'skip', message: 'Уже перенесён' }); continue; }
    const key = nameKey(e.name);
    if (knownNames.has(key)) { employees.push({ row, name: e.name, action: 'skip', message: 'Такой сотрудник уже есть в Suzu' }); continue; }
    if (seenNames.has(key)) { employees.push({ row, name: e.name, action: 'skip', message: 'Ещё одно место работы того же человека (совместительство)' }); continue; }
    if (!e.hireDate) { employees.push({ row, name: e.name, action: 'error', message: 'В 1С нет даты приёма' }); continue; }
    seenNames.add(key);
    const salary = data.salaries.get(e.ref) ?? 0;
    const message = !salary ? 'Оклад не найден: укажите его в карточке'
      : salary < 5000 ? `Оклад ${fmt(salary)} ₸ похож на часовую или дневную ставку: проверьте его в карточке` : undefined;
    employees.push({ row, name: e.name, action: 'add', message, record: {
      id: newId(), name: e.name, position: e.position,
      employmentType: /Совместительство/.test(e.employment) ? 'Частичная занятость' : 'Полная ставка',
      salary: round2(salary), hireDate: e.hireDate, avatarText: initials(e.name), source1c: e.ref,
      ...(takesApplications ? { basicDeduction: basicDeductionAt(data, orgs, e.person, todayIso.slice(0, 7)) ?? false } : {}),
    } });
  }

  // ------------------------------------------------------------ contracts
  const documents = data.documents.filter(d => orgs.has(d.organization));
  const start = options.start;
  const previousStart = openingStart(existing, start);
  // Contracts still needed: used by documents from the start day or with a debt on it.
  const needed = new Set(documents.filter(d => d.date >= start && d.contract).map(d => d.contract));
  for (const debt of data.debts.values()) if (orgs.has(debt.organization) && debt.contract && debtAt(debt, start) !== 0) needed.add(debt.contract);
  const usedBy = new Map<string, Set<'sale' | 'purchase'>>();
  const firstUse = new Map<string, string>();
  for (const d of documents) {
    if (!d.contract || isTransfer(d)) continue;
    usedBy.set(d.contract, (usedBy.get(d.contract) ?? new Set()).add(d.kind));
    if (!firstUse.has(d.contract) || d.date < firstUse.get(d.contract)!) firstUse.set(d.contract, d.date);
  }
  const contracts: PlannedRow<DumpContract>[] = [];
  const contractIds = new Map<string, string>(existing.contracts.filter(c => c.source1c).map(c => [c.source1c!, c.id]));
  row = 0;
  for (const c of [...data.contracts.values()].filter(c => orgs.has(c.organization)).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))) {
    row++;
    const counterparty = counterpartyName(c.counterparty);
    const name = `${c.description}${counterparty ? ' — ' + counterparty : ''}`;
    if (contractIds.has(c.ref)) { contracts.push({ row, name, action: 'skip', message: 'Уже перенесён' }); continue; }
    if (/^без договора/i.test(c.description)) { contracts.push({ row, name, action: 'skip', message: 'Служебный договор 1С «Без договора»' }); continue; }
    if (c.endDate && c.endDate < start && !needed.has(c.ref)) { contracts.push({ row, name, action: 'skip', message: `Закончился ${dots(c.endDate)}, до начала учёта в Suzu` }); continue; }
    const used = usedBy.get(c.ref);
    const direction = c.kind === 'СПокупателем' ? 'sale' : c.kind === 'СПоставщиком' ? 'purchase'
      : used?.size === 1 ? [...used][0] : null;
    if (!direction) { contracts.push({ row, name, action: 'skip', message: `Вид договора «${c.kind || 'не указан'}»: в Suzu только договоры с покупателями и поставщиками` }); continue; }
    if (!counterparty) { contracts.push({ row, name, action: 'error', message: 'Контрагент договора не найден в 1С' }); continue; }
    // Without a date in 1C: the date written in the name («№ 125 от 01.01.2018»), else the first document under the contract.
    const named = /от\s+(\d{2})\.(\d{2})\.(\d{4})/.exec(c.description);
    const date = c.date ?? c.startDate ?? (named ? `${named[3]}-${named[2]}-${named[1]}` : null) ?? firstUse.get(c.ref) ?? null;
    if (!date) { contracts.push({ row, name, action: 'error', message: 'В 1С нет даты договора, и по нему нет документов' }); continue; }
    const startDate = c.startDate ?? date;
    const endDate = c.endDate && c.endDate >= startDate ? c.endDate : '';
    const cp = data.counterparties.get(c.counterparty)!;
    const base = newContract({ company: options.company, existing: existing.contracts, direction, today });
    const record: DumpContract = {
      ...base, id: newId(), number: c.number || c.description, date, startDate, endDate,
      status: endDate && endDate < todayIso ? 'completed' : 'active', type: 'other',
      counterparty, counterpartyKind: cp.entrepreneur ? 'ip' : cp.legalForm === 'ФизЛицо' ? 'individual' : 'legal',
      counterpartyBinIin: cp.binIin.length === 12 ? cp.binIin : '',
      counterpartyAddress: data.contacts.get(c.counterparty)?.addresses[0] ?? '',
      counterpartySignerPosition: '', counterpartyBasis: '',
      subject: `Договор из 1С: ${c.description}`, notes: c.comment, amount: 0, vatAmount: 0, source1c: c.ref,
    };
    contractIds.set(c.ref, record.id);
    contracts.push({ row, name, action: 'add', message: direction === 'sale' ? 'С покупателем' : 'С поставщиком', record });
  }

  // ------------------------------------------------------------ sales and purchases
  const settled = (doc: DumpDocument) => {
    const byDoc = data.settlements.byDocument.get(doc.ref);
    if (byDoc !== undefined) return Math.abs(byDoc) < 0.01;
    const byContract = doc.contract ? data.settlements.byContract.get(doc.contract) : undefined;
    // Without settlement entries (e.g. paid on the spot) the document is treated as paid.
    return byContract === undefined || Math.abs(byContract) < 0.01;
  };
  // A document split by VAT rates is saved as «ref|rate»: the part before «|» is the document.
  const baseRef = (r: Source1c) => r.source1c?.split('|')[0];
  const known = { sale: new Set(existing.sales.map(baseRef).filter(Boolean)), purchase: new Set(existing.expenses.map(baseRef).filter(Boolean)) };
  const sales: PlannedRow<SaleRecord>[] = [];
  const expenses: PlannedRow<ExpenseRecord>[] = [];
  let saleRow = 0, expenseRow = 0;
  for (const doc of documents.filter(d => d.date >= start).sort((a, b) => a.date.localeCompare(b.date))) {
    const isSale = doc.kind === 'sale';
    const rowNumber = isSale ? ++saleRow : ++expenseRow;
    const advance = doc.type === 'АвансовыйОтчет';
    const counterparty = counterpartyName(doc.counterparty) || (advance ? doc.person : '');
    const name = `${DOCUMENT_LABEL[doc.type] ?? doc.type} ${documentNumber(doc.number)} от ${dots(doc.date)}${counterparty ? ', ' + counterparty : ''}`;
    const push = (r: PlannedRow<SaleRecord> | PlannedRow<ExpenseRecord>) => isSale ? sales.push(r as PlannedRow<SaleRecord>) : expenses.push(r as PlannedRow<ExpenseRecord>);
    if (known[doc.kind].has(doc.ref)) { push({ row: rowNumber, name, action: 'skip', message: 'Уже перенесён' }); continue; }
    if (isTransfer(doc)) { push({ row: rowNumber, name, action: 'skip', message: 'Передача между головной организацией и филиалом' }); continue; }
    if (previousStart && doc.date < previousStart) { push({ row: rowNumber, name, action: 'error', message: `Раньше начала учёта прошлого переноса (${dots(previousStart)}): долг по документу уже перенесён остатком` }); continue; }
    // A foreign document counts in tenge at the 1C rate, from its entries; without entries there is no tenge amount.
    if (doc.foreign && !(doc.tenge > 0)) { push({ row: rowNumber, name, action: 'error', message: `Документ в валюте (${doc.currency}), а проводок в тенге по нему нет: в Suzu продажи и расходы ведутся в тенге` }); continue; }
    if (!(doc.amount > 0)) { push({ row: rowNumber, name, action: advance ? 'skip' : 'error', message: advance ? 'В отчёте нет расходов: только оплата поставщикам или возврат аванса' : 'Нулевая или отрицательная сумма документа' }); continue; }
    if (!counterparty) { push({ row: rowNumber, name, action: 'error', message: 'Контрагент документа не найден в 1С' }); continue; }
    // Raw materials of a customer returned after processing were never bought: expenses do not change.
    if (doc.isReturn && doc.operation === 'ИзПереработки') { push({ row: rowNumber, name, action: 'skip', message: 'Возврат давальческого сырья после переработки: это не покупка, расходы не меняются' }); continue; }
    const total = doc.foreign ? doc.tenge : doc.amount;
    const currencyNote = doc.foreign ? `в валюте: ${fmt(doc.amount)} ${doc.currency}, в тенге по курсу 1С ${fmt(total)} ₸` : '';
    const basis = doc.isReturn ? documents.find(d => d.ref === doc.basis) : undefined;
    const returnNote = !doc.isReturn ? ''
      : `${isSale ? 'возврат уменьшает доход и НДС' : 'возврат уменьшает расходы и НДС в зачёт'} периода возврата${basis ? `; к документу «${DOCUMENT_LABEL[basis.type] ?? basis.type} ${documentNumber(basis.number)} от ${dots(basis.date)}»` : ''}`;
    const rate = documentVat(data, doc);
    // Lines at several Suzu rates: one record per rate, since a sale or an expense has one rate in Suzu.
    const parts = rate ? [{ rate, amount: total }] : vatParts(data, doc, total) ?? [{ rate: null, amount: total }];
    const status = settled(doc) ? 'оплачено' as const : 'ожидание' as const;
    const contractId = doc.contract ? contractIds.get(doc.contract) : undefined;
    const goods = doc.lines.some(l => data.items.get(l.item) && !data.items.get(l.item)!.service);
    parts.forEach((part, index) => {
      const of = parts.length > 1 ? ` (часть ${index + 1}/${parts.length})` : '';
      // A VAT rate other than «без НДС» on a sale needs a VAT payer (checked in PostgreSQL too).
      const vat = part.rate && (part.rate === 'none' || !isSale || options.company.vat_payer) ? { vatRate: part.rate, vatAmount: vatFromGross(part.amount, part.rate) } : {};
      const note = [returnNote, currencyNote,
        part.rate ? (parts.length > 1 ? `ставка ${part.rate === 'none' ? 'без НДС' : part.rate + '%'}` : '') : 'Ставка НДС не перенесена: в документе ставка, которой нет в Suzu (например, 12%)',
      ].filter(Boolean).join('; ') || undefined;
      const common = { id: newId(), date: dots(doc.date), amount: part.amount, status, ...vat, ...(contractId ? { contractId } : {}), ...(doc.isReturn ? { isReturn: true as const } : {}), source1c: parts.length > 1 ? `${doc.ref}|${part.rate}` : doc.ref };
      if (isSale) {
        push({ row: rowNumber, name: name + of, action: 'add', message: note, record: { ...common, invoiceNumber: documentNumber(doc.number) + of, client: counterparty, paymentMethod: 'Банк' } });
      } else {
        const title = doc.type === 'ПоступлениеДопРасходов' ? `${counterparty}: ${doc.subject || 'дополнительные расходы'}, документ ${documentNumber(doc.number)}`
          : advance ? `Авансовый отчёт ${documentNumber(doc.number)}, ${[doc.person, counterpartyName(doc.counterparty)].filter(Boolean).join(', ')}${doc.subject ? ': ' + doc.subject : ''}`
          : doc.isReturn ? `Возврат поставщику ${counterparty}, документ ${documentNumber(doc.number)}`
          : `${counterparty}, документ ${documentNumber(doc.number)}`;
        const category = goods ? 'Товары и материалы' : advance ? 'Подотчётные расходы' : 'Услуги';
        push({ row: rowNumber, name: name + of, action: 'add', message: note, record: { ...common, title: title + of, category } });
      }
    });
  }

  // Import: duty and fees are expenses; import VAT is a record of its own that goes to offset (300.00.016).
  for (const c of data.customs.filter(c => orgs.has(c.organization) && c.date >= start).sort((a, b) => a.date.localeCompare(b.date))) {
    const rowNumber = ++expenseRow;
    const what = c.kind === 'customs' ? `ГТД ${c.declaration || documentNumber(c.number)}` : `заявление о ввозе из ЕАЭС ${c.declaration || documentNumber(c.number)}`;
    const name = `${c.kind === 'customs' ? 'ГТД (импорт)' : 'Заявление о ввозе из ЕАЭС'} ${documentNumber(c.number)} от ${dots(c.date)}`;
    if (known.purchase.has(c.ref)) { expenses.push({ row: rowNumber, name, action: 'skip', message: 'Уже перенесён' }); continue; }
    if (previousStart && c.date < previousStart) { expenses.push({ row: rowNumber, name, action: 'error', message: `Раньше начала учёта прошлого переноса (${dots(previousStart)})` }); continue; }
    const status = settled({ ref: c.ref, contract: '' } as DumpDocument) ? 'оплачено' as const : 'ожидание' as const;
    const offset = c.vatOffsetMethod > 0 ? `НДС методом зачёта ${fmt(c.vatOffsetMethod)} ₸ не переносится: он начисляется и сразу идёт в зачёт (300.00.011), укажите его в декларации вручную` : '';
    const duties = round2(c.duty + c.fee);
    if (!(duties > 0) && !(c.vat > 0)) { expenses.push({ row: rowNumber, name, action: 'skip', message: offset || 'Нет таможенных платежей и НДС к уплате' }); continue; }
    if (duties > 0) {
      expenses.push({ row: rowNumber, name: `${name}: пошлина и сборы`, action: 'add', message: [`пошлина ${fmt(c.duty)} ₸, сбор ${fmt(c.fee)} ₸`, offset].filter(Boolean).join('; '), record: {
        id: newId(), date: dots(c.date), amount: duties, status, vatRate: 'none', vatAmount: 0, title: `Таможенная пошлина и сборы, ${what}`, category: 'Таможенные платежи', source1c: `${c.ref}|duty`,
      } });
    }
    if (c.vat > 0) {
      expenses.push({ row: rowNumber, name: `${name}: НДС на импорт`, action: 'add', message: [`НДС ${fmt(c.vat)} ₸ с оборота ${fmt(c.base)} ₸ идёт в зачёт (300.00.016), не в расходы плательщика НДС`, duties > 0 ? '' : offset].filter(Boolean).join('; '), record: {
        id: newId(), date: dots(c.date), amount: c.vat, status, importVat: true, customsValue: c.base, title: `НДС на импорт, ${what}`, category: 'Таможенные платежи', source1c: `${c.ref}|vat`,
      } });
    }
  }

  const transactions = planMoney(data, existing, orgs, options, previousStart, newId);
  const debts = planDebts(data, existing, orgs, options, previousStart, counterpartyName, contractIds, newId);
  const payroll = planPayroll(data, existing, orgs, employees, start, newId);
  const attorneys = planAttorneys(data, existing, orgs, start, counterpartyName, newId);
  const invoices = planInvoices(data, existing, orgs, start, counterpartyName, Boolean(options.company.vat_payer));
  const lastDay = [...data.moneyMoves.values()].filter(m => orgs.has(m.organization)).reduce((d, x) => x.day > d ? x.day : d, '');
  const money = lastDay ? { day: lastDay, bank: moneyAt(data, orgs, 'bank'), cash: moneyAt(data, orgs, 'cash') } : null;
  return {
    clients, inventory, employees, contracts, debts, sales, expenses, transactions, payroll, attorneys, invoices, money,
    stockDay: data.lastEntry, previousStart, notTransferred: notTransferred(data),
  };
}

/**
 * Balances (money and debts) carry the start day in their `source1c`: «opening|…|yyyy-mm-dd». Loading the
 * archive again with another day would put a second set of balances next to the first one, so the day
 * of the earlier transfer is returned when it differs ('' when it is unknown).
 */
function openingStart(existing: DumpExisting, start: string): string | null {
  const days = new Set<string>();
  for (const r of [...(existing.transactions ?? []), ...existing.sales, ...existing.expenses]) {
    if (!r.source1c?.startsWith('opening|')) continue;
    const day = r.source1c.slice(r.source1c.lastIndexOf('|') + 1);
    days.add(/^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '');
  }
  if (!days.size || (days.size === 1 && days.has(start))) return null;
  return [...days].find(d => d !== start) ?? '';
}
const previousMessage = (previous: string) => previous
  ? `Остатки уже перенесены на ${dots(previous)}: выберите эту дату начала учёта, иначе остатки задвоятся`
  : 'Остатки уже перенесены прежней версией переноса: удалите записи «Начальный остаток» в «Транзакциях», чтобы перенести их на новую дату';

const DOCUMENT_LABEL: Record<string, string> = {
  РеализацияТоваровУслуг: 'Реализация', АктОбОказанииПроизводственныхУслуг: 'Акт об оказании услуг', РеализацияУслугПоПереработке: 'Услуги по переработке',
  ПоступлениеТоваровУслуг: 'Поступление', ПоступлениеДопРасходов: 'Доп. расходы', АвансовыйОтчет: 'Авансовый отчёт',
  ВозвратТоваровОтПокупателя: 'Возврат от покупателя', ВозвратТоваровПоставщику: 'Возврат поставщику',
};
const PAYMENT_LABEL: Record<string, string> = {
  ПлатежноеПоручениеВходящее: 'Входящее п/п', ПлатежноеПоручениеИсходящее: 'Платёжное поручение', ПлатежныйОрдерПоступлениеДенежныхСредств: 'Платёжный ордер (поступление)',
  ПлатежныйОрдерСписаниеДенежныхСредств: 'Платёжный ордер (списание)', ПриходныйКассовыйОрдер: 'ПКО', РасходныйКассовыйОрдер: 'РКО', ОплатаОтПокупателяПлатежнойКартой: 'Оплата картой',
};
/** Category of a bank or cash operation from 1C «ВидОперации». */
export function moneyCategory(operation: string): string {
  if (/СтруктурномуПодразделению|СтруктурногоПодразделения|ВзносНаличными|ПолучениеНаличных|Инкассация|ПереводНаДругойСчет|ИностраннойВалюты/.test(operation)) return 'Перемещение денег';
  if (/^ОплатаПокупателя|ОплатаОтПокупателя/.test(operation)) return 'Продажи';
  if (/^ОплатаПоставщику|ВозвратДенежныхСредствПоставщиком/.test(operation)) return 'Оплата поставщикам';
  if (/ЗаработнойПлаты|ЗарплатыРаботнику|ВозвратДенежныхСредствРаботником|ИсполнительнымЛистам/.test(operation)) return 'Зарплаты';
  if (/Налог|НДС|Пенсионн|Социальн|ОСМС|ОПВ/.test(operation)) return 'Налоги и взносы';
  if (/Подотчетни/.test(operation)) return 'Подотчётные суммы';
  if (/Кредит|Займ/.test(operation)) return 'Кредиты и займы';
  if (/ВозвратДенежныхСредствПокупателю/.test(operation)) return 'Возврат покупателю';
  return 'Прочее';
}
/** The day before an ISO day, as an ISO day. */
const dayBefore = (iso: string) => new Date(Date.parse(iso + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
const monthName = (month: string) => `${MONTHS[Number(month.slice(5)) - 1].toLowerCase()} ${month.slice(0, 4)}`;
const METHOD = { bank: 'Банковский перевод', cash: 'Наличные' } as const;
const CHANNEL = { bank: 'банк', cash: 'касса' } as const;

/**
 * Bank and cash operations. The amounts are the tenge movements on accounts 1010, 1030 and 1040 in the
 * register, not the document totals, so currency documents count at the 1C rate and the balance in
 * Suzu comes out as in 1C: what was on the accounts before the start day becomes an opening balance,
 * and movements by other documents (exchange differences of month closing) are kept.
 */
function planMoney(data: DumpData, existing: DumpExisting, orgs: ReadonlySet<string>, options: DumpOptions, previousStart: string | null, newId: () => string): PlannedRow<TransactionRecord>[] {
  const rows: PlannedRow<TransactionRecord>[] = [];
  const start = options.start;
  const known = new Set((existing.transactions ?? []).map(t => t.source1c).filter(Boolean));
  const payments = new Map(data.payments.filter(p => orgs.has(p.organization)).map(p => [p.ref, p]));
  const own = [...data.moneyMoves.values()].filter(m => orgs.has(m.organization));
  const push = (row: PlannedRow<TransactionRecord>) => rows.push(previousStart !== null && row.action === 'add' ? { row: row.row, name: row.name, action: 'error', message: previousMessage(previousStart) } : row);
  let row = 0;
  for (const channel of ['cash', 'bank'] as const) {
    const opening = round2(own.filter(m => m.channel === channel && m.day < start).reduce((s, m) => s + m.amount, 0));
    if (Math.abs(opening) < 0.005) continue;
    row++;
    const source1c = `opening|${options.organization}|${channel}|${start}`;
    const name = `Остаток на ${dots(start)}: ${CHANNEL[channel]}`;
    if (known.has(source1c)) { rows.push({ row, name, action: 'skip', message: 'Уже перенесён' }); continue; }
    push({ row, name, action: 'add', message: `${fmt(opening)} ₸ по данным 1С`, record: {
      id: newId(), description: `Остаток на начало (${CHANNEL[channel]}) по данным 1С`, category: 'Начальный остаток', date: dots(start),
      amount: Math.abs(opening), type: opening > 0 ? 'income' : 'expense', paymentMethod: METHOD[channel], source1c,
    } });
  }
  const moves = new Map<string, { recorder: string; type: string; channel: 'bank' | 'cash'; day: string; amount: number }>();
  for (const m of own) {
    if (m.day < start) continue;
    const key = `${m.recorder}|${m.channel}`;
    const move = moves.get(key) ?? { recorder: m.recorder, type: m.recorderType, channel: m.channel, day: m.day, amount: 0 };
    move.amount += m.amount;
    if (m.day < move.day) move.day = m.day;
    moves.set(key, move);
  }
  const dated = [...moves.entries()].map(([key, m]) => ({ key, ...m, payment: payments.get(m.recorder), date: payments.get(m.recorder)?.date ?? m.day }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  for (const m of dated) {
    row++;
    const amount = round2(m.amount);
    const p: DumpPayment | undefined = m.payment;
    const other = m.type === 'ЗакрытиеМесяца' ? 'Закрытие месяца' : m.type === 'ВводНачальныхОстатков' ? 'Ввод начальных остатков' : `Документ 1С «${m.type}»`;
    const name = p ? `${PAYMENT_LABEL[p.type] ?? p.type} ${documentNumber(p.number)} от ${dots(p.date)}${p.party ? ', ' + p.party : ''}` : `${other} от ${dots(m.day)}`;
    if (known.has(m.key)) { rows.push({ row, name, action: 'skip', message: 'Уже перенесён' }); continue; }
    if (Math.abs(amount) < 0.005) { rows.push({ row, name, action: 'skip', message: `Приход и расход по счёту (${CHANNEL[m.channel]}) взаимно погашены` }); continue; }
    const description = p ? [p.party, p.purpose].filter(Boolean).join(' — ') || name
      : m.type === 'ЗакрытиеМесяца' ? 'Курсовая разница (закрытие месяца в 1С)' : m.type === 'ВводНачальныхОстатков' ? 'Ввод начальных остатков в 1С' : name;
    const category = p ? moneyCategory(p.operation) : m.type === 'ЗакрытиеМесяца' ? 'Курсовая разница' : m.type === 'ВводНачальныхОстатков' ? 'Начальный остаток' : 'Прочее';
    push({ row, name, action: 'add', message: [`${CHANNEL[m.channel]}: ${amount > 0 ? '+' : '−'}${fmt(Math.abs(amount))} ₸`, p?.foreign ? 'в валюте, сумма в тенге по курсу 1С' : ''].filter(Boolean).join(', '), record: {
      id: newId(), description, category, date: dots(m.date), amount: Math.abs(amount),
      type: amount > 0 ? 'income' : 'expense', paymentMethod: METHOD[m.channel], ...(p ? { reference: documentNumber(p.number) } : {}), source1c: m.key,
    } });
  }
  // Documents that did not move cash or bank accounts (a card payment goes to 1020 «в пути» first).
  const moved = new Set(own.map(m => m.recorder));
  for (const p of [...payments.values()].filter(p => p.date >= start).sort((a, b) => a.date.localeCompare(b.date))) {
    if (moved.has(p.ref)) continue;
    rows.push({ row: ++row, name: `${PAYMENT_LABEL[p.type] ?? p.type} ${documentNumber(p.number)} от ${dots(p.date)}${p.party ? ', ' + p.party : ''}`, action: 'skip',
      message: p.channel === 'card' ? 'Оплата картой учтена в 1С на счёте 1020 «Денежные средства в пути»: деньги попадут в банк отдельным документом' : 'Документ не изменил остаток кассы или банка в проводках 1С' });
  }
  return rows;
}

const DEBT_LABEL: Record<DebtKey['side'], string> = { receivable: 'Долг покупателя', payable: 'Долг поставщику', advanceReceived: 'Аванс от покупателя', advancePaid: 'Аванс поставщику' };

/**
 * Debts on the start day: what buyers owe (1210) becomes an unpaid sale, what is owed to suppliers (3310)
 * an unpaid expense, both flagged `openingBalance`. A debt paid off later in 1C is marked paid. Advances
 * (3510, 1610, or an overpaid 1210/3310) cannot be a record of a positive amount: they are listed.
 */
function planDebts(data: DumpData, existing: DumpExisting, orgs: ReadonlySet<string>, options: DumpOptions, previousStart: string | null,
  counterpartyName: (ref: string) => string, contractIds: ReadonlyMap<string, string>, newId: () => string): PlannedRow<DebtRecord>[] {
  const start = options.start;
  const known = new Set([...existing.sales, ...existing.expenses].map(r => r.source1c).filter(Boolean));
  const documents = new Map(data.documents.map(d => [d.ref, d]));
  const before = dots(dayBefore(start));
  const items = [...data.debts.entries()].filter(([, d]) => orgs.has(d.organization))
    .map(([key, debt]) => ({ key, debt, balance: debtAt(debt, start), end: debtAt(debt) }))
    .filter(d => d.balance !== 0)
    .map(d => ({ ...d, name: counterpartyName(d.debt.counterparty), doc: documents.get(d.debt.document) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru') || (a.doc?.date ?? '').localeCompare(b.doc?.date ?? '') || a.key.localeCompare(b.key));
  const rows: PlannedRow<DebtRecord>[] = [];
  let row = 0;
  for (const { key, debt, balance, end, name: counterparty, doc } of items) {
    row++;
    const contract = data.contracts.get(debt.contract);
    const basis = doc ? `${DOCUMENT_LABEL[doc.type] ?? doc.type} ${documentNumber(doc.number)} от ${dots(doc.date)}`
      : debt.documentType && debt.documentType !== 'ВводНачальныхОстатков' ? `документ 1С «${debt.documentType}»`
      : contract && !/^без договора/i.test(contract.description) ? `договор ${contract.description}` : '';
    // In our favour: the counterparty owes us money or goods.
    const ours = debt.side === 'receivable' || debt.side === 'advancePaid' ? balance > 0 : balance < 0;
    const advance = debt.side === 'advanceReceived' || debt.side === 'advancePaid' || balance < 0;
    const label = advance ? (ours ? DEBT_LABEL.advancePaid : DEBT_LABEL.advanceReceived) : DEBT_LABEL[debt.side];
    const name = `${label}: ${counterparty || 'контрагент не найден'}${basis ? ', ' + basis : ''}`;
    const amount = Math.abs(balance);
    if (advance) { rows.push({ row, name, action: 'skip', message: `${fmt(amount)} ₸ на ${dots(start)}: в Suzu нет записи для авансов, учтите его при следующей ${ours ? 'поставке' : 'продаже'}` }); continue; }
    const source1c = `opening|${key}|${start}`;
    if (known.has(source1c)) { rows.push({ row, name, action: 'skip', message: 'Уже перенесён' }); continue; }
    if (previousStart !== null) { rows.push({ row, name, action: 'error', message: previousMessage(previousStart) }); continue; }
    if (!counterparty) { rows.push({ row, name, action: 'error', message: 'Контрагент долга не найден в 1С' }); continue; }
    // Paid later when the same settlement key is closed by the end of the archive.
    const left = Math.abs(end) < 0.005 || Math.sign(end) !== Math.sign(balance) ? 0 : Math.min(Math.abs(end), amount);
    const status = left === 0 ? 'оплачено' as const : 'ожидание' as const;
    const message = `${fmt(amount)} ₸ на ${dots(start)}; ${left === 0 ? 'погашен позже в 1С' : left < amount ? `осталось ${fmt(left)} ₸ по данным 1С` : 'не погашен в 1С'}`;
    const date = doc && doc.date < start ? dots(doc.date) : before;
    const contractId = debt.contract ? contractIds.get(debt.contract) : undefined;
    const common = { id: newId(), date, amount, status, ...(contractId ? { contractId } : {}), openingBalance: true as const, source1c };
    rows.push({ row, name, action: 'add', message, record: debt.side === 'receivable'
      ? { collection: 'sales', record: { ...common, invoiceNumber: doc ? documentNumber(doc.number) : 'Нач. долг', client: counterparty, paymentMethod: 'Банк' } }
      : { collection: 'expenses', record: { ...common, title: `Долг поставщику ${counterparty}${basis ? ', ' + basis : ''}`, category: 'Начальный долг' } } });
  }
  return rows;
}

/**
 * Payroll by month: accruals from «Начисление зарплаты», the standard deduction as applied in 1C.
 * Taxes are calculated by Suzu for the month's year, so only the supported tax years are transferred.
 */
function planPayroll(data: DumpData, existing: DumpExisting, orgs: ReadonlySet<string>, planned: PlannedRow<DumpEmployee>[], start: string, newId: () => string): PlannedRow<DumpPayroll>[] {
  const byMonth = new Map<string, Map<string, { gross: number; withheld: number; deduction: boolean; calculated: boolean; employee: string }>>();
  for (const pay of data.pay.values()) {
    if (!orgs.has(pay.organization)) continue;
    const people = byMonth.get(pay.month) ?? new Map();
    const entry = people.get(pay.person) ?? { gross: 0, withheld: 0, deduction: false, calculated: false, employee: '' };
    entry.gross += pay.gross; entry.withheld += pay.ipn + pay.opv + pay.vosms; entry.deduction ||= pay.deduction; entry.calculated ||= pay.ipnCalculated;
    if (!entry.employee) entry.employee = pay.employee;
    people.set(pay.person, entry);
    byMonth.set(pay.month, people);
  }
  // The deduction 1C applied when it calculated the IIT of the month; before that, the application in force.
  const takesApplications = data.deductionApplications.some(a => orgs.has(a.organization));
  const deduction = (person: string, month: string, e: { deduction: boolean; calculated: boolean }) =>
    e.calculated ? e.deduction : basicDeductionAt(data, orgs, person, month) ?? !takesApplications;
  const jobs = new Map<string, typeof data.employees>();
  for (const e of data.employees) if (orgs.has(e.organization)) jobs.set(e.person, [...(jobs.get(e.person) ?? []), e]);
  const suzuId = new Map<string, string>();
  for (const e of [...existing.employees, ...planned.map(p => p.record).filter(Boolean) as DumpEmployee[]]) if (e.source1c && e.id) suzuId.set(e.source1c, e.id);
  const existingPayroll = existing.payroll ?? [];
  const periods = new Set(existingPayroll.map(p => p.period));
  const lastEntry = data.lastEntry?.slice(0, 7) ?? '';
  const rows: PlannedRow<DumpPayroll>[] = [];
  const records: { row: PlannedRow<DumpPayroll>; withheld: number; month: string }[] = [];
  let row = 0;
  // When accounting starts mid-year, the progressive IIT needs the taxable income of the year so far:
  // Suzu's own calculation over the 1C accruals of the months before the start, per person and year.
  const startMonth = start.slice(0, 7);
  const opening = new Map<string, number>();
  for (const month of [...byMonth.keys()].sort()) {
    const year = Number(month.slice(0, 4));
    if (month >= startMonth || month.slice(0, 4) !== startMonth.slice(0, 4) || !isSupportedTaxYear(year)) continue;
    for (const [person, e] of byMonth.get(month)!) {
      if (!(e.gross > 0)) continue;
      const before = opening.get(person) ?? 0;
      opening.set(person, round2(before + calculateKazakhstanTaxes({ grossSalary: round2(e.gross), year, applyBasicDeduction: deduction(person, month, e), taxableIncomeYearToDate: before }).taxableIncome));
    }
  }
  for (const month of [...byMonth.keys()].filter(m => m >= startMonth).sort()) {
    row++;
    const year = Number(month.slice(0, 4)), index = Number(month.slice(5)) - 1;
    const period = `${MONTHS[index]} ${year}`;
    const people = [...byMonth.get(month)!].filter(([, e]) => e.gross > 0);
    const name = `Зарплата за ${monthName(month)}`;
    if (!isSupportedTaxYear(year)) { rows.push({ row, name, action: 'skip', message: `Ведомости в Suzu рассчитываются за ${SUPPORTED_YEARS_LABEL}; ${year} год остаётся в 1С` }); continue; }
    if (periods.has(period)) { rows.push({ row, name, action: 'skip', message: 'Ведомость за этот месяц уже есть в Suzu' }); continue; }
    if (!people.length) { rows.push({ row, name, action: 'skip', message: 'Нет начислений' }); continue; }
    const entries: EmployeeSalaryEntry[] = people.map(([person, e]) => {
      const job = jobs.get(person)?.find(j => j.ref === e.employee) ?? jobs.get(person)?.[0];
      const id = (jobs.get(person) ?? []).map(j => suzuId.get(j.ref)).find(Boolean) ?? `1c-${person}`;
      const openingIncome = month.slice(0, 4) === startMonth.slice(0, 4) ? opening.get(person) ?? 0 : 0;
      return { id, name: data.people.get(person) ?? job?.name ?? 'Сотрудник 1С', position: job?.position ?? '', grossSalary: round2(e.gross), taxes: 0, netSalary: 0, openingTaxableIncome: openingIncome, applyBasicDeduction: deduction(person, month, e) };
    }).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    const record: DumpPayroll = { id: newId(), period: payrollPeriod(year, index), employeeEntries: entries, employees: entries.length, totalSalary: 0, taxes: 0, netPayout: 0, status: 'Ожидается', source1c: `${[...orgs].sort().join('+')}|${month}` };
    const planned: PlannedRow<DumpPayroll> = { row, name, action: 'add', record };
    rows.push(planned);
    records.push({ row: planned, withheld: round2(people.reduce((s, [, e]) => s + e.withheld, 0)), month });
  }
  if (records.length) {
    try {
      const all = recalculatePayrolls([...existingPayroll, ...records.map(r => r.row.record!)]);
      for (const { row: planned, withheld, month } of records) {
        const calculated = all.find(r => r.id === planned.record!.id)!;
        // Months before the last entry in 1C were paid there.
        planned.record = { ...calculated, status: month < lastEntry ? 'Выплачено' : 'Ожидается' } as DumpPayroll;
        planned.message = `${calculated.employees} чел., начислено ${fmt(calculated.totalSalary)} ₸; удержания: Suzu ${fmt(calculated.taxes)} ₸, 1С ${fmt(withheld)} ₸`;
      }
    } catch (error) {
      for (const { row: planned } of records) { planned.action = 'error'; planned.message = `Не рассчитать вместе с ведомостями Suzu: ${error instanceof Error ? error.message : String(error)}`; delete planned.record; }
    }
  }
  return rows;
}

function planAttorneys(data: DumpData, existing: DumpExisting, orgs: ReadonlySet<string>, start: string, counterpartyName: (ref: string) => string, newId: () => string): PlannedRow<AttorneyRecord>[] {
  const known = new Set((existing.attorneys ?? []).map(a => a.source1c).filter(Boolean));
  let row = 0;
  return data.attorneys.filter(a => orgs.has(a.organization) && a.date >= start).sort((a, b) => a.date.localeCompare(b.date)).map(a => {
    row++;
    const name = `Доверенность ${documentNumber(a.number)} от ${dots(a.date)}${a.person ? ', ' + a.person : ''}`;
    if (known.has(a.ref)) return { row, name, action: 'skip', message: 'Уже перенесена' };
    if (!a.person) return { row, name, action: 'error', message: 'Не указано, кому выдана' };
    if (!a.expiry) return { row, name, action: 'error', message: 'Не указан срок действия' };
    if (!a.goods.length) return { row, name, action: 'error', message: 'Нет списка ценностей' };
    const from = a.from || counterpartyName(a.counterparty);
    return { row, name, action: 'add', message: a.expiry < a.date ? `Срок действия ${dots(a.expiry)} раньше даты выдачи: так указано в 1С` : undefined, record: {
      id: newId(), number: documentNumber(a.number), recipient: a.person, goods: `${a.goods.join('; ')}${from ? ` (от ${from})` : ''}`,
      date: dots(a.date), expiryDate: dots(a.expiry), recipientType: 'individual', source1c: a.ref,
    } };
  });
}

function planInvoices(data: DumpData, existing: DumpExisting, orgs: ReadonlySet<string>, start: string, counterpartyName: (ref: string) => string, vatPayer: boolean): PlannedRow<InvoiceRow>[] {
  const transferred = new Set((existing.invoices ?? []).map(i => i.source1c).filter(Boolean));
  // Invoices saved before the 1C reference was kept are recognised by number and customer.
  const known = new Set((existing.invoices ?? []).filter(i => !i.source1c).map(i => `${i.number}|${i.client}`));
  const paid = new Set(data.payments.flatMap(p => p.invoices));
  let row = 0;
  return data.invoices.filter(i => orgs.has(i.organization) && i.date >= start).sort((a, b) => a.date.localeCompare(b.date)).map(i => {
    row++;
    const client = counterpartyName(i.counterparty);
    const number = documentNumber(i.number);
    const name = `Счёт ${number} от ${dots(i.date)}${client ? ', ' + client : ''}`;
    if (transferred.has(i.ref)) return { row, name, action: 'skip', message: 'Уже перенесён' };
    if (known.has(`${number}|${client}`)) return { row, name, action: 'skip', message: 'Такой счёт уже есть в Suzu' };
    if (!client) return { row, name, action: 'error', message: 'Покупатель не найден в 1С' };
    if (i.foreign) return { row, name, action: 'error', message: 'Счёт в валюте: в Suzu счета выставляются в тенге' };
    if (!(i.amount > 0)) return { row, name, action: 'error', message: 'Нулевая сумма счёта' };
    const status = paid.has(i.ref) ? 'Оплачен' as const : 'Не оплачен' as const;
    // As on sales: one rate for the whole invoice, and a rate other than «без НДС» only for a VAT payer (checked in PostgreSQL too).
    const rate = documentVat(data, i);
    const vat = rate && (rate === 'none' || vatPayer) ? { vat_rate: rate, vat_amount: vatFromGross(i.amount, rate) } : {};
    return { row, name, action: 'add', message: `${fmt(i.amount)} ₸, ${status.toLowerCase()}${rate ? '' : '; ставка НДС не перенесена'}`, record: { number, client, date: i.date, due_date: null, amount: i.amount, status, ...vat, source1c: i.ref } };
  });
}

/** Document kinds Suzu has no section for, with the reason; zero-count kinds are left out. */
const NOT_TRANSFERRED: [RegExp, string, string][] = [
  [/ОС$|ОС[А-Я]|НМА/, 'Основные средства и НМА', 'В Suzu нет учёта основных средств и амортизации: ведите их в 1С или перенесите вручную стоимость в расходы'],
  [/^РегистрацияНДСЗаНерезидента/, 'НДС за нерезидента', 'НДС за нерезидента по работам и услугам (300.00.014) в Suzu не ведётся: укажите его в декларации по НДС вручную'],
  [/^(СчетФактура|ЭСФ$)/, 'Счета-фактуры и ЭСФ', 'ЭСФ выписываются в Suzu заново в разделе «ЭСФ»; старые остаются в ИС ЭСФ'],
  [/^(ПеремещениеТоваров|СписаниеТоваров|ОприходованиеТоваров|ИнвентаризацияТоваров|ТребованиеНакладная|КомплектацияНоменклатуры|ПередачаТоваров|ОтчетПроизводства|ДвижениеНЗП|ИнвентаризацияНЗП|ПоступлениеИзПереработки|Партия|УстановкаЦен)/, 'Складские и производственные операции', 'Перенесён остаток товаров на выбранный месяц; движения внутри склада и производства не переносятся'],
  [/(Зарплат|Работник|НаРаботу|ИзОрганизаций|Кадров|Командиров|Вычет|СНиСО|ИПНиОПВ|ОПВ|^СО|ИсполнительныйЛист|ИЛ|ПениОПВ)/, 'Кадровые и зарплатные документы', 'Перенесены сотрудники (уволенные пропускаются) и начисления, а перечисления в фонды — в «Банке и кассе» как платёжные поручения. Кадровые приказы, заявления на вычеты и расчёты соцотчислений остаются в 1С'],
  [/^(ВводНачальныхОстатков)/, 'Ввод начальных остатков', 'Учтены в начальных остатках кассы, банка и товаров'],
];
function notTransferred(data: DumpData) {
  const groups = new Map<string, { label: string; count: number; reason: string }>();
  for (const [type, count] of data.otherDocuments) {
    const match = NOT_TRANSFERRED.find(([pattern]) => pattern.test(type));
    const [label, reason] = match ? [match[1], match[2]] : ['Служебные документы 1С', 'Закрытие месяца, корректировки, акты сверки, регламентированные отчёты и настройки учёта: в Suzu рассчитываются заново или не нужны'];
    const group = groups.get(label) ?? { label, count: 0, reason };
    group.count += count;
    groups.set(label, group);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}
