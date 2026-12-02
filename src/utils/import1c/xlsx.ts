// Reads the first worksheet of an .xlsx file into rows of plain values, in the browser and without
// libraries. 1C saves lists and reports as "Лист Excel 2007 (*.xlsx)", which is what this expects.
import { entryText, openZip, ZipError } from './zip';

export type Cell = string | number | null;

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export function decodeXml(text: string): string {
  return text
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => name[0] === '#'
      ? String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10))
      : ENTITIES[name] ?? whole)
    .replace(/_x([0-9A-F]{4})_/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
}

const attr = (tag: string, name: string) => tag.match(new RegExp('\\s' + name + '="([^"]*)"'))?.[1];

/** Text of a shared or inline string: all <t> runs, without phonetic hints. */
function runsText(xml: string): string {
  return decodeXml([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => m[1]).join(''));
}

const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
/** For each cell style index: whether numbers in it are dates. */
function dateStyles(styles: string): boolean[] {
  const custom = new Map<number, string>();
  for (const m of styles.matchAll(/<numFmt\b[^>]*>/g)) custom.set(Number(attr(m[0], 'numFmtId')), decodeXml(attr(m[0], 'formatCode') ?? ''));
  const xfs = styles.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/)?.[0] ?? '';
  return [...xfs.matchAll(/<xf\b[^>]*>/g)].map(m => {
    const id = Number(attr(m[0], 'numFmtId') ?? 0);
    if (DATE_FORMAT_IDS.has(id)) return true;
    // A custom format is a date when it has day/month/year codes outside quotes and brackets.
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    return /[dy]|m{3,}/i.test(code) || /d.*m|m.*y/i.test(code);
  });
}

/** Excel serial day (1900 system) to YYYY-MM-DD. */
export function serialToDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
  return date.toISOString().slice(0, 10);
}

const columnIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

export const MAX_ROWS = 100000;

/** Rows are indexed from 0 for Excel row 1; empty rows stay as empty arrays so row numbers match Excel. */
export async function readXlsx(file: Blob): Promise<Cell[][]> {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0)
    throw new ZipError('Это файл старого формата Excel (.xls). В 1С сохраните его как «Лист Excel 2007 (*.xlsx)»');
  let entries;
  try { entries = await openZip(file); } catch { throw new ZipError('Не удалось прочитать файл. Нужен файл Excel в формате .xlsx'); }
  const get = (path: string) => entries.get(path) ?? [...entries.values()].find(e => e.name.toLowerCase() === path.toLowerCase());
  const workbook = get('xl/workbook.xml');
  if (!workbook) throw new ZipError('В файле нет книги Excel. Нужен файл .xlsx');
  const firstSheet = (await entryText(file, workbook)).match(/<sheet\b[^>]*>/)?.[0];
  const relId = firstSheet && (attr(firstSheet, 'r:id') ?? firstSheet.match(/\sr:id="([^"]*)"/)?.[1]);
  const rels = get('xl/_rels/workbook.xml.rels');
  let target = 'worksheets/sheet1.xml';
  if (relId && rels) {
    const rel = [...(await entryText(file, rels)).matchAll(/<Relationship\b[^>]*>/g)].find(m => attr(m[0], 'Id') === relId);
    target = rel ? decodeXml(attr(rel[0], 'Target') ?? target) : target;
  }
  const sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  const sheet = get(sheetPath);
  if (!sheet) throw new ZipError('В книге не найден лист с данными');
  const sharedEntry = get('xl/sharedStrings.xml');
  const shared = sharedEntry ? [...(await entryText(file, sharedEntry)).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => runsText(m[1] ?? '')) : [];
  const stylesEntry = get('xl/styles.xml');
  const dates = stylesEntry ? dateStyles(await entryText(file, stylesEntry)) : [];

  const rows: Cell[][] = [];
  const xml = await entryText(file, sheet);
  for (const rowMatch of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const number = Number(attr(rowMatch[1] + ' ', 'r') ?? rows.length + 1);
    if (number > MAX_ROWS) throw new ZipError(`В файле больше ${MAX_ROWS.toLocaleString('ru')} строк. Разделите выгрузку на части`);
    const cells: Cell[] = [];
    for (const c of (rowMatch[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = c[1] + ' ', body = c[2] ?? '';
      const ref = attr(tag, 'r');
      const index = ref ? columnIndex(ref) : cells.length;
      const type = attr(tag, 't');
      const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value: Cell = null;
      if (type === 's') value = raw === undefined ? null : shared[Number(raw)] ?? null;
      else if (type === 'inlineStr') value = runsText(body.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? '');
      else if (type === 'str' || type === 'e') value = raw === undefined ? null : decodeXml(raw);
      else if (type === 'b') value = raw === '1' ? 'да' : 'нет';
      else if (raw !== undefined) {
        const n = Number(raw);
        value = Number.isFinite(n) && dates[Number(attr(tag, 's') ?? 0)] ? serialToDate(n) ?? n : Number.isFinite(n) ? n : decodeXml(raw);
      }
      if (typeof value === 'string') value = value.trim() || null;
      cells[index] = value;
    }
    for (let i = 0; i < cells.length; i++) if (cells[i] === undefined) cells[i] = null;
    while (rows.length < number - 1) rows.push([]);
    rows[number - 1] = cells;
  }
  return rows;
}
