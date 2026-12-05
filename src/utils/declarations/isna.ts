// JSON files for upload to ISNA (the tax administration system) for declarations 200.00, 300.00
// and 910.00. The structure follows files exported from 1C for ISNA (2026 forms, order No. 695):
// a common title block and `fnoContent` with sections whose keys are line numbers (`_001`) and
// columns (months I–III or I–VI with `total`, turnover A / VAT B). Amounts are whole tenge;
// empty and zero cells are null, as in those files.
// All five kinds of declaration were sampled on 910.00 (the codes are shared by the forms); a legal
// entity (taxpayerType 'UL') on 200.00 and 300.00; appendix 910.01 with its ИТОГО row.
// Not exported: form 100.00 (1C exports only the old XML edition), appendices 200.02–200.06 and
// 300.04/06/07 (non-residents, structural divisions and so on are not kept in the app).
import { isoDay } from '../dates';
import { trackExport } from '@/lib/analytics';
import { isoToDots, type Company, type Declaration, type DeclarationKind, type FormResult } from './common';
import type { Data200 } from './form200';
import type { Data300 } from './form300';
import type { Declaration910, Result910 } from './form910';

export const ISNA_FORMS = ['910.00', '300.00', '200.00'] as const;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = { [key: string]: Json };

/** `declarationTypes` codes of ISNA by kind of declaration (as exported by 1C). */
export const ISNA_KIND: Record<DeclarationKind, string> = {
  initial: 'PRIORITY', regular: 'NEXT_PRIORITY', additional: 'ADDITIONAL', notice: 'BY_NOTIFICATION', liquidation: 'LIQUIDATION',
};

/** Reasons the file cannot be made; empty when it can. */
export function isnaBlockers(input: { form: string; kind: string; errors: readonly string[]; inputErrors: number }): string[] {
  const reasons: string[] = [];
  if (!(ISNA_FORMS as readonly string[]).includes(input.form)) reasons.push(`Выгрузка для ИСНА формы ${input.form} пока недоступна: нет образца файла этой редакции.`);
  if (!(input.kind in ISNA_KIND)) reasons.push('Неизвестный вид декларации.');
  if (input.errors.length || input.inputErrors) reasons.push('Сначала исправьте ошибки в декларации.');
  return reasons;
}

/** Notes shown next to the download: what was assembled without a sample. */
export function isnaNotes(form: string, kind: string): string[] {
  const notes: string[] = [];
  if (form === '200.00' && kind !== 'regular') notes.push('Вид декларации 200.00, кроме очередной, собран по образцу формы 910.00 (коды видов общие): если ИСНА не примет файл, сообщите нам текст ошибки.');
  return notes;
}

const n = (value: number | null | undefined): number | null => value === null || value === undefined || value === 0 ? null : value;
const today = () => new Date().toISOString().slice(0, 10);
const taxpayerType = (company: Company) => company.entity_type === 'ip' ? 'IP' : 'UL';

/** Title fields that come from the declaration rather than the company. */
interface TitleInput {
  kind: DeclarationKind;
  data: { noticeNumber: string; noticeDate: string; ogdLocation: string; ogdResidence?: string };
}

const ogd = (code: string | undefined) => code && /^\d{4}$/.test(code) ? code : null;

function title(company: Company, declaration: TitleInput, period: { type: 'QUARTER' | 'HALF_YEAR'; value: number; year: number }, categories: string[], withNameEn = true): Obj {
  const { kind, data } = declaration;
  const notice = kind === 'notice';
  const code = company.bin_iin ?? '';
  const name = (company.organization_name ?? '').trim();
  const type = taxpayerType(company);
  return {
    periodType: period.type, periodValue: period.value, fnoYear: period.year,
    taxpayerType: type, taxpayerCode: code,
    taxpayerNameRu: name, taxpayerNameKk: name, ...(withNameEn ? { taxpayerNameEn: name } : {}), taxpayerNameQq: name,
    taxpayerCategories: categories,
    creatorType: type, creatorCode: code,
    creatorNameRu: name, creatorNameKk: name, creatorNameEn: name, creatorNameQq: name,
    declarationTypes: [ISNA_KIND[kind]],
    ogdCodeByLocation: ogd(data.ogdLocation), ogdCodeByResidence: ogd(data.ogdResidence),
    currencyCode: 'KZT',
    noticeNumber: notice ? data.noticeNumber.trim() : '',
    noticeDate: notice && isoDay(data.noticeDate) ? isoToDots(isoDay(data.noticeDate)!) : null,
  };
}

function responsibility(director: string, submitDate: string, extra: Obj = {}): Obj {
  return {
    fullNameOfHead: director.trim(), isResponsible: true,
    declarationDate: isoToDots(isoDay(submitDate) ?? today()),
    fullNameOfAuthorizedPerson: null, fullNameOfEmployeeWhoAcceptedDeclaration: null,
    declarationReceiptDate: null, declarationIncomingNumber: null, postmarkDate: null,
    ...extra,
  };
}

/** Values of a computed form by line code. */
function lines(result: FormResult) {
  const byCode = new Map(result.sections.flatMap(s => s.rows).map(r => [r.code, r.cells]));
  const value = (code: string, i: number): number | null => {
    const cell = byCode.get(code)?.[i] ?? null;
    if (cell === null) return null;
    if ('amount' in cell) return n(cell.amount);
    if ('percent' in cell) return n(cell.percent);
    if ('count' in cell) return n(cell.count);
    return null;
  };
  return { value, has: (code: string) => byCode.has(code) };
}

const months3 = (get: (i: number) => number | null, total = true): Obj =>
  ({ I: get(0), II: get(1), III: get(2), ...(total ? { total: get(3) } : {}) });
const emptyMonths3 = (total = true) => months3(() => null, total);
const ab = (a: number | null = null, b: number | null = null): Obj => ({ A: a, B: b });
const val = (value: number | null, manual = true): Obj => manual ? { value, manual: true } : { value };

const line = (i: number) => '_' + String(i).padStart(3, '0');

// ---------------------------------------------------------------- 200.00

export function isna200(declaration: Declaration<'200.00', Data200>, company: Company, result: FormResult): Obj {
  const { value } = lines(result);
  const meta = result.meta ?? {};
  const staff = meta.staff ?? [0, 0, 0], foreign = meta.foreign ?? [0, 0, 0];
  const indicators: Obj = {};
  for (let i = 1; i <= 15; i++) indicators[line(i)] = months3(c => value(`200.00.${line(i).slice(1)}`, c));
  const app: Obj = {};
  for (let i = 1; i <= 21; i++) {
    const code = `200.01.${line(i).slice(1)}`;
    if ([2, 4, 5, 6].includes(i)) app[line(i)] = null;
    else if ([13, 14, 15].includes(i)) app[line(i)] = emptyMonths3(false);
    else app[line(i)] = months3(c => value(code, c));
  }
  app._001 = { ...(app._001 as Obj), A: value('200.01.001 A', 3), B: null, C: null, D: null, E: null };
  return {
    ...title(company, declaration, { type: 'QUARTER', value: declaration.period, year: declaration.year }, meta.categories ?? []),
    fnoContent: {
      type: 'fno200',
      taxpayerResponsibility: responsibility(declaration.data.director, declaration.data.submitDate, {
        beneficiaryOfIPNAndSocialTaxCode: null, beneficiaryOfSocialPaymentsCode: null,
      }),
      commonInfo: {
        _7: false,
        _9: declaration.data.resident ? 'A' : 'B',
        _10: { _1: n(staff[0]), _2: n(staff[1]), _3: n(staff[2]), _4: n(foreign[0]), _5: n(foreign[1]), _6: n(foreign[2]) },
        _11: false,
        selectedApplications: ['application_01'],
        _13: null, _14: null, _15: null,
      },
      calculatedIndicators: indicators,
      application_01: app,
      application_02: [], application_03: [], application_04: [], application_05: [], application_06: [],
    },
  };
}

// ---------------------------------------------------------------- 300.00

export function isna300(declaration: Declaration<'300.00', Data300>, company: Company, result: FormResult): Obj {
  const { value } = lines(result);
  const A = (code: string) => value(code, 0), B = (code: string) => value(code, 1);
  const L = (code: string) => `300.00.${code}`;
  const pair = (code: string) => ab(A(L(code)), B(L(code)));
  const data = declaration.data;
  return {
    ...title(company, declaration, { type: 'QUARTER', value: declaration.period, year: declaration.year }, []),
    fnoContent: {
      type: 'fno300',
      taxpayerResponsibility: responsibility(data.director, data.submitDate),
      commonInfo: {
        selectedApplications: [],
        _7A: '', _7B: null,
        _9: data.method === 'separate' ? '02' : '01',
        _10A: data.vatCertSeries ?? '', _10B: data.vatCertNumber ?? '',
        _12: { A: false, B: true },
        _13: { A: false, B: true },
      },
      VATCalculation: {
        _001: { A: val(A(L('001')), false), B: val(B(L('001')), false) },
        _001_I: pair('001 I'), _001_I_1: pair('001 I 1'), _001_I_2: pair('001 I 2'), _001_I_3: pair('001 I 3'),
        _001_I_4: { total: null, ...pair('001 I 4') },
        _001_II: pair('001 II'),
        _002: A(L('002')),
        _003_A: val(A(L('003'))), _003_B: val(B(L('003'))),
        _004_A: A(L('004')),
        _005: val(A(L('005'))),
        _006: A(L('006')), _006_I: A(L('006 I')),
        _007: val(B(L('007'))),
        _008: B(L('008')),
        _009: null, _010: B(L('010')),
        _011: val(B(L('011'))),
        _012: B(L('012')),
      },
      amountOfVAT: {
        _013: { A: val(A(L('013')), false), B: val(B(L('013')), false) },
        _013_I: pair('013 I'), _013_II: pair('013 II'), _013_II_1: ab(), _013_II_2: ab(),
        _014: { A: val(A(L('014'))), B: val(B(L('014'))) },
        _015: pair('015'),
        _016_I: ab(), _016_II: ab(),
        _017: val(A(L('017'))),
        _018: null, _019: null,
        _020: ab(),
        _021: A(L('021')),
        _022: val(B(L('022'))),
        _023: B(L('023')),
        _024: { _024_I: null, _024_II: null, _024_III: null, _024: null },
        _025: { I: B(L('025 I')), II: B(L('025 II')), III: null, IV: null },
        _026: { I: B(L('026 I')), II: null, III: null },
        _027: { I: null, II: B(L('027 II')) },
        _028: val(null),
        _029: { A: val(null), B: val(null) },
      },
      VATCalculations: {
        _030: { I: val(B(L('030 I'))), II: val(B(L('030 II'))) },
        _031_B: null,
      },
      claimsForTheRefund: {
        _032: { _032: null, I: false, II: false, III_A: null, III_B: null },
        numbers: { I: null, II: null },
      },
      application_01: {
        _001: { B_I: null, B_II: null, B_III: null, B_IV: null, B_V: null, B: null },
        _002B: null, _003: { B: { manual: false, value: null }, table: [] },
        _004_B: null, _005_B: null, _006_B: null, _007_B: null, _008_B: null,
      },
      application_02: {
        _001: { B: null, table: [] }, _002B: null, _003B: null, _004B: null, _005B: null, _006B: null, _007B: null, _008B: null, _009B: null,
        _010: { B: null, table: [] }, _011: null, _012: null, _013: null, _014: null,
      },
      application_03: Object.fromEntries(['_001', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'].map(k => [k, ab()])),
      application_04: [],
      application_05: {
        _001: { A: null, B: null, table: [] }, _002: ab(), _003: ab(), _004: ab(), _005_A: null,
        _006: { A: null, table: [] }, _007: { B: null, table: [] }, _008_B: null, _009_B: null, _010_B: null,
      },
      application_06: [], application_07: [], application_08: [],
    },
  };
}

// ---------------------------------------------------------------- 910.00

const ROMAN6 = ['I', 'II', 'III', 'IV', 'V', 'VI'];

export function isna910(declaration: Declaration910, company: Company, result: Result910): Obj {
  const data = declaration.data;
  const isIp = company.entity_type === 'ip';
  const lineValue = (code: string) => n(result.lines.find(l => l.code === code)?.value);
  const social: Obj = {};
  for (let i = 5; i <= 10; i++) {
    const row = result.social?.find(r => r.code === `910.00.${line(i).slice(1)}`);
    social[line(i)] = { ...Object.fromEntries(ROMAN6.map((k, m) => [k, n(row?.months[m])])), total: n(row?.total) };
  }
  const activities = Object.fromEntries('ABCDEFGHIJKL'.split('').map((k, i) => [k, data.activities[i] ?? '']));
  // As in 1C: row "000001" is ИТОГО over the places, the places follow from "000002"; K is
  // { value, manual }. Codes in column A count rows, not places.
  const code = (index: number) => String(index + 1).padStart(6, '0');
  const places = result.appendix.map((row, i): Obj => ({
    A: code(i + 1), B: row.place.ugd, C: row.place.city.trim(), D: row.place.street.trim(), E: row.place.house.trim(), F: row.place.flat.trim(),
    G: row.place.rate, H: n(row.income), I: n(row.share), J: n(row.reduction), K: val(n(row.base)), L: n(row.tax), index: i + 1,
  }));
  const total = (pick: (row: Result910['appendix'][number]) => number | null | undefined) =>
    n(Math.round(result.appendix.reduce((s, row) => s + (pick(row) ?? 0), 0) * 100) / 100);
  const rows: Obj[] = places.length ? [{
    A: code(0), B: null, C: null, D: null, E: null, F: null, G: null,
    H: total(r => r.income), I: total(r => r.share), J: total(r => r.reduction), K: val(total(r => r.base)), L: total(r => r.tax), index: 0,
  }, ...places] : [];
  return {
    ...title(company, declaration, { type: 'HALF_YEAR', value: declaration.period, year: declaration.year }, isIp ? [data.keepsAccounting ? 'A' : 'B'] : [], false),
    fnoContent: {
      type: 'fno910',
      taxpayerResponsibility: responsibility(data.director, data.submitDate),
      commonInfo: {
        selectedApplications: places.length ? ['application_01'] : [],
        _4: taxpayerType(company),
        _8: data.resident ? 'A' : 'B',
        _10: activities,
        _11: data.akimBin.trim(),
      },
      calculatedTax: { _001: lineValue('910.00.001'), _002: lineValue('910.00.002'), _003: lineValue('910.00.003'), _004: lineValue('910.00.004') },
      calculatedSocialPaymentForIP: social,
      application_01: { _3: places.length || null, _001: n(result.appendixReduction), table: rows },
    },
  };
}

/** File name like «910.00_2026_1_880517451608.json». */
export const isnaFileName = (form: string, year: number, period: number, binIin: string | null | undefined) =>
  `${form}_${year}_${period}_${binIin ?? ''}.json`;

/** Saves the object as a UTF-8 JSON file in the browser. */
export function downloadIsna(fileName: string, content: Obj) {
  // With a byte order mark, as in files exported from 1C for ISNA.
  const blob = new Blob(['\uFEFF' + JSON.stringify(content, null, '\t')], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = fileName; anchor.click();
  trackExport('json');
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
