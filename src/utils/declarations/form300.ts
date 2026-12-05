// Form 300.00 «Декларация по налогу на добавленную стоимость», 2026 version (order of the Minister
// of Finance No. 695). Filled from sales and expenses with VAT fields for the quarter.
// Covered: turnover by rate (all taxable sales are treated as issued with invoices), zero-rated and
// exempt turnover, purchases in Kazakhstan with and without VAT, the proportional or separate
// offset method, payable VAT or excess. Not covered (zero lines): import, non-residents, adjustments,
// the proportional method with separate accounting by turnover (line 024), art. 490 and appendices.
import { cents, signedCents } from '../kazakhstanTaxCalculations';
import { draftYearWarning } from '@/lib/taxYears';
import { quarterBounds, summarizeVat, vatDeadlines, type VatSourceRecord, type VatTotals } from '../vat';
import {
  amountCell, amountReader, commonErrors, commonHeader, emptyCommon, percent, tenge,
  type CommonData, type Company, type Declaration, type FormResult, type FormRow,
} from './common';

export interface Data300 extends CommonData {
  /** Field 9: proportional, or through separate accounting. */
  method: 'proportional' | 'separate';
  /** 300.00.013 I B override (VAT on purchases accepted for offset); null — from expenses. */
  inputVat: number | null;
  /** Excess of input VAT accumulated by previous declarations, for 300.00.027 II. */
  priorExcess: number;
  /** Field 10: series (5 digits) and number (7 digits) of the VAT registration certificate. Absent in older drafts. */
  vatCertSeries?: string;
  vatCertNumber?: string;
}
export type Declaration300 = Declaration<'300.00', Data300>;

/** A new 300.00; the VAT certificate is carried over from the previous declaration. */
export const emptyData300 = (company: Company, previous?: Partial<Data300>): Data300 => ({
  ...emptyCommon(company), method: 'proportional', inputVat: null, priorExcess: 0,
  vatCertSeries: previous?.vatCertSeries ?? '', vatCertNumber: previous?.vatCertNumber ?? '',
});

const base = (t: VatTotals, rate: '16' | '10' | '5' | '0' | 'none') => tenge(signedCents(t.byRate[rate].gross) - signedCents(t.byRate[rate].vat));
const vat = (t: VatTotals, rate: '16' | '10' | '5') => tenge(signedCents(t.byRate[rate].vat));

/** VAT on purchases of the quarter with VAT (16, 10, 5%), the default for 300.00.013 I B. */
export function ledgerInputVat(expenses: readonly VatSourceRecord[], year: number, quarter: number): number {
  const { from, to } = quarterBounds({ year, quarter: quarter as 1 | 2 | 3 | 4 });
  const t = summarizeVat(expenses, from, to);
  return Number(vat(t, '16') + vat(t, '10') + vat(t, '5')) / 100;
}

export function build300(input: { declaration: Declaration300; company: Company; sales: readonly VatSourceRecord[]; expenses: readonly VatSourceRecord[] }): FormResult {
  const { declaration, company } = input;
  const { year, period, kind, data } = declaration;
  const errors = commonErrors(company, data, kind);
  const warnings: string[] = [];
  const draft = draftYearWarning(year);
  if (draft) warnings.push(draft);
  if (!/^\d{5}$/.test(data.vatCertSeries ?? '') || !/^\d{7}$/.test(data.vatCertNumber ?? '')) {
    errors.push('Укажите серию (5 цифр) и номер (7 цифр) свидетельства о постановке на учёт по НДС (поле 10).');
  }
  if (!company.vat_payer) errors.push('Компания не отмечена плательщиком НДС в реквизитах: декларацию 300.00 сдают только плательщики НДС.');
  const reader = amountReader(errors);
  const { from, to } = quarterBounds({ year, quarter: period as 1 | 2 | 3 | 4 });
  const sales = summarizeVat(input.sales, from, to);
  const purchases = summarizeVat(input.expenses, from, to);
  if (sales.missing) warnings.push(`Продаж без указанной ставки НДС за квартал: ${sales.missing}. Они не учтены — откройте их и выберите ставку.`);
  if (purchases.missing) warnings.push(`Расходов без указанной ставки НДС за квартал: ${purchases.missing}. Они не учтены.`);
  if (sales.invalidDates || purchases.invalidDates) warnings.push('Есть записи с нераспознанной датой: они не учтены.');

  // Section «Начисление НДС».
  const s16 = [base(sales, '16'), vat(sales, '16')], s10 = [base(sales, '10'), vat(sales, '10')], s5 = [base(sales, '5'), vat(sales, '5')];
  const taxableA = s16[0] + s10[0] + s5[0], taxableB = s16[1] + s10[1] + s5[1];
  const zero = base(sales, '0'), exempt = base(sales, 'none');
  const adjustA = 0n, adjustB = 0n, abroad = 0n;
  const total = taxableA + zero + adjustA + abroad + exempt;
  const taxableTotal = taxableA + zero + adjustA;
  const share = percent(taxableTotal, total);
  const zeroShare = percent(zero, taxableTotal);
  const accrued = taxableB + adjustB;
  if (zero > 0n) warnings.push('Есть оборот по нулевой ставке: к декларации нужно приложение 300.01, оно здесь не формируется.');
  if (exempt > 0n) warnings.push('Продажи «Без НДС» отражены как освобождённый оборот (300.00.005): нужно приложение 300.02, оно здесь не формируется. Если это не освобождённый оборот, исправьте ставку в продажах.');

  // Section «Сумма НДС, относимого в зачет».
  const p16 = [base(purchases, '16'), vat(purchases, '16')], p10 = [base(purchases, '10'), vat(purchases, '10')], p5 = [base(purchases, '5'), vat(purchases, '5')];
  const purchaseA = p16[0] + p10[0] + p5[0];
  const ledgerInputVat = p16[1] + p10[1] + p5[1];
  const inputVat = data.inputVat === null ? ledgerInputVat : reader.read(data.inputVat, '300.00.013 I B');
  if (data.inputVat !== null && inputVat !== ledgerInputVat) warnings.push('НДС в зачёт (300.00.013 I B) введён вручную и отличается от расходов за квартал.');
  const withoutVat = base(purchases, 'none') + base(purchases, '0');
  // Import with VAT paid at customs or for goods from the EAEU (expenses marked importVat).
  const importA = tenge(signedCents(purchases.importBase)), importB = tenge(signedCents(purchases.importVat));
  const purchasedTotal = purchaseA + withoutVat + importA;
  const offsetTotal = inputVat + importB; // 300.00.023 = 013 B + 014 B + 016 I B + 016 II B + 019 + 020 B + 022
  // 025 I = 023 × 007 (the percent as shown on the form); without turnover the whole 023 is allowed.
  const allowedProportional = total === 0n ? offsetTotal : tenge((offsetTotal * BigInt(Math.round((share ?? 0) * 100)) + 5000n) / 10000n);
  const allowed = data.method === 'proportional' ? allowedProportional : offsetTotal;
  const notAllowed = data.method === 'proportional' ? offsetTotal - allowedProportional : 0n;
  const payable = accrued > allowed ? accrued - allowed : 0n;
  const excess = allowed > accrued ? allowed - accrued : 0n;
  const priorExcess = reader.read(data.priorExcess, 'Превышение НДС прошлых периодов');
  if (excess > 0n) warnings.push('Превышение НДС в зачёт над начисленным налогом не уплачивается (300.00.030 II). Как его учесть дальше, уточните у бухгалтера.');

  const r = (code: string, label: string, a: bigint | null, b: bigint | null): FormRow => ({ code, label, cells: [a === null ? null : amountCell(a), b === null ? null : amountCell(b)] });
  const pct = (code: string, label: string, value: number | null): FormRow => ({ code, label, cells: [null, value === null ? null : { percent: value }] });
  const columns = ['A Оборот без НДС', 'B Сумма НДС'];

  const sections = [
    { title: 'Раздел. Начисление НДС', columns, rows: [
      r('300.00.001', 'Оборот по реализации, облагаемый НДС (за исключением оборота, облагаемого по нулевой ставке)', taxableA, taxableB),
      r('300.00.001 I', 'с выпиской счетов-фактур', taxableA, taxableB),
      r('300.00.001 I 1', 'по ставке 16 процентов', s16[0], s16[1]),
      r('300.00.001 I 2', 'по ставке 10 процентов', s10[0], s10[1]),
      r('300.00.001 I 3', 'по ставке 5 процентов', s5[0], s5[1]),
      r('300.00.001 I 4', 'по иной ставке', 0n, 0n),
      r('300.00.001 II', 'без выписки счетов-фактур', 0n, 0n),
      r('300.00.002', 'Оборот по реализации, облагаемый по нулевой ставке', zero, null),
      r('300.00.003', 'Корректировка размера облагаемого оборота', adjustA, adjustB),
      r('300.00.004', 'Оборот по реализации товаров, работ, услуг, местом реализации которых не является РК', abroad, null),
      r('300.00.005', 'Оборот, освобождённый от НДС', exempt, null),
      r('300.00.006', 'Общий оборот (300.00.001 A + 300.00.002 + 300.00.003 A + 300.00.004 + 300.00.005)', total, null),
      r('300.00.006 I', 'Сумма облагаемого оборота (300.00.001 A + 300.00.002 + 300.00.003 A)', taxableTotal, null),
      pct('300.00.007', 'Доля облагаемого оборота в общем обороте', share),
      pct('300.00.008', 'Доля облагаемого оборота по нулевой ставке в общем облагаемом обороте', zeroShare),
      r('300.00.010', 'НДС, начисленный при импорте товаров методом зачёта (недропользователи)', null, 0n),
      r('300.00.011', 'НДС, начисленный при импорте товаров методом зачёта', null, 0n),
      r('300.00.012', 'Всего начислено НДС (300.00.001 B + 300.00.003 B + 300.00.010 + 300.00.011)', null, accrued),
    ] },
    { title: 'Раздел. Сумма НДС, относимого в зачёт', columns: ['A Оборот по приобретению, без НДС', 'B Сумма НДС'], rows: [
      r('300.00.013', 'Товары, работы, услуги, приобретённые с НДС в РК', purchaseA, inputVat),
      r('300.00.013 I', 'по счетам-фактурам', purchaseA, inputVat),
      r('300.00.013 II', 'по иным документам', 0n, 0n),
      r('300.00.014', 'Работы, услуги, приобретённые от нерезидента', 0n, 0n),
      r('300.00.015', 'Товары, работы, услуги, приобретённые без НДС и по которым зачёт не разрешён', withoutVat, 0n),
      r('300.00.016', 'Импорт с уплатой НДС', importA, importB),
      r('300.00.017', 'Освобождённый импорт товаров', 0n, null),
      r('300.00.021', 'Всего приобретено', purchasedTotal, null),
      r('300.00.022', 'Корректировка суммы НДС, относимого в зачёт', null, 0n),
      r('300.00.023', 'Общая сумма НДС, относимого в зачёт, за исключением строки 300.00.024', null, offsetTotal),
      r('300.00.025 I', 'Сумма разрешённого к отнесению в зачёт НДС при пропорциональном методе (300.00.023 × 300.00.007)', null, data.method === 'proportional' ? allowedProportional : null),
      r('300.00.025 II', 'Сумма разрешённого к отнесению в зачёт НДС при раздельном методе (300.00.023)', null, data.method === 'separate' ? offsetTotal : null),
      r('300.00.026 I', 'Сумма не разрешённого к отнесению в зачёт НДС при пропорциональном методе (300.00.023 − 300.00.025 I)', null, data.method === 'proportional' ? notAllowed : null),
      r('300.00.027 II', 'Сумма превышения НДС, относимого в зачёт, над начисленным налогом нарастающим итогом на конец периода', null, priorExcess + excess),
    ] },
    { title: 'Раздел. Расчёты по НДС за налоговый период', columns: ['', 'B Сумма НДС'], rows: [
      r('300.00.030 I', 'Сумма НДС, подлежащая уплате', null, payable),
      r('300.00.030 II', 'Превышение суммы НДС, относимого в зачёт, над суммой начисленного налога', null, excess),
    ] },
  ];

  const header: [string, string][] = [
    ...commonHeader(company, '300.00', year, period, kind, data),
    ['Метод отнесения в зачёт НДС', data.method === 'proportional' ? 'пропорциональный' : 'через ведение раздельного учёта'],
    ['Свидетельство по НДС', data.vatCertSeries && data.vatCertNumber ? `серия ${data.vatCertSeries} № ${data.vatCertNumber}` : ''],
    ['Способ выписки и получения счетов-фактур', 'в электронном виде'],
  ];
  return {
    title: 'Декларация по налогу на добавленную стоимость — форма 300.00', header, sections,
    summary: [[excess ? 'Превышение НДС в зачёт' : 'НДС к уплате', Number(excess || payable) / 100]],
    deadlines: vatDeadlines({ year, quarter: period as 1 | 2 | 3 | 4 }), errors, warnings, inputErrors: reader.inputErrors,
  };
}
