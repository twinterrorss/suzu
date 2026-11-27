// Kazakh-language pieces of a contract: amount in words, legal form, common positions and bases.

const ONES = ['', 'бір', 'екі', 'үш', 'төрт', 'бес', 'алты', 'жеті', 'сегіз', 'тоғыз'];
const TENS = ['', 'он', 'жиырма', 'отыз', 'қырық', 'елу', 'алпыс', 'жетпіс', 'сексен', 'тоқсан'];
const SCALES = ['', 'мың', 'миллион', 'миллиард', 'триллион'];

/** A whole number from 0 to 999 999 999 999 999 in Kazakh words: «бір жүз жиырма бес мың». */
export function numberInWordsKk(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0 || value >= 1e15) throw new Error('Число вне поддерживаемого диапазона');
  if (value === 0) return 'нөл';
  const words: string[] = [];
  for (let scale = SCALES.length - 1; scale >= 0; scale--) {
    const triad = Math.floor(value / 1000 ** scale) % 1000;
    if (!triad) continue;
    const hundreds = Math.floor(triad / 100);
    if (hundreds) words.push(ONES[hundreds], 'жүз');
    words.push(TENS[Math.floor(triad / 10) % 10], ONES[triad % 10]);
    if (scale) words.push(SCALES[scale]);
  }
  return words.filter(Boolean).join(' ');
}

/** «Бір жүз он алты мың теңге 00 тиын». */
export function amountInWordsKk(amount: number): string {
  const total = Math.round(amount * 100);
  const text = `${numberInWordsKk(Math.floor(total / 100))} теңге ${String(total % 100).padStart(2, '0')} тиын`;
  return text[0].toLocaleUpperCase('kk') + text.slice(1);
}

export const MONTHS_KK = ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'];
/** «2026 жылғы «27» қараша». */
export function longDateKk(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y} жылғы «${String(d).padStart(2, '0')}» ${MONTHS_KK[m - 1]}`;
}

const FORMS: [RegExp, string][] = [
  [/^ТОО\s+/i, 'ЖШС'], [/^АО\s+/i, 'АҚ'], [/^ПК\s+/i, 'ӨК'], [/^ОО\s+/i, 'ҚБ'], [/^ОФ\s+/i, 'ҚҚ'], [/^КХ\s+/i, 'ШҚ'],
];
/** «ТОО «Ромашка»» → «Ромашка» ЖШС; a name without a known legal form stays. */
export function organizationNameKk(name: string): string {
  const trimmed = name.trim();
  const ip = /^(ИП|Индивидуальный предприниматель)\s+/i;
  if (ip.test(trimmed)) return `Дара кәсіпкер ${trimmed.replace(ip, '')}`;
  for (const [prefix, form] of FORMS) {
    if (prefix.test(trimmed)) return `${trimmed.replace(prefix, '')} ${form}`;
  }
  return trimmed;
}

const POSITIONS: Record<string, string> = {
  'директор': 'директор', 'генеральный директор': 'бас директор', 'исполнительный директор': 'атқарушы директор',
  'управляющий директор': 'басқарушы директор', 'финансовый директор': 'қаржы директоры', 'коммерческий директор': 'коммерциялық директор',
  'председатель правления': 'басқарма төрағасы', 'президент': 'президент', 'руководитель': 'басшы', 'управляющий': 'басқарушы',
  'заместитель директора': 'директордың орынбасары', 'главный бухгалтер': 'бас бухгалтер', 'представитель': 'өкіл',
  'индивидуальный предприниматель': 'дара кәсіпкер',
};
/** Kazakh for a common position; empty when unknown. */
export const positionKk = (position: string) => POSITIONS[position.trim().toLocaleLowerCase('ru').replace(/\s+/g, ' ')] ?? '';

/** Kazakh for a common basis («Устава» → «Жарғы», a power of attorney with its number and date); empty when unknown. */
export function basisKk(basis: string): string {
  const b = basis.trim().replace(/\s+/g, ' ');
  if (/^устава$/i.test(b)) return 'Жарғы';
  if (/^положения$/i.test(b)) return 'Ереже';
  if (/^уведомления о начале деятельности в качестве индивидуального предпринимателя$/i.test(b)) return 'дара кәсіпкер ретінде қызметін бастағаны туралы хабарлама';
  const proxy = /^доверенности(?:\s*(№\s*[^\s,]+))?(?:,?\s*от\s*(\d{2}\.\d{2}\.\d{4})(?:\s*г\.?)?)?$/i.exec(b);
  if (proxy) return [proxy[2] ? proxy[2] + ' ж.' : '', proxy[1] ?? '', 'сенімхат'].filter(Boolean).join(' ');
  return '';
}
