// Genitive case of a full name and a position for «в лице …» in contracts. Rule-based: covers Russian
// and Kazakh names written in Russian (Иванов Иван Иванович, Серикова Айгерим Болатовна,
// Ахметов Ерлан Серикұлы). When the grammatical gender cannot be determined, the name is left
// as is and the result says so, so the user can type the phrase by hand.

export type Gender = 'm' | 'f';

const INITIALS = /^([А-ЯЁӘҒҚҢӨҰҮҺІA-Z]\.)+$/;
const KAZAKH_PATRONYMIC = /(улы|ұлы|кызы|қызы)$/i;
const VOWELS = 'аеёиоуыэюяәөұүі';
/** Male names ending in -а/-я. */
const MALE_A_NAMES = new Set(['никита', 'илья', 'фома', 'кузьма', 'лука', 'савва', 'данила', 'гаврила', 'муса', 'иса', 'жора', 'миша', 'саша', 'паша', 'гоша']);

const lower = (s: string) => s.toLocaleLowerCase('ru');
const swap = (word: string, cut: number, suffix: string) => word.slice(0, word.length - cut) + suffix;
/** -а → -ы, or -и after г, к, х, ж, ш, щ, ч. */
const aEnding = (word: string) => swap(word, 1, /[гкхжшщч]а$/i.test(word) ? 'и' : 'ы');

function patronymicGender(word: string): Gender | null {
  const w = lower(word);
  if (/(вич|ьич|ич)$/.test(w) || /(улы|ұлы)$/.test(w)) return 'm';
  if (/(вна|чна|ична)$/.test(w) || /(кызы|қызы)$/.test(w)) return 'f';
  return null;
}
function surnameGender(word: string): Gender | null {
  const w = lower(word);
  if (/(ова|ева|ёва|ина|ына|ская|цкая)$/.test(w)) return 'f';
  if (/(ов|ев|ёв|ин|ын|ский|цкий)$/.test(w)) return 'm';
  return null;
}
function nameGender(word: string): Gender | null {
  const w = lower(word);
  if (MALE_A_NAMES.has(w)) return 'm';
  if (/[ая]$/.test(w)) return 'f';
  if (w.endsWith('й')) return 'm';
  return null;
}

/** Male names with a vowel that drops out: Пётр → Петра. */
const FLEETING: Record<string, string> = { 'пётр': 'Петра', 'петр': 'Петра', 'павел': 'Павла', 'лев': 'Льва' };

function genitiveFirstName(word: string, gender: Gender): string {
  const w = lower(word);
  if (gender === 'm') {
    if (FLEETING[w]) return FLEETING[w];
    if (/[йь]$/.test(w)) return swap(word, 1, 'я');
    if (w.endsWith('я')) return swap(word, 1, 'и');
    if (w.endsWith('а')) return aEnding(word);
    if (!VOWELS.includes(w.at(-1)!)) return word + 'а';
    return word;
  }
  if (w.endsWith('я') || w.endsWith('ь')) return swap(word, 1, 'и');
  if (w.endsWith('а')) return aEnding(word);
  return word;
}

function genitivePatronymic(word: string, gender: Gender): string {
  if (KAZAKH_PATRONYMIC.test(word)) return word;
  const w = lower(word);
  if (gender === 'm' && w.endsWith('ич')) return word + 'а';
  if (gender === 'f' && w.endsWith('на')) return swap(word, 1, 'ы');
  return word;
}

function genitiveSurnamePart(word: string, gender: Gender): string {
  const w = lower(word);
  if (gender === 'm') {
    if (/(ой|ый)$/.test(w) || /[гкх]ий$/.test(w)) return swap(word, 2, 'ого');
    if (w.endsWith('ий')) return swap(word, 2, 'его');
    if (/(их|ых)$/.test(w)) return word;
    if (/[йь]$/.test(w)) return swap(word, 1, 'я');
    if (w.endsWith('я')) return swap(word, 1, 'и');
    if (w.endsWith('а')) return aEnding(word);
    if (!VOWELS.includes(w.at(-1)!)) return word + 'а';
    return word;
  }
  if (/(ова|ева|ёва|ина|ына)$/.test(w)) return swap(word, 1, 'ой');
  if (/ая$/.test(w)) return swap(word, 2, 'ой');
  if (w.endsWith('я')) return swap(word, 1, 'и');
  if (w.endsWith('а')) return aEnding(word);
  return word;
}

export interface GenitiveName { text: string; gender: Gender | null }

/** «Фамилия Имя Отчество» (or with initials) in the genitive case; unchanged when the gender is unknown. */
export function genitiveFullName(fullName: string): GenitiveName {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { text: '', gender: null };
  const named = words.filter(w => !INITIALS.test(w));
  const [surname, first, patronymic] = [named[0], named[1], named[2]];
  const gender = (patronymic && patronymicGender(patronymic)) || surnameGender(surname) || (first ? nameGender(first) : null);
  if (!gender) return { text: words.join(' '), gender: null };
  let index = 0;
  const declined = words.map(word => {
    if (INITIALS.test(word)) return word;
    const position = index++;
    if (position === 0) return word.split('-').map(part => genitiveSurnamePart(part, gender)).join('-');
    if (position === 1) return genitiveFirstName(word, gender);
    if (position === 2) return genitivePatronymic(word, gender);
    return word;
  });
  return { text: declined.join(' '), gender };
}

/** «Генеральный директор» → «генерального директора»: adjectives and the first noun; the rest stays. */
export function genitivePosition(position: string): string {
  const words = position.trim().split(/\s+/).filter(Boolean);
  let nounDone = false;
  return words.map((word, i) => {
    if (nounDone) return word;
    const isAbbreviation = word.length > 1 && word === word.toLocaleUpperCase('ru');
    const base = i === 0 && !isAbbreviation ? lower(word[0]) + word.slice(1) : word;
    const w = lower(base);
    if (/(ый|ой)$/.test(w) || /[гкх]ий$/.test(w)) return swap(base, 2, 'ого');
    if (w.endsWith('ий')) return swap(base, 2, 'его');
    nounDone = true;
    if (isAbbreviation) return base;
    if (/[йь]$/.test(w)) return swap(base, 1, 'я');
    if (w.endsWith('а')) return aEnding(base);
    if (w.endsWith('я')) return swap(base, 1, 'и');
    if (!VOWELS.includes(w.at(-1)!)) return base + 'а';
    return base;
  }).join(' ');
}

/** «Серикова Айгерим Болатовна» → «Серикова А. Б.»; initials already given stay. */
export function shortName(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return words.join(' ');
  const [surname, ...rest] = words;
  return [surname, rest.map(w => INITIALS.test(w) ? w : w[0].toLocaleUpperCase('ru') + '.').join(' ')].join(' ');
}
