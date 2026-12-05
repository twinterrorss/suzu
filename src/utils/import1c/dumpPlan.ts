// Turns a read data_dump.zip (src/utils/import1c/dump.ts) into Suzu records for one organization
// (with its branches): counterparties, stock at the end of a chosen month, employees, contracts,
// sales and purchases, bank and cash operations, payroll, powers of attorney and invoices for
// payment. Every record keeps the 1C reference in `source1c` (invoices, an SQL table, are matched by
// number and customer), so loading the same archive again skips what is already there. What has no
// place in Suzu is listed in `notTransferred`. Pure functions, testable without a browser.
import { vatFromGross, type VatRate } from '../vat';
import { newContract, type Contract, type ContractRequisites } from '../contracts';
import { clientType, nameKey, type ClientRecord, type EmployeeRecord, type InventoryRecord, type PlannedRow } from './excel';
import { moneyAt, stockAt, type DumpData, type DumpDocument, type DumpPayment } from './dump';
import { MONTHS, payrollPeriod, recalculatePayrolls, type EmployeeSalaryEntry, type PayrollRecord } from '../payroll';
import { isSupportedTaxYear, SUPPORTED_YEARS_LABEL } from '@/lib/taxYears';

export type DumpSection = 'clients' | 'inventory' | 'employees' | 'contracts' | 'sales' | 'expenses' | 'transactions' | 'payroll' | 'attorneys' | 'invoices';
export const DUMP_SECTIONS: Record<DumpSection, string> = {
  clients: 'Контрагенты', inventory: 'Остатки товаров', employees: 'Сотрудники', contracts: 'Договоры', sales: 'Продажи', expenses: 'Поступления (расходы)',
  transactions: 'Банк и касса', payroll: 'Зарплата', attorneys: 'Доверенности', invoices: 'Счета на оплату',
};

export interface Source1c { source1c?: string }
export interface SaleRecord extends Source1c {
  id: string; invoiceNumber: string; client: string; date: string; amount: number;
  status: 'оплачено' | 'ожидание'; paymentMethod: 'Банк' | 'Наличные'; vatRate?: VatRate; vatAmount?: number; contractId?: string;
}
export interface ExpenseRecord extends Source1c {
  id: string; title: string; category: string; date: string; amount: number;
  status: 'оплачено' | 'ожидание'; vatRate?: VatRate; vatAmount?: number; contractId?: string;
}
export interface TransactionRecord extends Source1c {
  id: string; description: string; category: string; date: string; amount: number;
  type: 'income' | 'expense'; paymentMethod: 'Банковский перевод' | 'Наличные'; reference?: string;
}
export type DumpPayroll = PayrollRecord & Source1c;
export interface AttorneyRecord extends Source1c {
  id: string; number: string; recipient: string; goods: string; date: string; expiryDate: string; recipientType: 'individual' | 'organization';
}
/** A row of the SQL table invoices (user_id is added when saving). */
export interface InvoiceRow { number: string; client: string; date: string; due_date: null; amount: number; status: 'Не оплачен' | 'Оплачен' }
export type DumpInventory = InventoryRecord & Source1c;
export type DumpEmployee = EmployeeRecord & Source1c;
export type DumpContract = Contract & Source1c;

export interface DumpExisting {
  clientBins: ReadonlySet<string>;
  inventory: readonly DumpInventory[];
  employees: readonly (Pick<EmployeeRecord, 'name'> & Source1c & { id?: string })[];
  contracts: readonly DumpContract[];
  sales: readonly Source1c[];
  expenses: readonly Source1c[];
  transactions?: readonly Source1c[];
  payroll?: readonly DumpPayroll[];
  attorneys?: readonly Source1c[];
  /** Invoices already in Suzu: number and customer. */
  invoices?: readonly { number: string; client: string }[];
}

export interface DumpOptions {
  /** The head organization chosen by the user; its branches are included. */
  organization: string;
  /** Stock is taken at the end of this month, yyyy-mm. */
  stockMonth: string;
  company: ContractRequisites;
  today?: Date;
  newId?: () => string;
}

export interface DumpPlan {
  clients: PlannedRow<ClientRecord>[];
  inventory: PlannedRow<DumpInventory>[];
  employees: PlannedRow<DumpEmployee>[];
  contracts: PlannedRow<DumpContract>[];
  sales: PlannedRow<SaleRecord>[];
  expenses: PlannedRow<ExpenseRecord>[];
  transactions: PlannedRow<TransactionRecord>[];
  payroll: PlannedRow<DumpPayroll>[];
  attorneys: PlannedRow<AttorneyRecord>[];
  invoices: PlannedRow<InvoiceRow>[];
  /** Money in 1C at the end of the last month with entries: what Suzu shows after the bank and cash transfer. */
  money: { month: string; bank: number; cash: number } | null;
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
export function documentVat(data: Pick<DumpData, 'vatRates'>, doc: DumpDocument): VatRate | null {
  const rates = new Set(doc.lines.map(line => {
    const rate = data.vatRates.get(line.vatRate);
    if (!rate) return line.vatRate ? 'unknown' : 'none';
    if (rate.exempt) return 'none';
    return String(rate.rate);
  }));
  if (rates.size !== 1) return null;
  const rate = [...rates][0];
  return rate === 'none' || rate === '0' || rate === '5' || rate === '10' || rate === '16' ? rate : null;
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
    if (!c.binIin) { clients.push({ row, name, action: 'error', message: 'Нет БИН/ИИН (для нерезидентов он не обязателен, но в Suzu нужен)' }); continue; }
    if (c.binIin.length !== 12) { clients.push({ row, name, action: 'error', message: `БИН/ИИН должен состоять из 12 цифр, а здесь ${c.binIin.length}` }); continue; }
    if (existing.clientBins.has(c.binIin)) { clients.push({ row, name, action: 'skip', message: 'Такой БИН/ИИН уже есть в Suzu' }); continue; }
    if (seenBins.has(c.binIin)) { clients.push({ row, name, action: 'skip', message: 'Повтор БИН/ИИН в 1С' }); continue; }
    seenBins.add(c.binIin);
    const contact = data.contacts.get(c.ref);
    const email = contact?.emails.find(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) ?? null;
    const kind = c.entrepreneur ? 'ИП' : c.legalForm === 'ФизЛицо' ? 'физ' : 'юр';
    const type = c.entrepreneur ? { type: 'ip' as const, other_type: '' } : clientType(name, kind);
    clients.push({ row, name, action: 'add', record: {
      ...type, name, bin_iin: c.binIin,
      phone: contact?.phones.join(', ') || null, email, address: contact?.addresses[0] ?? null, contact_person: null,
      notes: c.comment || null,
    } });
  }

  // ------------------------------------------------------------ stock
  const inventory: PlannedRow<DumpInventory>[] = [];
  row = 0;
  const stock = stockAt(data, orgs, options.stockMonth);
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
    } });
  }

  // ------------------------------------------------------------ contracts
  const documents = data.documents.filter(d => orgs.has(d.organization));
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
  const known = { sale: new Set(existing.sales.map(s => s.source1c).filter(Boolean)), purchase: new Set(existing.expenses.map(s => s.source1c).filter(Boolean)) };
  const sales: PlannedRow<SaleRecord>[] = [];
  const expenses: PlannedRow<ExpenseRecord>[] = [];
  let saleRow = 0, expenseRow = 0;
  for (const doc of [...documents].sort((a, b) => a.date.localeCompare(b.date))) {
    const isSale = doc.kind === 'sale';
    const rowNumber = isSale ? ++saleRow : ++expenseRow;
    const advance = doc.type === 'АвансовыйОтчет';
    const counterparty = counterpartyName(doc.counterparty) || (advance ? doc.person : '');
    const name = `${DOCUMENT_LABEL[doc.type] ?? doc.type} ${documentNumber(doc.number)} от ${dots(doc.date)}${counterparty ? ', ' + counterparty : ''}`;
    const push = (r: PlannedRow<SaleRecord> | PlannedRow<ExpenseRecord>) => isSale ? sales.push(r as PlannedRow<SaleRecord>) : expenses.push(r as PlannedRow<ExpenseRecord>);
    if (known[doc.kind].has(doc.ref)) { push({ row: rowNumber, name, action: 'skip', message: 'Уже перенесён' }); continue; }
    if (isTransfer(doc)) { push({ row: rowNumber, name, action: 'skip', message: 'Передача между головной организацией и филиалом' }); continue; }
    if (doc.foreign) { push({ row: rowNumber, name, action: 'error', message: 'Документ в валюте: в Suzu продажи и расходы ведутся в тенге' }); continue; }
    if (!(doc.amount > 0)) { push({ row: rowNumber, name, action: advance ? 'skip' : 'error', message: advance ? 'В отчёте нет расходов: только оплата поставщикам или возврат аванса' : 'Нулевая или отрицательная сумма документа' }); continue; }
    if (!counterparty) { push({ row: rowNumber, name, action: 'error', message: 'Контрагент документа не найден в 1С' }); continue; }
    const rate = documentVat(data, doc);
    // A VAT rate other than «без НДС» on a sale needs a VAT payer (checked in PostgreSQL too).
    const vat = rate && (rate === 'none' || !isSale || options.company.vat_payer) ? { vatRate: rate, vatAmount: vatFromGross(doc.amount, rate) } : {};
    const note = rate ? undefined : 'Ставка НДС не перенесена: в документе несколько ставок или ставка, которой нет в Suzu (например, 12%)';
    const status = settled(doc) ? 'оплачено' as const : 'ожидание' as const;
    const contractId = doc.contract ? contractIds.get(doc.contract) : undefined;
    const common = { id: newId(), date: dots(doc.date), amount: doc.amount, status, ...vat, ...(contractId ? { contractId } : {}), source1c: doc.ref };
    if (isSale) {
      push({ row: rowNumber, name, action: 'add', message: note, record: { ...common, invoiceNumber: documentNumber(doc.number), client: counterparty, paymentMethod: 'Банк' } });
    } else {
      const goods = doc.lines.some(l => data.items.get(l.item) && !data.items.get(l.item)!.service);
      const title = doc.type === 'ПоступлениеДопРасходов' ? `${counterparty}: ${doc.subject || 'дополнительные расходы'}, документ ${documentNumber(doc.number)}`
        : advance ? `Авансовый отчёт ${documentNumber(doc.number)}, ${[doc.person, counterpartyName(doc.counterparty)].filter(Boolean).join(', ')}${doc.subject ? ': ' + doc.subject : ''}`
        : `${counterparty}, документ ${documentNumber(doc.number)}`;
      const category = goods ? 'Товары и материалы' : advance ? 'Подотчётные расходы' : 'Услуги';
      push({ row: rowNumber, name, action: 'add', message: note, record: { ...common, title, category } });
    }
  }

  const transactions = planMoney(data, existing, orgs, options, newId);
  const payroll = planPayroll(data, existing, orgs, employees, newId);
  const attorneys = planAttorneys(data, existing, orgs, counterpartyName, newId);
  const invoices = planInvoices(data, existing, orgs, counterpartyName);
  const lastMonth = [...data.moneyMoves.values()].filter(m => orgs.has(m.organization)).reduce((m, x) => x.month > m ? x.month : m, '');
  const money = lastMonth ? { month: lastMonth, bank: moneyAt(data, orgs, 'bank', lastMonth), cash: moneyAt(data, orgs, 'cash', lastMonth) } : null;
  return { clients, inventory, employees, contracts, sales, expenses, transactions, payroll, attorneys, invoices, money, notTransferred: notTransferred(data) };
}

const DOCUMENT_LABEL: Record<string, string> = {
  РеализацияТоваровУслуг: 'Реализация', АктОбОказанииПроизводственныхУслуг: 'Акт об оказании услуг', РеализацияУслугПоПереработке: 'Услуги по переработке',
  ПоступлениеТоваровУслуг: 'Поступление', ПоступлениеДопРасходов: 'Доп. расходы', АвансовыйОтчет: 'Авансовый отчёт',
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
const lastDay = (month: string) => { const [y, m] = month.split('-').map(Number); return `${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}.${month.slice(5)}.${month.slice(0, 4)}`; };
const monthName = (month: string) => `${MONTHS[Number(month.slice(5)) - 1].toLowerCase()} ${month.slice(0, 4)}`;
const METHOD = { bank: 'Банковский перевод', cash: 'Наличные' } as const;
const CHANNEL = { bank: 'банк', cash: 'касса' } as const;

/**
 * Bank and cash operations. The amounts are the tenge movements on accounts 1010, 1030 and 1040 in the
 * register, not the document totals, so currency documents count at the 1C rate and the balance in
 * Suzu comes out as in 1C: what was on the accounts before the first bank or cash document becomes an
 * opening balance, and movements by other documents (exchange differences of month closing) are kept.
 */
function planMoney(data: DumpData, existing: DumpExisting, orgs: ReadonlySet<string>, options: DumpOptions, newId: () => string): PlannedRow<TransactionRecord>[] {
  const rows: PlannedRow<TransactionRecord>[] = [];
  const known = new Set((existing.transactions ?? []).map(t => t.source1c).filter(Boolean));
  const payments = new Map(data.payments.filter(p => orgs.has(p.organization)).map(p => [p.ref, p]));
  const moves = new Map<string, { recorder: string; type: string; channel: 'bank' | 'cash'; month: string; amount: number }>();
  let first = '';
  for (const m of data.moneyMoves.values()) {
    if (!orgs.has(m.organization)) continue;
    if (payments.has(m.recorder) && (!first || m.month < first)) first = m.month;
  }
  if (!first) return rows;
  let row = 0;
  for (const channel of ['cash', 'bank'] as const) {
    const opening = Math.round([...data.moneyMoves.values()].filter(m => orgs.has(m.organization) && m.channel === channel && m.month < first).reduce((s, m) => s + m.amount, 0) * 100) / 100;
    if (Math.abs(opening) < 0.005) continue;
    row++;
    const source1c = `opening|${options.organization}|${channel}`;
    const date = `01.${first.slice(5)}.${first.slice(0, 4)}`;
    const name = `Остаток на ${date}: ${CHANNEL[channel]}`;
    if (known.has(source1c)) { rows.push({ row, name, action: 'skip', message: 'Уже перенесён' }); continue; }
    rows.push({ row, name, action: 'add', message: `${fmt(opening)} ₸ по данным 1С`, record: {
      id: newId(), description: `Остаток на начало (${CHANNEL[channel]}) по данным 1С`, category: 'Начальный остаток', date,
      amount: Math.abs(opening), type: opening > 0 ? 'income' : 'expense', paymentMethod: METHOD[channel], source1c,
    } });
  }
  for (const m of data.moneyMoves.values()) {
    if (!orgs.has(m.organization) || m.month < first) continue;
    const key = `${m.recorder}|${m.channel}`;
    const move = moves.get(key) ?? { recorder: m.recorder, type: m.recorderType, channel: m.channel, month: m.month, amount: 0 };
    move.amount += m.amount;
    moves.set(key, move);
  }
  const dated = [...moves.entries()].map(([key, m]) => ({ key, ...m, payment: payments.get(m.recorder), date: payments.get(m.recorder)?.date ?? `${m.month}-31` }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  for (const m of dated) {
    row++;
    const amount = Math.round(m.amount * 100) / 100;
    const p: DumpPayment | undefined = m.payment;
    const name = p ? `${PAYMENT_LABEL[p.type] ?? p.type} ${documentNumber(p.number)} от ${dots(p.date)}${p.party ? ', ' + p.party : ''}`
      : `${m.type === 'ЗакрытиеМесяца' ? 'Закрытие месяца' : `Документ 1С «${m.type}»`} за ${monthName(m.month)}`;
    if (known.has(m.key)) { rows.push({ row, name, action: 'skip', message: 'Уже перенесён' }); continue; }
    if (Math.abs(amount) < 0.005) { rows.push({ row, name, action: 'skip', message: `Приход и расход по счёту (${CHANNEL[m.channel]}) взаимно погашены` }); continue; }
    const description = p ? [p.party, p.purpose].filter(Boolean).join(' — ') || name : m.type === 'ЗакрытиеМесяца' ? 'Курсовая разница (закрытие месяца в 1С)' : name;
    const category = p ? moneyCategory(p.operation) : m.type === 'ЗакрытиеМесяца' ? 'Курсовая разница' : 'Прочее';
    rows.push({ row, name, action: 'add', message: [`${CHANNEL[m.channel]}: ${amount > 0 ? '+' : '−'}${fmt(Math.abs(amount))} ₸`, p?.foreign ? 'в валюте, сумма в тенге по курсу 1С' : ''].filter(Boolean).join(', '), record: {
      id: newId(), description, category, date: p ? dots(p.date) : lastDay(m.month), amount: Math.abs(amount),
      type: amount > 0 ? 'income' : 'expense', paymentMethod: METHOD[m.channel], ...(p ? { reference: documentNumber(p.number) } : {}), source1c: m.key,
    } });
  }
  // Documents that did not move cash or bank accounts (a card payment goes to 1020 «в пути» first).
  const moved = new Set([...moves.values()].map(m => m.recorder));
  for (const p of [...payments.values()].sort((a, b) => a.date.localeCompare(b.date))) {
    if (moved.has(p.ref)) continue;
    rows.push({ row: ++row, name: `${PAYMENT_LABEL[p.type] ?? p.type} ${documentNumber(p.number)} от ${dots(p.date)}${p.party ? ', ' + p.party : ''}`, action: 'skip',
      message: p.channel === 'card' ? 'Оплата картой учтена в 1С на счёте 1020 «Денежные средства в пути»: деньги попадут в банк отдельным документом' : 'Документ не изменил остаток кассы или банка в проводках 1С' });
  }
  return rows;
}

/**
 * Payroll by month: accruals from «Начисление зарплаты», the standard deduction as applied in 1C.
 * Taxes are calculated by Suzu for the month's year, so only the supported tax years are transferred.
 */
function planPayroll(data: DumpData, existing: DumpExisting, orgs: ReadonlySet<string>, planned: PlannedRow<DumpEmployee>[], newId: () => string): PlannedRow<DumpPayroll>[] {
  const byMonth = new Map<string, Map<string, { gross: number; withheld: number; deduction: boolean; employee: string }>>();
  for (const pay of data.pay.values()) {
    if (!orgs.has(pay.organization)) continue;
    const people = byMonth.get(pay.month) ?? new Map();
    const entry = people.get(pay.person) ?? { gross: 0, withheld: 0, deduction: false, employee: '' };
    entry.gross += pay.gross; entry.withheld += pay.ipn + pay.opv + pay.vosms; entry.deduction ||= pay.deduction;
    if (!entry.employee) entry.employee = pay.employee;
    people.set(pay.person, entry);
    byMonth.set(pay.month, people);
  }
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
  for (const month of [...byMonth.keys()].sort()) {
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
      return { id, name: data.people.get(person) ?? job?.name ?? 'Сотрудник 1С', position: job?.position ?? '', grossSalary: round2(e.gross), taxes: 0, netSalary: 0, openingTaxableIncome: 0, applyBasicDeduction: e.deduction };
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

function planAttorneys(data: DumpData, existing: DumpExisting, orgs: ReadonlySet<string>, counterpartyName: (ref: string) => string, newId: () => string): PlannedRow<AttorneyRecord>[] {
  const known = new Set((existing.attorneys ?? []).map(a => a.source1c).filter(Boolean));
  let row = 0;
  return data.attorneys.filter(a => orgs.has(a.organization)).sort((a, b) => a.date.localeCompare(b.date)).map(a => {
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

function planInvoices(data: DumpData, existing: DumpExisting, orgs: ReadonlySet<string>, counterpartyName: (ref: string) => string): PlannedRow<InvoiceRow>[] {
  const known = new Set((existing.invoices ?? []).map(i => `${i.number}|${i.client}`));
  const paid = new Set(data.payments.flatMap(p => p.invoices));
  let row = 0;
  return data.invoices.filter(i => orgs.has(i.organization)).sort((a, b) => a.date.localeCompare(b.date)).map(i => {
    row++;
    const client = counterpartyName(i.counterparty);
    const number = documentNumber(i.number);
    const name = `Счёт ${number} от ${dots(i.date)}${client ? ', ' + client : ''}`;
    if (known.has(`${number}|${client}`)) return { row, name, action: 'skip', message: 'Такой счёт уже есть в Suzu' };
    if (!client) return { row, name, action: 'error', message: 'Покупатель не найден в 1С' };
    if (i.foreign) return { row, name, action: 'error', message: 'Счёт в валюте: в Suzu счета выставляются в тенге' };
    if (!(i.amount > 0)) return { row, name, action: 'error', message: 'Нулевая сумма счёта' };
    const status = paid.has(i.ref) ? 'Оплачен' as const : 'Не оплачен' as const;
    return { row, name, action: 'add', message: `${fmt(i.amount)} ₸, ${status.toLowerCase()}`, record: { number, client, date: i.date, due_date: null, amount: i.amount, status } };
  });
}

/** Document kinds Suzu has no section for, with the reason; zero-count kinds are left out. */
const NOT_TRANSFERRED: [RegExp, string, string][] = [
  [/ОС$|ОС[А-Я]|НМА/, 'Основные средства и НМА', 'В Suzu нет учёта основных средств и амортизации: ведите их в 1С или перенесите вручную стоимость в расходы'],
  [/^Возврат(Товаров|Зарплаты)/, 'Возвраты', 'Возвраты не переносятся: в Suzu продажа или расход исправляется вручную'],
  [/^(ГТДИмпорт|ЗаявлениеОВвозе|РегистрацияНДСЗаНерезидента)/, 'Импорт и НДС нерезидентов', 'Таможенные документы и НДС за нерезидента в Suzu не ведутся'],
  [/^(СчетФактура|ЭСФ$)/, 'Счета-фактуры и ЭСФ', 'ЭСФ выписываются в Suzu заново в разделе «ЭСФ»; старые остаются в ИС ЭСФ'],
  [/^(ПеремещениеТоваров|СписаниеТоваров|ОприходованиеТоваров|ИнвентаризацияТоваров|ТребованиеНакладная|КомплектацияНоменклатуры|ПередачаТоваров|ОтчетПроизводства|ДвижениеНЗП|ИнвентаризацияНЗП|ПоступлениеИзПереработки|Партия|УстановкаЦен)/, 'Складские и производственные операции', 'Перенесён остаток товаров на выбранный месяц; движения внутри склада и производства не переносятся'],
  [/(Зарплат|Работник|НаРаботу|ИзОрганизаций|Кадров|Командиров|Вычет|СНиСО|ИПНиОПВ|ОПВ|^СО|ИсполнительныйЛист|ИЛ|ПениОПВ)/, 'Кадровые и зарплатные документы', 'Перенесены сотрудники и начисления; кадровые приказы, заявления на вычеты, расчёт соцотчислений и перечисления в фонды остаются в 1С'],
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
