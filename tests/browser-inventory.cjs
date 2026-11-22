const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');

(async () => {
  const browser = await chromium.launch(browserOptions);
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    const identity = await seedSession(context);
    let records = [
      { id: '1', code: 'L1', name: 'Ламинат Ясень', category: 'Ламинат', color: 'Белый', quantity: 3, price: 500, value: 1500, status: 'Мало' },
      { id: '2', code: 'L2', name: 'Ламинат Дуб', category: 'Ламинат', color: 'Дуб', quantity: 12, price: 100, value: 1200, status: 'В наличии' },
      { id: '3', code: 'L3', name: 'Ламинат Венге', category: 'Ламинат', color: 'Венге', quantity: 0, price: 400, value: 0, status: 'Нет в наличии' },
      { id: '4', code: 'M1', name: 'Стул', category: 'Мебель', color: 'Бук', quantity: 1, price: 500, value: 500, status: 'Мало' },
    ];
    let revision = 0, failReads = false, failSave = false, releaseInitialLoad;
    const initialLoad = new Promise(resolve => { releaseInitialLoad = resolve; });
    const unexpected = [], pageErrors = [], prints = [];
    const reply = (route, data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const blocked = await installMockNetwork(context, async route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/auth/v1/user')) return reply(route, identity.user);
      if (url.pathname.endsWith('/auth/v1/token')) return reply(route, identity.session);
      if (url.pathname.endsWith('/profiles')) return reply(route, { id: identity.user.id, full_name: 'Тест' });
      if (url.pathname.endsWith('/user_collections')) {
        assert.equal(url.searchParams.get('name'), 'eq.inventory');
        await initialLoad;
        return failReads ? reply(route, { message: 'Тест: инвентарь недоступен' }, 403) : reply(route, { records, revision });
      }
      if (url.pathname.endsWith('/rpc/save_user_collection')) {
        if (failSave) return reply(route, { message: 'Тест: удаление недоступно' }, 403);
        const body = route.request().postDataJSON();
        assert.equal(body.p_name, 'inventory');
        assert.equal(body.p_revision, revision);
        records = body.p_records;
        return reply(route, ++revision);
      }
      unexpected.push(url.pathname);
      return reply(route, { message: 'Unexpected test request' }, 500);
    });
    await context.exposeBinding('recordInventoryPrint', (_source, table) => prints.push(table));
    await context.addInitScript(() => {
      window.print = async () => {
        await window.recordInventoryPrint({
          title: document.title,
          rows: [...document.querySelectorAll('tbody tr')].map(row => [...row.querySelectorAll('td')].map(cell => cell.textContent)),
        });
        window.top.inventoryPrintCaptured = true;
      };
    });
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    const reportButton = page.getByRole('button', { name: 'Отчет', exact: true });
    const search = page.getByPlaceholder('Поиск по названию, коду или категории');
    const rowCodes = () => page.locator('tbody tr').evaluateAll(rows => rows.filter(row => row.children.length === 9).map(row => row.children[0].textContent));
    const waitCodes = async expected => {
      await page.waitForFunction(codes => JSON.stringify([...document.querySelectorAll('tbody tr')].filter(row => row.children.length === 9).map(row => row.children[0].textContent)) === JSON.stringify(codes), expected);
      assert.deepEqual(await rowCodes(), expected);
    };
    const sort = async name => {
      await page.getByRole('button', { name: 'Сортировать', exact: true }).click();
      await page.getByRole('menuitemradio', { name, exact: true }).click();
    };
    await page.goto(APP_URL + '/inventory');
    await page.getByRole('heading', { name: 'Инвентарь', exact: true }).waitFor();
    assert.equal(await reportButton.isDisabled(), true, 'No report before the inventory loads');
    releaseInitialLoad();
    await waitCodes(['L1', 'L2', 'L3', 'M1']);
    await sort('Название: А–Я');
    await waitCodes(['L3', 'L2', 'L1', 'M1']);
    await sort('Количество: сначала больше');
    await waitCodes(['L2', 'L1', 'L3', 'M1']);
    await sort('Стоимость: сначала больше');
    await waitCodes(['L1', 'L2', 'L3', 'M1']);
    await sort('Название: Я–А');
    await waitCodes(['L1', 'L2', 'L3', 'M1']);
    await search.fill('  лАмИнАт  ');
    await sort('Количество: сначала меньше');
    await waitCodes(['L3', 'L1', 'L2']);
    assert.equal(await page.getByRole('cell', { name: 'Мебель', exact: true }).count(), 0, 'Filtered categories disappear too');
    assert.match(await page.locator('main').innerText(), /Внутри каждой категории: Количество: сначала меньше/);
    await reportButton.click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'CSV для Excel', exact: true }).click(),
    ]);
    const chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const csv = Buffer.concat(chunks).toString('utf8');
    assert.equal(csv.charCodeAt(0), 0xfeff, 'UTF-8 BOM for Excel');
    const lines = csv.slice(1).split('\r\n');
    assert.equal(lines.length, 4, 'Only the three visible items are exported');
    assert.deepEqual(lines.slice(1).map(line => line.split(';')[0]), ['"L3"', '"L1"', '"L2"'], 'CSV follows the displayed order');
    assert.equal(lines[2], '"L1";"Ламинат Ясень";"Ламинат";"Белый";"3";"500";"1500";"Мало"');
    assert.ok(!csv.includes('Стул'), 'Filtered-out item is absent from report');
    await reportButton.click();
    await page.getByRole('menuitem', { name: 'Печать / PDF', exact: true }).click();
    await page.waitForFunction(() => window.inventoryPrintCaptured === true);
    assert.equal(prints.length, 1, 'Print command invoked');
    assert.deepEqual(prints[0].rows.map(row => row[0]), ['L3', 'L1', 'L2'], 'Print matches visible items and order');
    assert.equal(prints[0].rows[1][6], '1500');
    await search.fill('L2');
    await waitCodes(['L2']);
    await search.fill('unknown-product');
    await page.getByRole('cell', { name: 'Товары не найдены', exact: true }).waitFor();
    assert.deepEqual(await rowCodes(), []);
    assert.equal(await reportButton.isDisabled(), true, 'No report for an empty search');
    await search.fill('');
    await waitCodes(['L3', 'L1', 'L2', 'M1']);
    console.log('PASS inventory: grouped sort, trimmed search, matching CSV and print, empty report disabled');

    failSave = true;
    const itemRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'L2', exact: true }) });
    await itemRow.getByRole('button', { name: 'Удалить', exact: true }).click();
    const deleteDialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Удалить товар', exact: true }) });
    await deleteDialog.getByRole('button', { name: 'Удалить', exact: true }).click();
    await page.getByText('Изменения не сохранены: Тест: удаление недоступно', { exact: true }).waitFor();
    assert.equal(await deleteDialog.isVisible(), true, 'Failed delete keeps confirmation open');
    assert.equal(records.length, 4);
    assert.equal(await page.getByText('Товар удалён', { exact: true }).count(), 0, 'No false delete success');
    failSave = false;
    await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Отчет')?.disabled);
    await deleteDialog.getByRole('button', { name: 'Удалить', exact: true }).click();
    await deleteDialog.waitFor({ state: 'hidden' });
    await waitCodes(['L3', 'L1', 'M1']);
    assert.equal(records.length, 3);
    console.log('PASS inventory: failed delete preserves item and dialog; retry removes item');

    failReads = true;
    await page.reload();
    await page.getByRole('alert').filter({ hasText: 'Не удалось загрузить инвентарь.' }).waitFor({ timeout: 15000 });
    assert.equal(await reportButton.isDisabled(), true, 'No export on load failure');
    failReads = false;
    await page.getByRole('button', { name: 'Повторить', exact: true }).click();
    await waitCodes(['L1', 'L3', 'M1']);
    assert.equal(await reportButton.isDisabled(), false);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(blocked, []);
    console.log('PASS inventory: failed load disables report; retry restores data');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
