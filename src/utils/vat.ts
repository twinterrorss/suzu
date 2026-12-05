// VAT under the Tax Code of the Republic of Kazakhstan in force from 01.01.2026 (section on VAT, art. 461–506).
// Amounts of sales, expenses and invoices include VAT; the VAT part is extracted as amount × rate / (100 + rate).
// Covered: output VAT by rate, input VAT entered on expenses, the quarterly result for form 300.00,
// and the 10 000 MRP registration threshold. Not covered: import VAT, proportional offset for mixed
// turnover, additional offset, VAT refund procedures, the ESF offset mark and the cash limit check.
// The same rate set and VAT formula are enforced in PostgreSQL (see the vat migration).
import { cents, money, roundedRatio, signedCents } from './kazakhstanTaxCalculations';
import { isoDay, taxDeadline } from './dates';
import { defaultTaxYear, draftYearWarning, taxYear } from '@/lib/taxYears';
import { vatThreshold } from '@/lib/companyRequisites';

export const VAT_RATES = ['16', '10', '5', '0', 'none'] as const;
export type VatRate = typeof VAT_RATES[number];

export const VAT_RATE_LABELS: Record<VatRate, string> = {
  '16': 'НДС 16%',
  '10': 'НДС 10% — периодические издания; лекарства и медизделия с 2027 года',
  '5': 'НДС 5% — лекарства, медизделия и медуслуги по перечню (2026 год)',
  '0': 'НДС 0% — экспорт, международные перевозки',
  none: 'Без НДС',
};
export const VAT_RATE_SHORT: Record<VatRate, string> = { '16': '16%', '10': '10%', '5': '5%', '0': '0%', none: 'Без НДС' };

export interface VatFields { vatRate?: VatRate; vatAmount?: number }

export const isVatRate = (value: unknown): value is VatRate => typeof value === 'string' && (VAT_RATES as readonly string[]).includes(value);

/** VAT included in a gross amount, rounded half-up to a tiyn. */
export function vatFromGross(amount: number, rate: VatRate): number {
  const gross = cents(amount);
  if (rate === 'none' || rate === '0') return 0;
  const percent = BigInt(rate);
  return money(roundedRatio(gross * percent, 100n + percent));
}

/** The record with VAT fields recalculated from its amount. */
export function withVat<T extends { amount: number }>(record: T, rate: VatRate): T & Required<VatFields> {
  return { ...record, vatRate: rate, vatAmount: vatFromGross(record.amount, rate) };
}

/** A rate that cannot be used on this date; null when the rate is allowed. */
export function vatRateError(rate: VatRate, year: number): string | null {
  if (rate === '5' && year !== 2026) return 'Ставка 5% действует только в 2026 году; с 2027 года для лекарств и медизделий применяется 10%.';
  return null;
}

/** Default rate for a new document: 16% for a VAT payer, otherwise without VAT. */
export const defaultVatRate = (vatPayer: boolean | null | undefined): VatRate => vatPayer ? '16' : 'none';

export interface VatQuarter { year: number; quarter: 1 | 2 | 3 | 4 }

export function defaultQuarter(today = new Date(), year = defaultTaxYear(today)): VatQuarter {
  const month = today.getFullYear() === year ? today.getMonth() : today.getFullYear() > year ? 11 : 0;
  return { year, quarter: (Math.floor(month / 3) + 1) as VatQuarter['quarter'] };
}

export function quarterBounds({ year, quarter }: VatQuarter) {
  taxYear(year);
  if (![1, 2, 3, 4].includes(quarter)) throw new Error('Некорректный квартал');
  const first = (quarter - 1) * 3 + 1;
  const last = first + 2;
  const lastDay = new Date(Date.UTC(year, last, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return { from: `${year}-${pad(first)}-01`, to: `${year}-${pad(last)}-${pad(lastDay)}` };
}

export const quarterLabel = ({ year, quarter }: VatQuarter) => `${['I', 'II', 'III', 'IV'][quarter - 1]} квартал ${year}`;

/** Form 300.00 by the 15th and payment by the 25th of the second month after the quarter (art. 505, 506). */
export function vatDeadlines({ year, quarter }: VatQuarter): [string, string][] {
  const month = quarter * 3 + 2;
  return [['Сдать декларацию 300.00', taxDeadline(year, month, 15)], ['Уплатить НДС', taxDeadline(year, month, 25)]];
}

/**
 * A sale or an expense. An expense with `importVat` is VAT paid on import (at customs or for goods from the
 * EAEU): the whole amount is VAT that goes to offset in 300.00.016, `customsValue` is its base; it has no rate.
 */
export interface VatSourceRecord { date: string; amount: number; vatRate?: unknown; vatAmount?: unknown; importVat?: unknown; customsValue?: unknown }
export interface VatTotals {
  byRate: Record<VatRate, { gross: number; vat: number; count: number }>;
  vat: number;
  /** Records in the period saved before VAT fields existed: not included in the totals. */
  missing: number;
  /** Records whose date cannot be read: not included anywhere. */
  invalidDates: number;
  /** VAT paid on import and its base (300.00.016), not part of byRate and vat. */
  importVat: number;
  importBase: number;
}

/** Sums gross amounts and VAT by rate for records dated within [from, to]. */
export function summarizeVat(records: readonly VatSourceRecord[], from: string, to: string): VatTotals {
  const sums = Object.fromEntries(VAT_RATES.map(rate => [rate, { gross: 0n, vat: 0n, count: 0 }])) as Record<VatRate, { gross: bigint; vat: bigint; count: number }>;
  let missing = 0, invalidDates = 0, importVat = 0n, importBase = 0n;
  for (const record of records) {
    const day = isoDay(record.date);
    if (!day) { invalidDates++; continue; }
    if (day < from || day > to) continue;
    if (record.importVat === true) {
      importVat += signedCents(record.amount);
      importBase += typeof record.customsValue === 'number' ? signedCents(record.customsValue) : 0n;
      continue;
    }
    if (!isVatRate(record.vatRate) || typeof record.vatAmount !== 'number') { missing++; continue; }
    const sum = sums[record.vatRate];
    sum.gross += signedCents(record.amount);
    sum.vat += signedCents(record.vatAmount);
    sum.count++;
  }
  const byRate = Object.fromEntries(VAT_RATES.map(rate => [rate, { gross: money(sums[rate].gross), vat: money(sums[rate].vat), count: sums[rate].count }])) as VatTotals['byRate'];
  return { byRate, vat: money(VAT_RATES.reduce((total, rate) => total + sums[rate].vat, 0n)), missing, invalidDates, importVat: money(importVat), importBase: money(importBase) };
}

export interface VatReturnResult {
  outputVat: number;
  inputVat: number;
  /** VAT payable for the quarter; 0 when input VAT exceeds output VAT. */
  payable: number;
  /** Input VAT above output VAT for the quarter. */
  excess: number;
  rows: [string, string][];
  deadlines: [string, string][];
  warnings: string[];
}

const fmt = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatMoney = (value: number) => fmt.format(value) + ' ₸';

/** Quarterly VAT: output VAT on sales less input VAT accepted for offset. */
export function calculateVatReturn(input: { period: VatQuarter; sales: VatTotals; inputVat: number }): VatReturnResult {
  quarterBounds(input.period);
  const output = signedCents(input.sales.vat);
  const credit = cents(input.inputVat);
  const rows: [string, string][] = [];
  for (const rate of VAT_RATES) {
    const { gross, vat, count } = input.sales.byRate[rate];
    if (!count) continue;
    const base = money(signedCents(gross) - signedCents(vat));
    rows.push([rate === 'none' ? 'Оборот без НДС (освобождённый)' : `Облагаемый оборот ${VAT_RATE_SHORT[rate]}, без НДС`, formatMoney(base)]);
  }
  rows.push(['НДС начисленный', formatMoney(money(output))], ['НДС в зачёт', formatMoney(money(credit))]);
  const payable = output > credit ? output - credit : 0n;
  const excess = credit > output ? credit - output : 0n;
  rows.push(excess ? ['Превышение НДС в зачёт', formatMoney(money(excess))] : ['НДС к уплате', formatMoney(money(payable))]);
  const warnings: string[] = [];
  const draft = draftYearWarning(input.period.year);
  if (draft) warnings.push(draft);
  if (input.sales.missing) warnings.push(`Продаж без указанной ставки НДС за квартал: ${input.sales.missing}. Они не учтены — откройте их и выберите ставку.`);
  if (input.sales.invalidDates) warnings.push(`Продаж с нераспознанной датой: ${input.sales.invalidDates}. Они не учтены.`);
  if (excess) warnings.push('Превышение НДС в зачёт над начисленным налогом не уплачивается. Как его учесть (перенос в следующие периоды или возврат), уточните у бухгалтера по ст. 502 и главе о возврате НДС.');
  return { outputVat: money(output), inputVat: money(credit), payable: money(payable), excess: money(excess), rows, deadlines: vatDeadlines(input.period), warnings };
}

/** Records with the VAT part removed from the amount when `exclude` is set (records without VAT data stay as they are). */
export function netOfVat<T extends VatSourceRecord>(records: readonly T[], exclude: boolean): T[] {
  if (!exclude) return [...records];
  // A return has negative VAT (see lib/returns): it is removed the same way. Import VAT is VAT as a whole.
  return records.map(record => record.importVat === true ? { ...record, amount: 0 }
    : typeof record.vatAmount === 'number' && record.vatAmount !== 0
    ? { ...record, amount: money(signedCents(record.amount) - signedCents(record.vatAmount)) } : record);
}

/** Turnover of the calendar year without VAT up to and including a date, for the registration threshold. */
export function yearTurnover(records: readonly VatSourceRecord[], year: number, upTo = `${year}-12-31`) {
  let total = 0n;
  for (const record of records) {
    const day = isoDay(record.date);
    if (!day || day < `${year}-01-01` || day > upTo) continue;
    const vat = typeof record.vatAmount === 'number' ? signedCents(record.vatAmount) : 0n;
    total += signedCents(record.amount) - vat;
  }
  const threshold = vatThreshold(year);
  return { turnover: money(total), threshold, exceeded: total > cents(threshold) };
}
