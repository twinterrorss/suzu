// Standard resident employee, full month, general-regime legal entity, 2026.
// Supported scope and accountant acceptance cases: docs/ACCOUNTANT_REVIEW.md.
export const TAX_YEAR = 2026;
// At 10^12 KZT, Number's spacing stays far below 0.01 and integer tiyn remain
// exactly representable. Keep this implementation limit aligned with SQL.
export const MAX_MONEY = 1_000_000_000_000;
export const TAX_RATES = {
  PENSION_RATE: 0.10, INCOME_TAX_RATE: 0.10, SOCIAL_TAX_RATE: 0.06,
  SOCIAL_CONTRIBUTIONS_RATE: 0.05, OSMS_RATE: 0.02, MIN_WAGE: 85000,
  MRP: 4325, MAX_PENSION_BASE: 4250000,
};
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
  if ((input.year ?? TAX_YEAR) !== TAX_YEAR) throw new Error('Поддерживается расчёт за 2026 год');
  if (input.hasDisability) throw new Error('Льготные категории требуют отдельного расчёта');
  const salary = cents(grossSalary);
  const prior = cents(taxableIncomeYearToDate);
  const pension = roundedRatio(min(salary, 425000000n), 10n);
  const medical = roundedRatio(min(salary, 170000000n) * 2n, 100n);
  const taxable = max(0n, salary - pension - medical - (applyBasicDeduction ? 12975000n : 0n));
  if (prior + taxable > 100000000000000n) throw new Error('Накопленный доход превышает поддерживаемый предел');
  const ordinary = min(taxable, max(0n, 3676250000n - prior));
  const incomeTax = roundedRatio(ordinary * 10n + (taxable - ordinary) * 15n, 100n);
  const social = salary === 0n ? 0n : roundedRatio(min(max(salary - pension, 8500000n), 59500000n) * 5n, 100n);
  const socialTax = salary === 0n ? 0n : roundedRatio(max(salary - pension - medical, 6055000n) * 6n, 100n);
  const employerMedical = roundedRatio(min(salary, 340000000n) * 3n, 100n);
  const employerPension = salary === 0n || !employerPensionEligible ? 0n : roundedRatio(min(max(salary, 8500000n), 425000000n) * 35n, 1000n);
  const deductions = pension + incomeTax + medical;
  return {
    grossSalary, pensionContribution: money(pension), incomeTax: money(incomeTax),
    socialTax: money(socialTax), socialContributions: money(social), osmsContribution: money(medical),
    employerOsms: money(employerMedical), employerPension: money(employerPension),
    totalDeductions: money(deductions), netSalary: money(salary - deductions),
    taxableIncome: money(taxable), year: TAX_YEAR,
  };
}
