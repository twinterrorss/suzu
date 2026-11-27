import { calculateKazakhstanTaxes, sumMoney } from './kazakhstanTaxCalculations';
import { isSupportedTaxYear, SUPPORTED_YEARS_LABEL } from '@/lib/taxYears';

export const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
export interface EmployeeSalaryEntry {
  id: string;
  name: string;
  position: string;
  grossSalary: number;
  taxes: number;
  netSalary: number;
  taxableIncome?: number;
  openingTaxableIncome?: number;
  applyBasicDeduction?: boolean;
}
export interface PayrollRecord {
  id: string;
  period: string;
  employeeEntries?: EmployeeSalaryEntry[];
  employees: number;
  totalSalary: number;
  taxes: number;
  netPayout: number;
  status: 'Выплачено' | 'Ожидается' | 'Отменено';
}

export interface PayrollPeriod { year: number; month: number }

/** Parses «Январь 2027» into the year and a zero-based month; only supported tax years are accepted. */
export function parsePayrollPeriod(period: string): PayrollPeriod {
  const match = /^(\S+) (\d{4})$/.exec(period);
  const month = match ? MONTHS.indexOf(match[1]) : -1;
  const year = match ? Number(match[2]) : NaN;
  if (month < 0 || !isSupportedTaxYear(year)) throw new Error(`Ведомости поддерживаются за ${SUPPORTED_YEARS_LABEL}`);
  return { year, month };
}
export const payrollPeriod = (year: number, month: number) => `${MONTHS[month]} ${year}`;
/** Chronological sort key of a payroll period. */
export const payrollOrder = (period: string) => { const { year, month } = parsePayrollPeriod(period); return year * 12 + month; };

/** Recompute in calendar order, keeping the UI's original order and paid snapshots intact. */
export function recalculatePayrolls(records: PayrollRecord[]): PayrollRecord[] {
  const seen = new Set<string>();
  const income = new Map<string, number>();
  const openings = new Map<string, number>();
  const results = new Map<string, PayrollRecord>();
  for (const record of [...records].sort((a,b)=>payrollOrder(a.period)-payrollOrder(b.period))) {
    const { year } = parsePayrollPeriod(record.period);
    if (seen.has(record.period)) throw new Error('Ведомость за этот месяц уже существует');
    seen.add(record.period);
    const employeeIds = new Set<string>();
    const entries = (record.employeeEntries ?? []).map(entry => {
      if (!entry.name.trim() || employeeIds.has(entry.id)) throw new Error('Проверьте список сотрудников');
      employeeIds.add(entry.id);
      // Progressive IIT accumulates and the opening income applies within one calendar year.
      const key = `${entry.id}:${year}`;
      const previous = income.get(key) ?? 0;
      const opening = entry.openingTaxableIncome ?? 0;
      if (!Number.isFinite(opening) || opening < 0) throw new Error('Начальный доход должен быть неотрицательным');
      if (openings.has(key) && openings.get(key) !== opening) throw new Error('Начальный доход сотрудника должен совпадать во всех ведомостях года');
      openings.set(key, opening);
      const tax = calculateKazakhstanTaxes({grossSalary:entry.grossSalary,year,applyBasicDeduction:entry.applyBasicDeduction ?? true,taxableIncomeYearToDate:sumMoney([previous,opening])});
      if (record.status === 'Выплачено' && (entry.taxes !== tax.totalDeductions || entry.netSalary !== tax.netSalary)) {
        throw new Error('Изменение затронет выплаченную ведомость. Сначала переведите её в статус «Ожидается».');
      }
      if (record.status !== 'Отменено') income.set(key,sumMoney([previous,tax.taxableIncome]));
      return {...entry,taxes:tax.totalDeductions,netSalary:tax.netSalary,taxableIncome:tax.taxableIncome};
    });
    const total = (field: 'grossSalary'|'taxes'|'netSalary') => sumMoney(entries.map(e=>e[field]));
    results.set(record.id,{...record,employeeEntries:entries,employees:entries.length,totalSalary:total('grossSalary'),taxes:total('taxes'),netPayout:total('netSalary')});
  }
  return records.map(record=>results.get(record.id)!);
}
