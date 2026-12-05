// Business income taxes by tax regime, Tax Code of the Republic of Kazakhstan in force from 01.01.2026.
// Rates and limits in MRP are the same for every supported year; MRP itself comes from src/lib/taxYears.ts.
// Covered: simplified declaration (910.00), general regime CIT for legal entities and IIT for
// individual entrepreneurs, the special mobile-app regime and the farm regime. Not covered here:
// payroll taxes (see kazakhstanTaxCalculations.ts), the entrepreneur's own social payments,
// VAT, CIT advance payments, loss carry-forward, preferential rates and regional maslikhat decisions
// other than the simplified-declaration rate the user enters.
import { cents, money, roundedRatio, signedCents } from './kazakhstanTaxCalculations';
import { isoDay, taxDeadline } from './dates';
import type { EntityType, TaxRegime } from '@/lib/companyRequisites';
import { defaultTaxYear, draftYearWarning, taxYear } from '@/lib/taxYears';

export const REGIME_PARAMS = {
  simplified: { baseRate: 4, minRate: 2, maxRate: 6, incomeLimitMrp: 600_000 },
  general: { citRate: 20, ipnRate: 10, ipnHighRate: 15, ipnThresholdMrp: 230_000 },
  mobileApp: { socialRate: 4, monthlyLimitMrp: 300, yearlyLimitMrp: 3_600 },
  farm: { ipnRate: 0.5 },
} as const;

export type RegimePeriod =
  | { kind: 'year'; year: number }
  | { kind: 'half'; year: number; index: 1 | 2 }
  | { kind: 'month'; year: number; index: number };

export const MONTHS_RU = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

/** Tax period of each regime: half-year for 910.00, month for the mobile app, otherwise the calendar year. */
export function periodKindFor(regime: TaxRegime): RegimePeriod['kind'] {
  return regime === 'simplified' ? 'half' : regime === 'mobile_app' ? 'month' : 'year';
}

/** The current period of the regime; the last period of a past year or the first one of a future year. */
export function defaultPeriod(regime: TaxRegime, today = new Date(), year = defaultTaxYear(today)): RegimePeriod {
  const kind = periodKindFor(regime);
  const month = today.getFullYear() === year ? today.getMonth() + 1 : today.getFullYear() > year ? 12 : 1;
  if (kind === 'half') return { kind, year, index: month <= 6 ? 1 : 2 };
  if (kind === 'month') return { kind, year, index: month };
  return { kind, year };
}

const pad = (value: number) => String(value).padStart(2, '0');
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Inclusive ISO date bounds of the period and the start of the year for year-to-date limits. */
export function periodBounds(period: RegimePeriod): { from: string; to: string } {
  const y = period.year;
  taxYear(y);
  if (period.kind === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (period.kind === 'half') return period.index === 1 ? { from: `${y}-01-01`, to: `${y}-06-30` } : { from: `${y}-07-01`, to: `${y}-12-31` };
  if (!Number.isInteger(period.index) || period.index < 1 || period.index > 12) throw new Error('Некорректный месяц');
  return { from: `${y}-${pad(period.index)}-01`, to: `${y}-${pad(period.index)}-${pad(lastDay(y, period.index))}` };
}

export function periodLabel(period: RegimePeriod): string {
  if (period.kind === 'year') return `${period.year} год`;
  if (period.kind === 'half') return `${period.index === 1 ? 'I' : 'II'} полугодие ${period.year}`;
  return `${MONTHS_RU[period.index - 1]} ${period.year}`;
}

/** Sums record amounts dated within [from, to]. Records with unreadable dates are counted separately. */
export function sumByDate(records: readonly { date: string; amount: number }[], from: string, to: string) {
  let total = 0n, count = 0, invalid = 0;
  for (const record of records) {
    const day = isoDay(record.date);
    if (!day) { invalid++; continue; }
    if (day < from || day > to) continue;
    total += signedCents(record.amount);
    count++;
  }
  return { total: money(total), count, invalid };
}

/** Income of the year before the period starts, for annual limits. */
export function yearToDateBefore(records: readonly { date: string; amount: number }[], period: RegimePeriod) {
  const { from } = periodBounds(period);
  if (from.endsWith('-01-01')) return 0;
  const start = new Date(from + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - 1);
  return sumByDate(records, `${period.year}-01-01`, start.toISOString().slice(0, 10)).total;
}

export interface RegimeTaxInput {
  regime: TaxRegime;
  entityType: EntityType | null;
  period: RegimePeriod;
  /** Income of the period, tenge with tiyn. */
  income: number;
  /** Deductible expenses of the period; used only by the general regime. */
  expenses?: number;
  /** Simplified declaration rate set by the maslikhat, percent; 4 by default. */
  rate?: number;
  /** Income of the same year before this period, for annual limits. */
  incomeBeforePeriod?: number;
}

export interface RegimeTaxResult {
  taxName: 'ИПН' | 'КПН' | 'Социальные платежи';
  base: number;
  tax: number;
  rateLabel: string;
  rows: [string, string][];
  form: string | null;
  deadlines: [string, string][];
  warnings: string[];
}

const fmt = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatMoney = (value: number) => fmt.format(value) + ' ₸';
const bp = (percent: number) => BigInt(Math.round(percent * 100));
const applyRate = (base: bigint, basisPoints: bigint) => roundedRatio(base * basisPoints, 10000n);

/** Form 910.00 by the 15th and payment by the 25th of the second month after the half-year. */
export function simplifiedDeadlines(year: number, half: 1 | 2): [string, string][] {
  return half === 1
    ? [['Сдать декларацию', taxDeadline(year, 8, 15)], ['Уплатить налог', taxDeadline(year, 8, 25)]]
    : [['Сдать декларацию', taxDeadline(year + 1, 2, 15)], ['Уплатить налог', taxDeadline(year + 1, 2, 25)]];
}

export function calculateRegimeTax(input: RegimeTaxInput): RegimeTaxResult {
  const { regime, entityType, period } = input;
  if (!entityType) throw new Error('Укажите организационно-правовую форму в настройках компании');
  if (periodKindFor(regime) !== period.kind) throw new Error('Период не соответствует налоговому режиму');
  periodBounds(period);
  const year = period.year;
  const mrpValue = taxYear(year).mrp;
  const mrp = (count: number) => BigInt(count) * BigInt(mrpValue) * 100n;
  const isIp = entityType === 'ip';
  const income = cents(input.income);
  const before = cents(input.incomeBeforePeriod ?? 0);
  const draft = draftYearWarning(year);
  const warnings: string[] = draft ? [draft] : [];
  const rows: [string, string][] = [['Доход за период', formatMoney(money(income))]];

  if (regime === 'simplified') {
    const { minRate, maxRate, baseRate, incomeLimitMrp } = REGIME_PARAMS.simplified;
    const rate = input.rate ?? baseRate;
    if (!Number.isFinite(rate) || rate < minRate || rate > maxRate || Math.abs(Math.round(rate * 100) - rate * 100) > 1e-9) {
      throw new Error(`Ставка по упрощённой декларации — от ${minRate}% до ${maxRate}%`);
    }
    const tax = applyRate(income, bp(rate));
    if (before + income > mrp(incomeLimitMrp)) {
      warnings.push(`Доход с начала года превысил ${incomeLimitMrp.toLocaleString('ru-RU')} МРП (${formatMoney(money(mrp(incomeLimitMrp)))}). Режим больше нельзя применять: нужен переход на общеустановленный режим.`);
    }
    if (rate !== baseRate) warnings.push(`Применена ставка ${rate}% вместо базовой ${baseRate}%: проверьте решение маслихата по вашему региону и виду деятельности.`);
    const half = period.kind === 'half' ? period.index : 1;
    return {
      taxName: isIp ? 'ИПН' : 'КПН', base: money(income), tax: money(tax), rateLabel: `${rate}%`,
      rows: [...rows, ['Ставка', `${rate}%`], [isIp ? 'ИПН' : 'КПН', formatMoney(money(tax))]],
      form: '910.00',
      deadlines: simplifiedDeadlines(year, half === 1 ? 1 : 2),
      warnings,
    };
  }

  if (regime === 'general') {
    const expenses = cents(input.expenses ?? 0);
    const taxable = income > expenses ? income - expenses : 0n;
    rows.push(['Расходы к вычету', formatMoney(money(expenses))], ['Налогооблагаемый доход', formatMoney(money(taxable))]);
    if (expenses > income) warnings.push(`Расходы превышают доход на ${formatMoney(money(expenses - income))}: налог не начисляется, убыток учитывается по правилам переноса убытков.`);
    if (isIp) {
      const { ipnRate, ipnHighRate, ipnThresholdMrp } = REGIME_PARAMS.general;
      const threshold = mrp(ipnThresholdMrp);
      const ordinary = taxable < threshold ? taxable : threshold;
      const tax = applyRate(ordinary, bp(ipnRate)) + applyRate(taxable - ordinary, bp(ipnHighRate));
      rows.push([`ИПН ${ipnRate}% (до ${ipnThresholdMrp.toLocaleString('ru-RU')} МРП)`, formatMoney(money(applyRate(ordinary, bp(ipnRate))))]);
      if (taxable > threshold) rows.push([`ИПН ${ipnHighRate}% (свыше порога)`, formatMoney(money(applyRate(taxable - ordinary, bp(ipnHighRate))))]);
      rows.push(['ИПН', formatMoney(money(tax))]);
      return { taxName: 'ИПН', base: money(taxable), tax: money(tax), rateLabel: taxable > threshold ? `${ipnRate}% / ${ipnHighRate}%` : `${ipnRate}%`, rows, form: '220.00', deadlines: [], warnings };
    }
    const { citRate } = REGIME_PARAMS.general;
    const tax = applyRate(taxable, bp(citRate));
    rows.push(['Ставка', `${citRate}%`], ['КПН', formatMoney(money(tax))]);
    return { taxName: 'КПН', base: money(taxable), tax: money(tax), rateLabel: `${citRate}%`, rows, form: '100.00', deadlines: [], warnings };
  }

  if (!isIp) throw new Error('Этот режим применяют только индивидуальные предприниматели');

  if (regime === 'mobile_app') {
    const { socialRate, monthlyLimitMrp, yearlyLimitMrp } = REGIME_PARAMS.mobileApp;
    const tax = applyRate(income, bp(socialRate));
    if (income > mrp(monthlyLimitMrp)) warnings.push(`Доход за месяц превысил ${monthlyLimitMrp} МРП (${formatMoney(money(mrp(monthlyLimitMrp)))}).`);
    if (before + income > mrp(yearlyLimitMrp)) warnings.push(`Доход с начала года превысил ${yearlyLimitMrp.toLocaleString('ru-RU')} МРП (${formatMoney(money(mrp(yearlyLimitMrp)))}).`);
    const month = period.kind === 'month' ? period.index : 12;
    const due = taxDeadline(year, month + 1, 25);
    return {
      taxName: 'Социальные платежи', base: money(income), tax: money(tax), rateLabel: `${socialRate}%`,
      rows: [...rows, ['ИПН', '0 ₸ (ставка 0%)'], [`Социальные платежи ${socialRate}%`, formatMoney(money(tax))]],
      form: null, deadlines: [['Уплатить через приложение', due]], warnings,
    };
  }

  // Farm regime: income from selling own agricultural produce and its processing.
  const { ipnRate } = REGIME_PARAMS.farm;
  const tax = applyRate(income, bp(ipnRate));
  return {
    taxName: 'ИПН', base: money(income), tax: money(tax), rateLabel: `${ipnRate}%`,
    rows: [...rows, ['Ставка', `${ipnRate}%`], ['ИПН', formatMoney(money(tax))]],
    form: 'Декларация КФХ', deadlines: [], warnings: [...warnings, 'В доход включается только реализация сельхозпродукции собственного производства и продуктов её переработки.'],
  };
}
