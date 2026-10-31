
/**
 * Returns the capitalized Russian month name for a given Date instance, or for the current month if no argument is given.
 */
const RU_MONTHS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

/**
 * Returns the capitalized month name in Russian (for the current month by default).
 */
export function getCurrentRuMonth(date?: Date): string {
  const d = date || new Date();
  return RU_MONTHS[d.getMonth()];
}
