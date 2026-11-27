import { parse, isValid } from 'date-fns';
import { ru } from 'date-fns/locale';
export function parseBusinessDate(value: string): Date {
  for (const pattern of ['yyyy-MM-dd', 'dd.MM.yyyy', 'd MMMM, yyyy']) {
    const date = parse(value, pattern, new Date(), {locale:ru}); if (isValid(date)) return date;
  }
  return new Date(NaN);
}
export function withinDates(value: string, from?: Date, to?: Date) {
  const date=parseBusinessDate(value); if(!isValid(date)) return false;
  return (!from || date >= new Date(new Date(from).setHours(0,0,0,0))) && (!to || date <= new Date(new Date(to).setHours(23,59,59,999)));
}

const pad2 = (value: number) => String(value).padStart(2, '0');

/** ISO yyyy-mm-dd of a business date (yyyy-mm-dd or dd.mm.yyyy), or null when it is not a real date. */
export function isoDay(value: string): string | null {
  const date = parseBusinessDate(value);
  return Number.isNaN(date.getTime()) ? null : `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * A tax deadline as dd.mm.yyyy. A deadline on Saturday or Sunday moves to Monday
 * (Tax Code: the next working day). Public holidays are not taken into account.
 * Month is 1–12 and may overflow into the next year (13 = January of year + 1).
 */
export function taxDeadline(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay();
  if (weekday === 6) date.setUTCDate(date.getUTCDate() + 2);
  if (weekday === 0) date.setUTCDate(date.getUTCDate() + 1);
  return `${pad2(date.getUTCDate())}.${pad2(date.getUTCMonth() + 1)}.${date.getUTCFullYear()}`;
}
