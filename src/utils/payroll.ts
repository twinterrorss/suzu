import { calculateKazakhstanTaxes, sumMoney } from './kazakhstanTaxCalculations';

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

export function payrollMonth(period: string) {
  const [month, year] = period.split(' ');
  if (year !== '2026' || !MONTHS.includes(month) || period !== `${month} 2026`) throw new Error('Ведомости поддерживаются за 2026 год');
  return MONTHS.indexOf(month);
}

/** Recompute in calendar order, keeping the UI's original order and paid snapshots intact. */
export function recalculatePayrolls(records: PayrollRecord[]): PayrollRecord[] {
  const seen = new Set<string>();
  const income = new Map<string, number>();
  const openings = new Map<string, number>();
  const results = new Map<string, PayrollRecord>();
  for (const record of [...records].sort((a,b)=>payrollMonth(a.period)-payrollMonth(b.period))) {
    payrollMonth(record.period);
    if (seen.has(record.period)) throw new Error('Ведомость за этот месяц уже существует');
    seen.add(record.period);
    const employeeIds = new Set<string>();
    const entries = (record.employeeEntries ?? []).map(entry => {
      if (!entry.name.trim() || employeeIds.has(entry.id)) throw new Error('Проверьте список сотрудников');
      employeeIds.add(entry.id);
      const previous = income.get(entry.id) ?? 0;
      const opening = entry.openingTaxableIncome ?? 0;
      if (!Number.isFinite(opening) || opening < 0) throw new Error('Начальный доход должен быть неотрицательным');
      if (openings.has(entry.id) && openings.get(entry.id) !== opening) throw new Error('Начальный доход сотрудника должен совпадать во всех ведомостях года');
      openings.set(entry.id, opening);
      const tax = calculateKazakhstanTaxes({grossSalary:entry.grossSalary,applyBasicDeduction:entry.applyBasicDeduction ?? true,taxableIncomeYearToDate:sumMoney([previous,opening])});
      if (record.status === 'Выплачено' && (entry.taxes !== tax.totalDeductions || entry.netSalary !== tax.netSalary)) {
        throw new Error('Изменение затронет выплаченную ведомость. Сначала переведите её в статус «Ожидается».');
      }
      if (record.status !== 'Отменено') income.set(entry.id,sumMoney([previous,tax.taxableIncome]));
      return {...entry,taxes:tax.totalDeductions,netSalary:tax.netSalary,taxableIncome:tax.taxableIncome};
    });
    const total = (field: 'grossSalary'|'taxes'|'netSalary') => sumMoney(entries.map(e=>e[field]));
    results.set(record.id,{...record,employeeEntries:entries,employees:entries.length,totalSalary:total('grossSalary'),taxes:total('taxes'),netPayout:total('netSalary')});
  }
  return records.map(record=>results.get(record.id)!);
}
