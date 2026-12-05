// Shared pieces of the tax declarations: forms, periods, company checks, whole-tenge rounding
// and a generic result shape (sections of coded lines) used by the screen and the printout.
import { cents, money, roundedRatio } from '../kazakhstanTaxCalculations';
import { isoDay } from '../dates';
import { isValidBinIin, type EntityType, type TaxRegime } from '@/lib/companyRequisites';
import { DECLARATION_KINDS, type DeclarationKind, type DeclarationStatus } from './form910';

export { DECLARATION_KINDS, DECLARATION_STATUSES, type DeclarationKind, type DeclarationStatus } from './form910';

export const FORMS = {
  '910.00': { name: 'Упрощённая декларация (СНР)', period: 'half' },
  '300.00': { name: 'Декларация по НДС', period: 'quarter' },
  '200.00': { name: 'Декларация по ИПН и социальному налогу', period: 'quarter' },
  '100.00': { name: 'Декларация по КПН', period: 'year' },
} as const;
export type FormCode = keyof typeof FORMS;
export const isFormCode = (value: unknown): value is FormCode => typeof value === 'string' && value in FORMS;

/** Fields every form has in its title and responsibility sections. */
export interface CommonData {
  noticeNumber: string;
  noticeDate: string;
  director: string;
  ogdLocation: string;
  /** Entrepreneurs: the state revenue office by place of residence. Absent in older drafts. */
  ogdResidence?: string;
  submitDate: string;
  currency: string;
  resident: boolean;
}

export interface Declaration<F extends FormCode = FormCode, D = unknown> {
  id: string;
  form: F;
  year: number;
  /** Half-year 1–2, quarter 1–4; annual forms use 1. */
  period: number;
  kind: DeclarationKind;
  status: DeclarationStatus;
  updatedAt: string;
  data: D;
}

export interface Company {
  bin_iin?: string | null;
  organization_name?: string | null;
  entity_type?: EntityType | null;
  tax_regime?: TaxRegime | null;
  vat_payer?: boolean | null;
  director_name?: string | null;
  oked?: string | null;
}

export const emptyCommon = (company: Company): CommonData => ({
  noticeNumber: '', noticeDate: '', director: company.director_name ?? '', ogdLocation: '', ogdResidence: '', submitDate: '', currency: 'KZT', resident: true,
});

export function periodLabel(form: FormCode, year: number, period: number) {
  const kind = FORMS[form].period;
  if (kind === 'half') return `${period === 1 ? 'I' : 'II'} полугодие ${year}`;
  if (kind === 'quarter') return `${['I', 'II', 'III', 'IV'][period - 1]} квартал ${year}`;
  return `${year} год`;
}

export const periodCount = (form: FormCode) => ({ half: 2, quarter: 4, year: 1 })[FORMS[form].period];

/** Whole tenge, half-up; the argument and result are in tiyn. */
export const tenge = (tiyn: bigint) => roundedRatio(tiyn, 100n) * 100n;
export const sum = (values: readonly bigint[]) => values.reduce((a, b) => a + b, 0n);

/** Reads user-entered amounts; invalid values become input errors instead of exceptions. */
export function amountReader(errors: string[]) {
  const state = { count: 0 };
  const read = (value: number | null | undefined, what: string): bigint => {
    try { return tenge(cents(value as number)); }
    catch { errors.push(`${what}: введите неотрицательную сумму в тенге.`); state.count++; return 0n; }
  };
  return { read, get inputErrors() { return state.count; } };
}

/** Title and responsibility checks shared by all forms. */
export function commonErrors(company: Company, data: CommonData, kind: DeclarationKind): string[] {
  const errors: string[] = [];
  if (!company.bin_iin || !isValidBinIin(company.bin_iin)) errors.push('Укажите корректный ИИН/БИН в реквизитах компании.');
  if (!company.organization_name?.trim()) errors.push('Укажите наименование (ФИО предпринимателя) в реквизитах компании.');
  if (kind === 'notice' && (!data.noticeNumber.trim() || !isoDay(data.noticeDate))) errors.push('Для декларации по уведомлению укажите номер и дату уведомления.');
  if (!/^\d{4}$/.test(data.ogdLocation)) errors.push('Укажите четырёхзначный код органа государственных доходов.');
  if (data.ogdResidence && !/^\d{4}$/.test(data.ogdResidence)) errors.push('Код органа госдоходов по месту жительства — четыре цифры.');
  if (!data.director.trim()) errors.push('Укажите ФИО руководителя (раздел «Ответственность налогоплательщика»).');
  return errors;
}

export const isoToDots = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('.') : iso;

export function commonHeader(company: Company, form: FormCode, year: number, period: number, kind: DeclarationKind, data: CommonData): [string, string][] {
  return [
    ['ИИН (БИН)', company.bin_iin ?? ''],
    ['Наименование (ФИО)', company.organization_name ?? ''],
    ['Налоговый период', periodLabel(form, year, period)],
    ['Вид декларации', DECLARATION_KINDS[kind]],
    ...(kind === 'notice' ? [['Номер и дата уведомления', `${data.noticeNumber} от ${isoToDots(data.noticeDate)}`] as [string, string]] : []),
    ['Код валюты', data.currency],
  ];
}

/** A cell: an amount in tenge, a percent, a number of persons, text, or empty. */
export type Cell = { amount: number } | { percent: number } | { count: number } | { text: string } | null;
export const amountCell = (tiyn: bigint): Cell => ({ amount: money(tiyn) });
export interface FormRow { code: string; label: string; cells: Cell[] }
export interface FormSection { title: string; columns: string[]; rows: FormRow[] }

export interface FormResult {
  title: string;
  header: [string, string][];
  sections: FormSection[];
  /** Lines and values to show prominently, e.g. tax payable. */
  summary: [string, number][];
  deadlines: [string, string][];
  errors: string[];
  warnings: string[];
  inputErrors: number;
  /** Header values the ISNA export needs as data rather than text. */
  meta?: { staff?: number[]; foreign?: number[]; categories?: string[] };
}

const fmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const formatCell = (cell: Cell) =>
  cell === null ? '' : 'amount' in cell ? fmt.format(cell.amount) : 'percent' in cell ? cell.percent.toFixed(2).replace('.', ',') + '%' : 'count' in cell ? String(cell.count) : cell.text;

/** Percent with two decimals of a / b, or null when b is zero. */
export const percent = (a: bigint, b: bigint): number | null => b === 0n ? null : Number(roundedRatio(a * 10000n, b)) / 100;
