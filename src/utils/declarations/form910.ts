// Form 910.00 «Декларация для налогоплательщиков, применяющих специальный налоговый режим на основе
// упрощённой декларации» with appendix 910.01, version for 2026 (order of the Minister of Finance
// No. 695 of 12.11.2025, appendix 27). Line codes and fields follow the official blank.
// Amounts on the form are whole tenge. This module is pure: the screen, print and a future
// ISNA JSON export are all built from its result.
import { cents, money, roundedRatio, signedCents } from '../kazakhstanTaxCalculations';
import { isoDay } from '../dates';
import { MONTHS } from '../payroll';
import { simplifiedDeadlines } from '../regimeTaxes';
import { isValidBinIin, isValidOked, type EntityType } from '@/lib/companyRequisites';
import { draftYearWarning, taxYear } from '@/lib/taxYears';

export const FORM_910 = '910.00';

export const DECLARATION_KINDS = {
  initial: 'первоначальная',
  regular: 'очередная',
  additional: 'дополнительная',
  notice: 'по уведомлению',
  liquidation: 'ликвидационная',
} as const;
export type DeclarationKind = keyof typeof DECLARATION_KINDS;
export const DECLARATION_STATUSES = { draft: 'Черновик', submitted: 'Сдана' } as const;
export type DeclarationStatus = keyof typeof DECLARATION_STATUSES;

/** A place of activity in appendix 910.01 (columns B–G; H is its income). */
export interface Place910 {
  ugd: string; city: string; street: string; house: string; flat: string;
  /** Column G, percent: 4 by default, 2–6 by a maslikhat decision. */
  rate: number;
  /** Column H, tenge. null: the income of the half-year from sales (first place only). */
  income: number | null;
}

export interface Data910 {
  noticeNumber: string;
  noticeDate: string;
  /** Field 7: A — keeps accounting records, B — does not (individual entrepreneurs only). */
  keepsAccounting: boolean;
  /** Field 8: A — resident, B — non-resident. */
  resident: boolean;
  currency: string;
  /** Field 10: up to 12 five-digit activity codes (OKED). */
  activities: string[];
  /** Field 11: BIN of the akim's office at the entrepreneur's location, where applicable. */
  akimBin: string;
  places: Place910[];
  /** 910.01.001; null: suggested from payroll after income passed 24 000 MRP. */
  reduction: number | null;
  /** Monthly income the entrepreneur declares for own social payments, months 1–6 of the half-year. */
  ipIncome: number[];
  /** The entrepreneur pays ОПВР for himself (not for those born before 1975). */
  ipEmployerPension: boolean;
  director: string;
  ogdLocation: string;
  ogdResidence: string;
  submitDate: string;
}

export interface Declaration910 {
  id: string;
  form: typeof FORM_910;
  year: number;
  /** Half-year: 1 or 2. */
  period: 1 | 2;
  kind: DeclarationKind;
  status: DeclarationStatus;
  updatedAt: string;
  data: Data910;
}

export const halfLabel = (year: number, period: 1 | 2) => `${period === 1 ? 'I' : 'II'} полугодие ${year}`;
const halfMonths = (period: 1 | 2) => period === 1 ? [0, 1, 2, 3, 4, 5] : [6, 7, 8, 9, 10, 11];

export function emptyData910(company: { director_name?: string | null; oked?: string | null; entity_type?: EntityType | null }, year: number): Data910 {
  return {
    noticeNumber: '', noticeDate: '', keepsAccounting: company.entity_type !== 'ip', resident: true, currency: 'KZT',
    activities: company.oked ? [company.oked] : [], akimBin: '',
    places: [{ ugd: '', city: '', street: '', house: '', flat: '', rate: 4, income: null }],
    reduction: null, ipIncome: Array(6).fill(taxYear(year).mzp), ipEmployerPension: true,
    director: company.director_name ?? '', ogdLocation: '', ogdResidence: '', submitDate: '',
  };
}

/** Whole tenge, half-up (value in tiyn). */
const tenge = (value: bigint) => roundedRatio(value, 100n) * 100n;

export interface SourceSale { date: string; amount: number; vatAmount?: unknown }
export interface SourcePayroll { period: string; status: string; totalSalary: number }

/** Income of each month of the year from sales, net of any VAT. Records with unreadable dates are skipped. */
export function monthlyIncome(sales: readonly SourceSale[], year: number): bigint[] {
  const months = Array<bigint>(12).fill(0n);
  for (const sale of sales) {
    const day = isoDay(sale.date);
    if (!day || !day.startsWith(`${year}-`)) continue;
    const vat = typeof sale.vatAmount === 'number' ? signedCents(sale.vatAmount) : 0n;
    months[Number(day.slice(5, 7)) - 1] += signedCents(sale.amount) - vat;
  }
  return months;
}

/**
 * Suggested 910.01.001 (Tax Code art. 724 p. 1): the employer's expenses on employees' income
 * from the month in which the year's income passed 24 000 MRP, within this half-year.
 * Payroll gross salaries of non-cancelled payrolls are used as those expenses.
 */
export function suggestReduction(sales: readonly SourceSale[], payrolls: readonly SourcePayroll[], year: number, period: 1 | 2) {
  const threshold = 24_000n * BigInt(taxYear(year).mrp) * 100n;
  const income = monthlyIncome(sales, year);
  let total = 0n, fromMonth: number | null = null;
  for (let m = 0; m < 12; m++) { total += income[m]; if (total > threshold) { fromMonth = m; break; } }
  if (fromMonth === null) return { amount: 0, fromMonth: null, threshold: money(threshold) };
  let amount = 0n;
  for (const payroll of payrolls) {
    if (payroll.status === 'Отменено') continue;
    const [name, y] = payroll.period.split(' ');
    const month = MONTHS.indexOf(name);
    if (Number(y) !== year || month < fromMonth || !halfMonths(period).includes(month)) continue;
    amount += cents(payroll.totalSalary);
  }
  return { amount: money(tenge(amount)), fromMonth, threshold: money(threshold) };
}

export interface Line { code: string; label: string; value: number }
export interface AppendixRow {
  n: number; place: Place910;
  /** H, I (percent with one decimal), J, K, L. */
  income: number; share: number; reduction: number; base: number; tax: number;
}
export interface SocialRow { code: string; label: string; months: number[]; total: number }

export interface Result910 {
  header: [string, string][];
  lines: Line[];
  appendix: AppendixRow[];
  appendixReduction: number;
  social: SocialRow[] | null;
  deadlines: [string, string][];
  /** Problems to fix before filing. */
  errors: string[];
  /** Number of fields with values that cannot be stored (not a number, negative, fractions of a tiyn). */
  inputErrors: number;
  warnings: string[];
}

export interface Build910Input {
  declaration: Declaration910;
  company: { bin_iin?: string | null; organization_name?: string | null; entity_type?: EntityType | null };
  /** Income of the half-year from sales, net of VAT. */
  ledgerIncome: number;
  suggestedReduction: number;
}

export function build910({ declaration, company, ledgerIncome, suggestedReduction }: Build910Input): Result910 {
  const { year, period, kind, data } = declaration;
  const params = taxYear(year);
  const errors: string[] = [];
  const warnings: string[] = [];
  const draft = draftYearWarning(year);
  if (draft) warnings.push(draft);
  const isIp = company.entity_type === 'ip';

  if (!company.bin_iin || !isValidBinIin(company.bin_iin)) errors.push('Укажите корректный ИИН/БИН в реквизитах компании.');
  if (!company.organization_name?.trim()) errors.push('Укажите наименование (ФИО предпринимателя) в реквизитах компании.');
  if (!company.entity_type) errors.push('Укажите организационно-правовую форму в реквизитах компании.');
  if (kind === 'notice' && (!data.noticeNumber.trim() || !isoDay(data.noticeDate))) errors.push('Для декларации по уведомлению укажите номер и дату уведомления (поле 6).');
  if (!data.activities.length) errors.push('Укажите хотя бы один вид деятельности (поле 10).');
  if (data.activities.length > 12) errors.push('В поле 10 помещается не более 12 видов деятельности.');
  data.activities.forEach(code => { if (!isValidOked(code)) errors.push(`Вид деятельности «${code}»: нужен пятизначный код ОКЭД.`); });
  if (data.akimBin && !isValidBinIin(data.akimBin)) errors.push('БИН аппарата акима (поле 11) указан неверно.');
  if (!/^\d{4}$/.test(data.ogdLocation)) errors.push('Укажите четырёхзначный код органа госдоходов по месту нахождения.');
  if (data.ogdResidence && !/^\d{4}$/.test(data.ogdResidence)) errors.push('Код органа госдоходов по месту жительства — четыре цифры.');
  if (!data.director.trim()) errors.push('Укажите ФИО руководителя (раздел «Ответственность налогоплательщика»).');
  if (!data.places.length) errors.push('Добавьте хотя бы одно место осуществления деятельности (приложение 910.01).');

  // Invalid amounts are reported as input errors instead of failing the whole form.
  const amount = (value: number | null | undefined, what: string) => {
    try { return tenge(cents(value as number)); } catch { errors.push(`${what}: введите неотрицательную сумму в тенге.`); inputErrors++; return 0n; }
  };
  let inputErrors = 0;
  // Appendix 910.01: H by place, I = H / ΣH, J = 910.01.001 × I, K = H − J, L = K × G.
  const incomes = data.places.map((place, i) => amount(place.income ?? (i === 0 ? ledgerIncome : 0), `Место ${i + 1}, доход (графа H)`));
  const totalIncome = incomes.reduce((a, b) => a + b, 0n);
  let reductionTotal = amount(data.reduction ?? suggestedReduction, '910.01.001');
  if (reductionTotal > totalIncome) {
    warnings.push('Сумма к уменьшению больше дохода: уменьшение ограничено суммой дохода.');
    reductionTotal = totalIncome;
  }
  let allocated = 0n;
  const appendix = data.places.map((place, i): AppendixRow => {
    if (!/^\d{4}$/.test(place.ugd)) errors.push(`Место ${i + 1}: укажите четырёхзначный код УГД (графа B).`);
    if (!place.city.trim() || !place.street.trim() || !place.house.trim()) errors.push(`Место ${i + 1}: укажите населённый пункт, улицу и номер дома (графы C–E).`);
    if (!Number.isFinite(place.rate) || place.rate < 2 || place.rate > 6 || Math.round(place.rate * 100) !== place.rate * 100) {
      errors.push(`Место ${i + 1}: ставка (графа G) — от 2% до 6% с точностью до сотых.`);
    }
    const income = incomes[i];
    const last = i === data.places.length - 1;
    // Shares are exact in the reduction split; the last place takes the rounding remainder.
    const reduction = totalIncome === 0n ? 0n : last ? reductionTotal - allocated : tenge(roundedRatio(reductionTotal * income, totalIncome));
    allocated += reduction;
    const base = income - reduction;
    const rate = BigInt(Math.round((Number.isFinite(place.rate) ? place.rate : 0) * 100));
    const tax = tenge(roundedRatio(base * rate, 10000n));
    const share = totalIncome === 0n ? 0 : Number(roundedRatio(income * 1000n, totalIncome)) / 10;
    return { n: i + 1, place, income: money(income), share, reduction: money(reduction), base: money(base), tax: money(tax) };
  });
  const totalTax = appendix.reduce((sum, row) => sum + cents(row.tax), 0n);

  const firstIncome = data.places[0]?.income;
  if (firstIncome !== null && firstIncome !== undefined && data.places.length === 1 && incomes[0] !== tenge(cents(ledgerIncome))) {
    warnings.push(`Доход введён вручную и отличается от продаж за полугодие (${fmt(ledgerIncome)}).`);
  }
  const limit = 600_000n * BigInt(params.mrp) * 100n;
  if (totalIncome > limit) warnings.push(`Доход превышает 600 000 МРП (${fmt(money(limit))}): упрощённая декларация не применяется.`);

  const lines: Line[] = [
    { code: '910.00.001', label: 'Доход', value: money(totalIncome) },
    { code: '910.00.002', label: 'Сумма, подлежащая уменьшению в соответствии с пунктом 1 статьи 724 Налогового кодекса (на сумму расходов налогоплательщика-работодателя по доходам его работников, начиная с месяца, в котором объект налогообложения превысил 24 000-кратный размер МРП)', value: money(reductionTotal) },
    { code: '910.00.003', label: 'Сумма дохода для исчисления индивидуального (корпоративного) подоходного налога (910.00.001 − 910.00.002)', value: money(totalIncome - reductionTotal) },
    { code: '910.00.004', label: 'Сумма индивидуального (корпоративного) подоходного налога, подлежащего уплате в бюджет', value: money(totalTax) },
  ];

  let social: SocialRow[] | null = null;
  if (isIp) {
    const mzp = BigInt(params.mzp) * 100n;
    const rows = { so: [] as bigint[], soTax: [] as bigint[], opvBase: [] as bigint[], opv: [] as bigint[], opvr: [] as bigint[], osms: [] as bigint[] };
    data.ipIncome.slice(0, 6).forEach((value, m) => {
      const declared = amount(value, `Соцплатежи ИП, месяц ${m + 1}`);
      if (declared < mzp) errors.push(`Соцплатежи ИП, месяц ${m + 1}: заявленный доход не может быть меньше 1 МЗП (${fmt(params.mzp)}).`);
      const opvBase = declared < 50n * mzp ? declared : 50n * mzp;
      const opv = tenge(roundedRatio(opvBase, 10n));
      // Own social contributions: declared income within 1–7 MZP, without deducting ОПВ.
      const soBase = declared < mzp ? mzp : declared > 7n * mzp ? 7n * mzp : declared;
      const opvrBase = declared < mzp ? mzp : opvBase;
      rows.so.push(soBase);
      rows.soTax.push(tenge(roundedRatio(soBase * 5n, 100n)));
      rows.opvBase.push(opvBase);
      rows.opv.push(opv);
      rows.opvr.push(data.ipEmployerPension ? tenge(roundedRatio(opvrBase * BigInt(params.employerPensionPermille), 1000n)) : 0n);
      rows.osms.push(tenge(roundedRatio(mzp * 14n * 5n, 1000n))); // 5% of 1.4 MZP
    });
    const row = (code: string, label: string, values: bigint[]): SocialRow =>
      ({ code, label, months: values.map(money), total: money(values.reduce((a, b) => a + b, 0n)) });
    social = [
      row('910.00.005', 'Доход для исчисления социальных отчислений', rows.so),
      row('910.00.006', 'Сумма социальных отчислений, к уплате', rows.soTax),
      row('910.00.007', 'Доход для исчисления обязательных пенсионных взносов и обязательных пенсионных взносов работодателя', rows.opvBase),
      row('910.00.008', 'Сумма обязательных пенсионных взносов, к уплате', rows.opv),
      row('910.00.009', 'Сумма обязательных пенсионных взносов работодателя, к уплате', rows.opvr),
      row('910.00.010', 'Сумма взносов на обязательное социальное медицинское страхование, к уплате', rows.osms),
    ];
  }

  const header: [string, string][] = [
    ['1. ИИН (БИН)', company.bin_iin ?? ''],
    ['2. Наименование (ФИО)', company.organization_name ?? ''],
    ['3. Налоговый период', `полугодие ${period}, год ${year}`],
    ['4. Организационно-правовая форма', isIp ? 'индивидуальный предприниматель' : company.entity_type ? 'юридическое лицо' : ''],
    ['5. Вид декларации', DECLARATION_KINDS[kind]],
    ...(kind === 'notice' ? [['6. Номер и дата уведомления', `${data.noticeNumber} от ${data.noticeDate.split('-').reverse().join('.')}`] as [string, string]] : []),
    ['7. Отдельная категория', data.keepsAccounting ? 'A — ведёт бухгалтерский учёт' : 'B — не ведёт бухгалтерский учёт'],
    ['8. Признак резидентства', data.resident ? 'A — резидент Республики Казахстан' : 'B — нерезидент Республики Казахстан'],
    ['9. Код валюты', data.currency],
    ['10. Виды деятельности', data.activities.map((code, i) => `${String.fromCharCode(65 + i)} ${code}`).join(', ')],
    ...(data.akimBin ? [['11. БИН аппарата акима', data.akimBin] as [string, string]] : []),
    ['12. Представленное приложение', '910.01'],
  ];
  if (!isIp && !data.keepsAccounting) warnings.push('Признак «не ведёт бухгалтерский учёт» (поле 7 B) отмечают только индивидуальные предприниматели.');

  return { header, lines, appendix, appendixReduction: money(reductionTotal), social, deadlines: simplifiedDeadlines(year, period), errors, warnings, inputErrors };
}

const fmtNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const fmt = (value: number) => fmtNumber.format(value) + ' ₸';
export const formatTenge = fmt;

/** Half-year income from sales, net of VAT, whole tenge. */
export function halfYearIncome(sales: readonly SourceSale[], year: number, period: 1 | 2) {
  const months = monthlyIncome(sales, year);
  return money(halfMonths(period).reduce((sum, m) => sum + months[m], 0n));
}

