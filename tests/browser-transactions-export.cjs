// Browser export regression against isolated HTTP fixtures; no live account or API writes.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const { unzipSync, strFromU8 } = createRequire(require.resolve('write-excel-file/universal'))('fflate');
const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');

const records = [
  { id: 'export-1', date: '2026-11-22', description: '=1+1 "Сверка"; <b>товар</b>', category: 'Услуги', type: 'expense', amount: 1250.75, paymentMethod: 'Банковский перевод', reference: '=SUM(1;2)' },
  { id: 'export-2', date: '2026-11-21', description: 'Доставка', category: 'Услуги', type: 'expense', amount: 700.25, paymentMethod: 'Наличные', reference: 'Д-002' },
  { id: 'export-3', date: '2026-11-20', description: 'Возврат Сверка', category: 'Продажи', type: 'income', amount: 50.10, paymentMethod: 'Кредитная карта', reference: 'В-003' },
];
const headers = ['Дата', 'Описание', 'Категория', 'Тип', 'Сумма, ₸', 'Способ оплаты', 'Ссылка'];
const exportedRow = ['2026-11-22', records[0].description, 'Услуги', 'Расход', '-1250.75', 'Банковский перевод', '=SUM(1;2)'];

(async () => {
  const browser = await chromium.launch(browserOptions);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const { user, session } = await seedSession(context);
  const errors = [], unexpected = [];
  let mode = 'pending', releaseLoad;
  const pendingLoad = new Promise(resolve => { releaseLoad = resolve; });
  const response = (route, value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
  const blocked = await installMockNetwork(context, async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') return response(route, user);
    if (url.pathname === '/auth/v1/token') return response(route, session);
    if (url.pathname === '/rest/v1/profiles' && request.method() === 'GET') return response(route, [{ id: user.id, full_name: 'Тест', organization_name: 'Компания' }]);
    if (url.pathname === '/rest/v1/user_collections' && request.method() === 'GET' && url.searchParams.get('name') === 'eq.transactions') {
      if (mode === 'pending') await pendingLoad;
      if (mode === 'error') return response(route, { message: 'Тест: загрузка недоступна', code: '42501' }, 403);
      return response(route, { records: mode === 'empty' ? [] : records, revision: 1 });
    }
    unexpected.push(request.method() + ' ' + url.pathname);
    return response(route, { message: 'Unexpected fixture request' }, 500);
  });
  // Prevent the native print dialog and prove that the helper actually requests printing.
  await context.addInitScript(() => {
    window.print = () => { window.top.__transactionPrintCalls = (window.top.__transactionPrintCalls || 0) + 1; };
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const exportButton = page.getByRole('button', { name: 'Экспорт', exact: true });
  const search = page.getByRole('textbox', { name: 'Поиск операций', exact: true });
  async function download(format, extension) {
    await exportButton.click();
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Экспорт в ' + format, exact: true }).click(),
    ]);
    assert.equal(file.suggestedFilename(), 'Операции.' + extension);
    assert.equal(await file.failure(), null);
    const bytes = await fs.readFile(await file.path());
    await file.delete();
    return bytes;
  }
  try {
    await page.goto(APP_URL + '/transactions', { waitUntil: 'domcontentloaded' });
    await page.getByRole('status').filter({ hasText: 'Загрузка операций…' }).waitFor();
    assert.equal(await exportButton.isDisabled(), true, 'No export before data loads');
    assert.equal(await page.getByText('Записи не найдены.', { exact: true }).count(), 0, 'Loading is not an empty report');
    mode = 'success'; releaseLoad();
    await page.getByRole('cell').filter({ hasText: records[0].description }).waitFor();

    // Combined table search + structured filter must drive every export format.
    await search.fill('Сверка');
    assert.equal(await page.locator('tbody tr').count(), 2);
    await page.getByRole('button', { name: 'Фильтр', exact: true }).click();
    await page.getByRole('dialog').getByRole('combobox').first().click();
    await page.getByRole('option', { name: 'Расходы', exact: true }).click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('tbody tr').count(), 1);

    const csv = await download('CSV', 'csv');
    assert.deepEqual([...csv.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'CSV has a UTF-8 BOM for Cyrillic in Excel');
    assert.equal(csv.toString('utf8'), '\uFEFF"Дата";"Описание";"Категория";"Тип";"Сумма, ₸";"Способ оплаты";"Ссылка"\r\n"2026-11-22";"\'=1+1 ""Сверка""; <b>товар</b>";"Услуги";"Расход";"-1250.75";"Банковский перевод";"\'=SUM(1;2)"');
    console.log('PASS transactions CSV: filtered rows, Cyrillic/BOM, signed decimals, quote escaping and formula protection');

    const workbook = await download('Excel', 'xlsx');
    assert.equal(workbook.subarray(0, 2).toString(), 'PK', 'Excel download is an OOXML ZIP, not renamed text');
    const files = unzipSync(workbook);
    for (const name of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']) assert.ok(files[name], name);
    const excelRows = await page.evaluate(({ sheet, shared }) => {
      const parse = xml => new DOMParser().parseFromString(xml, 'application/xml');
      const strings = shared ? [...parse(shared).querySelectorAll('si')].map(item => item.textContent) : [];
      const xml = parse(sheet);
      if (xml.querySelector('parsererror')) throw new Error('Invalid worksheet XML');
      return [...xml.querySelectorAll('sheetData row')].map(row => [...row.querySelectorAll('c')].map(cell => {
        const type = cell.getAttribute('t');
        const raw = cell.querySelector('v')?.textContent ?? '';
        const value = type === 's' ? strings[Number(raw)] : type === 'inlineStr' ? cell.querySelector('is')?.textContent : raw;
        return { type, value, formula: Boolean(cell.querySelector('f')) };
      }));
    }, { sheet: strFromU8(files['xl/worksheets/sheet1.xml']), shared: files['xl/sharedStrings.xml'] ? strFromU8(files['xl/sharedStrings.xml']) : '' });
    assert.equal(excelRows.length, 2, 'Workbook contains exactly the one visible operation');
    assert.deepEqual(excelRows[0].map(cell => cell.value), headers);
    assert.deepEqual(excelRows[1].map(cell => cell.value), [String((Date.UTC(2026, 10, 22) - Date.UTC(1899, 11, 30)) / 86400000), ...exportedRow.slice(1)]);
    assert.ok(!['s', 'inlineStr', 'str'].includes(excelRows[1][0].type), 'Date is an Excel date number');
    assert.ok(!['s', 'inlineStr', 'str'].includes(excelRows[1][4].type), 'Money is numeric, not localized text');
    assert.equal(excelRows.flat().some(cell => cell.formula), false, 'User text never becomes executable Excel formulas');
    console.log('PASS transactions XLSX: real workbook, filtered rows, typed dates/money and literal formula-like text');

    await exportButton.click();
    await page.getByRole('menuitem', { name: 'Печать / PDF', exact: true }).click();
    await page.waitForFunction(() => window.__transactionPrintCalls === 1);
    const printFrame = page.frameLocator('iframe[title="Операции"]');
    assert.deepEqual(await printFrame.locator('thead th').allTextContents(), headers);
    assert.deepEqual(await printFrame.locator('tbody td').allTextContents(), exportedRow);
    assert.equal(await printFrame.locator('tbody tr').count(), 1);
    assert.equal(await printFrame.locator('tbody b').count(), 0, 'Print output escapes HTML in user text');
    console.log('PASS transactions Print/PDF: requested print, matching filtered content, escaped HTML');

    await search.fill('нет такого результата');
    await page.getByText('Записи не найдены.', { exact: true }).waitFor();
    assert.equal(await search.isVisible(), true, 'Search remains usable after an empty result');
    assert.equal(await exportButton.isDisabled(), true, 'No empty filtered export');
    await search.fill('Сверка');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelector('main')?.getBoundingClientRect().x === 0);
    const addButton = page.getByRole('button', { name: 'Добавить операцию', exact: true });
    const geometry = await addButton.evaluate(button => {
      const bounds = button.getBoundingClientRect();
      const label = [...button.querySelectorAll('span')].find(span => span.textContent === 'Добавить операцию');
      const text = label.getBoundingClientRect();
      return { left: bounds.left, right: bounds.right, labelLeft: text.left, labelRight: text.right, labelWidth: label.clientWidth, labelScrollWidth: label.scrollWidth, viewport: window.innerWidth };
    });
    assert.ok(geometry.left >= 0 && geometry.right <= geometry.viewport, 'Add action stays within the 390px viewport: ' + JSON.stringify(geometry));
    assert.ok(geometry.labelLeft >= geometry.left && geometry.labelRight <= geometry.right && geometry.labelScrollWidth <= geometry.labelWidth, 'Full add label is inside the button without clipping');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Operations page has no horizontal overflow');
    console.log('PASS transactions mobile: full add button label fits at 390px, empty search remains editable');

    mode = 'error';
    await page.reload({ waitUntil: 'domcontentloaded' });
    const loadError = page.getByRole('alert').filter({ hasText: 'Не удалось загрузить операции.' });
    await loadError.waitFor({ timeout: 15000 });
    assert.equal(await exportButton.isDisabled(), true, 'Failed load cannot produce an empty or stale export');
    assert.equal(await page.getByText('Записи не найдены.', { exact: true }).count(), 0, 'Failed load is not presented as an empty collection');
    mode = 'success';
    await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
    await search.waitFor();
    assert.equal(await exportButton.isEnabled(), true, 'Export is restored after a successful retry');
    assert.deepEqual(errors, [], 'Browser runtime errors');
    assert.deepEqual(unexpected, [], 'Unexpected API calls');
    assert.deepEqual(blocked, [], 'No export request escapes to an external service');
    console.log('PASS transactions loading/error/retry: explicit states and guarded exports');
  } finally {
    releaseLoad();
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
