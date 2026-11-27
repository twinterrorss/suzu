import { taxYear } from './taxYears';

// Company requisites and tax status of the account owner.
// The same rules are enforced in PostgreSQL (see the company_requisites migration).

export const ENTITY_TYPES = { too: 'ТОО', ao: 'АО', ip: 'ИП', other: 'Другая форма' } as const;
export type EntityType = keyof typeof ENTITY_TYPES;

// Tax Code of the Republic of Kazakhstan in force from 01.01.2026:
// the general regime and three special regimes.
export const TAX_REGIMES = {
  general: 'Общеустановленный режим',
  simplified: 'СНР на основе упрощённой декларации',
  mobile_app: 'СНР с использованием специального мобильного приложения',
  farm: 'СНР для крестьянских или фермерских хозяйств',
} as const;
export type TaxRegime = keyof typeof TAX_REGIMES;

/** Special regimes that only an individual entrepreneur may apply. */
export const IP_ONLY_REGIMES: readonly TaxRegime[] = ['mobile_app', 'farm'];
/** Regimes incompatible with VAT registration: moving to them deregisters the payer (Tax Code art. 103). */
export const NO_VAT_REGIMES: readonly TaxRegime[] = ['simplified', 'mobile_app'];

/** VAT rate under the Tax Code in force from 01.01.2026, percent. */
export const VAT_RATE = 16;
/** Mandatory VAT registration threshold: 10 000 MRP of turnover per calendar year. */
export const vatThreshold = (year: number) => 10000 * taxYear(year).mrp;

export type CompanyRequisites = {
  organization_name: string | null;
  entity_type: EntityType | null;
  bin_iin: string | null;
  tax_regime: TaxRegime | null;
  vat_payer: boolean;
  vat_registration_date: string | null;
  oked: string | null;
  kbe: string | null;
  legal_address: string | null;
  director_name: string | null;
  chief_accountant_name: string | null;
  phone: string | null;
  bank_name: string | null;
  bik: string | null;
  iban: string | null;
};

export const EMPTY_REQUISITES: CompanyRequisites = {
  organization_name: null, entity_type: null, bin_iin: null, tax_regime: null, vat_payer: false,
  vat_registration_date: null, oked: null, kbe: null, legal_address: null, director_name: null,
  chief_accountant_name: null, phone: null, bank_name: null, bik: null, iban: null,
};

export const MAX_TEXT_LENGTH = 500;

/** BIN/IIN control digit: weights 1..11, and 3..11,1,2 when the first sum gives 10. */
export function isValidBinIin(value: string): boolean {
  if (!/^\d{12}$/.test(value)) return false;
  const digits = [...value].map(Number);
  const weighted = (weights: number[]) => weights.reduce((sum, weight, i) => sum + weight * digits[i], 0) % 11;
  let control = weighted([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  if (control === 10) control = weighted([3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2]);
  return control !== 10 && control === digits[11];
}

/** Kazakhstan IBAN (ИИК): KZ + 2 check digits + 16 characters, ISO 13616 mod 97. */
export function isValidKzIban(value: string): boolean {
  if (!/^KZ\d{2}[0-9A-Z]{16}$/.test(value)) return false;
  let remainder = 0;
  for (const char of value.slice(4) + value.slice(0, 4)) {
    const code = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    for (const digit of code) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export const isValidBik = (value: string) => /^[A-Z]{4}KZ[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(value);
export const isValidOked = (value: string) => /^\d{5}$/.test(value);
/** КБе: first digit 1 (resident) or 2 (non-resident), second is the economic sector. */
export const isValidKbe = (value: string) => /^[12][1-9]$/.test(value);

const clean = (value: string | null | undefined) => {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
};

/** Trims text, upper-cases bank codes and removes spaces from numeric codes. */
export function normalizeRequisites(input: CompanyRequisites): CompanyRequisites {
  const compact = (value: string | null) => clean(value)?.replace(/\s+/g, '') ?? null;
  return {
    ...input,
    organization_name: clean(input.organization_name),
    bin_iin: compact(input.bin_iin),
    oked: compact(input.oked),
    kbe: compact(input.kbe),
    bik: compact(input.bik)?.toUpperCase() ?? null,
    iban: compact(input.iban)?.toUpperCase() ?? null,
    legal_address: clean(input.legal_address),
    director_name: clean(input.director_name),
    chief_accountant_name: clean(input.chief_accountant_name),
    phone: clean(input.phone),
    bank_name: clean(input.bank_name),
    vat_registration_date: input.vat_payer ? clean(input.vat_registration_date) : null,
  };
}

export type RequisitesErrors = Partial<Record<keyof CompanyRequisites, string>>;

/** Validates already normalized requisites. Empty fields are allowed: the profile can be filled gradually. */
export function validateRequisites(r: CompanyRequisites): RequisitesErrors {
  const errors: RequisitesErrors = {};
  if (r.bin_iin && !isValidBinIin(r.bin_iin)) errors.bin_iin = 'БИН/ИИН должен состоять из 12 цифр с верной контрольной цифрой';
  if (r.entity_type && !(r.entity_type in ENTITY_TYPES)) errors.entity_type = 'Выберите организационно-правовую форму';
  if (r.tax_regime && !(r.tax_regime in TAX_REGIMES)) errors.tax_regime = 'Выберите налоговый режим';
  if (r.tax_regime && IP_ONLY_REGIMES.includes(r.tax_regime) && r.entity_type !== 'ip') {
    errors.tax_regime = 'Этот режим применяют только индивидуальные предприниматели';
  }
  if (r.vat_payer && r.tax_regime && NO_VAT_REGIMES.includes(r.tax_regime)) {
    errors.vat_payer = 'При переходе на этот режим плательщика снимают с учёта по НДС. Выключите «Плательщик НДС» или выберите другой режим.';
  }
  if (r.vat_registration_date) {
    const date = new Date(r.vat_registration_date + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.vat_registration_date) || Number.isNaN(date.getTime())
      || date.toISOString().slice(0, 10) !== r.vat_registration_date) {
      errors.vat_registration_date = 'Некорректная дата постановки на учёт по НДС';
    }
  }
  if (r.oked && !isValidOked(r.oked)) errors.oked = 'ОКЭД — 5 цифр, например 62010';
  if (r.kbe && !isValidKbe(r.kbe)) errors.kbe = 'КБе — 2 цифры: 1 или 2 и код сектора, например 17';
  if (r.bik && !isValidBik(r.bik)) errors.bik = 'БИК банка — 8 латинских символов, например HSBKKZKX';
  if (r.iban && !isValidKzIban(r.iban)) errors.iban = 'ИИК должен начинаться с KZ, содержать 20 символов и верные контрольные цифры';
  for (const key of ['organization_name', 'legal_address', 'director_name', 'chief_accountant_name', 'phone', 'bank_name'] as const) {
    if ((r[key]?.length ?? 0) > MAX_TEXT_LENGTH) errors[key] = `Не более ${MAX_TEXT_LENGTH} символов`;
  }
  return errors;
}

/** Default КБе: 17 for a resident legal entity, 19 for a resident individual entrepreneur. */
export const defaultKbe = (entity: EntityType | null) => entity === 'ip' ? '19' : entity ? '17' : null;

/** Lines for the seller block of printed documents; empty fields are skipped. */
export function requisitesLines(r: Partial<CompanyRequisites> | null | undefined): [string, string][] {
  if (!r) return [];
  const name = [r.entity_type && r.entity_type !== 'other' ? ENTITY_TYPES[r.entity_type] : null, r.organization_name].filter(Boolean).join(' ');
  const lines: [string, string | null | undefined][] = [
    ['Организация', name],
    [r.entity_type === 'ip' ? 'ИИН' : 'БИН', r.bin_iin],
    ['Адрес', r.legal_address],
    ['Банк', r.bank_name],
    ['БИК', r.bik],
    ['ИИК', r.iban],
    ['КБе', r.kbe],
    ['Плательщик НДС', r.vat_payer ? 'да' + (r.vat_registration_date ? ', с ' + r.vat_registration_date.split('-').reverse().join('.') : '') : null],
  ];
  return lines.filter((line): line is [string, string] => Boolean(line[1]));
}
