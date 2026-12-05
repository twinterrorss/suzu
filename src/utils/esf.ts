// Electronic invoices (ЭСФ) in the IS ESF InvoiceV2 format (rules: order of the Minister of Finance
// No. 629 of 28.10.2025; XML schema from the IS ESF EsfXsdService, see tests/fixtures/esf).
// An ESF is kept in the «esf» collection (mirror of the server checks in migration
// 20261128000000_esf.sql) and exported as an import container for esf.gov.kz.
// Covered: ordinary ESF for goods, works and services in tenge from a Kazakhstan seller, buyers
// that are legal entities, entrepreneurs, individuals, retail and non-residents, VAT 16/10/5/0% or
// without VAT. Not covered yet: corrected and additional ESF, the virtual warehouse, joint activity,
// agents, excise goods, foreign currency, sending through the IS ESF API (stage 6.2).
import { isoDay } from './dates';
import { isValidBinIin, type CompanyRequisites } from '@/lib/companyRequisites';
import { isVatRate, vatRateError, VAT_RATE_SHORT, type VatRate } from './vat';
import type { Contract } from './contracts';
import { ESF_REMOTE_STATUSES, FAILED_REMOTE, REGISTERED_REMOTE } from './esfApi';

export const ESF_STATUSES = {
  draft: 'Черновик', exported: 'Выгружен для ИС ЭСФ', sent: 'Отправлен, обрабатывается', registered: 'Зарегистрирован',
  failed: 'Не принят ИС ЭСФ', revoked: 'Отозван',
} as const;
export type EsfStatus = keyof typeof ESF_STATUSES;

export const CUSTOMER_KINDS = {
  legal: 'Юридическое лицо', ip: 'Индивидуальный предприниматель', individual: 'Физическое лицо',
  retail: 'Розничная реализация (чек ККМ, карта)', nonresident: 'Нерезидент без регистрации в РК',
} as const;
export type CustomerKind = keyof typeof CUSTOMER_KINDS;

/** Section G, column 2. */
export const TRU_ORIGINS = {
  '1': '1 — ввезённый товар из перечня ЕАЭС',
  '2': '2 — ввезённый товар не из перечня',
  '3': '3 — товар производства РК из перечня',
  '4': '4 — товар производства РК не из перечня',
  '5': '5 — прочие товары',
  '6': '6 — работы, услуги',
} as const;
export type TruOrigin = keyof typeof TRU_ORIGINS;

export const PAYMENT_FORMS = { NON_CASH: 'Безналичный', CASH: 'Наличный' } as const;
export type PaymentForm = keyof typeof PAYMENT_FORMS;

export interface EsfItem {
  id: string;
  origin: TruOrigin;
  description: string;
  /** Unit of measure as text: «шт», «услуга», «кг». */
  unit: string;
  quantity: number;
  /** Price per unit without VAT, up to 6 decimals. */
  unitPrice: number;
  vatRate: VatRate;
}

export interface Esf {
  id: string;
  /** A 1.1: the seller's own sequential number, digits only. */
  num: string;
  /** A 2: date of issue. */
  date: string;
  /** A 3: turnover date. */
  turnoverDate: string;
  status: EsfStatus;
  /** Registration number assigned by IS ESF, entered after upload. */
  registrationNumber: string;
  saleId: string;
  contractId: string;
  customerKind: CustomerKind;
  customerName: string;
  customerBinIin: string;
  customerAddress: string;
  /** Two-letter country code; KZ except for non-residents. */
  customerCountry: string;
  /** E 27: empty number and date mean «без договора». */
  contractNumber: string;
  contractDate: string;
  paymentForm: PaymentForm;
  /** F 32: document confirming delivery (act, waybill). */
  deliveryDocNumber: string;
  deliveryDocDate: string;
  /** E 31: destination. */
  destination: string;
  /** K 43: additional information. */
  addInf: string;
  items: EsfItem[];
  updatedAt: string;
  /** Sending through the IS ESF API: id in IS ESF, its status (InvoiceStatus) and the last error. */
  esfId?: string;
  remoteStatus?: string;
  lastError?: string;
}

export type EsfCompany = Partial<Pick<CompanyRequisites,
  'organization_name' | 'bin_iin' | 'vat_payer' | 'vat_registration_date' | 'legal_address' | 'director_name' | 'bank_name' | 'bik' | 'iban' | 'kbe'>>;

export const MAX_ITEMS = 200;
export const ESF_DEADLINE_DAYS = 15;
const TEXT_LIMIT = 500;
const LONG_TEXT_LIMIT = 4000;

// ---------------------------------------------------------------- money in exact decimals

/** A decimal number as an integer scaled by 10^digits; null when it is not a finite number. */
function scaled(value: number, digits: number): bigint | null {
  if (!Number.isFinite(value)) return null;
  return BigInt(value.toFixed(digits).replace('.', ''));
}
/** a / b rounded half away from zero. */
function roundDiv(a: bigint, b: bigint): bigint {
  const negative = (a < 0n) !== (b < 0n);
  const [x, y] = [a < 0n ? -a : a, b < 0n ? -b : b];
  const q = (x * 2n + y) / (y * 2n);
  return negative ? -q : q;
}
const fromTiyn = (tiyn: bigint) => Number(tiyn) / 100;
const fixed2 = (tiyn: bigint) => { const s = (tiyn < 0n ? -tiyn : tiyn).toString().padStart(3, '0'); return (tiyn < 0n ? '-' : '') + s.slice(0, -2) + '.' + s.slice(-2); };
/** Up to 6 decimals without trailing zeros. */
const decimal6 = (value: number) => value.toFixed(6).replace(/\.?0+$/, '');

export interface ItemAmounts { net: number; vat: number; gross: number }
interface ItemTiyn { net: bigint; vat: bigint; gross: bigint }

function itemTiyn(item: Pick<EsfItem, 'quantity' | 'unitPrice' | 'vatRate'>): ItemTiyn {
  const q = scaled(item.quantity, 6) ?? 0n, p = scaled(item.unitPrice, 6) ?? 0n;
  // quantity × price is in 10^-12 tenge; to tiyn: divide by 10^10.
  const net = roundDiv(q * p, 10_000_000_000n);
  const rate = item.vatRate === 'none' ? 0n : BigInt(item.vatRate);
  const vat = roundDiv(net * rate, 100n);
  return { net, vat, gross: net + vat };
}
/** Cost without VAT (G 11), VAT (G 16) and with VAT (G 17) of a line, rounded to tiyn. */
export function itemAmounts(item: Pick<EsfItem, 'quantity' | 'unitPrice' | 'vatRate'>): ItemAmounts {
  const t = itemTiyn(item);
  return { net: fromTiyn(t.net), vat: fromTiyn(t.vat), gross: fromTiyn(t.gross) };
}
export function esfTotals(esf: Pick<Esf, 'items'>): ItemAmounts {
  const sum = esf.items.map(itemTiyn).reduce((a, b) => ({ net: a.net + b.net, vat: a.vat + b.vat, gross: a.gross + b.gross }), { net: 0n, vat: 0n, gross: 0n });
  return { net: fromTiyn(sum.net), vat: fromTiyn(sum.vat), gross: fromTiyn(sum.gross) };
}

// ---------------------------------------------------------------- creation

const pad2 = (n: number) => String(n).padStart(2, '0');
export const todayIso = (today = new Date()) => `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
export const isoToDots = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('.') : iso;
const isIso = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && isoDay(value) === value;
const addDays = (iso: string, days: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
};

/** Next sequential number: the largest numeric one plus one. */
export function nextEsfNumber(existing: readonly Pick<Esf, 'num'>[]): string {
  const max = existing.reduce((m, e) => /^\d{1,15}$/.test(e.num) ? Math.max(m, Number(e.num)) : m, 0);
  return String(max + 1);
}

export const newItem = (vatPayer: boolean | null | undefined, patch: Partial<EsfItem> = {}): EsfItem => ({
  id: crypto.randomUUID(), origin: '6', description: '', unit: 'услуга', quantity: 1, unitPrice: 0, vatRate: vatPayer ? '16' : 'none', ...patch,
});

export function newEsf(input: { company: EsfCompany; existing: readonly Esf[]; today?: Date }): Esf {
  const today = todayIso(input.today);
  return {
    id: crypto.randomUUID(), num: nextEsfNumber(input.existing), date: today, turnoverDate: today, status: 'draft', registrationNumber: '',
    saleId: '', contractId: '', customerKind: 'legal', customerName: '', customerBinIin: '', customerAddress: '', customerCountry: 'KZ',
    contractNumber: '', contractDate: '', paymentForm: 'NON_CASH', deliveryDocNumber: '', deliveryDocDate: '', destination: '', addInf: '',
    items: [newItem(input.company.vat_payer)], updatedAt: '',
  };
}

export interface EsfSale { id: string; invoiceNumber: string; client: string; date: string; amount: number; paymentMethod: string; vatRate?: VatRate; vatAmount?: number; contractId?: string }
export interface EsfClient { name: string; bin_iin?: string | null; type?: string | null; address?: string | null; country?: string | null }

/** A client with a country other than KZ and no БИН/ИИН is a non-resident without registration in Kazakhstan. */
export const isUnregisteredNonresident = (client: EsfClient) => Boolean(client.country) && client.country !== 'KZ' && !client.bin_iin;

const customerKindOf = (client: EsfClient | undefined, contract: Contract | undefined): CustomerKind => {
  if (client && isUnregisteredNonresident(client)) return 'nonresident';
  if (client?.type === 'private') return 'individual';
  if (client?.type === 'ip') return 'ip';
  if (client) return 'legal';
  if (contract) return contract.counterpartyKind;
  return 'legal';
};

/** An ESF prefilled from a sale: buyer from the client list or the contract, one line for the whole amount. */
export function esfFromSale(input: { sale: EsfSale; company: EsfCompany; existing: readonly Esf[]; clients: readonly EsfClient[]; contracts: readonly Contract[]; today?: Date }): Esf {
  const { sale, company } = input;
  const base = newEsf({ company, existing: input.existing, today: input.today });
  const contract = sale.contractId ? input.contracts.find(c => c.id === sale.contractId) : undefined;
  const name = sale.client.trim();
  const client = input.clients.find(c => c.name.trim().toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'));
  const rate: VatRate = isVatRate(sale.vatRate) ? sale.vatRate : company.vat_payer ? '16' : 'none';
  const vat = typeof sale.vatAmount === 'number' ? sale.vatAmount : 0;
  const net = Math.round((sale.amount - vat) * 100) / 100;
  const turnover = isoDay(sale.date) ?? base.turnoverDate;
  const goods = contract?.type === 'supply';
  return {
    ...base,
    saleId: sale.id,
    contractId: contract?.id ?? '',
    turnoverDate: turnover,
    customerKind: customerKindOf(client, contract),
    customerName: client?.name.trim() || contract?.counterparty || name,
    customerBinIin: (client?.bin_iin ?? contract?.counterpartyBinIin ?? '').replace(/\s/g, ''),
    customerAddress: client?.address?.trim() || contract?.counterpartyAddress || '',
    ...(client && isUnregisteredNonresident(client) ? { customerCountry: client.country! } : {}),
    contractNumber: contract?.number ?? '',
    contractDate: contract?.date ?? '',
    paymentForm: sale.paymentMethod === 'Наличные' ? 'CASH' : 'NON_CASH',
    items: [newItem(company.vat_payer, {
      origin: goods ? '5' : '6',
      description: contract?.subject?.trim() || `Товары (работы, услуги) по счёту ${sale.invoiceNumber}`,
      unit: goods ? 'шт' : 'услуга',
      quantity: 1, unitPrice: net, vatRate: rate,
    })],
  };
}

// ---------------------------------------------------------------- validation

export type EsfErrors = Partial<Record<keyof Esf | 'company' | `item.${number}.${keyof EsfItem}` | 'items', string>>;

export function esfErrors(esf: Esf, company: EsfCompany): EsfErrors {
  const e: EsfErrors = {};
  const companyProblems: string[] = [];
  if (!company.bin_iin || !isValidBinIin(company.bin_iin)) companyProblems.push('ИИН/БИН');
  if (!company.organization_name?.trim()) companyProblems.push('наименование');
  if (!company.director_name?.trim()) companyProblems.push('ФИО руководителя');
  if (companyProblems.length) e.company = `Заполните в реквизитах компании: ${companyProblems.join(', ')}.`;

  if (!/^\d{1,30}$/.test(esf.num)) e.num = 'Номер ЭСФ — только цифры, до 30 знаков';
  if (!isIso(esf.date)) e.date = 'Укажите дату выписки';
  if (!isIso(esf.turnoverDate)) e.turnoverDate = 'Укажите дату совершения оборота';

  const kind = esf.customerKind;
  if (kind !== 'retail') {
    if (!esf.customerName.trim()) e.customerName = 'Укажите получателя';
    else if (esf.customerName.length > TEXT_LIMIT) e.customerName = `Не длиннее ${TEXT_LIMIT} символов`;
  }
  const tin = esf.customerBinIin;
  if ((kind === 'legal' || kind === 'ip') && !tin) e.customerBinIin = 'Укажите ИИН/БИН получателя';
  else if (tin && (kind === 'retail' || kind === 'nonresident')) e.customerBinIin = kind === 'retail' ? 'При розничной реализации ИИН/БИН не указывается' : 'У нерезидента без регистрации в РК нет ИИН/БИН';
  else if (tin && !isValidBinIin(tin)) e.customerBinIin = 'ИИН/БИН: 12 цифр с верным контрольным разрядом';
  if (kind === 'nonresident' && (!/^[A-Z]{2}$/.test(esf.customerCountry) || esf.customerCountry === 'KZ')) e.customerCountry = 'Укажите двухбуквенный код страны получателя, например RU';
  if (esf.customerAddress.length > TEXT_LIMIT) e.customerAddress = `Не длиннее ${TEXT_LIMIT} символов`;

  // E 27.3 / 27.4 and F 32.1 / 32.2 are filled together.
  if (esf.contractNumber.trim() && !isIso(esf.contractDate)) e.contractDate = 'Укажите дату договора';
  if (!esf.contractNumber.trim() && esf.contractDate) e.contractNumber = 'Укажите номер договора';
  if (esf.deliveryDocNumber.trim() && !isIso(esf.deliveryDocDate)) e.deliveryDocDate = 'Укажите дату документа';
  if (!esf.deliveryDocNumber.trim() && esf.deliveryDocDate) e.deliveryDocNumber = 'Укажите номер документа';
  for (const key of ['contractNumber', 'deliveryDocNumber', 'destination', 'registrationNumber'] as const) {
    if (esf[key].length > TEXT_LIMIT) e[key] = `Не длиннее ${TEXT_LIMIT} символов`;
  }
  if (esf.addInf.length > LONG_TEXT_LIMIT) e.addInf = `Не длиннее ${LONG_TEXT_LIMIT} символов`;
  if (esf.status === 'registered' && !esf.registrationNumber.trim()) e.registrationNumber = 'Укажите регистрационный номер из ИС ЭСФ';

  if (!esf.items.length) e.items = 'Добавьте хотя бы одну строку';
  if (esf.items.length > MAX_ITEMS) e.items = `Не больше ${MAX_ITEMS} строк`;
  const year = Number(esf.turnoverDate.slice(0, 4));
  esf.items.forEach((item, i) => {
    const at = (k: keyof EsfItem) => `item.${i}.${k}` as const;
    if (!item.description.trim()) e[at('description')] = 'Укажите наименование';
    else if (item.description.length > TEXT_LIMIT) e[at('description')] = `Не длиннее ${TEXT_LIMIT} символов`;
    if (item.unit.length > 50) e[at('unit')] = 'Не длиннее 50 символов';
    const quantityOk = Number.isFinite(item.quantity) && item.quantity > 0 && item.quantity <= 1e9 && Number(item.quantity.toFixed(6)) === item.quantity;
    if (!quantityOk) e[at('quantity')] = 'Количество больше нуля, до 6 знаков после запятой';
    if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0 || item.unitPrice > 1e12 || Number(item.unitPrice.toFixed(6)) !== item.unitPrice) e[at('unitPrice')] = 'Цена — неотрицательное число, до 6 знаков после запятой';
    else if (quantityOk && itemAmounts(item).net <= 0) e[at('unitPrice')] = 'Стоимость строки должна быть больше нуля';
    if (!isVatRate(item.vatRate)) e[at('vatRate')] = 'Выберите ставку НДС';
    else if (!company.vat_payer && item.vatRate !== 'none') e[at('vatRate')] = 'Компания не плательщик НДС: только «Без НДС»';
    else { const rateError = Number.isInteger(year) ? vatRateError(item.vatRate, year) : null; if (rateError) e[at('vatRate')] = rateError; }
    if (!(item.origin in TRU_ORIGINS)) e[at('origin')] = 'Выберите признак происхождения';
  });
  return e;
}

/** Points to check that do not block the export. */
export function esfWarnings(esf: Esf, company: EsfCompany, today = todayIso()): string[] {
  const w: string[] = [];
  if (isIso(esf.turnoverDate) && esf.status === 'draft' && today > addDays(esf.turnoverDate, ESF_DEADLINE_DAYS)) {
    w.push(`С даты оборота прошло больше ${ESF_DEADLINE_DAYS} календарных дней: проверьте срок выписки ЭСФ.`);
  }
  if (isIso(esf.turnoverDate) && isIso(esf.date) && esf.date < esf.turnoverDate) w.push('Дата выписки раньше даты оборота.');
  if (company.vat_payer && !company.vat_registration_date) w.push('В реквизитах компании нет даты постановки на учёт по НДС (раздел B, строка 9).');
  if (!company.vat_payer) w.push('Компания не плательщик НДС: ЭСФ выписывается «Без НДС». Неплательщики НДС выписывают ЭСФ в случаях, установленных Налоговым кодексом (например, по запросу покупателя или при госзакупках).');
  if (esf.items.some(i => i.origin !== '6') && !esf.deliveryDocNumber.trim()) w.push('Для товаров обычно указывают документ, подтверждающий поставку (накладную или СНТ) — раздел F.');
  return w;
}

/** Trims text and upper-cases the country code. */
export function normalizeEsf(esf: Esf): Esf {
  const t = (s: string) => s.trim();
  return {
    ...esf, num: t(esf.num), registrationNumber: t(esf.registrationNumber), customerName: t(esf.customerName), customerBinIin: esf.customerBinIin.replace(/\s/g, ''),
    customerAddress: t(esf.customerAddress), customerCountry: t(esf.customerCountry).toUpperCase(), contractNumber: t(esf.contractNumber),
    deliveryDocNumber: t(esf.deliveryDocNumber), destination: t(esf.destination), addInf: t(esf.addInf),
    items: esf.items.map(i => ({ ...i, description: t(i.description), unit: t(i.unit) })),
  };
}

// ---------------------------------------------------------------- XML

const escapeXml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));
/** Elements in schema order; empty values are left out. */
function el(name: string, value: string | null | undefined): string {
  return value === null || value === undefined || value === '' ? '' : `<${name}>${escapeXml(value)}</${name}>`;
}
const block = (name: string, inner: string) => inner ? `<${name}>${inner}</${name}>` : '';

/** The seller's name as registered: requisites name as entered. */
const sellerName = (company: EsfCompany) => (company.organization_name ?? '').trim();

/** InvoiceV2 XML body (the `v2:invoice` element). Elements follow the order of the official schema. */
export function invoiceXml(esf: Esf, company: EsfCompany): string {
  const kind = esf.customerKind;
  const statuses = { retail: 'RETAIL', individual: 'INDIVIDUAL', nonresident: 'NONRESIDENT' } as Partial<Record<CustomerKind, string>>;
  const customer = [
    el('address', kind === 'retail' ? 'Розничная торговля' : esf.customerAddress),
    el('countryCode', kind === 'nonresident' ? esf.customerCountry : 'KZ'),
    el('name', kind === 'retail' ? 'Физические лица' : esf.customerName),
    statuses[kind] ? `<statuses><status>${statuses[kind]}</status></statuses>` : '',
    el('tin', kind === 'retail' || kind === 'nonresident' ? '' : esf.customerBinIin),
  ].join('');
  const hasContract = Boolean(esf.contractNumber);
  const deliveryTerm = [
    el('contractDate', hasContract ? isoToDots(esf.contractDate) : ''),
    el('contractNum', hasContract ? esf.contractNumber : ''),
    el('destination', esf.destination),
    el('hasContract', String(hasContract)),
    el('paymentForm', esf.paymentForm),
  ].join('');
  const amounts = esf.items.map(itemTiyn);
  const products = esf.items.map((item, i) => {
    const a = amounts[i];
    return '<product>' + [
      el('catalogTruId', '1'),
      el('description', item.description),
      el('ndsAmount', fixed2(a.vat)),
      el('ndsRate', item.vatRate === 'none' ? '' : item.vatRate),
      el('priceWithTax', fixed2(a.gross)),
      el('priceWithoutTax', fixed2(a.net)),
      el('quantity', decimal6(item.quantity)),
      el('truOriginCode', item.origin),
      el('turnoverSize', fixed2(a.net)),
      el('unitNomenclature', item.unit),
      el('unitPrice', decimal6(item.unitPrice)),
    ].join('') + '</product>';
  }).join('');
  const total = amounts.reduce((s, a) => ({ net: s.net + a.net, vat: s.vat + a.vat, gross: s.gross + a.gross }), { net: 0n, vat: 0n, gross: 0n });
  const productSet = [
    el('currencyCode', 'KZT'),
    `<products>${products}</products>`,
    el('totalExciseAmount', '0.00'),
    el('totalNdsAmount', fixed2(total.vat)),
    el('totalPriceWithTax', fixed2(total.gross)),
    el('totalPriceWithoutTax', fixed2(total.net)),
    el('totalTurnoverSize', fixed2(total.net)),
  ].join('');
  const seller = [
    el('address', company.legal_address?.trim()),
    el('bank', company.bank_name?.trim()),
    el('bik', company.bik?.trim()),
    el('iik', company.iban?.trim()),
    el('kbe', company.kbe?.trim()),
    el('name', sellerName(company)),
    el('ndsRegistrationDate', company.vat_payer ? isoToDots(company.vat_registration_date?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? '') : ''),
    el('tin', company.bin_iin ?? ''),
  ].join('');
  return '<v2:invoice xmlns:a="abstractInvoice.esf" xmlns:v2="v2.esf">' + [
    el('date', isoToDots(esf.date)),
    el('invoiceType', 'ORDINARY_INVOICE'),
    el('num', esf.num),
    `<operatorFullname>${escapeXml((company.director_name ?? '').trim().slice(0, 200))}</operatorFullname>`,
    el('turnoverDate', isoToDots(esf.turnoverDate)),
    el('addInf', esf.addInf),
    `<customers><customer>${customer}</customer></customers>`,
    el('deliveryDocDate', esf.deliveryDocNumber ? isoToDots(esf.deliveryDocDate) : ''),
    el('deliveryDocNum', esf.deliveryDocNumber),
    block('deliveryTerm', deliveryTerm),
    `<productSet>${productSet}</productSet>`,
    `<sellers><seller>${seller}</seller></sellers>`,
  ].join('') + '</v2:invoice>';
}

/** File for «Импорт» on esf.gov.kz: the invoice container with one or more ESF. */
export function esfImportXml(list: readonly Esf[], company: EsfCompany): string {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + `<esf:invoiceContainer xmlns:esf="esf"><invoiceSet>${list.map(e => invoiceXml(e, company)).join('')}</invoiceSet></esf:invoiceContainer>\n`;
}

export const esfFileName = (esf: Pick<Esf, 'num' | 'date'>) => `ESF_${esf.num}_${isoToDots(esf.date)}.xml`;

export const esfLabel = (esf: Pick<Esf, 'num' | 'date' | 'customerName' | 'customerKind'>) =>
  `ЭСФ № ${esf.num} от ${isoToDots(esf.date)} — ${esf.customerKind === 'retail' ? 'розничная реализация' : esf.customerName}`;

export const vatLabel = (rate: VatRate) => VAT_RATE_SHORT[rate];

// ---------------------------------------------------------------- sending through the IS ESF API

/** ESF that may be sent: not yet accepted by IS ESF. */
export const canSend = (esf: Pick<Esf, 'status'>) => esf.status === 'draft' || esf.status === 'exported' || esf.status === 'failed';
/** Fields are read-only once IS ESF has the invoice. */
export const isLocked = (esf: Pick<Esf, 'status'>) => esf.status === 'sent' || esf.status === 'registered' || esf.status === 'revoked';

const REVOKED_REMOTE = new Set(['REVOKED', 'CANCELED', 'CANCELED_BY_OGD', 'CANCELED_BY_SNT_DECLINE', 'CANCELED_BY_SNT_REVOKE']);

/** The ESF after an IS ESF answer: id, remote status, registration number or errors. */
export function applyRemote(esf: Esf, remote: { id: string; status: string; registrationNumber: string; errors: string[] }): Esf {
  const lastError = remote.errors.join('; ').slice(0, 4000);
  if (!remote.id) return { ...esf, status: 'failed', remoteStatus: '', lastError: lastError || 'ИС ЭСФ отклонила ЭСФ' };
  const base = { ...esf, esfId: remote.id, remoteStatus: /^[A-Z_]{0,64}$/.test(remote.status) ? remote.status : '', lastError };
  if (REGISTERED_REMOTE.has(remote.status)) return { ...base, status: 'registered', registrationNumber: remote.registrationNumber || esf.registrationNumber || remote.id, lastError: '' };
  if (FAILED_REMOTE.has(remote.status)) return { ...base, status: 'failed', lastError: lastError || ESF_REMOTE_STATUSES[remote.status] || remote.status };
  if (REVOKED_REMOTE.has(remote.status)) return { ...base, status: 'revoked', registrationNumber: remote.registrationNumber || esf.registrationNumber };
  return { ...base, status: 'sent' };
}

export const remoteStatusLabel = (status: string | undefined) => status ? ESF_REMOTE_STATUSES[status] ?? status : '';

