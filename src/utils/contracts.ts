// Contracts with buyers and suppliers: a registry, execution tracking by linked sales and expenses,
// and a printable standard contract. Stored in the "contracts" user collection; the same field rules
// are enforced in PostgreSQL (see the contracts migration).
import { isValidBik, isValidBinIin, isValidKzIban, type CompanyRequisites } from '@/lib/companyRequisites';
import { isoDay } from './dates';
import { isVatRate, vatFromGross, vatRateError, type VatRate } from './vat';
import { genitiveFullName, genitivePosition } from './russianNames';
import { basisKk, organizationNameKk, positionKk } from './kazakhText';

export const CONTRACT_DIRECTIONS = { sale: 'С покупателем', purchase: 'С поставщиком' } as const;
export type ContractDirection = keyof typeof CONTRACT_DIRECTIONS;

export const CONTRACT_TYPES = {
  supply: 'Поставка товаров',
  services: 'Оказание услуг',
  works: 'Подряд (выполнение работ)',
  lease: 'Аренда имущества',
  other: 'Другой',
} as const;
export type ContractType = keyof typeof CONTRACT_TYPES;

export const CONTRACT_STATUSES = { draft: 'Черновик', active: 'Действует', completed: 'Исполнен', terminated: 'Расторгнут' } as const;
export type ContractStatus = keyof typeof CONTRACT_STATUSES;

export const CONTRACT_LANGUAGES = { ru: 'Русский', kk: 'Қазақша', both: 'Қазақша и русский (двуязычный)' } as const;
export type ContractLanguage = keyof typeof CONTRACT_LANGUAGES;

export const COUNTERPARTY_KINDS = { legal: 'Юридическое лицо', ip: 'Индивидуальный предприниматель', individual: 'Физическое лицо' } as const;
export type CounterpartyKind = keyof typeof COUNTERPARTY_KINDS;

export interface Contract {
  id: string;
  number: string;
  /** Date of signing, yyyy-mm-dd. */
  date: string;
  direction: ContractDirection;
  type: ContractType;
  status: ContractStatus;
  counterparty: string;
  counterpartyKind: CounterpartyKind;
  /** 12 digits or empty. */
  counterpartyBinIin: string;
  counterpartyAddress: string;
  /** Who signs for a legal entity, in the nominative case: «Директор», «Серикова Айгерим Болатовна». */
  counterpartySignerPosition: string;
  counterpartySigner: string;
  /** «в лице …» typed by hand; empty — built from the position and name in the genitive case. */
  counterpartyRepresentative: string;
  /** «действующего на основании …»: the document in the genitive case. */
  counterpartyBasis: string;
  counterpartyBank: string;
  counterpartyBik: string;
  counterpartyIban: string;
  companySignerPosition: string;
  companySigner: string;
  companyRepresentative: string;
  companyBasis: string;
  language: ContractLanguage;
  /** Kazakh texts; empty — taken from a dictionary of common values where one exists. */
  counterpartyNameKk: string;
  counterpartyPositionKk: string;
  counterpartyBasisKk: string;
  companyPositionKk: string;
  companyBasisKk: string;
  subjectKk: string;
  notesKk: string;
  subject: string;
  /** Total with VAT; 0 — the amount is set by invoices and acts (framework contract). */
  amount: number;
  vatRate: VatRate;
  vatAmount: number;
  startDate: string;
  /** Empty — until the obligations are fulfilled. */
  endDate: string;
  /** Days to pay after the delivery note or act is signed. */
  paymentDays: number;
  prepaymentPercent: number;
  city: string;
  notes: string;
  updatedAt: string;
}

export type ContractRequisites = Partial<Pick<CompanyRequisites,
  'organization_name' | 'entity_type' | 'bin_iin' | 'legal_address' | 'director_name' | 'bank_name' | 'bik' | 'iban' | 'vat_payer'>>;

/** Largest contract amount: the money limit used across the app. */
export const MAX_CONTRACT_AMOUNT = 1_000_000_000_000;
/** An active contract ending within this many days is flagged as expiring. */
export const EXPIRING_DAYS = 30;

const pad2 = (n: number) => String(n).padStart(2, '0');
export const todayIso = (today = new Date()) => `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
export const isoToDots = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('.') : iso;
const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && isoDay(value) === value;
const addDays = (iso: string, days: number) => {
  const date = new Date(iso + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const defaultCompanyBasis = (entity: ContractRequisites['entity_type']) =>
  entity === 'ip' ? 'уведомления о начале деятельности в качестве индивидуального предпринимателя' : 'Устава';
export const defaultCounterpartyBasis = (kind: CounterpartyKind) =>
  kind === 'ip' ? 'уведомления о начале деятельности в качестве индивидуального предпринимателя' : kind === 'legal' ? 'Устава' : '';

/** Next number in the «N/yyyy» sequence of the year. */
export function nextContractNumber(contracts: readonly Pick<Contract, 'number'>[], year: number): string {
  let last = 0;
  for (const { number } of contracts) {
    const match = /^(\d+)\/(\d{4})$/.exec(number.trim());
    if (match && Number(match[2]) === year) last = Math.max(last, Number(match[1]));
  }
  return `${last + 1}/${year}`;
}

export function newContract(input: { company: ContractRequisites; existing: readonly Contract[]; direction?: ContractDirection; today?: Date }): Contract {
  const date = todayIso(input.today);
  const direction = input.direction ?? 'sale';
  const vatRate: VatRate = input.company.vat_payer ? '16' : 'none';
  return {
    id: crypto.randomUUID(), number: nextContractNumber(input.existing, Number(date.slice(0, 4))), date,
    direction, type: 'services', status: 'draft',
    counterparty: '', counterpartyKind: 'legal', counterpartyBinIin: '', counterpartyAddress: '',
    counterpartySignerPosition: 'Директор', counterpartySigner: '',
    counterpartyRepresentative: '', counterpartyBasis: defaultCounterpartyBasis('legal'),
    counterpartyBank: '', counterpartyBik: '', counterpartyIban: '',
    companySignerPosition: input.company.entity_type === 'ip' ? '' : 'Директор', companySigner: input.company.director_name ?? '',
    companyRepresentative: '', companyBasis: defaultCompanyBasis(input.company.entity_type),
    language: 'ru', counterpartyNameKk: '', counterpartyPositionKk: '', counterpartyBasisKk: '',
    companyPositionKk: '', companyBasisKk: '', subjectKk: '', notesKk: '',
    subject: '', amount: 0, vatRate, vatAmount: 0,
    startDate: date, endDate: `${date.slice(0, 4)}-12-31`, paymentDays: 10, prepaymentPercent: 0,
    city: '', notes: '', updatedAt: new Date().toISOString(),
  };
}

export type ContractErrors = Partial<Record<keyof Contract, string>>;

/** Validates a contract before saving; empty object — the contract can be saved. */
export function contractErrors(c: Contract, company: ContractRequisites): ContractErrors {
  const errors: ContractErrors = {};
  if (!c.number.trim()) errors.number = 'Укажите номер договора';
  if (!isIsoDate(c.date)) errors.date = 'Укажите дату договора';
  if (!c.counterparty.trim()) errors.counterparty = 'Укажите контрагента';
  if (c.counterpartyBinIin && !isValidBinIin(c.counterpartyBinIin)) errors.counterpartyBinIin = 'БИН/ИИН — 12 цифр с верной контрольной цифрой';
  if (c.counterpartyBik && !isValidBik(c.counterpartyBik)) errors.counterpartyBik = 'БИК — 8 латинских символов, например HSBKKZKX';
  if (c.counterpartyIban && !isValidKzIban(c.counterpartyIban)) errors.counterpartyIban = 'ИИК начинается с KZ, 20 символов с верными контрольными цифрами';
  if (!c.subject.trim()) errors.subject = 'Опишите предмет договора';
  if (!Number.isFinite(c.amount) || c.amount < 0 || c.amount > MAX_CONTRACT_AMOUNT || Math.round(c.amount * 100) / 100 !== c.amount) {
    errors.amount = 'Сумма — неотрицательное число с точностью до тиына';
  }
  if (!isVatRate(c.vatRate)) errors.vatRate = 'Выберите ставку НДС';
  else if (c.direction === 'sale' && c.vatRate !== 'none' && !company.vat_payer) {
    errors.vatRate = 'НДС в договоре с покупателем указывает только плательщик НДС. Выберите «Без НДС» или отметьте постановку на учёт в реквизитах.';
  } else if (isIsoDate(c.date)) {
    const rateError = vatRateError(c.vatRate, Number(c.date.slice(0, 4)));
    if (rateError) errors.vatRate = rateError;
  }
  if (!isIsoDate(c.startDate)) errors.startDate = 'Укажите дату начала';
  if (c.endDate && !isIsoDate(c.endDate)) errors.endDate = 'Некорректная дата окончания';
  else if (c.endDate && isIsoDate(c.startDate) && c.endDate < c.startDate) errors.endDate = 'Окончание раньше начала';
  if (!Number.isInteger(c.paymentDays) || c.paymentDays < 0 || c.paymentDays > 3650) errors.paymentDays = 'Срок оплаты — целое число дней от 0 до 3650';
  if (!Number.isInteger(c.prepaymentPercent) || c.prepaymentPercent < 0 || c.prepaymentPercent > 100) errors.prepaymentPercent = 'Предоплата — целое число от 0 до 100';
  const parties = contractParties(c, company);
  for (const [party, prefix] of [[parties.company, 'company'], [parties.counterparty, 'counterparty']] as const) {
    if (party.kind === 'legal' && !party.representative) {
      errors[`${prefix}Signer`] = 'Укажите, кто подписывает договор';
    } else if (party.kind === 'legal' && party.needsManualRepresentative) {
      errors[`${prefix}Representative`] = 'Не удалось просклонять ФИО: впишите «в лице …» вручную, например «директора Сериковой Айгерим Болатовны»';
    }
  }
  if (c.language !== 'ru') {
    if (!c.subjectKk.trim()) errors.subjectKk = 'Опишите предмет договора на казахском языке';
    if (c.notes.trim() && !c.notesKk.trim()) errors.notesKk = 'Переведите особые условия на казахский язык';
    for (const [party, prefix] of [[parties.company, 'company'], [parties.counterparty, 'counterparty']] as const) {
      if (party.kind === 'legal' && !party.positionKk) errors[`${prefix}PositionKk`] = 'Укажите должность на казахском языке';
      if (party.kind !== 'individual' && !party.basisKk) errors[`${prefix}BasisKk`] = 'Укажите основание на казахском языке';
    }
  }
  for (const key of ['number', 'counterparty', 'counterpartyAddress', 'counterpartySignerPosition', 'counterpartySigner', 'counterpartyRepresentative',
    'counterpartyBasis', 'counterpartyBank', 'companySignerPosition', 'companySigner', 'companyRepresentative', 'companyBasis', 'city',
    'counterpartyNameKk', 'counterpartyPositionKk', 'counterpartyBasisKk', 'companyPositionKk', 'companyBasisKk'] as const) {
    if (c[key].length > 500) errors[key] = 'Не более 500 символов';
  }
  for (const key of ['subject', 'notes', 'subjectKk', 'notesKk'] as const) {
    if (c[key].length > 4000) errors[key] = 'Не более 4000 символов';
  }
  return errors;
}

/** The contract as stored: trimmed text, upper-case bank codes, VAT recalculated from the amount. */
export function normalizeContract(c: Contract): Contract {
  const t = (value: string) => value.trim();
  const compact = (value: string) => value.replace(/\s+/g, '').toUpperCase();
  return {
    ...c,
    number: t(c.number), counterparty: t(c.counterparty), counterpartyBinIin: c.counterpartyBinIin.replace(/\s+/g, ''),
    counterpartyAddress: t(c.counterpartyAddress), counterpartyRepresentative: t(c.counterpartyRepresentative),
    counterpartyBasis: t(c.counterpartyBasis), counterpartyBank: t(c.counterpartyBank),
    counterpartyBik: compact(c.counterpartyBik), counterpartyIban: compact(c.counterpartyIban),
    companyRepresentative: t(c.companyRepresentative), companyBasis: t(c.companyBasis),
    counterpartySignerPosition: t(c.counterpartySignerPosition), counterpartySigner: t(c.counterpartySigner).replace(/\s+/g, ' '),
    companySignerPosition: t(c.companySignerPosition), companySigner: t(c.companySigner).replace(/\s+/g, ' '),
    counterpartyNameKk: t(c.counterpartyNameKk), counterpartyPositionKk: t(c.counterpartyPositionKk), counterpartyBasisKk: t(c.counterpartyBasisKk),
    companyPositionKk: t(c.companyPositionKk), companyBasisKk: t(c.companyBasisKk), subjectKk: t(c.subjectKk), notesKk: t(c.notesKk),
    subject: t(c.subject), city: t(c.city), notes: t(c.notes),
    vatAmount: vatFromGross(c.amount, c.vatRate),
  };
}

export interface PartyText {
  kind: CounterpartyKind;
  /** Russian name as written in the contract. */
  name: string;
  nameKk: string;
  /** «директора Сериковой Айгерим Болатовны»; empty when no signer is given. */
  representative: string;
  /** The signer's name could not be put in the genitive case and no phrase was typed by hand. */
  needsManualRepresentative: boolean;
  signer: string;
  positionKk: string;
  basis: string;
  basisKk: string;
}

/** Legal form and name of the account owner: «ТОО «Ромашка»», «Индивидуальный предприниматель Иванов Иван». */
export function companyName(company: ContractRequisites) {
  const name = company.organization_name?.trim() ?? '';
  if (!name) return '';
  // Already written with the legal form in the requisites.
  if (/^(ТОО|АО|ИП|Индивидуальный предприниматель)\s/i.test(name)) return name;
  if (company.entity_type === 'ip') return `Индивидуальный предприниматель ${name}`;
  const form = company.entity_type === 'too' ? 'ТОО' : company.entity_type === 'ao' ? 'АО' : '';
  return form ? `${form} «${name.replace(/^[«"]|[»"]$/g, '')}»` : name;
}

function partyText(input: { kind: CounterpartyKind; name: string; nameKk: string; position: string; signer: string; representative: string;
  positionKk: string; basis: string; basisKk: string }): PartyText {
  const declined = genitiveFullName(input.signer);
  const auto = input.signer.trim() ? [genitivePosition(input.position), declined.text].filter(Boolean).join(' ') : '';
  return {
    kind: input.kind, name: input.name, nameKk: input.nameKk.trim() || organizationNameKk(input.name),
    representative: input.representative.trim() || auto,
    needsManualRepresentative: !input.representative.trim() && Boolean(input.signer.trim()) && declined.gender === null,
    signer: input.signer.trim(),
    positionKk: input.positionKk.trim() || positionKk(input.position),
    basis: input.basis.trim(), basisKk: input.basisKk.trim() || basisKk(input.basis),
  };
}

/** Texts of both parties for the printed contract, with genitive forms and Kazakh defaults filled in. */
export function contractParties(c: Contract, company: ContractRequisites) {
  const ip = company.entity_type === 'ip';
  const name = companyName(company);
  return {
    company: partyText({
      kind: ip ? 'ip' : 'legal', name, nameKk: '',
      position: c.companySignerPosition, signer: ip ? (c.companySigner || company.organization_name || '') : c.companySigner,
      representative: c.companyRepresentative, positionKk: c.companyPositionKk, basis: c.companyBasis, basisKk: c.companyBasisKk,
    }),
    counterparty: partyText({
      kind: c.counterpartyKind, name: c.counterparty, nameKk: c.counterpartyNameKk,
      position: c.counterpartySignerPosition, signer: c.counterpartyKind === 'legal' ? c.counterpartySigner : c.counterpartySigner || c.counterparty.replace(/^(ИП|Индивидуальный предприниматель)\s+/i, ''),
      representative: c.counterpartyRepresentative, positionKk: c.counterpartyPositionKk, basis: c.counterpartyBasis, basisKk: c.counterpartyBasisKk,
    }),
  };
}

export interface LinkedRecord { id: string; date: string; amount: number; status: string; contractId?: string }

const toCents = (value: number) => Number.isFinite(value) ? BigInt(Math.round(value * 100)) : 0n;
const fromCents = (value: bigint) => Number(value) / 100;

export interface ContractExecution {
  records: LinkedRecord[];
  /** Sum of linked sales (contract with a buyer) or expenses (with a supplier). */
  done: number;
  paid: number;
  unpaid: number;
  /** Contract amount minus done; null for a contract without a fixed amount. */
  remaining: number | null;
  /** Share of the contract amount done, percent; null without a fixed amount. */
  percent: number | null;
  overrun: boolean;
  /** Linked records dated outside the contract's term. */
  outsideTerm: number;
}

/** Execution of a contract by the sales (with a buyer) or expenses (with a supplier) linked to it. */
export function contractExecution(contract: Contract, records: readonly LinkedRecord[]): ContractExecution {
  const linked = records.filter(r => r.contractId === contract.id);
  let done = 0n, paid = 0n, outsideTerm = 0;
  for (const record of linked) {
    const amount = toCents(record.amount);
    done += amount;
    if (record.status === 'оплачено') paid += amount;
    const day = isoDay(record.date);
    if (day && (day < contract.startDate || (contract.endDate && day > contract.endDate))) outsideTerm++;
  }
  const total = toCents(contract.amount);
  return {
    records: linked, done: fromCents(done), paid: fromCents(paid), unpaid: fromCents(done - paid),
    remaining: total > 0n ? fromCents(total - done) : null,
    percent: total > 0n ? Number(done * 1000n / total) / 10 : null,
    overrun: total > 0n && done > total,
    outsideTerm,
  };
}

export interface ContractAlert { level: 'danger' | 'warning'; text: string }

const formatMoney = (value: number) => value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₸';

/** Problems worth the owner's attention: expired or expiring term, overrun, operations outside the term. */
export function contractAlerts(contract: Contract, execution: ContractExecution, today = todayIso()): ContractAlert[] {
  const alerts: ContractAlert[] = [];
  if (contract.status === 'active' && contract.endDate) {
    if (contract.endDate < today) {
      alerts.push({ level: 'danger', text: `Срок действия истёк ${isoToDots(contract.endDate)}: продлите договор или отметьте его исполненным.` });
    } else if (contract.endDate <= addDays(today, EXPIRING_DAYS)) {
      alerts.push({ level: 'warning', text: `Срок действия истекает ${isoToDots(contract.endDate)}.` });
    }
  }
  if (execution.overrun && execution.remaining !== null) {
    alerts.push({ level: 'danger', text: `Исполнение превышает сумму договора на ${formatMoney(-execution.remaining)}: оформите дополнительное соглашение.` });
  }
  if (execution.outsideTerm) {
    alerts.push({ level: 'warning', text: `Операций вне срока действия договора: ${execution.outsideTerm}.` });
  }
  if (contract.status === 'draft' && execution.records.length) {
    alerts.push({ level: 'warning', text: 'По черновику уже есть операции: отметьте договор действующим.' });
  }
  if (contract.status === 'terminated' && execution.unpaid > 0) {
    alerts.push({ level: 'warning', text: `Договор расторгнут, но не оплачено ${formatMoney(execution.unpaid)}.` });
  }
  return alerts;
}

/** Contracts a sale (direction sale) or an expense (purchase) can be linked to: not drafts, newest first. */
export function linkableContracts(contracts: readonly Contract[], direction: ContractDirection, currentId?: string): Contract[] {
  return contracts
    .filter(c => c.direction === direction && (c.status === 'active' || c.id === currentId))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export const contractLabel = (c: Pick<Contract, 'number' | 'date' | 'counterparty'>) =>
  `№ ${c.number} от ${isoToDots(c.date)} — ${c.counterparty}`;

// ——— Amount in words ———

const ONES = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const ONES_FEMININE = ['', 'одна', 'две', ...ONES.slice(3)];
const TEENS = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
const SCALES: [string, string, string, boolean][] = [
  ['', '', '', false], ['тысяча', 'тысячи', 'тысяч', true], ['миллион', 'миллиона', 'миллионов', false],
  ['миллиард', 'миллиарда', 'миллиардов', false], ['триллион', 'триллиона', 'триллионов', false],
];

export function plural(n: number, one: string, few: string, many: string) {
  const mod10 = n % 10, mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

/** A whole number from 0 to 999 999 999 999 999 in Russian words. */
export function numberInWords(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0 || value >= 1e15) throw new Error('Число вне поддерживаемого диапазона');
  if (value === 0) return 'ноль';
  const words: string[] = [];
  for (let scale = SCALES.length - 1; scale >= 0; scale--) {
    const triad = Math.floor(value / 1000 ** scale) % 1000;
    if (!triad) continue;
    const [one, few, many, feminine] = SCALES[scale];
    const tens = triad % 100;
    words.push(HUNDREDS[Math.floor(triad / 100)]);
    if (tens >= 10 && tens < 20) words.push(TEENS[tens - 10]);
    else {
      words.push(TENS[Math.floor(tens / 10)]);
      words.push((feminine ? ONES_FEMININE : ONES)[tens % 10]);
    }
    if (scale) words.push(plural(triad, one, few, many));
  }
  return words.filter(Boolean).join(' ');
}

/** «Сто двадцать три тенге 45 тиын». */
export function amountInWords(amount: number): string {
  const total = toCents(amount);
  const tenge = Number(total / 100n);
  const tiyn = Number(total % 100n);
  const text = `${numberInWords(tenge)} тенге ${pad2(tiyn)} тиын`;
  return text[0].toUpperCase() + text.slice(1);
}
