// Standard resident employee, full month, general-regime legal entity.
// Year-dependent MRP, MZP and the employer pension rate: src/lib/taxYears.ts.
// Supported scope and accountant acceptance cases: docs/ACCOUNTANT_REVIEW.md.
import { taxYear } from '@/lib/taxYears';

/** Year assumed for inputs saved before calculations became year-aware. */
export const LEGACY_TAX_YEAR = 2026;
// At 10^12 KZT, Number's spacing stays far below 0.01 and integer tiyn remain
// exactly representable. Keep this implementation limit aligned with SQL.
export const MAX_MONEY = 1_000_000_000_000;
export interface TaxCalculationInput {
  grossSalary: number;
  year?: number;
  applyBasicDeduction?: boolean;
  taxableIncomeYearToDate?: number;
  employerPensionEligible?: boolean;
  hasDisability?: boolean;
}
export interface TaxCalculationResult {
  grossSalary: number; pensionContribution: number; incomeTax: number;
  socialTax: number; socialContributions: number; osmsContribution: number;
  employerOsms: number; employerPension: number; totalDeductions: number;
  netSalary: number; taxableIncome: number; year: number;
}

// Integer tiyn arithmetic matches PostgreSQL NUMERIC, including exact half-tiyn
// rounding. Binary float multiplication can otherwise change the result by 0.01.
export function cents(value: number): bigint {
  if (!Number.isFinite(value) || value < 0 || value > MAX_MONEY || Number(value.toFixed(2)) !== value) {
    throw new Error('Доход должен быть неотрицательной суммой с точностью до тиына');
  }
  return BigInt(value.toFixed(2).replace('.', ''));
}
/** Tiyn of an amount that may be negative: records of sales and expenses where a return counts with a minus (lib/returns). */
export function signedCents(value: number): bigint {
  return value < 0 ? -cents(-value) : cents(value);
}
export const money = (value: bigint) => Number(value) / 100;
const min = (a: bigint, b: bigint) => a < b ? a : b;
const max = (a: bigint, b: bigint) => a > b ? a : b;
export const roundedRatio = (numerator: bigint, denominator: bigint) => (numerator + denominator / 2n) / denominator;
export const sumMoney = (values: readonly number[]) => {
  const total = values.reduce((sum, value) => sum + cents(value), 0n);
  if (total > 100000000000000n) throw new Error('Итоговая сумма превышает поддерживаемый предел');
  return money(total);
};

export function calculateKazakhstanTaxes(input: TaxCalculationInput): TaxCalculationResult {
  const {grossSalary, applyBasicDeduction = true, taxableIncomeYearToDate = 0, employerPensionEligible = true} = input;
  const year = input.year ?? LEGACY_TAX_YEAR;
  const params = taxYear(year);
  if (input.hasDisability) throw new Error('Льготные категории требуют отдельного расчёта');
  const salary = cents(grossSalary);
  const prior = cents(taxableIncomeYearToDate);
  const mrp = BigInt(params.mrp) * 100n;
  const mzp = BigInt(params.mzp) * 100n;
  // ОПВ 10% up to 50 MZP; ВОСМС 2% up to 20 MZP; basic deduction 30 MRP.
  const pension = roundedRatio(min(salary, 50n * mzp), 10n);
  const medical = roundedRatio(min(salary, 20n * mzp) * 2n, 100n);
  const taxable = max(0n, salary - pension - medical - (applyBasicDeduction ? 30n * mrp : 0n));
  if (prior + taxable > 100000000000000n) throw new Error('Накопленный доход превышает поддерживаемый предел');
  // ИПН 10% up to 8 500 MRP of the year's income, 15% above.
  const ordinary = min(taxable, max(0n, 8500n * mrp - prior));
  const incomeTax = roundedRatio(ordinary * 10n + (taxable - ordinary) * 15n, 100n);
  // СО 5% of income less ОПВ within 1–7 MZP; СН 6% with a 14 MRP minimum base.
  const social = salary === 0n ? 0n : roundedRatio(min(max(salary - pension, mzp), 7n * mzp) * 5n, 100n);
  const socialTax = salary === 0n ? 0n : roundedRatio(max(salary - pension - medical, 14n * mrp) * 6n, 100n);
  // ООСМС 3% up to 40 MZP; ОПВР within 1–50 MZP at the year's rate.
  const employerMedical = roundedRatio(min(salary, 40n * mzp) * 3n, 100n);
  const employerPension = salary === 0n || !employerPensionEligible ? 0n
    : roundedRatio(min(max(salary, mzp), 50n * mzp) * BigInt(params.employerPensionPermille), 1000n);
  const deductions = pension + incomeTax + medical;
  return {
    grossSalary, pensionContribution: money(pension), incomeTax: money(incomeTax),
    socialTax: money(socialTax), socialContributions: money(social), osmsContribution: money(medical),
    employerOsms: money(employerMedical), employerPension: money(employerPension),
    totalDeductions: money(deductions), netSalary: money(salary - deductions),
    taxableIncome: money(taxable), year,
  };
}
