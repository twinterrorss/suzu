// Goszakup open data (stage 7): the company's contracts with state customers, lot search and
// counterparty checks (participant registry and the register of unreliable suppliers, РНУ).
// Requests go through our proxy (scripts/goszakup-proxy.mjs), which holds the Ministry of Finance
// token and runs fixed v3 GraphQL queries; field names follow https://ows.goszakup.gov.kz/help/v3/schema/.
import { isValidBik, isValidKzIban } from '@/lib/companyRequisites';
import { newContract, type Contract, type ContractRequisites, type ContractStatus, type ContractType } from './contracts';
import { vatFromGross, vatRateError, type VatRate } from './vat';

export const PORTAL_URL = 'https://goszakup.gov.kz';
export const announceUrl = (trdBuyId: number) => `${PORTAL_URL}/ru/announce/index/${trdBuyId}`;
/** Pages fetched for one company's contracts (100 per page). */
export const MAX_CONTRACT_PAGES = 20;

export class GoszakupError extends Error {
  constructor(message: string) { super(message); this.name = 'GoszakupError'; }
}

export interface GzPayment { id: number; payDate: string | null; paySum: number | null }
export interface GzAct {
  id: number; numberAct: string | null; aktDate: string | null; approveDate: string | null; revokeDate: string | null;
  statusNameRu: string | null; isDeleted: number | null; Place: { amount: number | null; isDeleted: number | null }[] | null;
}
export interface GzContract {
  id: number; contractNumber: string | null; contractNumberSys: string | null; signDate: string | null;
  ecEndDate: string | null; contractEndDate: string | null; planExecDate: string | null; faktExecDate: string | null;
  trdBuyId: number | null; trdBuyNumberAnno: string | null; trdBuyNameRu: string | null; descriptionRu: string | null;
  customerBin: string | null; customerLegalAddress: string | null; customerBik: string | null; customerIik: string | null; customerBankNameRu: string | null;
  contractSum: number | null; contractSumWnds: number | null; faktSum: number | null; faktSumWnds: number | null; withNds: number | null;
  refContractStatusId: number | null; refContractTypeId: number | null; parentId: number | null; finYear: number | null;
  Customer: { nameRu: string | null; fullNameRu: string | null } | null;
  RefContractStatus: { nameRu: string | null; code: string | null } | null;
  RefSubjectType: { nameRu: string | null } | null;
  FaktTradeMethods: { nameRu: string | null } | null;
  ContractPayment: GzPayment[] | null;
  Acts: GzAct[] | null;
}
export interface GzLot {
  id: number; lotNumber: string | null; nameRu: string | null; descriptionRu: string | null; amount: number | null; count: number | null;
  customerBin: string | null; customerNameRu: string | null; trdBuyId: number | null; trdBuyNumberAnno: string | null;
  refLotStatusId: number | null; plnPointKatoList: string[] | null;
  RefLotsStatus: { nameRu: string | null } | null;
  TrdBuy: { numberAnno: string | null; nameRu: string | null; startDate: string | null; endDate: string | null; publishDate: string | null; RefTradeMethods: { nameRu: string | null } | null } | null;
}
export interface GzSubject {
  pid: number; bin: string | null; iin: string | null; nameRu: string | null; fullNameRu: string | null;
  typeSupplier: number | null; supplier: number | null; customer: number | null; markSmallEmployer: number | null;
  markPatronymicProducer: number | null; markPatronymicSupplyer: number | null; markResident: number | null;
  regdate: string | null; okedList: number | null; email: string | null; phone: string | null; website: string | null;
  Address: { address: string | null; katoCode: string | null; addressType: number | null }[] | null;
}
export interface GzRnu { id: number; supplierBiin: string | null; supplierNameRu: string | null; startDate: string | null; endDate: string | null }
export interface GzRef { id: number; name_ru?: string | null; nameRu?: string | null; code?: string | null }

interface GraphQlReply<T> { data?: T | null; errors?: { message?: string }[]; extensions?: { pageInfo?: { hasNextPage?: boolean; lastId?: number } } }

/** Sends {op, variables} to the proxy and returns the decoded JSON. */
export type GoszakupCall = (op: string, variables: Record<string, unknown>) => Promise<unknown>;

export function proxyCall(input: { apiUrl: string; accessToken: string; fetchImpl?: typeof fetch }): GoszakupCall {
  const fetchImpl = input.fetchImpl ?? fetch;
  return async (op, variables) => {
    let response: Response;
    try {
      response = await fetchImpl(`${input.apiUrl.replace(/\/$/, '')}/goszakup`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${input.accessToken}` }, body: JSON.stringify({ op, variables }),
      });
    } catch { throw new GoszakupError('Нет связи с сервером. Проверьте интернет и повторите.'); }
    if (response.status === 401) throw new GoszakupError('Сессия приложения истекла — войдите снова.');
    let body: unknown = null;
    try { body = await response.json(); } catch { /* handled below */ }
    const error = body && typeof body === 'object' && 'error' in body ? String((body as { error: unknown }).error) : null;
    if (!response.ok || error) {
      if (error) throw new GoszakupError(error);
      if (response.status === 429) throw new GoszakupError('Слишком много запросов — подождите минуту.');
      throw new GoszakupError(`Ошибка обмена с порталом госзакупок (${response.status})`);
    }
    if (body === null) throw new GoszakupError('Портал госзакупок вернул непонятный ответ');
    return body;
  };
}

/** Data of a GraphQL reply plus the cursor of the next page. */
export function readGraphQl<T>(reply: unknown, field: string, pageSize?: number): { items: T[]; next: number | null } {
  const r = reply as GraphQlReply<Record<string, T[] | null>>;
  if (r.errors?.length && !r.data?.[field]) throw new GoszakupError(`Портал госзакупок: ${r.errors.map(e => e.message ?? '').filter(Boolean).join('; ') || 'ошибка запроса'}`);
  const items = r.data?.[field] ?? [];
  if (!Array.isArray(items)) throw new GoszakupError('Портал госзакупок вернул непонятный ответ');
  const info = r.extensions?.pageInfo;
  const lastId = info?.lastId ?? (items.length ? (items[items.length - 1] as { id?: number; pid?: number }).id ?? null : null);
  const more = info?.hasNextPage ?? (pageSize !== undefined && items.length >= pageSize);
  return { items, next: more && typeof lastId === 'number' ? lastId : null };
}

/** All contracts where the company is the supplier, newest first. */
export async function fetchContracts(call: GoszakupCall, biin: string): Promise<GzContract[]> {
  const all: GzContract[] = [];
  let after: number | null = null;
  for (let page = 0; page < MAX_CONTRACT_PAGES; page++) {
    const result: { items: GzContract[]; next: number | null } = readGraphQl<GzContract>(await call('contracts', { biin, ...(after !== null ? { after } : {}) }), 'Contract', 100);
    const { items, next } = result;
    all.push(...items);
    if (next === null || next === after) break;
    after = next;
  }
  return all.sort((a, b) => (b.signDate ?? '').localeCompare(a.signDate ?? '') || b.id - a.id);
}

export async function searchLots(call: GoszakupCall, input: { text: string; statuses: number[]; after?: number | null }) {
  return readGraphQl<GzLot>(await call('lots', { text: input.text, statuses: input.statuses, ...(input.after ? { after: input.after } : {}) }), 'Lots', 50);
}

export interface CounterpartyCheck { subject: GzSubject | null; rnu: GzRnu[] }
export async function checkCounterparty(call: GoszakupCall, biin: string): Promise<CounterpartyCheck> {
  const r = await call('counterparty', { biin }) as GraphQlReply<{ byBin?: GzSubject[] | null; byIin?: GzSubject[] | null; Rnu?: GzRnu[] | null }>;
  if (r.errors?.length && !r.data) throw new GoszakupError(`Портал госзакупок: ${r.errors.map(e => e.message ?? '').join('; ')}`);
  const subject = r.data?.byBin?.[0] ?? r.data?.byIin?.[0] ?? null;
  return { subject, rnu: (r.data?.Rnu ?? []).filter(x => !x.supplierBiin || x.supplierBiin === biin) };
}

/** Lot statuses while the procurement is open: «Опубликован …» in the portal reference. */
export const OPEN_LOT_STATUS_FALLBACK = [210, 220, 230, 240];
export function openStatuses(reply: unknown): number[] {
  const items = (reply as { items?: GzRef[] } | null)?.items;
  if (!Array.isArray(items)) return OPEN_LOT_STATUS_FALLBACK;
  const ids = items.filter(r => /^опубликован/i.test((r.name_ru ?? r.nameRu ?? '').trim())).map(r => r.id).filter(Number.isSafeInteger);
  return ids.length ? ids : OPEN_LOT_STATUS_FALLBACK;
}

// ---- Presentation helpers ----

export const day = (value: string | null | undefined) => value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '';
export const dateTime = (value: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value ?? '');
  return m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}` : day(value).split('-').reverse().join('.');
};
const money = (value: number | null | undefined) => typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;

export const isAmendment = (c: GzContract) => c.refContractTypeId === 2;
export const contractNumber = (c: GzContract) => (c.contractNumber ?? '').trim() || (c.contractNumberSys ?? '').trim() || String(c.id);
export const customerName = (c: GzContract) => (c.Customer?.nameRu ?? '').trim() || (c.Customer?.fullNameRu ?? '').trim() || `БИН ${c.customerBin ?? '—'}`;
export const contractSubject = (c: GzContract) => (c.trdBuyNameRu ?? '').trim() || (c.descriptionRu ?? '').trim();

export const liveActs = (c: GzContract) => (c.Acts ?? []).filter(a => !a.isDeleted && !a.revokeDate);
export const actAmount = (a: GzAct) => money((a.Place ?? []).filter(p => !p.isDeleted).reduce((s, p) => s + money(p.amount), 0));

export interface ContractSummary { amount: number; paid: number; remaining: number; acts: number; approvedActs: number; payments: number }
export function contractSummary(c: GzContract): ContractSummary {
  const amount = money(c.contractSumWnds || c.contractSum);
  const payments = (c.ContractPayment ?? []).reduce((s, p) => s + money(p.paySum), 0);
  const paid = money(c.faktSumWnds || c.faktSum || payments);
  const acts = liveActs(c);
  return { amount, paid, remaining: money(Math.max(0, amount - paid)), acts: acts.length, approvedActs: acts.filter(a => a.approveDate).length, payments: (c.ContractPayment ?? []).length };
}

export function contractStatus(c: GzContract): ContractStatus {
  const name = (c.RefContractStatus?.nameRu ?? '').toLowerCase();
  if (/растор/.test(name)) return 'terminated';
  if (/^исполнен/.test(name)) return 'completed';
  if (/действ/.test(name)) return 'active';
  if (/проект|согласован|подписан[иы]|ожида|создан/.test(name)) return 'draft';
  return c.faktExecDate ? 'completed' : 'active';
}
/** Coarse group for the summary cards: running, done or other. */
export const isRunning = (c: GzContract) => contractStatus(c) === 'active';

export function contractType(c: GzContract): ContractType {
  const name = (c.RefSubjectType?.nameRu ?? '').toLowerCase();
  if (/товар/.test(name)) return 'supply';
  if (/работ/.test(name)) return 'works';
  if (/услуг/.test(name)) return 'services';
  return 'other';
}

/** VAT rate implied by the sums with and without VAT, when the app supports it for that year. */
export function contractVatRate(c: GzContract, company: Pick<ContractRequisites, 'vat_payer'>): VatRate {
  if (!company.vat_payer || c.withNds !== 1 || !c.contractSum || !c.contractSumWnds || c.contractSumWnds <= c.contractSum) return 'none';
  const percent = Math.round((c.contractSumWnds / c.contractSum - 1) * 100);
  const rate = (['16', '10', '5'] as const).find(r => Number(r) === percent);
  const year = Number(day(c.signDate).slice(0, 4)) || new Date().getFullYear();
  return rate && !vatRateError(rate, year) ? rate : 'none';
}

const SYS_MARK = 'системный № ';
/** The app contract created from this goszakup contract, if any. */
export function findImported(contracts: readonly Contract[], c: GzContract): Contract | undefined {
  const sys = (c.contractNumberSys ?? '').trim();
  return contracts.find(x => x.direction === 'sale' && (
    (sys && x.notes.includes(SYS_MARK + sys)) || (x.counterpartyBinIin === (c.customerBin ?? '') && x.number === contractNumber(c))));
}

/** A draft of an app contract (direction «с покупателем») to finish in the contract editor. */
export function contractFromGoszakup(c: GzContract, input: { company: ContractRequisites; existing: readonly Contract[]; today?: Date }): Contract {
  const base = newContract({ company: input.company, existing: input.existing, direction: 'sale', today: input.today });
  const date = day(c.signDate) || base.date;
  const end = day(c.ecEndDate) || day(c.contractEndDate) || day(c.planExecDate);
  const summary = contractSummary(c);
  const vatRate = contractVatRate(c, input.company);
  const bik = (c.customerBik ?? '').trim().toUpperCase();
  const iik = (c.customerIik ?? '').replace(/\s+/g, '').toUpperCase();
  const notes = [
    `Договор госзакупок, ${SYS_MARK}${(c.contractNumberSys ?? '').trim() || c.id}`,
    c.trdBuyNumberAnno ? `объявление № ${c.trdBuyNumberAnno}` : '',
    c.FaktTradeMethods?.nameRu ? `способ закупки: ${c.FaktTradeMethods.nameRu}` : '',
  ].filter(Boolean).join(', ') + '.';
  return {
    ...base,
    number: contractNumber(c), date, startDate: date, endDate: end && end >= date ? end : '',
    type: contractType(c), status: contractStatus(c),
    counterparty: customerName(c), counterpartyKind: 'legal', counterpartyBinIin: /^\d{12}$/.test(c.customerBin ?? '') ? c.customerBin ?? '' : '',
    counterpartyAddress: (c.customerLegalAddress ?? '').trim(), counterpartySigner: '',
    counterpartyBank: (c.customerBankNameRu ?? '').trim(), counterpartyBik: isValidBik(bik) ? bik : '', counterpartyIban: isValidKzIban(iik) ? iik : '',
    subject: contractSubject(c).slice(0, 2000), amount: summary.amount, vatRate, vatAmount: vatFromGross(summary.amount, vatRate),
    notes,
  };
}

// ---- Regions by the first two digits of KATO ----
const REGIONS: Record<string, string> = {
  '10': 'Абайская обл.', '11': 'Акмолинская обл.', '15': 'Актюбинская обл.', '19': 'Алматинская обл.', '23': 'Атырауская обл.',
  '27': 'Западно-Казахстанская обл.', '31': 'Жамбылская обл.', '33': 'Жетысуская обл.', '35': 'Карагандинская обл.', '39': 'Костанайская обл.',
  '43': 'Кызылординская обл.', '47': 'Мангистауская обл.', '55': 'Павлодарская обл.', '59': 'Северо-Казахстанская обл.', '61': 'Туркестанская обл.',
  '62': 'Улытауская обл.', '63': 'Восточно-Казахстанская обл.', '71': 'Астана', '75': 'Алматы', '79': 'Шымкент',
};
export function regions(katoList: readonly string[] | null | undefined): string[] {
  return [...new Set((katoList ?? []).map(k => REGIONS[String(k).slice(0, 2)]).filter((r): r is string => Boolean(r)))];
}

export const SUPPLIER_TYPES: Record<number, string> = { 1: 'Юридическое лицо', 2: 'Физическое лицо', 3: 'Индивидуальный предприниматель' };
