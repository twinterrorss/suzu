/**
 * Clients that are non-residents of Kazakhstan. A resident client has a БИН/ИИН; a non-resident one has
 * a country other than KZ (ISO 3166 alpha-2, as in ЭСФ) and may have no БИН/ИИН, only a tax number in
 * its country. PostgreSQL enforces the same rule (clients_required_fields).
 */
export interface ClientIdentity { bin_iin: string; country?: string | null; foreign_tax_id?: string | null }

export const isNonresident = (c: ClientIdentity) => Boolean(c.country) && c.country !== 'KZ';

/** What identifies the client in lists: the БИН/ИИН, or the country and the foreign tax number. */
export function clientIdLabel(c: ClientIdentity): string {
  if (c.bin_iin || !isNonresident(c)) return c.bin_iin;
  return ['нерезидент', c.country, c.foreign_tax_id].filter(Boolean).join(' · ');
}

/** The error of the identification fields of a client, or null; nonresident is the choice made in the form. */
export function clientIdError(c: ClientIdentity, nonresident = isNonresident(c)): string | null {
  if (nonresident) {
    if (!/^[A-Z]{2}$/.test(c.country ?? '') || c.country === 'KZ') return 'Код страны нерезидента — две латинские буквы, например RU';
    if (c.bin_iin && !/^\d{12}$/.test(c.bin_iin)) return 'БИН/ИИН — 12 цифр; у нерезидента без регистрации в РК оставьте поле пустым';
    if ((c.foreign_tax_id ?? '').length > 50) return 'Налоговый номер — не длиннее 50 символов';
    return null;
  }
  return /^\d{12}$/.test(c.bin_iin) ? null : 'Укажите БИН/ИИН из 12 цифр';
}
