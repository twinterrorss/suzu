// Year-dependent indicators of the Republic of Kazakhstan.
// MRP and MZP are set every year by the republican budget law; rates and limits expressed
// in MRP/MZP come from the Tax Code and the Social Code and are the same for every year here.
// The same table is mirrored in PostgreSQL: public.tax_year_params (see the multi_year_taxes migration).
// To add a year: add it here and in the SQL function, then add accountant cases for it in tests.

export type TaxYearStatus = 'confirmed' | 'draft';

export interface TaxYearParams {
  year: number;
  /** Monthly calculation index, tenge. */
  mrp: number;
  /** Minimum monthly wage, tenge. */
  mzp: number;
  /** Employer pension contribution (ОПВР), per mille of income: Social Code art. 251. */
  employerPensionPermille: number;
  /** 'draft' while MRP/MZP are taken from a budget bill that is not signed yet. */
  status: TaxYearStatus;
  source: string;
}

export const TAX_YEARS: Readonly<Record<number, TaxYearParams>> = {
  2026: {
    year: 2026, mrp: 4325, mzp: 85_000, employerPensionPermille: 35, status: 'confirmed',
    source: 'Закон о республиканском бюджете на 2026–2028 годы',
  },
  2027: {
    year: 2027, mrp: 4693, mzp: 110_000, employerPensionPermille: 45, status: 'draft',
    source: 'проект закона о республиканском бюджете на 2027–2029 годы',
  },
};

export const SUPPORTED_TAX_YEARS: readonly number[] = Object.keys(TAX_YEARS).map(Number).sort((a, b) => a - b);
const FIRST_YEAR = SUPPORTED_TAX_YEARS[0];
const LAST_YEAR = SUPPORTED_TAX_YEARS[SUPPORTED_TAX_YEARS.length - 1];
export const SUPPORTED_YEARS_LABEL = FIRST_YEAR === LAST_YEAR ? `${FIRST_YEAR} год` : `${FIRST_YEAR}–${LAST_YEAR} годы`;

export function isSupportedTaxYear(year: unknown): year is number {
  return typeof year === 'number' && Object.prototype.hasOwnProperty.call(TAX_YEARS, year);
}

export function taxYear(year: number): TaxYearParams {
  if (!isSupportedTaxYear(year)) throw new Error(`Поддерживается расчёт за ${SUPPORTED_YEARS_LABEL}`);
  return TAX_YEARS[year];
}

/** The current calendar year when it is supported, otherwise the nearest supported year. */
export function defaultTaxYear(today = new Date()): number {
  const year = today.getFullYear();
  return year < FIRST_YEAR ? FIRST_YEAR : year > LAST_YEAR ? LAST_YEAR : year;
}

/** A warning for years whose MRP/MZP are not final yet; null for confirmed years. */
export function draftYearWarning(year: number): string | null {
  const params = taxYear(year);
  if (params.status === 'confirmed') return null;
  return `Показатели ${year} года (МРП ${params.mrp.toLocaleString('ru-RU')} ₸, МЗП ${params.mzp.toLocaleString('ru-RU')} ₸) взяты из документа «${params.source}» и могут измениться после его принятия. Проверьте расчёт после утверждения бюджета.`;
}
