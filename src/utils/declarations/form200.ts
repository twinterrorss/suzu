// Form 200.00 «Декларация по индивидуальному подоходному налогу и социальному налогу» with
// appendix 200.01, 2026 version (order of the Minister of Finance No. 695). Monthly amounts of the
// quarter come from saved payrolls (src/utils/declarations/payrollSources.ts).
// Social tax by regime (Tax Code 2026): legal entities on the general regime — 6% (art. 557 p. 1,
// line 005); entrepreneurs on the general regime — 1 MRP per employee and 2 MRP for themselves
// (art. 557 p. 3, line 007); payers on the simplified declaration are not social tax payers
// (art. 555 p. 2). Entrepreneurs on the general regime also report their own payments (lines 004,
// 009, 012, 014). Not covered: professional pension contributions, the single payment, structural
// divisions, appendices 200.02–200.06, non-residents and disability reliefs.
import { draftYearWarning, taxYear } from '@/lib/taxYears';
import { taxDeadline } from '../dates';
import type { PayrollRecord } from '../payroll';
import { MONTHS } from '../payroll';
import { entrepreneurOwnPayments, payrollByMonth, type MonthPayroll } from './payrollSources';
import {
  amountCell, amountReader, commonErrors, commonHeader, emptyCommon, sum,
  type CommonData, type Company, type Declaration, type FormResult, type FormRow,
} from './common';

export interface Data200 extends CommonData {
  /** Foreign employees and stateless persons by month of the quarter (field 10). */
  foreignEmployees: number[];
  /** Entrepreneur on the general regime: declared monthly income for own payments. */
  ipIncome: number[];
  ipEmployerPension: boolean;
}
export type Declaration200 = Declaration<'200.00', Data200>;

export const emptyData200 = (company: Company, year: number): Data200 => ({
  ...emptyCommon(company), foreignEmployees: [0, 0, 0], ipIncome: Array(3).fill(taxYear(year).mzp), ipEmployerPension: true,
});

export function build200(input: { declaration: Declaration200; company: Company; payrolls: readonly PayrollRecord[] }): FormResult {
  const { declaration, company } = input;
  const { year, period, kind, data } = declaration;
  const errors = commonErrors(company, data, kind);
  const warnings: string[] = [];
  const draft = draftYearWarning(year);
  if (draft) warnings.push(draft);
  const reader = amountReader(errors);
  const regime = company.tax_regime ?? null;
  const isIp = company.entity_type === 'ip';
  if (!regime) errors.push('Укажите налоговый режим в реквизитах компании.');
  if (regime === 'mobile_app' || regime === 'farm') errors.push('Для этого налогового режима форма 200.00 здесь не формируется.');
  const generalIp = regime === 'general' && isIp;
  const generalEntity = regime === 'general' && !isIp;
  const simplified = regime === 'simplified';

  const { months: all, skipped } = payrollByMonth(input.payrolls, year);
  if (skipped) warnings.push(`Ведомостей с нераспознанным периодом: ${skipped}. Они не учтены.`);
  const monthIndexes = [0, 1, 2].map(i => (period - 1) * 3 + i);
  const months = monthIndexes.map(i => all[i]);
  if (months.every(m => m.employees === 0)) warnings.push('За квартал нет ведомостей: строки по работникам равны нулю. Проверьте, нужно ли сдавать декларацию без работников.');
  const mrp = BigInt(taxYear(year).mrp) * 100n;

  const own = generalIp
    ? entrepreneurOwnPayments(year, data.ipIncome.slice(0, 3).map((v, i) => reader.read(v, `Заявленный доход ИП, ${MONTHS[monthIndexes[i]]}`)), data.ipEmployerPension)
    : null;
  if (own) {
    const mzp = BigInt(taxYear(year).mzp) * 100n;
    own.forEach((o, i) => { if (o.declared < mzp) errors.push(`Заявленный доход ИП за ${MONTHS[monthIndexes[i]].toLowerCase()} не может быть меньше 1 МЗП.`); });
  }
  const pick = (f: (m: MonthPayroll) => bigint) => months.map(f);
  const zeros = [0n, 0n, 0n];
  const socialTaxGeneral = generalEntity ? pick(m => m.socialTax) : zeros;
  // Entrepreneur on the general regime: 1 MRP per employee and 2 MRP for himself.
  const socialTaxIp = generalIp ? months.map(m => BigInt(m.employees) * mrp + 2n * mrp) : zeros;
  if (simplified) warnings.push('На СНР на основе упрощённой декларации социальный налог не уплачивается (п. 2 ст. 555 НК): строки 200.00.005–007 равны нулю.');

  const row = (code: string, label: string, values: bigint[]): FormRow =>
    ({ code, label, cells: [...values.map(amountCell), amountCell(sum(values))] });
  const columns = ['I мес', 'II мес', 'III мес', 'IV итого'];
  const main: FormRow[] = [
    row('200.00.001', 'Сумма индивидуального подоходного налога, подлежащего уплате в бюджет', pick(m => m.ipn)),
    row('200.00.002', 'Сумма обязательных пенсионных взносов, подлежащих перечислению', pick(m => m.opv)),
    row('200.00.003', 'Сумма обязательных профессиональных пенсионных взносов, подлежащих перечислению', zeros),
    row('200.00.004', 'Сумма обязательных пенсионных взносов, подлежащих перечислению в свою пользу', own ? own.map(o => o.opv) : zeros),
    row('200.00.005', 'Сумма социального налога, подлежащего уплате в бюджет с применением ставки, установленной пунктом 1 статьи 557 Налогового кодекса', socialTaxGeneral),
    row('200.00.006', 'Сумма социального налога, подлежащего уплате в бюджет с применением ставки, установленной пунктом 2 статьи 557 Налогового кодекса', zeros),
    row('200.00.007', 'Сумма социального налога, подлежащего уплате в бюджет с применением ставок, установленных пунктами 3 и 4 статьи 557 Налогового кодекса', socialTaxIp),
    row('200.00.008', 'Сумма социальных отчислений', pick(m => m.so)),
    row('200.00.009', 'Сумма социальных отчислений в свою пользу', own ? own.map(o => o.so) : zeros),
    row('200.00.010', 'Сумма отчислений на обязательное социальное медицинское страхование', pick(m => m.oosms)),
    row('200.00.011', 'Сумма взносов на обязательное социальное медицинское страхование', pick(m => m.vosms)),
    row('200.00.012', 'Сумма взносов на обязательное социальное медицинское страхование в свою пользу', own ? own.map(o => o.vosms) : zeros),
    row('200.00.013', 'Сумма обязательных пенсионных взносов работодателя', pick(m => m.opvr)),
    row('200.00.014', 'Сумма обязательных пенсионных взносов работодателя в свою пользу', own ? own.map(o => o.opvr) : zeros),
    row('200.00.015', 'Сумма единого платежа, подлежащего перечислению', zeros),
  ];
  const gross = pick(m => m.gross);
  const appendix: FormRow[] = [
    row('200.01.001', 'Начисленные доходы', gross),
    { code: '200.01.001 A', label: 'в том числе доходы работников', cells: [null, null, null, amountCell(sum(gross))] },
    row('200.01.003', 'Сумма индивидуального подоходного налога, исчисленного с начисленных доходов', pick(m => m.ipn)),
    row('200.01.007', 'Выплачено доходов (ведомости со статусом «Выплачено»)', pick(m => m.paidGross)),
    row('200.01.008', 'Облагаемый доход', pick(m => m.taxable)),
    row('200.01.009', 'Начисленные доходы, с которых удерживаются обязательные пенсионные взносы', pick(m => m.opvBase)),
    row('200.01.010', 'Начисленные доходы, с которых исчисляются обязательные профессиональные пенсионные взносы', zeros),
    row('200.01.011', 'Начисленные доходы, с которых исчисляются обязательные пенсионные взносы работодателя', pick(m => m.opvrBase)),
    row('200.01.012', 'Заявляемый доход в свою пользу', own ? own.map(o => o.declared) : zeros),
    generalIp
      // Line 016 for an entrepreneur on the general regime: the number of employees including himself.
      ? { code: '200.01.016', label: 'Численность работников, включая индивидуального предпринимателя (объект социального налога ИП)',
          cells: [...months.map(m => ({ count: m.employees + 1 })), { count: months.reduce((a, m) => a + m.employees + 1, 0) }] }
      : row('200.01.016', 'Доходы работника, облагаемые социальным налогом', generalEntity ? pick(m => m.socialTaxBase) : zeros),
    row('200.01.017', 'Доходы физических лиц, с которых исчисляются социальные отчисления', pick(m => m.soBase)),
    row('200.01.018', 'Доход, с которого исчисляются социальные отчисления в свою пользу', own ? own.map(o => o.soBase) : zeros),
    row('200.01.019', 'Доходы, с которых исчисляются отчисления на обязательное социальное медицинское страхование', pick(m => m.oosmsBase)),
    row('200.01.020', 'Доходы физических лиц, с которых исчисляются взносы на обязательное социальное медицинское страхование', pick(m => m.vosmsBase)),
    row('200.01.021', 'Доходы, с которых исчисляются взносы на ОСМС в свою пользу', own ? own.map(o => o.vosmsBase) : zeros),
  ];

  const foreign = data.foreignEmployees.slice(0, 3).map((v, i) => {
    if (!Number.isInteger(v) || v < 0 || v > months[i].employees) { errors.push(`Иностранцев за ${MONTHS[monthIndexes[i]].toLowerCase()}: целое число от 0 до общей численности.`); return 0; }
    return v;
  });
  // Field 10 counts employees with income in the month; the entrepreneur himself is not an employee.
  const staff = months.map(m => m.employees);
  const categories = [simplified && 'D — СНР на основе упрощённой декларации'].filter(Boolean).join(', ');
  const header: [string, string][] = [
    ...commonHeader(company, '200.00', year, period, kind, data),
    ['Отдельные категории налогоплательщика', categories || 'не отмечены'],
    ['Признак резидентства', data.resident ? 'A — резидент' : 'B — нерезидент'],
    ['Общая численность работников (человек), по месяцам', staff.join(' / ')],
    ['в том числе иностранцев и лиц без гражданства', foreign.join(' / ')],
    ['Наличие структурных подразделений', 'нет'],
    ['Представленные приложения', '200.01'],
  ];
  const payable = sum(main.filter(r => r.code !== '200.00.003').map(r => { const c = r.cells[3]; return c && 'amount' in c ? BigInt(Math.round(c.amount * 100)) : 0n; }));
  return {
    title: 'Декларация по индивидуальному подоходному налогу и социальному налогу — форма 200.00', header,
    sections: [
      { title: 'Раздел. Расчётные показатели', columns, rows: main },
      { title: 'Приложение 200.01. Исчисление ИПН, социального налога и социальных платежей', columns, rows: appendix },
    ],
    summary: [['Всего налогов и платежей за квартал', Number(payable) / 100]],
    deadlines: [['Сдать декларацию 200.00', taxDeadline(year, period * 3 + 2, 15)], ['Уплатить налоги и платежи', 'до 25 числа месяца, следующего за месяцем выплаты дохода']],
    errors, warnings, inputErrors: reader.inputErrors,
    meta: { staff, foreign, categories: simplified ? ['D'] : [] },
  };
}
