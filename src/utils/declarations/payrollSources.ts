// Monthly payroll totals for declarations 200.00 and 100.00, recomputed from saved payrolls
// with the same year-to-date income as the payroll page (src/utils/payroll.ts).
// Cancelled payrolls are left out. All values are in tiyn.
import { calculateKazakhstanTaxes, cents } from '../kazakhstanTaxCalculations';
import { parsePayrollPeriod, payrollOrder, type PayrollRecord } from '../payroll';
import { taxYear } from '@/lib/taxYears';

export interface MonthPayroll {
  employees: number;
  gross: bigint; paidGross: bigint; taxable: bigint;
  ipn: bigint; opv: bigint; vosms: bigint;
  socialTax: bigint; so: bigint; oosms: bigint; opvr: bigint;
  opvBase: bigint; vosmsBase: bigint; oosmsBase: bigint; soBase: bigint; socialTaxBase: bigint; opvrBase: bigint;
}

const empty = (): MonthPayroll => ({
  employees: 0, gross: 0n, paidGross: 0n, taxable: 0n, ipn: 0n, opv: 0n, vosms: 0n, socialTax: 0n, so: 0n, oosms: 0n, opvr: 0n,
  opvBase: 0n, vosmsBase: 0n, oosmsBase: 0n, soBase: 0n, socialTaxBase: 0n, opvrBase: 0n,
});
const min = (a: bigint, b: bigint) => a < b ? a : b;
const max = (a: bigint, b: bigint) => a > b ? a : b;

/** Twelve months of the year; `skipped` counts payrolls whose period cannot be read. */
export function payrollByMonth(records: readonly PayrollRecord[], year: number): { months: MonthPayroll[]; skipped: number } {
  const months = Array.from({ length: 12 }, empty);
  const { mrp: mrpValue, mzp: mzpValue } = taxYear(year);
  const mrp = BigInt(mrpValue) * 100n, mzp = BigInt(mzpValue) * 100n;
  const income = new Map<string, bigint>();
  let skipped = 0;
  const readable = records.filter(record => { try { parsePayrollPeriod(record.period); return true; } catch { skipped++; return false; } });
  for (const record of [...readable].sort((a, b) => payrollOrder(a.period) - payrollOrder(b.period))) {
    const period = parsePayrollPeriod(record.period);
    if (period.year !== year || record.status === 'Отменено') continue;
    const month = months[period.month];
    for (const entry of record.employeeEntries ?? []) {
      const previous = income.get(entry.id) ?? 0n;
      const tax = calculateKazakhstanTaxes({
        grossSalary: entry.grossSalary, year, applyBasicDeduction: entry.applyBasicDeduction ?? true,
        taxableIncomeYearToDate: Number(previous + cents(entry.openingTaxableIncome ?? 0)) / 100,
      });
      income.set(entry.id, previous + cents(tax.taxableIncome));
      const gross = cents(entry.grossSalary), opv = cents(tax.pensionContribution);
      month.employees++;
      month.gross += gross;
      if (record.status === 'Выплачено') month.paidGross += gross;
      month.taxable += cents(tax.taxableIncome);
      month.ipn += cents(tax.incomeTax);
      month.opv += opv;
      month.vosms += cents(tax.osmsContribution);
      month.socialTax += cents(tax.socialTax);
      month.so += cents(tax.socialContributions);
      month.oosms += cents(tax.employerOsms);
      month.opvr += cents(tax.employerPension);
      if (gross > 0n) {
        // Bases as in kazakhstanTaxCalculations.ts.
        month.opvBase += min(gross, 50n * mzp);
        month.vosmsBase += min(gross, 20n * mzp);
        month.oosmsBase += min(gross, 40n * mzp);
        month.soBase += min(max(gross - opv, mzp), 7n * mzp);
        month.socialTaxBase += max(gross - opv - cents(tax.osmsContribution), 14n * mrp);
        month.opvrBase += min(max(gross, mzp), 50n * mzp);
      }
    }
  }
  return { months, skipped };
}

/** Own social payments of an entrepreneur for the given months from the declared monthly income. */
export function entrepreneurOwnPayments(year: number, declared: readonly bigint[], employerPension: boolean) {
  const { mzp: mzpValue, employerPensionPermille } = taxYear(year);
  const mzp = BigInt(mzpValue) * 100n;
  const tenge = (tiyn: bigint) => ((tiyn + 50n) / 100n) * 100n;
  return declared.map(income => {
    const opvBase = min(income, 50n * mzp);
    const opv = tenge((opvBase + 5n) / 10n);
    // An entrepreneur's own social contributions: declared income within 1–7 MZP, without deducting ОПВ.
    const soBase = min(max(income, mzp), 7n * mzp);
    const opvrBase = max(opvBase, mzp);
    return {
      declared: income, opvBase, opv, soBase, so: tenge((soBase * 5n + 50n) / 100n),
      opvr: employerPension ? tenge((opvrBase * BigInt(employerPensionPermille) + 500n) / 1000n) : 0n,
      vosmsBase: mzp * 14n / 10n, vosms: tenge((mzp * 14n * 5n + 500n) / 1000n),
    };
  });
}
