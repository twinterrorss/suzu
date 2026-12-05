// Form 100.00 «Декларация по корпоративному подоходному налогу» with appendix 100.01, 2026 version
// (order of the Minister of Finance No. 695). Annual, for legal entities on the general regime.
// From the ledger: income from sales without VAT (100.01.001 I), purchases from expenses without
// offset VAT (100.01.022 III), payroll and employer contributions (100.01.035) and social tax
// (100.01.037). Other lines are entered by hand; lines this app cannot know are zero.
import { cents, money, signedCents } from '../kazakhstanTaxCalculations';
import { isoDay, taxDeadline } from '../dates';
import type { PayrollRecord } from '../payroll';
import { draftYearWarning } from '@/lib/taxYears';
import { payrollByMonth } from './payrollSources';
import {
  amountCell, amountReader, commonErrors, commonHeader, emptyCommon, sum, tenge,
  type CommonData, type Company, type Declaration, type FormResult, type FormRow,
} from './common';

export interface Data100 extends CommonData {
  /** Overrides of ledger-based lines; null — from the ledger. */
  salesIncome: number | null;
  purchases: number | null;
  payrollExpenses: number | null;
  taxes: number | null;
  otherIncome: number;
  inventoryStart: number;
  inventoryEnd: number;
  depreciation: number;
  otherDeductions: number;
  /** 100.01.052: losses carried from previous periods. */
  carriedLosses: number;
  /** 100.01.057 III: CIT withheld at source in the period. */
  withheld: number;
  /** 100.01.058: reduction of CIT. */
  reduction: number;
}
export type Declaration100 = Declaration<'100.00', Data100>;

export const emptyData100 = (company: Company): Data100 => ({
  ...emptyCommon(company), salesIncome: null, purchases: null, payrollExpenses: null, taxes: null,
  otherIncome: 0, inventoryStart: 0, inventoryEnd: 0, depreciation: 0, otherDeductions: 0, carriedLosses: 0, withheld: 0, reduction: 0,
});

export const CIT_RATE = 20;

interface Source { date: string; amount: number; vatAmount?: unknown; importVat?: unknown }
/** Sum of amounts dated in the year; with `withoutVat` the VAT part is excluded. */
function yearTotal(records: readonly Source[], year: number, withoutVat: boolean): bigint {
  let total = 0n;
  for (const record of records) {
    const day = isoDay(record.date);
    if (!day?.startsWith(`${year}-`)) continue;
    // Import VAT taken to offset is not an expense.
    if (withoutVat && record.importVat === true) continue;
    const vat = withoutVat && typeof record.vatAmount === 'number' ? signedCents(record.vatAmount) : 0n;
    total += signedCents(record.amount) - vat;
  }
  return tenge(total);
}

export function ledger100(input: { year: number; vatPayer: boolean; sales: readonly Source[]; expenses: readonly Source[]; payrolls: readonly PayrollRecord[] }) {
  const { months } = payrollByMonth(input.payrolls, input.year);
  const total = (f: (m: (typeof months)[number]) => bigint) => tenge(sum(months.map(f)));
  return {
    // Sales income is always without VAT; purchases lose only VAT a payer takes to offset.
    salesIncome: yearTotal(input.sales, input.year, true),
    purchases: yearTotal(input.expenses, input.year, input.vatPayer),
    payrollExpenses: total(m => m.gross + m.so + m.oosms + m.opvr),
    taxes: total(m => m.socialTax),
  };
}

export function build100(input: { declaration: Declaration100; company: Company; ledger: ReturnType<typeof ledger100> }): FormResult {
  const { declaration, company, ledger } = input;
  const { year, kind, data } = declaration;
  const errors = commonErrors(company, data, kind);
  const warnings: string[] = [];
  const draft = draftYearWarning(year);
  if (draft) warnings.push(draft);
  if (company.entity_type === 'ip') errors.push('Индивидуальный предприниматель сдаёт не 100.00, а декларацию по ИПН 220.00.');
  if (company.tax_regime && company.tax_regime !== 'general') warnings.push('Форму 100.00 сдают юридические лица на общеустановленном режиме; в реквизитах указан другой режим.');
  const reader = amountReader(errors);
  const read = reader.read;
  const pick = (value: number | null, fallback: bigint, what: string) => value === null ? fallback : read(value, what);

  const salesIncome = pick(data.salesIncome, ledger.salesIncome, '100.01.001 I');
  const otherIncome = read(data.otherIncome, '100.01.019');
  const totalIncome = salesIncome + otherIncome;
  const inventoryStart = read(data.inventoryStart, '100.01.022 I');
  const inventoryEnd = read(data.inventoryEnd, '100.01.022 II');
  const purchases = pick(data.purchases, ledger.purchases, '100.01.022 III');
  const cost = inventoryStart - inventoryEnd + purchases;
  const payroll = pick(data.payrollExpenses, ledger.payrollExpenses, '100.01.035');
  const taxes = pick(data.taxes, ledger.taxes, '100.01.037');
  const depreciation = read(data.depreciation, '100.01.039');
  const otherDeductions = read(data.otherDeductions, '100.01.042');
  const deductions = cost + payroll + taxes + depreciation + otherDeductions;
  if (cost < 0n) warnings.push('Себестоимость (100.01.022) получилась отрицательной: проверьте остатки запасов.');
  const difference = totalIncome - deductions;
  const taxable = difference > 0n ? difference : 0n;
  const loss = difference < 0n ? -difference : 0n;
  const reducedTaxable = taxable; // 100.01.050 is not used here
  const carried = read(data.carriedLosses, '100.01.052');
  const afterLosses = reducedTaxable > carried ? reducedTaxable - carried : 0n;
  // Loss to carry forward: this year's loss plus carried losses not used against this year's income.
  const lossToCarry = loss + (carried > reducedTaxable ? carried - reducedTaxable : 0n);
  const citBeforeCredits = tenge(afterLosses * BigInt(CIT_RATE) / 100n);
  const withheld = read(data.withheld, '100.01.057 III');
  const cit = citBeforeCredits > withheld ? citBeforeCredits - withheld : 0n;
  const reduction = read(data.reduction, '100.01.058');
  const total = cit > reduction ? cit - reduction : 0n;
  if (reduction > cit) warnings.push('Уменьшение КПН (100.01.058) больше исчисленного налога.');

  const row = (code: string, label: string, value: bigint | null, negative = false): FormRow =>
    ({ code, label, cells: [value === null ? null : negative && value > 0n ? { amount: -money(value) } : amountCell(value)] });
  const columns = ['Сумма'];
  const sections = [
    { title: 'Декларация 100.00. Налоговое обязательство', columns, rows: [
      row('100.00.001', 'Итоговая сумма исчисленного КПН (итоговая сумма строк 100.01.061)', total),
      row('100.00.002', 'КПН на чистый доход (итоговая сумма строк 100.01.063)', 0n),
    ] },
    { title: 'Приложение 100.01. Доходы', columns, rows: [
      row('100.01.001', 'Доход от реализации', salesIncome),
      row('100.01.001 I', 'доход от реализации товаров, работ, услуг', salesIncome),
      row('100.01.019', 'Доходы, не предусмотренные в строках 100.01.001–100.01.018', otherIncome),
      row('100.01.021', 'Совокупный годовой доход с учётом уменьшения и корректировок', totalIncome),
    ] },
    { title: 'Приложение 100.01. Вычеты', columns, rows: [
      row('100.01.022', 'Себестоимость реализованных товаров, стоимость приобретённых работ, услуг (I − II + III)', cost),
      row('100.01.022 I', 'балансовая стоимость запасов на начало налогового периода', inventoryStart),
      row('100.01.022 II', 'балансовая стоимость запасов на конец налогового периода', inventoryEnd),
      row('100.01.022 III', 'стоимость приобретённых запасов, работ и услуг', purchases),
      row('100.01.035', 'Вычет по расходам по начисленным доходам работников и отдельным расходам работодателя', payroll),
      row('100.01.037', 'Вычет налогов и платежей в бюджет', taxes),
      row('100.01.039', 'Вычет по фиксированным активам', depreciation),
      row('100.01.042', 'Другие вычеты', otherDeductions),
      row('100.01.043', 'Итоговая сумма вычетов', deductions),
      row('100.01.044', 'Всего вычетов с учётом корректировки', deductions),
    ] },
    { title: 'Приложение 100.01. Налогооблагаемый доход и расчёт КПН', columns, rows: [
      row('100.01.045', 'Налогооблагаемый доход (100.01.021 − 100.01.044)', taxable),
      row('100.01.046', 'Убыток (100.01.021 − 100.01.044)', loss, true),
      row('100.01.051', 'Налогооблагаемый доход с учётом уменьшения', reducedTaxable),
      row('100.01.052', 'Убытки, перенесённые из предыдущих налоговых периодов', carried),
      row('100.01.053', 'Убыток, подлежащий переносу', lossToCarry),
      row('100.01.054', 'Налогооблагаемый доход с учётом перенесённых убытков', afterLosses),
      { code: '100.01.055', label: 'Ставка КПН', cells: [{ percent: CIT_RATE }] },
      row('100.01.056', 'Сумма КПН с налогооблагаемого дохода (100.01.054 × 100.01.055)', citBeforeCredits),
      row('100.01.057', 'Исчисленная сумма КПН за налоговый период', cit),
      row('100.01.057 III', 'КПН, удержанный у источника выплаты в налоговом периоде', withheld),
      row('100.01.058', 'Сумма уменьшения КПН', reduction),
      row('100.01.061', 'Итоговая сумма исчисленного КПН (100.01.057 − 100.01.058 + 100.01.060)', total),
    ] },
  ];
  warnings.push('Строки вычетов по зарплате (100.01.035) и налогам (100.01.037) заполнены по ведомостям: зарплата и взносы работодателя — в 035, социальный налог — в 037. Сверьте разнесение с бухгалтером.');
  const header: [string, string][] = [
    ...commonHeader(company, '100.00', year, 1, kind, data),
    ['Признак резидентства', data.resident ? 'A — резидент РК' : 'B — нерезидент РК'],
    ['Представленные приложения', '100.01'],
  ];
  return {
    title: 'Декларация по корпоративному подоходному налогу — форма 100.00', header, sections,
    summary: [['КПН к уплате за год', money(total)]],
    deadlines: [['Сдать декларацию 100.00', taxDeadline(year + 1, 3, 31)], ['Уплатить КПН', taxDeadline(year + 1, 4, 10)]],
    errors, warnings, inputErrors: reader.inputErrors,
  };
}
