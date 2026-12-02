const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
require('./load.cjs');
const Z = require('../src/utils/import1c/zip.ts');
const X = require('../src/utils/import1c/xlsx.ts');
const E = require('../src/utils/import1c/excel.ts');

/** A minimal ZIP writer: stored or deflated entries, UTF-8 names. */
function zip(files) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content, deflate = true] of files) {
    const data = Buffer.from(content), packed = deflate ? zlib.deflateRawSync(data) : data, nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc(data), 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x800, 8); central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(crc(data), 16); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed); centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return new Blob([...locals, dir, end]);
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** An .xlsx laid out like a 1C report: shared strings, a title above the header, a date style. */
function xlsx(rows) {
  const strings = [];
  const sid = s => { let i = strings.indexOf(s); if (i < 0) { i = strings.length; strings.push(s); } return i; };
  const letter = i => String.fromCharCode(65 + i);
  const sheetRows = rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => {
    const ref = letter(c) + (r + 1);
    if (v === null) return '';
    if (v instanceof Date) return `<c r="${ref}" s="1"><v>${(v - Date.UTC(1899, 11, 30)) / 86400000}</v></c>`;
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="s"><v>${sid(v)}</v></c>`;
  }).join('')}</row>`).join('');
  return zip([
    ['[Content_Types].xml', '<Types/>'],
    ['xl/workbook.xml', '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Лист1" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/styles.xml', '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="DD.MM.YYYY"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>'],
    ['xl/sharedStrings.xml', `<sst>${strings.map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`, false],
    ['xl/worksheets/sheet1.xml', `<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`],
  ]);
}

test('import 1C: ZIP entries are read stored and deflated, with UTF-8 names', async () => {
  const blob = zip([['Data/Catalog.Контрагенты.xml', '<a>привет</a>'], ['plain.txt', 'stored', false]]);
  const entries = await Z.openZip(blob);
  assert.deepEqual([...entries.keys()], ['Data/Catalog.Контрагенты.xml', 'plain.txt']);
  assert.equal(await Z.entryText(blob, entries.get('Data/Catalog.Контрагенты.xml')), '<a>привет</a>');
  assert.equal(await Z.entryText(blob, entries.get('plain.txt')), 'stored');
  await assert.rejects(Z.openZip(new Blob(['not a zip at all'])), /не является ZIP/);
});

test('import 1C: an .xlsx from a real writer keeps text, numbers and dates', async () => {
  const { default: writeExcelFile } = require('write-excel-file/node');
  const buffer = await writeExcelFile([
    [{ value: 'ФИО', type: String }, { value: 'Дата приема', type: String }, { value: 'Оклад', type: String }],
    [{ value: 'Иванов Иван', type: String }, { value: new Date('2024-03-15T00:00:00Z'), type: Date, format: 'dd.mm.yyyy' }, { value: 350000.5, type: Number }],
  ]).toBuffer();
  const rows = await X.readXlsx(new Blob([buffer]));
  assert.deepEqual(rows, [['ФИО', 'Дата приема', 'Оклад'], ['Иванов Иван', '2024-03-15', 350000.5]]);
});

test('import 1C: old .xls and non-Excel files get a clear message', async () => {
  await assert.rejects(X.readXlsx(new Blob([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])])), /\.xls.*Лист Excel 2007/);
  await assert.rejects(X.readXlsx(new Blob(['<html>'])), /\.xlsx/);
});

test('import 1C: counterparties from a 1C list', async () => {
  const rows = await X.readXlsx(xlsx([
    ['Контрагенты'],
    [],
    ['Наименование', 'ИИН/БИН', 'Юр./физ. лицо', 'Телефон', 'E-mail', 'Юридический адрес'],
    ['ТОО «Ромашка & К»', '010140000123', 'Юридическое лицо', '+7 701 000 00 00', 'info@romashka.kz', 'Алматы'],
    ['ИП Сериков', '880101300456', 'Юридическое лицо', null, 'не указан', null],
    ['Ахметов Ержан', '9001 0130 0789', 'Физическое лицо', null, null, null],
    ['Global LLC', null, 'Юридическое лицо', null, null, null],
    ['ТОО Короткий', '12345', null, null, null, null],
    ['ТОО Повтор', '010140000123', null, null, null, null],
    ['ТОО Уже есть', '990140000111', null, null, null, null],
    ['Банк', '010140000999', 'Юридическое лицо', null, null, null],
    ['Итого', null, null, null, null, null],
  ]));
  const header = E.findHeader(rows, 'clients');
  assert.equal(header, 2);
  const mapping = E.autoMap(rows[header], 'clients');
  assert.deepEqual(mapping, { name: 0, bin_iin: 1, kind: 2, phone: 3, email: 4, address: 5, contact_person: null, notes: null });
  const plan = E.planImport('clients', rows, header, mapping, { clientBins: new Set(['990140000111']), inventory: [], employeeNames: new Set() });
  assert.deepEqual(plan.map(p => [p.row, p.action]), [[4, 'add'], [5, 'add'], [6, 'add'], [7, 'error'], [8, 'error'], [9, 'skip'], [10, 'skip'], [11, 'add'], [12, 'skip']]);
  assert.deepEqual(plan[0].record, { type: 'too', other_type: '', name: 'ТОО «Ромашка & К»', bin_iin: '010140000123', phone: '+7 701 000 00 00', email: 'info@romashka.kz', address: 'Алматы', contact_person: null, notes: null });
  assert.equal(plan[1].record.type, 'ip');
  assert.equal(plan[1].record.email, null);
  assert.equal(plan[1].record.notes, 'Email из 1С: не указан');
  assert.deepEqual([plan[2].record.type, plan[2].record.bin_iin], ['private', '900101300789']);
  assert.deepEqual([plan[7].record.type, plan[7].record.other_type], ['other', 'Юридическое лицо']);
  assert.match(plan[3].message, /Не указан БИН/);
  assert.match(plan[4].message, /12 цифр.*5/);
  assert.deepEqual(E.summarize(plan), { add: 4, update: 0, skip: 3, error: 2 });
});

test('import 1C: stock balances add new goods and update the same code', async () => {
  const rows = await X.readXlsx(xlsx([
    ['Остатки товаров на 01.01.2027'],
    ['Номенклатура', 'Код', 'Группа номенклатуры', 'Количество', 'Сумма'],
    ['Ламинат Дуб', 'LAM-01', 'Ламинат', '12', '42 000,00'],
    ['Стол', 'СТ-01', null, 3, 36000],
    ['Стул', null, 'Мебель', 2, null],
    ['Краска', 'КР-1', 'Краски', -1, 100],
    ['Гвозди', 'ГВ', 'Метизы', '1 000,5', '2 001'],
    ['Ламинат Дуб', 'lam-01', null, 1, 10],
    ['Итого', null, null, 1017.5, 80101],
  ]));
  const header = E.findHeader(rows, 'inventory');
  const mapping = E.autoMap(rows[header], 'inventory');
  assert.deepEqual(mapping, { name: 0, code: 1, category: 2, quantity: 3, price: null, sum: 4 });
  const existing = [{ id: 'old', code: 'LAM-01', name: 'Ламинат', category: 'Пол', quantity: 5, price: 3000, value: 15000, color: 'Дуб', status: 'Мало' }];
  let n = 0;
  const plan = E.planImport('inventory', rows, header, mapping, { clientBins: new Set(), inventory: existing, employeeNames: new Set() }, () => 'new' + ++n);
  assert.deepEqual(plan.map(p => p.action), ['update', 'add', 'error', 'error', 'add', 'skip', 'skip']);
  assert.deepEqual(plan[0].record, { id: 'old', code: 'LAM-01', name: 'Ламинат Дуб', category: 'Ламинат', quantity: 12, price: 3500, value: 42000, color: 'Дуб', status: 'В наличии' });
  assert.equal(plan[0].message, 'Остаток 5 → 12');
  assert.deepEqual(plan[1].record, { id: 'new1', code: 'СТ-01', name: 'Стол', category: 'Без группы', quantity: 3, price: 12000, value: 36000, color: 'Не указан', status: 'Мало' });
  assert.match(plan[2].message, /Нет цены/);
  assert.match(plan[3].message, /Отрицательный/);
  // Every record passes the server rule value = round(quantity × price, 2).
  for (const p of plan.filter(p => p.record)) assert.ok(Math.abs(p.record.value - Math.round(p.record.quantity * p.record.price * 100) / 100) <= 0.01);
  assert.deepEqual([plan[4].record.quantity, plan[4].record.price, plan[4].record.value], [1000.5, 2, 2001]);
});

test('import 1C: employees skip the dismissed and people already in Suzu', async () => {
  const rows = await X.readXlsx(xlsx([
    ['Сотрудник', 'Должность', 'Дата приема', 'Оклад', 'Вид занятости', 'Дата увольнения'],
    ['Иванов Иван Иванович', 'Бухгалтер', new Date(Date.UTC(2024, 2, 15)), 350000, 'Основное место работы', null],
    ['Петрова Анна', 'Кассир', '01.02.2025 0:00:00', '180 000,50', 'Внутреннее совместительство', null],
    ['Сидоров Олег', 'Водитель', '10.10.2020', 200000, null, '31.12.2025'],
    ['Анна Смирнова', 'Маркетолог', '20.02.2023', 280000, null, null],
    ['Без даты', 'Курьер', null, 100000, null, null],
    ['Кривая дата', 'Курьер', '31.02.2025', 100000, null, null],
  ]));
  const header = E.findHeader(rows, 'employees');
  const mapping = E.autoMap(rows[header], 'employees');
  const plan = E.planImport('employees', rows, header, mapping, { clientBins: new Set(), inventory: [], employeeNames: new Set(['анна смирнова']) }, () => 'id');
  assert.deepEqual(plan.map(p => p.action), ['add', 'add', 'skip', 'skip', 'error', 'error']);
  assert.deepEqual(plan[0].record, { id: 'id', name: 'Иванов Иван Иванович', position: 'Бухгалтер', employmentType: 'Полная ставка', salary: 350000, hireDate: '2024-03-15', avatarText: 'ИИ' });
  assert.deepEqual([plan[1].record.hireDate, plan[1].record.salary, plan[1].record.employmentType], ['2025-02-01', 180000.5, 'Частичная занятость']);
  assert.equal(plan[2].message, 'Уволен');
});

test('import 1C: numbers and dates in 1C spelling', () => {
  assert.deepEqual(['1 234 567,89', '1234567.89', '1,234,567.89', '1.234.567,89', '42 000,00 тг', '', 'abc', 7].map(E.parseNumber), [1234567.89, 1234567.89, 1234567.89, 1234567.89, 42000, null, NaN, 7]);
  assert.deepEqual(['15.01.2024', '5.1.2024 0:00:00', '2024-01-15', '15.01.24', '31.02.2024', 'вчера', null].map(E.parseDate), ['2024-01-15', '2024-01-05', '2024-01-15', '2024-01-15', '', '', null]);
  assert.equal(X.serialToDate(45306), '2024-01-15');
  assert.deepEqual(E.clientType('АО «Казахтелеком»', ''), { type: 'ao', other_type: '' });
  assert.deepEqual(E.clientType('ЖШС «Алма»', ''), { type: 'too', other_type: '' });
  assert.deepEqual(E.clientType('Ромашка', ''), { type: 'other', other_type: 'Из 1С' });
});
