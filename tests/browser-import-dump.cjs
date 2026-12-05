// The «Архив 1С 3.0» tab of /import: a data_dump.zip is read in the browser, the organization with its
// branch is chosen by the company BIN, and the chosen sections are saved — contracts before sales and
// purchases, which refer to them, then bank and cash, payroll, powers of attorney and invoices. What
// stays in 1C is listed. Nothing of the archive itself is sent anywhere.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');
const { archive, SALE1, SALE_CONTRACT, GOODS, PAY_IN, ATTORNEY } = require('./dump-archive.cjs');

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

    // The organization with the company BIN is chosen, together with its branch; stock at the last month with entries.
    assert.match(await page.getByLabel('Организация').locator('option:checked').textContent(), /Ромашка \(100740567355\)/);
    await page.getByText('Вместе с филиалами: Ромашка-Юг (филиал).').waitFor();
    assert.equal(await page.getByLabel('Остатки товаров на конец месяца').inputValue(), '2018-03');
    await page.getByLabel('Остатки товаров на конец месяца').fill('2017-12');
    await page.getByText('Остатки товаров: 2 к переносу').waitFor();
    await page.getByText('Контрагенты: 2 к переносу, ошибок 1').waitFor();
    await page.getByText('Продажи: 3 к переносу, пропуск 1').waitFor();
    await page.getByText('Банк и касса: 6 к переносу, пропуск 1').waitFor();
    await page.getByText('Зарплата: 1 к переносу, пропуск 1').waitFor();
    // The balances Suzu will show are those of 1C; documents with no place in Suzu are listed.
    await page.getByText(/касса 3\s000,00 ₸, банк 54\s660,00 ₸ — столько же покажет Suzu/).waitFor();
    await page.getByRole('heading', { name: 'Остаётся в 1С' }).waitFor();
    await page.getByText('Основные средства и НМА').waitFor();

    // The preview of a section explains each row.
    await page.getByRole('tab', { name: 'Продажи' }).click();
    await page.getByRole('cell', { name: /Реализация РМШ-1 от 14\.01\.2017/ }).waitFor();
    await page.getByRole('cell', { name: 'Передача между головной организацией и филиалом', exact: true }).waitFor();

    // Employees are left out this time.
    await page.getByRole('checkbox', { name: /Сотрудники/ }).click();
    const button = page.getByRole('button', { name: /^Перенести \d+$/ });
    assert.equal(await button.textContent(), 'Перенести 21');
    await button.click();
    await page.getByText('Перенесено договоров: 2, контрагентов: 2, позиций номенклатуры: 2, продаж: 3, расходов: 3, операций по банку и кассе: 6, ведомостей: 1, доверенностей: 1, счетов на оплату: 1', { exact: false }).waitFor();

    assert.deepEqual(saves, ['contracts', 'inventory', 'sales', 'expenses', 'transactions', 'payroll', 'powers_of_attorney']);
    assert.deepEqual(invoices.map(i => [i.number, i.client, i.amount, i.status, i.user_id]), [['РМШ-1', 'ТОО "Мир"', 1160, 'Оплачен', identity.user.id]]);
    const receipt = collections.transactions.find(t => t.source1c === `${PAY_IN}|bank`);
    assert.deepEqual([receipt.date, receipt.amount, receipt.type, receipt.paymentMethod, receipt.category], ['20.01.2017', 1160, 'income', 'Банковский перевод', 'Продажи']);
    assert.deepEqual(collections.payroll.map(p => [p.period, p.status, p.totalSalary]), [['Январь 2026', 'Ожидается', 100000]]);
    assert.equal(collections.powers_of_attorney[0].source1c, ATTORNEY);
    assert.deepEqual(inserted.map(c => [c.name, c.bin_iin, c.user_id]), [['ТОО "Мир"', '100440010814', identity.user.id], ['ИП Сидоров', '760720402639', identity.user.id]]);
    const contract = collections.contracts.find(c => c.source1c === SALE_CONTRACT);
    const sale = collections.sales.find(s => s.source1c === SALE1);
    assert.deepEqual([sale.invoiceNumber, sale.date, sale.amount, sale.status, sale.vatRate, sale.contractId], ['РМШ-1', '14.01.2017', 1160, 'оплачено', '16', contract.id]);
    assert.deepEqual(collections.inventory.find(i => i.source1c === GOODS), { id: collections.inventory.find(i => i.source1c === GOODS).id, code: '00000000033', name: 'Беляши', category: 'Выпечка', quantity: 85, price: 38, value: 3230, color: 'Не указан', status: 'В наличии', source1c: GOODS });

    // After the transfer the same archive has nothing new except the employees left out.
    await page.getByText('Договоры: 0 к переносу').waitFor();
    await page.getByText('Сотрудники: 1 к переносу').waitFor();
    await page.getByText('Счета на оплату: 0 к переносу, пропуск 1').waitFor();

    // A file that is not a 1C archive is refused with an explanation.
    await page.locator('input[type=file]').setInputFiles({ name: 'other.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip') });
    await page.getByText('Файл не является ZIP-архивом', { exact: false }).waitFor();

    assert.deepEqual(unexpected, []);
    assert.deepEqual(blocked, []);
    assert.deepEqual(pageErrors, []);
    console.log('browser import: 1C data_dump.zip with an organization, its branch and contracts');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
