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
