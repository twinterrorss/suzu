// Reads data_dump.zip, the file «Администрирование → Выгрузить данные для перехода в сервис» of
// «Бухгалтерия для Казахстана» 3.0 saves (1cFresh dump format 1.0.2.x). PackageContents.xml maps
// the files in Data/ to object types («Справочник.Контрагенты», «Документ.РеализацияТоваровУслуг»…);
// every file holds <DumpElement> objects whose fields are child elements and references are GUIDs.
// Only the types Suzu needs are read, one after another, and the big accounting register is folded
// into stock, money and settlement balances on the fly, so the archive never has to fit in memory.
// Document types with no place in Suzu are only counted, so the user sees what stays in 1C.
// Users.xml (1C users) is never opened. The archive is read in the browser and is not uploaded.
import { openZip, entryStream, ZipError, type ZipEntry } from './zip';
import { all, child, field, xmlElements, type XNode } from './xml';

export const EMPTY_REF = '00000000-0000-0000-0000-000000000000';

export interface DumpOrganization {
  ref: string; name: string; fullName: string; binIin: string;
  /** The head organization; equals ref for a head organization. */
  head: string;
  entrepreneur: boolean;
  vatSeries: string; vatNumber: string;
}
export interface DumpCounterparty {
  ref: string; name: string; fullName: string; binIin: string;
  /** 1C «ЮрФизЛицо»: ЮрЛицо or ФизЛицо. */
  legalForm: string;
  entrepreneur: boolean; comment: string;
  /** Country of residence (a reference to КлассификаторСтранМира, see DumpData.countries), '' when not filled. */
  country: string;
  /** Tax number in the country of residence, for non-residents. */
  foreignTaxId: string;
}
export interface DumpContact { phones: string[]; emails: string[]; addresses: string[] }
export interface DumpItem { ref: string; code: string; article: string; name: string; group: string; service: boolean }
export interface DumpEmployee {
  ref: string; organization: string; name: string; position: string;
  /** The natural person (Справочник.ФизическиеЛица); one person can have several jobs. */
  person: string;
  hireDate: string | null; dismissalDate: string | null;
  /** 1C «ВидЗанятости»: ОсновноеМестоРаботы, Совместительство, ВнутреннееСовместительство. */
  employment: string;
}
export interface DumpContract {
  ref: string; organization: string; counterparty: string; description: string; number: string;
  date: string | null; startDate: string | null; endDate: string | null;
  /** 1C «ВидДоговора»: СПокупателем, СПоставщиком, Прочее… */
  kind: string; comment: string;
}
export interface DumpDocumentLine { item: string; text: string; quantity: number; amount: number; vat: number; vatRate: string }
export interface DumpDocument {
  ref: string; kind: 'sale' | 'purchase';
  /** 1C document type without «Документ.», e.g. РеализацияТоваровУслуг, АвансовыйОтчет. */
  type: string;
  organization: string; date: string; number: string;
  counterparty: string; contract: string; operation: string;
  /** In a currency other than tenge: amounts are not in tenge. */
  foreign: boolean;
  /** Currency of a foreign document (e.g. USD), '' for tenge. */
  currency: string;
  /** Total of a foreign document in tenge at the 1C rate, from its register entries (0 when there are none). */
  tenge: number;
  /** Accountable person of an advance report. */
  person: string;
  /** What it is about: content of additional costs, purpose of an advance. */
  subject: string;
  /** Total with VAT, as on the printed document. */
  amount: number;
  /** Whether the line amounts already include VAT. */
  vatIncluded: boolean;
  lines: DumpDocumentLine[];
  comment: string;
  /** A return: from the buyer (kind sale) or to the supplier (kind purchase); reduces income or expenses. */
  isReturn: boolean;
  /** The document a return is based on (the sale or the purchase), '' when not filled. */
  basis: string;
}
export interface Balance { quantity: number; amount: number }

export type MoneyChannel = 'bank' | 'cash' | 'card';
/** Money moved on cash or bank accounts by one 1C document on one day (tenge, + in, − out). */
export interface MoneyMove { recorder: string; recorderType: string; organization: string; channel: 'bank' | 'cash'; day: string; amount: number }
/**
 * Settlements with a counterparty: buyers (1210), suppliers (3310), advances received (3510) and paid (1610).
 * Amounts are in our favour for receivable and advancePaid (debit minus credit) and in theirs for
 * payable and advanceReceived (credit minus debit), by day (yyyy-mm-dd).
 */
export type DebtSide = 'receivable' | 'payable' | 'advanceReceived' | 'advancePaid';
export interface DebtKey {
  organization: string; side: DebtSide; counterparty: string; contract: string;
  /** The settlement document, with its 1C type (e.g. РеализацияТоваровУслуг), when accounted by documents. */
  document: string; documentType: string;
  moves: Map<string, number>;
}
/** A bank or cash document: payment order, bank order, cash receipt or cash withdrawal order. */
export interface DumpPayment {
  ref: string; type: string; channel: MoneyChannel; direction: 'in' | 'out';
  organization: string; date: string; number: string; operation: string;
  /** Counterparty name (catalog, person or the payer/recipient text). */
  party: string;
  purpose: string; amount: number; foreign: boolean;
  /** Invoices for payment (СчетНаОплатуПокупателю) this payment settles. */
  invoices: string[];
}
/** Accruals and withholdings of one person in one month of one organization. */
export interface DumpPay {
  organization: string; month: string; person: string;
  /** The job (СотрудникиОрганизаций) the accrual is for. */
  employee: string;
  gross: number; ipn: number; opv: number; vosms: number;
  /** The standard deduction was applied in 1C this month. */
  deduction: boolean;
  /** The IIT of the month was calculated in 1C (РасчетУдержаний); until then `deduction` says nothing. */
  ipnCalculated: boolean;
}
/**
 * Import: a customs declaration (ГТДИмпорт) with duty, customs fee and import VAT, or an application for
 * import from the EAEU (ЗаявлениеОВвозеТоваров…) with the VAT paid to the tax authority. Amounts in tenge.
 */
export interface DumpCustoms {
  ref: string; kind: 'customs' | 'eaeu'; organization: string; date: string; number: string;
  /** Declaration number (НомерГТД) or registration number of the application. */
  declaration: string;
  counterparty: string; duty: number; fee: number;
  /** Import VAT paid. */
  vat: number;
  /** VAT base: customs value with duty, or the value of goods from the EAEU. */
  base: number;
  /** VAT by the offset method (not paid, accrued and offset at once). */
  vatOffsetMethod: number;
}
/** An employee's application for IIT deductions (ЗаявлениеНаПредоставлениеВычетовИПН), from `month` to `end` (yyyy-mm, '' for open-ended). */
export interface DumpDeductionApplication {
  organization: string; date: string; employee: string; month: string; end: string;
  /** False when the application withdraws the deductions (НаличиеЗаявления = false). */
  present: boolean;
  /** Kinds granted (Справочник.ВычетыИПН references). */
  granted: string[];
}
export interface DumpAttorney { ref: string; organization: string; date: string; number: string; expiry: string | null; person: string; from: string; counterparty: string; goods: string[] }
export interface DumpInvoice { ref: string; organization: string; date: string; number: string; counterparty: string; amount: number; foreign: boolean; vatIncluded: boolean; lines: DumpDocumentLine[] }

export interface DumpData {
  configuration: string; version: string; created: string;
  organizations: DumpOrganization[];
  counterparties: Map<string, DumpCounterparty>;
  /** Countries by reference: ISO 3166 alpha-2 code (KZ) and name. */
  countries: Map<string, { code: string; name: string }>;
  contacts: Map<string, DumpContact>;
  items: Map<string, DumpItem>;
  employees: DumpEmployee[];
  /** Latest planned accrual (оклад) by employee. */
  salaries: Map<string, number>;
  contracts: Map<string, DumpContract>;
  documents: DumpDocument[];
  /** VAT rate catalog: ref → percent or the «без НДС» mark. */
  vatRates: Map<string, { name: string; rate: number; exempt: boolean }>;
  /** Movements on stock accounts 1310/1320/1330/1350 by `${organization}|${item}`, then by month (yyyy-mm). */
  stock: Map<string, Map<string, Balance>>;
  /** Net debit balance on accounts 121x/331x by settlement document and by contract. */
  settlements: { byDocument: Map<string, number>; byContract: Map<string, number> };
  /** Date of the last entry in the accounting register (yyyy-mm-dd), or null. */
  lastEntry: string | null;
  payments: DumpPayment[];
  /** Movements on cash (1010) and bank (1030, 1040) accounts by `${organization}|${channel}`, then by day. */
  money: Map<string, Map<string, number>>;
  /** The same movements by document: `${recorder}|${organization}|${channel}|${day}`. */
  moneyMoves: Map<string, MoneyMove>;
  /** Settlement movements by `${organization}|${side}|${counterparty}|${contract}|${document}`. */
  debts: Map<string, DebtKey>;
  /** By `${organization}|${month}|${person}`. */
  pay: Map<string, DumpPay>;
  people: Map<string, string>;
  attorneys: DumpAttorney[];
  invoices: DumpInvoice[];
  /** Documents of types Suzu does not read, by type (without «Документ.»), from PackageContents.xml. */
  otherDocuments: Map<string, number>;
  /** IIT deduction kinds: reference → predefined name (БазовыйНалоговыйВычет, Стандартный1МЗП…). */
  deductionKinds: Map<string, string>;
  deductionApplications: DumpDeductionApplication[];
  customs: DumpCustoms[];
}

export class DumpError extends Error {}

/** 1C writes an empty date as 0001-01-01. */
export const dumpDate = (value: string): string | null => /^\d{4}-\d{2}-\d{2}/.test(value) && !value.startsWith('0001-') ? value.slice(0, 10) : null;
const ref = (value: string) => value && value !== EMPTY_REF ? value : '';
const num = (value: string) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const bool = (value: string) => value === 'true';
const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Stock accounts: raw materials 1310, finished goods 1320, goods 1330, other stock 1350 (not the 1360 reserve or work in progress 1340). */
const STOCK_ACCOUNTS = /^13[1235]/;

/**
 * The part of an entry that makes the tenge total of a foreign document: the buyer's debit (Дт 121x) for
 * a sale, the supplier's credit (Кт 331x) for a purchase (the other way round for returns), the accountable person's credit (Кт 125x) for
 * an advance report, except payments to suppliers and advances out of it.
 */
function tengeTurnover(doc: Pick<DumpDocument, 'kind' | 'type' | 'isReturn'>, dr: string, cr: string, amount: number): number {
  // A return reverses the settlement: credit of the buyer, debit of the supplier.
  if (doc.isReturn) return doc.kind === 'sale' ? (cr.startsWith('121') ? amount : 0) : (dr.startsWith('331') ? amount : 0);
  if (doc.kind === 'sale') return dr.startsWith('121') ? amount : 0;
  if (doc.type === 'АвансовыйОтчет') return cr.startsWith('125') && !/^(12|16|33)/.test(dr) ? amount : 0;
  return cr.startsWith('331') ? amount : 0;
}

/** Settlement accounts: buyers 1210, suppliers 3310, advances received 3510, advances paid 1610. */
const debtSide = (code: string): DebtSide | null =>
  code.startsWith('121') ? 'receivable' : code.startsWith('331') ? 'payable' : code.startsWith('351') ? 'advanceReceived' : code.startsWith('161') ? 'advancePaid' : null;

/** Cash accounts 1010 and bank accounts 1030 (tenge) and 1040 (currency). */
const moneyChannel = (code: string): MoneyChannel | null => code.startsWith('101') ? 'cash' : code.startsWith('103') || code.startsWith('104') ? 'bank' : null;

const SALE_DOCUMENTS = ['РеализацияТоваровУслуг', 'АктОбОказанииПроизводственныхУслуг', 'РеализацияУслугПоПереработке'];
const PURCHASE_DOCUMENTS = ['ПоступлениеТоваровУслуг', 'ПоступлениеДопРасходов', 'АвансовыйОтчет'];
const PAYMENT_DOCUMENTS: Record<string, [MoneyChannel, 'in' | 'out']> = {
  ПлатежноеПоручениеВходящее: ['bank', 'in'], ПлатежныйОрдерПоступлениеДенежныхСредств: ['bank', 'in'],
  ПлатежноеПоручениеИсходящее: ['bank', 'out'], ПлатежныйОрдерСписаниеДенежныхСредств: ['bank', 'out'],
  ПриходныйКассовыйОрдер: ['cash', 'in'], РасходныйКассовыйОрдер: ['cash', 'out'], ОплатаОтПокупателяПлатежнойКартой: ['card', 'in'],
};
/** Returns: from the buyer reduce sales, to the supplier reduce purchases. */
const RETURN_DOCUMENTS: Record<string, 'sale' | 'purchase'> = { ВозвратТоваровОтПокупателя: 'sale', ВозвратТоваровПоставщику: 'purchase' };
const PAYROLL_DOCUMENTS = ['НачислениеЗарплатыРаботникамОрганизаций', 'РасчетУдержанийРаботниковОрганизаций'];
const OTHER_DOCUMENTS = ['Доверенность', 'СчетНаОплатуПокупателю', 'ЗаявлениеНаПредоставлениеВычетовИПН', 'ГТДИмпорт', 'ЗаявлениеОВвозеТоваровИУплатеКосвенныхНалогов'];

/** Types read, in this order: catalogs before the documents and the register that refer to them. */
const TYPES = [
  'ПланСчетов.Типовой', 'Справочник.Валюты', 'Справочник.КлассификаторСтранМира', 'Справочник.Организации', 'Справочник.Контрагенты', 'Справочник.Номенклатура',
  'Справочник.ДолжностиОрганизаций', 'Справочник.ФизическиеЛица', 'Справочник.СотрудникиОрганизаций',
  'Справочник.ДоговорыКонтрагентов', 'Справочник.СтавкиНДС', 'Справочник.ВычетыИПН', 'РегистрСведений.КонтактнаяИнформация',
  'РегистрСведений.ПлановыеНачисленияРаботниковОрганизаций',
  ...[...SALE_DOCUMENTS, ...PURCHASE_DOCUMENTS, ...Object.keys(RETURN_DOCUMENTS), ...Object.keys(PAYMENT_DOCUMENTS), ...PAYROLL_DOCUMENTS, ...OTHER_DOCUMENTS].map(t => 'Документ.' + t),
  'РегистрБухгалтерии.Типовой',
];

interface PackageFile { path: string; type: string; size: number }

async function* objects(blob: Blob, entry: ZipEntry, depth: number, onBytes: (n: number) => void): AsyncGenerator<XNode> {
  const stream = (await entryStream(blob, entry)).pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) { onBytes(chunk.byteLength); controller.enqueue(chunk); },
  }));
  yield* xmlElements(stream, depth);
}

/** Configuration name and version from DumpInfo.xml. */
async function dumpInfo(blob: Blob, entries: Map<string, ZipEntry>) {
  const entry = entries.get('DumpInfo.xml');
  if (!entry) throw new DumpError('В архиве нет DumpInfo.xml: это не выгрузка «Выгрузить данные для перехода в сервис» из 1С');
  for await (const info of objects(blob, entry, 2, () => {})) {
    const configuration = child(info, 'Configuration');
    return { name: configuration ? field(configuration, 'Name') : '', version: configuration ? field(configuration, 'Version') : '', created: field(info, 'Created') };
  }
  throw new DumpError('DumpInfo.xml пуст');
}

export type Progress = (done: number, total: number, stage: string) => void;

const STAGES: Record<string, string> = {
  'ПланСчетов.Типовой': 'План счетов', 'Справочник.Организации': 'Организации', 'Справочник.Контрагенты': 'Контрагенты',
  'Справочник.Номенклатура': 'Номенклатура', 'Справочник.ДолжностиОрганизаций': 'Должности', 'Справочник.ФизическиеЛица': 'Физические лица',
  'Справочник.СотрудникиОрганизаций': 'Сотрудники', 'Справочник.ДоговорыКонтрагентов': 'Договоры', 'Справочник.СтавкиНДС': 'Ставки НДС',
  'РегистрСведений.КонтактнаяИнформация': 'Контактная информация', 'РегистрСведений.ПлановыеНачисленияРаботниковОрганизаций': 'Оклады',
  'РегистрБухгалтерии.Типовой': 'Проводки', 'Справочник.Валюты': 'Валюты', 'Справочник.КлассификаторСтранМира': 'Страны',
};
const stage = (type: string) => STAGES[type] ?? (type.startsWith('Документ.') ? 'Документы' : 'Справочники');

export async function readDump(blob: Blob, onProgress: Progress = () => {}): Promise<DumpData> {
  let entries: Map<string, ZipEntry>;
  try { entries = await openZip(blob); }
  catch (error) { throw error instanceof ZipError ? new DumpError(error.message) : error; }
  const info = await dumpInfo(blob, entries);
  if (info.name !== 'БухгалтерияДляКазахстана') {
    throw new DumpError(`Это выгрузка конфигурации «${info.name || 'неизвестной'}». Поддерживается «Бухгалтерия для Казахстана» редакции 3.0; из других программ перенесите данные через Excel.`);
  }
  const contents = entries.get('PackageContents.xml');
  if (!contents) throw new DumpError('В архиве нет PackageContents.xml: архив неполный');
  const files: PackageFile[] = [];
  const otherDocuments = new Map<string, number>();
  for await (const file of objects(blob, contents, 2, () => {})) {
    const type = field(file, 'DataType');
    if (!TYPES.includes(type)) {
      const count = num(field(file, 'Count'));
      if (type.startsWith('Документ.') && count > 0) otherDocuments.set(type.slice(9), (otherDocuments.get(type.slice(9)) ?? 0) + count);
      continue;
    }
    const directory = field(file, 'Directory');
    files.push({ path: (directory ? directory + '/' : '') + field(file, 'Name'), type, size: num(field(file, 'Size')) });
  }

  const data: DumpData = {
    configuration: info.name, version: info.version, created: info.created,
    organizations: [], counterparties: new Map(), countries: new Map(), contacts: new Map(), items: new Map(), employees: [], salaries: new Map(),
    contracts: new Map(), documents: [], vatRates: new Map(), stock: new Map(),
    settlements: { byDocument: new Map(), byContract: new Map() }, lastEntry: null,
    payments: [], money: new Map(), moneyMoves: new Map(), debts: new Map(), pay: new Map(), people: new Map(), attorneys: [], invoices: [], otherDocuments, deductionKinds: new Map(), deductionApplications: [], customs: [],
  };
  const accounts = new Map<string, string>();
  const folders = new Map<string, string>();
  const itemParents = new Map<string, string>();
  const positions = new Map<string, string>();
  const people = data.people;
  const currencies = new Map<string, { code: string; name: string }>();
  /** Not tenge: a currency other than 398. An empty reference means the document is in tenge. */
  const isForeign = (currency: string) => Boolean(ref(currency)) && currencies.has(currency) && currencies.get(currency)!.code !== '398';
  /** Foreign documents by reference, to take their tenge total from the register. */
  const foreignDocuments = new Map<string, DumpDocument>();
  const employeePerson = new Map<string, string>();
  const salaryPeriods = new Map<string, { period: string; amount: number }>();

  const total = files.reduce((s, f) => s + f.size, 0);
  let done = 0;
  for (const type of TYPES) {
    for (const file of files.filter(f => f.type === type)) {
      const entry = entries.get(file.path);
      if (!entry) throw new DumpError(`В архиве нет файла ${file.path} из PackageContents.xml: архив неполный`);
      onProgress(done, total, stage(type));
      let last = Date.now();
      for await (const object of objects(blob, entry, 3, n => {
        done += n;
        if (Date.now() - last > 150) { last = Date.now(); onProgress(Math.min(done, total), total, stage(type)); }
      })) {
        read(type, object);
      }
    }
  }
  onProgress(total, total, 'Готово');

  for (const [itemRef, parent] of itemParents) { const item = data.items.get(itemRef); if (item) item.group = folders.get(parent) ?? ''; }
  for (const [employee, { amount }] of salaryPeriods) data.salaries.set(employee, amount);
  return data;

  function read(fullType: string, o: XNode) {
    const deleted = bool(field(o, 'DeletionMark'));
    const folder = bool(field(o, 'IsFolder'));
    const type = fullType.startsWith('Документ.') ? fullType.slice(9) : fullType;
    const posted = !deleted && field(o, 'Posted') === 'true';
    if (SALE_DOCUMENTS.includes(type) || PURCHASE_DOCUMENTS.includes(type) || type in RETURN_DOCUMENTS) { if (posted) readDocument(type, o); return; }
    if (type in PAYMENT_DOCUMENTS) { if (posted) readPayment(type, o); return; }
    if (PAYROLL_DOCUMENTS.includes(type)) { if (posted) readPayroll(type, o); return; }
    switch (type) {
      case 'ПланСчетов.Типовой': accounts.set(field(o, 'Ref'), field(o, 'Code')); break;
      case 'Справочник.КлассификаторСтранМира': data.countries.set(field(o, 'Ref'), { code: field(o, 'КодАльфа2').trim().toUpperCase(), name: clean(field(o, 'НаименованиеПолное')) || clean(field(o, 'Description')) }); break;
      case 'Справочник.Валюты': currencies.set(field(o, 'Ref'), { code: field(o, 'Code').trim(), name: clean(field(o, 'Description')) }); break;
      case 'Справочник.Организации':
        if (deleted) break;
        data.organizations.push({
          ref: field(o, 'Ref'), name: clean(field(o, 'Description')), fullName: clean(field(o, 'НаименованиеПолное')),
          binIin: field(o, 'ИдентификационныйНомер').replace(/\D/g, ''), head: ref(field(o, 'ГоловнаяОрганизация')) || field(o, 'Ref'),
          entrepreneur: field(o, 'ЮрФизЛицо') === 'ФизЛицо', vatSeries: field(o, 'СерияСвидетельстваПоНДС').trim(), vatNumber: field(o, 'НомерСвидетельстваПоНДС').trim(),
        });
        break;
      case 'Справочник.Контрагенты':
        if (deleted || folder) break;
        data.counterparties.set(field(o, 'Ref'), {
          ref: field(o, 'Ref'), name: clean(field(o, 'Description')), fullName: clean(field(o, 'НаименованиеПолное')),
          binIin: field(o, 'ИдентификационныйКодЛичности').replace(/\D/g, ''), legalForm: field(o, 'ЮрФизЛицо'),
          entrepreneur: bool(field(o, 'ИндивидуальныйПредпринимательАдвокатЧастныйНотариус')), comment: field(o, 'Комментарий').trim(),
          country: ref(field(o, 'СтранаРезидентства')), foreignTaxId: field(o, 'НомерНалоговойРегистрацииВСтранеРезидентства').trim().slice(0, 50),
        });
        break;
      case 'Справочник.Номенклатура':
        if (folder) { folders.set(field(o, 'Ref'), clean(field(o, 'Description'))); break; }
        if (deleted) break;
        data.items.set(field(o, 'Ref'), {
          ref: field(o, 'Ref'), code: field(o, 'Code').trim(), article: field(o, 'Артикул').trim(),
          name: clean(field(o, 'НаименованиеПолное')) || clean(field(o, 'Description')), group: '', service: bool(field(o, 'Услуга')),
        });
        if (ref(field(o, 'Parent'))) itemParents.set(field(o, 'Ref'), field(o, 'Parent'));
        break;
      case 'Справочник.ДолжностиОрганизаций': positions.set(field(o, 'Ref'), clean(field(o, 'Description'))); break;
      case 'Справочник.ФизическиеЛица': if (!folder) people.set(field(o, 'Ref'), clean(field(o, 'Description'))); break;
      case 'Справочник.СотрудникиОрганизаций': {
        if (deleted || folder) break;
        const postfix = field(o, 'ПостфиксНаименования').trim();
        let name = people.get(field(o, 'Физлицо')) ?? clean(field(o, 'Description'));
        if (postfix && name.endsWith(postfix)) name = name.slice(0, -postfix.length).trim();
        employeePerson.set(field(o, 'Ref'), field(o, 'Физлицо'));
        data.employees.push({
          ref: field(o, 'Ref'), organization: field(o, 'Организация'), name, person: field(o, 'Физлицо'),
          position: positions.get(field(o, 'ТекущаяДолжностьОрганизации')) ?? '',
          hireDate: dumpDate(field(o, 'ДатаПриемаНаРаботу')), dismissalDate: dumpDate(field(o, 'ДатаУвольнения')),
          employment: field(o, 'ВидЗанятости'),
        });
        break;
      }
      case 'Справочник.ДоговорыКонтрагентов':
        if (deleted || folder) break;
        data.contracts.set(field(o, 'Ref'), {
          ref: field(o, 'Ref'), organization: field(o, 'Организация'), counterparty: field(o, 'Owner'),
          description: clean(field(o, 'Description')), number: clean(field(o, 'НомерДоговора')),
          date: dumpDate(field(o, 'ДатаДоговора')), startDate: dumpDate(field(o, 'ДатаНачалаДействияДоговора')),
          endDate: dumpDate(field(o, 'ДатаОкончанияДействияДоговора')), kind: field(o, 'ВидДоговора'), comment: field(o, 'Комментарий').trim(),
        });
        break;
      case 'Справочник.СтавкиНДС': {
        const name = clean(field(o, 'Description'));
        data.vatRates.set(field(o, 'Ref'), { name, rate: num(field(o, 'Ставка')), exempt: /без\s+ндс/i.test(name) || bool(field(o, 'НеОблагается')) });
        break;
      }
      case 'РегистрСведений.КонтактнаяИнформация':
        for (const record of all(o, 'Record')) {
          const object = child(record, 'Объект');
          if (object?.type !== 'CatalogRef.Контрагенты') continue;
          const text = clean(field(record, 'Представление'));
          if (!text) continue;
          const contact = data.contacts.get(object.text) ?? { phones: [], emails: [], addresses: [] };
          const kind = field(record, 'Тип');
          if (kind === 'Телефон') contact.phones.push(text);
          else if (kind === 'АдресЭлектроннойПочты') contact.emails.push(text);
          else if (kind === 'Адрес') contact.addresses.push(text);
          data.contacts.set(object.text, contact);
        }
        break;
      case 'РегистрСведений.ПлановыеНачисленияРаботниковОрганизаций':
        // Several accruals can be planned at once (оклад, надбавки); the largest one of the latest date is taken as the salary.
        for (const record of all(o, 'Record')) {
          if (field(record, 'Active') === 'false') continue;
          const employee = field(record, 'Сотрудник'), period = field(record, 'Period'), amount = num(field(record, 'Размер'));
          const current = salaryPeriods.get(employee);
          if (!current || period > current.period || (period === current.period && amount > current.amount)) salaryPeriods.set(employee, { period, amount });
        }
        break;
      case 'Справочник.ВычетыИПН': data.deductionKinds.set(field(o, 'Ref'), field(o, 'PredefinedDataName')); break;
      case 'ЗаявлениеНаПредоставлениеВычетовИПН': {
        const month = dumpDate(field(o, 'Месяц'))?.slice(0, 7);
        if (!posted || !month) break;
        data.deductionApplications.push({
          organization: field(o, 'Организация'), date: dumpDate(field(o, 'Date')) ?? '', employee: field(o, 'Сотрудник'), month,
          end: dumpDate(field(o, 'МесяцЗавершения'))?.slice(0, 7) ?? '', present: field(o, 'НаличиеЗаявления') !== 'false',
          granted: all(o, 'Вычеты').filter(row => field(row, 'ПредоставлятьВычет') === 'true').map(row => field(row, 'ВидВычетаИПН')),
        });
        break;
      }
      case 'ГТДИмпорт':
      case 'ЗаявлениеОВвозеТоваровИУплатеКосвенныхНалогов': {
        const date = dumpDate(field(o, 'Date'));
        if (!posted || !date) break;
        const customs = type === 'ГТДИмпорт';
        let duty = 0, fee = 0, vat = 0, base = 0, offset = 0;
        for (const row of all(o, 'Товары')) {
          const rowVat = num(field(row, 'СуммаНДС'));
          duty += num(field(row, 'СуммаПошлины')) + num(field(row, 'СуммаПошлиныСпец'));
          fee += num(field(row, 'СуммаСбора'));
          if (field(row, 'ВидНДС') === 'НДСМетодомЗачета') { offset += rowVat; continue; }
          vat += rowVat;
          // The VAT base of a customs declaration is the customs value with duty; from the EAEU, VAT at its rate.
          const rate = data.vatRates.get(field(row, 'СтавкаНДС'))?.rate ?? 0;
          base += customs ? num(field(row, 'ТаможеннаяСтоимость')) + num(field(row, 'СуммаПошлины')) + num(field(row, 'СуммаПошлиныСпец'))
            : rate > 0 ? rowVat * 100 / rate : 0;
        }
        if (customs && !all(o, 'Товары').length) fee = num(field(o, 'ТаможенныйСбор'));
        data.customs.push({
          ref: field(o, 'Ref'), kind: customs ? 'customs' : 'eaeu', organization: field(o, 'Организация'), date, number: field(o, 'Number').trim(),
          declaration: (field(o, customs ? 'НомерГТД' : 'РегистрационныйНомер') || field(o, 'НомерВходящегоДокумента')).trim(),
          counterparty: ref(field(o, 'Контрагент')), duty: round2(duty), fee: round2(fee), vat: round2(vat), base: round2(base), vatOffsetMethod: round2(offset),
        });
        break;
      }
      case 'Доверенность': {
        const date = dumpDate(field(o, 'Date'));
        if (deleted || !date) break;
        data.attorneys.push({
          ref: field(o, 'Ref'), organization: field(o, 'Организация'), date, number: field(o, 'Number').trim(), expiry: dumpDate(field(o, 'ДатаДействия')),
          person: people.get(field(o, 'ФизЛицо')) ?? '', from: clean(field(o, 'НаПолучениеОт')), counterparty: ref(field(o, 'Контрагент')),
          goods: all(o, 'Товары').map(row => { const item = field(row, 'НаименованиеТовара'); const n = num(field(row, 'Количество')); return `${data.items.get(item)?.name ?? clean(item)}${n ? ` — ${n}` : ''}`; }),
        });
        break;
      }
      case 'СчетНаОплатуПокупателю': {
        const date = dumpDate(field(o, 'Date'));
        if (deleted || !date) break;
        const lines = documentLines(o);
        const vatIncluded = bool(field(o, 'СуммаВключаетНДС'));
        data.invoices.push({
          ref: field(o, 'Ref'), organization: field(o, 'Организация'), date, number: field(o, 'Number').trim(), counterparty: ref(field(o, 'Контрагент')),
          amount: round2(lines.length ? lines.reduce((t, l) => t + l.amount + (vatIncluded ? 0 : l.vat), 0) : num(field(o, 'СуммаДокумента'))),
          foreign: isForeign(field(o, 'ВалютаДокумента')), vatIncluded, lines,
        });
        break;
      }
      case 'РегистрБухгалтерии.Типовой':
        for (const record of all(o, 'Record')) {
          if (field(record, 'Active') === 'false') continue;
          const foreignDocument = foreignDocuments.get(child(record, 'Recorder')?.text ?? '');
          if (foreignDocument) foreignDocument.tenge = round2(foreignDocument.tenge + tengeTurnover(foreignDocument, accounts.get(field(record, 'AccountDr')) ?? '', accounts.get(field(record, 'AccountCr')) ?? '', num(field(record, 'Сумма'))));
          const day = dumpDate(field(record, 'Period'));
          if (day && (!data.lastEntry || day > data.lastEntry)) data.lastEntry = day;
          const organization = field(record, 'Организация');
          const amount = num(field(record, 'Сумма'));
          for (const side of ['Dr', 'Cr'] as const) {
            const code = accounts.get(field(record, 'Account' + side)) ?? '';
            const sign = side === 'Dr' ? 1 : -1;
            const dimensions = child(record, 'ExtDimensions' + side)?.children.filter(c => c.name === 'Value') ?? [];
            if (STOCK_ACCOUNTS.test(code)) {
              const item = dimensions.find(d => d.type === 'CatalogRef.Номенклатура');
              if (item && ref(item.text) && day) {
                const key = `${organization}|${item.text}`;
                const months = data.stock.get(key) ?? new Map<string, Balance>();
                const balance = months.get(day.slice(0, 7)) ?? { quantity: 0, amount: 0 };
                balance.quantity += sign * num(field(record, 'Количество' + side));
                balance.amount += sign * amount;
                months.set(day.slice(0, 7), balance);
                data.stock.set(key, months);
              }
            } else if (moneyChannel(code) && day) {
              const channel = moneyChannel(code) as 'bank' | 'cash';
              const key = `${organization}|${channel}`;
              const days = data.money.get(key) ?? new Map<string, number>();
              days.set(day, (days.get(day) ?? 0) + sign * amount);
              data.money.set(key, days);
              const recorder = child(record, 'Recorder');
              const moveKey = `${recorder?.text ?? ''}|${organization}|${channel}|${day}`;
              const move = data.moneyMoves.get(moveKey) ?? { recorder: recorder?.text ?? '', recorderType: (recorder?.type ?? '').replace(/^DocumentRef\./, ''), organization, channel, day, amount: 0 };
              move.amount += sign * amount;
              data.moneyMoves.set(moveKey, move);
            } else {
              if (code.startsWith('121') || code.startsWith('331')) {
                for (const d of dimensions) {
                  if (!ref(d.text)) continue;
                  const map = d.type?.startsWith('DocumentRef.') ? data.settlements.byDocument : d.type === 'CatalogRef.ДоговорыКонтрагентов' ? data.settlements.byContract : null;
                  if (map) map.set(d.text, (map.get(d.text) ?? 0) + sign * amount);
                }
              }
              const side = debtSide(code);
              if (side && day) {
                const counterparty = dimensions.find(d => d.type === 'CatalogRef.Контрагенты' && ref(d.text))?.text ?? '';
                const contract = dimensions.find(d => d.type === 'CatalogRef.ДоговорыКонтрагентов' && ref(d.text))?.text ?? '';
                const document = dimensions.find(d => d.type?.startsWith('DocumentRef.') && ref(d.text));
                const key = `${organization}|${side}|${counterparty}|${contract}|${document?.text ?? ''}`;
                const debt = data.debts.get(key) ?? { organization, side, counterparty, contract, document: document?.text ?? '', documentType: (document?.type ?? '').replace(/^DocumentRef\./, ''), moves: new Map<string, number>() };
                // In our favour for buyers and advances paid (debit), in theirs for suppliers and advances received (credit).
                const favour = side === 'receivable' || side === 'advancePaid' ? sign : -sign;
                debt.moves.set(day, (debt.moves.get(day) ?? 0) + favour * amount);
                data.debts.set(key, debt);
              }
            }
          }
        }
        break;
    }
  }

  function documentLines(o: XNode): DumpDocumentLine[] {
    const lines: DumpDocumentLine[] = [];
    for (const section of ['Товары', 'Услуги', 'ОС', 'Прочее']) {
      for (const row of all(o, section)) {
        const item = ref(field(row, 'Номенклатура')) || ref(field(row, 'ОсновноеСредство'));
        lines.push({ item, text: clean(field(row, 'Содержание')), quantity: num(field(row, 'Количество')), amount: num(field(row, 'Сумма')), vat: num(field(row, 'СуммаНДС')), vatRate: field(row, 'СтавкаНДС') });
      }
    }
    return lines;
  }

  function readDocument(type: string, o: XNode) {
    const date = dumpDate(field(o, 'Date'));
    if (!date) return;
    const vatIncluded = bool(field(o, 'СуммаВключаетНДС'));
    let lines = documentLines(o);
    let counterparty = ref(field(o, 'Контрагент'));
    if (type === 'ПоступлениеДопРасходов') {
      // One service whose cost is spread over goods; the distribution table is not a list of purchases.
      lines = [{ item: ref(field(o, 'Номенклатура')), text: clean(field(o, 'Содержание')), quantity: 1, amount: num(field(o, 'Сумма')), vat: num(field(o, 'СуммаНДС')), vatRate: field(o, 'СтавкаНДС') }];
    }
    if (type === 'АвансовыйОтчет') {
      // Goods and other expenses bought by the accountable person; payments to suppliers from the advance are settlements, not expenses.
      counterparty = all(o, 'Прочее').concat(all(o, 'Товары')).map(row => ref(field(row, 'Поставщик'))).find(Boolean) ?? '';
    }
    const fromLines = lines.reduce((sum, l) => sum + l.amount + (vatIncluded ? 0 : l.vat), 0);
    const currency = field(o, 'ВалютаДокумента');
    const foreign = isForeign(currency);
    const doc: DumpDocument = {
      ref: field(o, 'Ref'), kind: RETURN_DOCUMENTS[type] ?? (SALE_DOCUMENTS.includes(type) ? 'sale' : 'purchase'), type,
      organization: field(o, 'Организация'), date, number: field(o, 'Number').trim(),
      counterparty, contract: ref(field(o, 'ДоговорКонтрагента')), operation: field(o, 'ВидОперации'),
      foreign, currency: foreign ? currencies.get(currency)!.name : '', tenge: 0, person: people.get(field(o, 'ФизЛицо')) ?? '',
      subject: clean(field(o, 'Содержание')) || clean(field(o, 'НазначениеАванса')),
      amount: round2(lines.length || type === 'АвансовыйОтчет' ? fromLines : num(field(o, 'СуммаДокумента'))),
      vatIncluded, lines, comment: field(o, 'Комментарий').trim(),
      isReturn: type in RETURN_DOCUMENTS, basis: ref(field(o, 'ДокументОснование')),
    };
    data.documents.push(doc);
    if (foreign) foreignDocuments.set(doc.ref, doc);
  }

  function readPayment(type: string, o: XNode) {
    const date = dumpDate(field(o, 'Date'));
    if (!date || field(o, 'Оплачено') === 'false') return;
    const [channel, direction] = PAYMENT_DOCUMENTS[type];
    const party = child(o, 'Контрагент');
    const partyName = party && ref(party.text)
      ? party.type === 'CatalogRef.ФизическиеЛица' ? people.get(party.text) : data.counterparties.get(party.text)?.fullName || data.counterparties.get(party.text)?.name
      : undefined;
    const text = clean(direction === 'out' ? field(o, 'Выдать') || field(o, 'ТекстПолучателя') : field(o, 'ПринятоОт') || field(o, 'ТекстПлательщика'));
    data.payments.push({
      ref: field(o, 'Ref'), type, channel, direction, organization: field(o, 'Организация'), date, number: field(o, 'Number').trim(),
      operation: field(o, 'ВидОперации'), party: partyName || text,
      purpose: clean(field(o, 'НазначениеПлатежа')) || clean(field(o, 'Основание')) || clean(field(o, 'Комментарий')),
      amount: round2(num(field(o, 'СуммаДокумента'))), foreign: isForeign(field(o, 'ВалютаДокумента')),
      invoices: all(o, 'РасшифровкаПлатежа').map(row => ref(field(row, 'СчетНаОплату'))).filter(Boolean),
    });
  }

  function readPayroll(type: string, o: XNode) {
    const organization = field(o, 'Организация');
    const month = dumpDate(field(o, 'ПериодРегистрации'))?.slice(0, 7);
    if (!month) return;
    const entry = (person: string, employee = '') => {
      const key = `${organization}|${month}|${person}`;
      const pay = data.pay.get(key) ?? { organization, month, person, employee, gross: 0, ipn: 0, opv: 0, vosms: 0, deduction: false, ipnCalculated: false };
      if (!pay.employee && employee) pay.employee = employee;
      data.pay.set(key, pay);
      return pay;
    };
    if (type === 'НачислениеЗарплатыРаботникамОрганизаций') {
      for (const row of all(o, 'Начисления')) {
        const employee = field(row, 'Сотрудник');
        const person = ref(field(row, 'Физлицо')) || employeePerson.get(employee) || '';
        if (person) entry(person, employee).gross += num(field(row, 'Результат'));
      }
      return;
    }
    // Withholdings refer to people (ФизЛицо); a row typed as another catalog is not an employee.
    const people = (section: string) => all(o, section).filter(row => !child(row, 'ФизЛицо')?.type || child(row, 'ФизЛицо')?.type === 'CatalogRef.ФизическиеЛица');
    for (const row of people('ИсчисленныйИПН')) {
      const pay = entry(field(row, 'ФизЛицо'));
      pay.ipn += num(field(row, 'Налог'));
      pay.ipnCalculated = true;
      if (num(field(row, 'ПримененныйВычет')) > 0) pay.deduction = true;
    }
    for (const row of people('ИсчисленныйОПВ')) entry(field(row, 'ФизЛицо')).opv += num(field(row, 'Взнос'));
    for (const row of people('ИсчисленныеВОСМС')) entry(field(row, 'ФизЛицо')).vosms += num(field(row, 'Взнос'));
  }
}

/** Deductions that are the basic one in Suzu: the basic deduction since 2026 and the standard 14 MRP before. */
const BASIC_DEDUCTIONS = ['БазовыйНалоговыйВычет', 'Стандартный1МЗП'];

/**
 * Whether the person has the basic IIT deduction in the month (yyyy-mm) by the latest of their
 * applications in force, or undefined when none is: then 1C gives no deduction only if the
 * organizations take applications at all (see the planner).
 */
export function basicDeductionAt(data: Pick<DumpData, 'deductionApplications' | 'deductionKinds' | 'employees'>, organizations: ReadonlySet<string>, person: string, month: string): boolean | undefined {
  const jobs = new Set(data.employees.filter(e => e.person === person).map(e => e.ref));
  const latest = data.deductionApplications
    .filter(a => organizations.has(a.organization) && (jobs.has(a.employee) || a.employee === person) && a.month <= month && (!a.end || a.end >= month))
    .sort((a, b) => a.month.localeCompare(b.month) || a.date.localeCompare(b.date)).pop();
  if (!latest) return undefined;
  return latest.present && latest.granted.some(kind => BASIC_DEDUCTIONS.includes(data.deductionKinds.get(kind) ?? ''));
}

/** Stock of the organizations at the end of the month `month` (yyyy-mm), by item; zero balances are left out. */
export function stockAt(data: Pick<DumpData, 'stock'>, organizations: ReadonlySet<string>, month: string): Map<string, Balance> {
  const result = new Map<string, Balance>();
  for (const [key, months] of data.stock) {
    const [organization, item] = key.split('|');
    if (!organizations.has(organization)) continue;
    const balance = result.get(item) ?? { quantity: 0, amount: 0 };
    for (const [m, b] of months) if (m <= month) { balance.quantity += b.quantity; balance.amount += b.amount; }
    result.set(item, balance);
  }
  for (const [item, b] of result) {
    b.quantity = Math.round(b.quantity * 1000) / 1000; b.amount = Math.round(b.amount * 100) / 100;
    if (b.quantity === 0 && b.amount === 0) result.delete(item);
  }
  return result;
}

/** Money of the organizations on the channel before the day `before` (yyyy-mm-dd), from the register; without `before`, all of it. */
export function moneyAt(data: Pick<DumpData, 'money'>, organizations: ReadonlySet<string>, channel: 'bank' | 'cash', before?: string): number {
  let total = 0;
  for (const organization of organizations) {
    for (const [day, amount] of data.money.get(`${organization}|${channel}`) ?? []) if (!before || day < before) total += amount;
  }
  return Math.round(total * 100) / 100;
}

/** Balance of a settlement key before the day `before`; without `before`, at the end of the archive. */
export function debtAt(debt: Pick<DebtKey, 'moves'>, before?: string): number {
  let total = 0;
  for (const [day, amount] of debt.moves) if (!before || day < before) total += amount;
  return Math.round(total * 100) / 100;
}
