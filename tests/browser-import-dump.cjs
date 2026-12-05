// The «Архив 1С 3.0» tab of /import: a data_dump.zip is read in the browser, the organization with its
// branch is chosen by the company BIN, and the chosen sections are saved — contracts before sales and
// purchases, which refer to them, then bank and cash, payroll, powers of attorney and invoices. What
// stays in 1C is listed. Nothing of the archive itself is sent anywhere.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');
const { archive, SALE_CONTRACT, GOODS, ATTORNEY, ACT } = require('./dump-archive.cjs');

(async () => {
  const browser = await chromium.launch(browserOptions);
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const identity = await seedSession(context);
    const inserted = [], invoices = [], saves = [], unexpected = [], pageErrors = [];
    const collections = {}, revisions = {};
    const reply = (route, data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const blocked = await installMockNetwork(context, async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.endsWith('/auth/v1/user')) return reply(route, identity.user);
      if (url.pathname.endsWith('/auth/v1/token')) return reply(route, identity.session);
      if (url.pathname.endsWith('/profiles')) return reply(route, { id: identity.user.id, full_name: 'Тест', bin_iin: '100740567355', vat_payer: true, entity_type: 'too', tax_regime: 'general' });
      if (url.pathname.endsWith('/clients') && request.method() === 'GET') return reply(route, []);
      if (url.pathname.endsWith('/clients') && request.method() === 'POST') { inserted.push(...request.postDataJSON()); return reply(route, null, 201); }
      if (url.pathname.endsWith('/invoices') && request.method() === 'GET') return reply(route, invoices.map(({ number, client }) => ({ number, client })));
      if (url.pathname.endsWith('/invoices') && request.method() === 'POST') { invoices.push(...request.postDataJSON()); return reply(route, null, 201); }
      if (url.pathname.endsWith('/user_collections')) {
        const name = url.searchParams.get('name').replace(/^eq\./, '');
        return reply(route, { records: collections[name] ?? [], revision: revisions[name] ?? 0 });
      }
      if (url.pathname.endsWith('/rpc/save_user_collection')) {
        const body = request.postDataJSON();
        assert.equal(body.p_revision, revisions[body.p_name] ?? 0);
        saves.push(body.p_name); collections[body.p_name] = body.p_records;
        revisions[body.p_name] = (revisions[body.p_name] ?? 0) + 1;
        return reply(route, revisions[body.p_name]);
      }
      unexpected.push(request.method() + ' ' + url.pathname);
      return reply(route, { message: 'Unexpected test request' }, 500);
    });
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(APP_URL + '/import');
    await page.getByRole('heading', { name: 'Перенос из 1С' }).waitFor();
    await page.getByRole('tab', { name: 'Архив 1С 3.0 (data_dump.zip)' }).click();
    const buffer = Buffer.from(await archive().arrayBuffer());
    await page.locator('input[type=file]').setInputFiles({ name: 'data_dump.zip', mimeType: 'application/zip', buffer });
    await page.getByRole('heading', { name: 'Что переносим' }).waitFor();

    // The organization with the company BIN is chosen, together with its branch; accounting starts on 1 January of the last year with entries.
    assert.match(await page.getByLabel('Организация').locator('option:checked').textContent(), /Ромашка \(100740567355\)/);
    await page.getByText('Вместе с филиалами: Ромашка-Юг (филиал).').waitFor();
    assert.equal(await page.getByLabel('Начало учёта в Suzu').inputValue(), '2018-01-01');
    await page.getByText('Остатки товаров — на 31.03.2018', { exact: false }).waitFor();
    await page.getByLabel('Начало учёта в Suzu').fill('2017-03-01');
    await page.getByText('Долги на начало учёта: 2 к переносу, пропуск 1').waitFor();
    await page.getByText('Остатки товаров: 2 к переносу').waitFor();
    await page.getByText('Контрагенты: 3 к переносу, ошибок 1').waitFor();
    await page.getByText('Продажи: 3 к переносу, пропуск 1').waitFor();
    await page.getByText('Поступления (расходы): 5 к переносу, пропуск 1').waitFor();
    await page.getByText('Банк и касса: 4 к переносу').waitFor();
    await page.getByText('Зарплата: 2 к переносу, пропуск 1').waitFor();
    await page.getByText('не попадают: это доходы и расходы прошлых периодов', { exact: false }).waitFor();
    // The balances Suzu will show are those of 1C; documents with no place in Suzu are listed.
    await page.getByText(/касса 3\s000,00 ₸, банк 54\s660,00 ₸ — столько же покажет Suzu/).waitFor();
    await page.getByRole('heading', { name: 'Остаётся в 1С' }).waitFor();
    await page.getByText('Основные средства и НМА').waitFor();

    // The preview of a section explains each row.
    await page.getByRole('tab', { name: 'Долги на начало учёта' }).click();
    await page.getByRole('cell', { name: 'Долг покупателя: ТОО "Мир", Реализация РМШ-2 от 20.02.2017', exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Продажи' }).click();
    await page.getByRole('cell', { name: 'Передача между головной организацией и филиалом', exact: true }).waitFor();

    // Employees are left out this time.
    await page.getByRole('checkbox', { name: /Сотрудники/ }).click();
    const button = page.getByRole('button', { name: /^Перенести \d+$/ });
    assert.equal(await button.textContent(), 'Перенести 24');
    await button.click();
    await page.getByText('Перенесено договоров: 2, контрагентов: 3, позиций номенклатуры: 2, долгов покупателей: 1, продаж: 3, долгов поставщикам: 1, расходов: 5, операций по банку и кассе: 4, ведомостей: 2, доверенностей: 1', { exact: false }).waitFor();

    assert.deepEqual(saves, ['contracts', 'inventory', 'sales', 'expenses', 'transactions', 'payroll', 'powers_of_attorney']);
    assert.deepEqual(inserted.map(c => [c.name, c.bin_iin, c.country, c.user_id]), [['ТОО "Мир"', '100440010814', 'KZ', identity.user.id], ['ООО "Радуга"', '', 'RU', identity.user.id], ['ИП Сидоров', '760720402639', 'KZ', identity.user.id]]);
    // PostgREST inserts a batch by the union of keys, filling missing ones with NULL: every row needs the same columns.
    assert.equal(new Set(inserted.map(c => Object.keys(c).sort().join(','))).size, 1, 'client rows of one batch have the same keys');
    assert.deepEqual(invoices, [], 'the only invoice is dated before the start');
    const contract = collections.contracts.find(c => c.source1c === SALE_CONTRACT);
    const debt = collections.sales.find(s => s.openingBalance);
    assert.deepEqual([debt.invoiceNumber, debt.client, debt.amount, debt.status, debt.contractId], ['РМШ-2', 'ТОО "Мир"', 1120, 'ожидание', contract.id]);
    // The act at two VAT rates is saved as two sales; the dollar purchase in tenge at the 1C rate.
    assert.deepEqual(collections.sales.filter(s => s.source1c?.startsWith(ACT)).map(s => [s.invoiceNumber, s.date, s.amount, s.vatRate, s.openingBalance]),
      [['РМШ-1 (часть 1/2)', '10.03.2017', 2320, '16', undefined], ['РМШ-1 (часть 2/2)', '10.03.2017', 500, 'none', undefined]]);
    assert.deepEqual(collections.expenses.map(e => [e.title, e.amount, e.openingBalance, e.isReturn, e.importVat]), [
      ['Долг поставщику ИП Сидоров, Поступление РМШ-10 от 01.02.2017', 5000, true, undefined, undefined],
      ['ИП Сидоров, документ РМШ-11', 47000, undefined, undefined, undefined],
      ['Возврат поставщику ИП Сидоров, документ РМШ-2', 1000, undefined, true, undefined],
      ['Таможенная пошлина и сборы, ГТД 55501/280317/0000001', 700, undefined, undefined, undefined],
      ['НДС на импорт, ГТД 55501/280317/0000001', 1260, undefined, undefined, true],
      ['НДС на импорт, заявление о ввозе из ЕАЭС 777/290317/1', 600, undefined, undefined, true],
    ]);
    assert.equal(collections.sales.find(s => s.isReturn).amount, 116);
    assert.deepEqual(collections.transactions.map(t => [t.date, t.amount, t.type]), [['01.03.2017', 3000, 'income'], ['01.03.2017', 101160, 'income'], ['01.03.2017', 47000, 'expense'], ['31.03.2017', 500, 'income']]);
    assert.deepEqual(collections.payroll.map(p => [p.period, p.status, p.totalSalary]), [['Январь 2026', 'Ожидается', 300000], ['Март 2026', 'Ожидается', 90000]]);
    assert.equal(collections.powers_of_attorney[0].source1c, ATTORNEY);
    assert.deepEqual(collections.inventory.find(i => i.source1c === GOODS), { id: collections.inventory.find(i => i.source1c === GOODS).id, code: '00000000033', name: 'Беляши', category: 'Выпечка', quantity: 95, price: 38, value: 3610, color: 'Не указан', status: 'В наличии', source1c: GOODS });

    // After the transfer the same archive has nothing new except the employees left out.
    await page.getByText('Договоры: 0 к переносу').waitFor();
    await page.getByText('Сотрудники: 1 к переносу').waitFor();
    // Another start day would double the balances: the earlier day is offered.
    await page.getByLabel('Начало учёта в Suzu').fill('2017-01-01');
    await page.getByText('Остатки денег и долгов уже перенесены на 01.03.2017', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'Выбрать 01.03.2017' }).click();
    assert.equal(await page.getByLabel('Начало учёта в Suzu').inputValue(), '2017-03-01');
    await page.getByText('Долги на начало учёта: 0 к переносу, пропуск 3').waitFor();

    // A file that is not a 1C archive is refused with an explanation.
    await page.locator('input[type=file]').setInputFiles({ name: 'other.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip') });
    await page.getByText('Файл не является ZIP-архивом', { exact: false }).waitFor();

    // In «Продажи» the debt is marked and shown apart; reports and taxes leave it out.
    await page.goto(APP_URL + '/sales');
    await page.getByText('Долг на начало').first().waitFor();
    await page.getByText('Долги покупателей на начало учёта').waitFor();
    // The return from the buyer counts with a minus.
    assert.match(await page.getByLabel('Общая сумма продаж').textContent(), /^2\s704 ₸$/);
    await page.getByText('Возврат', { exact: true }).first().waitFor();
    await page.getByText('В т.ч. возвраты от покупателей').waitFor();
    await page.goto(APP_URL + '/reports');
    await page.getByRole('heading', { name: 'Отчёты' }).waitFor();
    await page.getByText('10.03.2017').first().waitFor();
    assert.match(await page.locator('main').innerText(), /Продажи\n2\s704 ₸\nРасходы\n48\s560 ₸/, 'the opening debts are not sales or expenses of the period');

    // A return entered by hand: the «Возврат от покупателя» box marks the sale, the summary goes down.
    await page.goto(APP_URL + '/sales');
    await page.getByRole('button', { name: 'Добавить продажу', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Номер счета *', { exact: true }).fill('ВОЗ-1');
    await dialog.getByLabel('Клиент', { exact: false }).fill('ТОО "Мир"');
    await dialog.getByLabel('Сумма (₸) *', { exact: true }).fill('204');
    await dialog.getByLabel('Дата *', { exact: true }).fill('30.03.2017');
    await dialog.getByRole('checkbox', { name: /Возврат от покупателя/ }).check();
    await dialog.getByRole('button', { name: 'Добавить', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(collections.sales.find(s => s.invoiceNumber === 'ВОЗ-1').isReturn, true);
    assert.match(await page.getByLabel('Общая сумма продаж').textContent(), /^2\s500 ₸$/);

    assert.deepEqual(unexpected, []);
    assert.deepEqual(blocked, []);
    assert.deepEqual(pageErrors, []);
    console.log('browser import: 1C data_dump.zip with an organization, its branch and contracts');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
