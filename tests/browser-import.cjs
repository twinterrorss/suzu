const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { default: writeExcelFile } = require('write-excel-file/node');
const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');

const sheet = rows => writeExcelFile(rows.map(row => row.map(value => value === null ? null
  : value instanceof Date ? { value, type: Date, format: 'dd.mm.yyyy' }
  : { value, type: typeof value === 'number' ? Number : String }))).toBuffer();
const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

(async () => {
  const browser = await chromium.launch(browserOptions);
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const identity = await seedSession(context);
    const inserted = [], saved = [], unexpected = [], pageErrors = [];
    let employees = [{ id: 'e1', name: 'Анна Смирнова', position: 'Маркетолог', employmentType: 'Полная ставка', salary: 280000, hireDate: '2023-02-20', avatarText: 'АС' }];
    let revision = 3;
    const reply = (route, data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const blocked = await installMockNetwork(context, async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.endsWith('/auth/v1/user')) return reply(route, identity.user);
      if (url.pathname.endsWith('/auth/v1/token')) return reply(route, identity.session);
      if (url.pathname.endsWith('/profiles')) return reply(route, { id: identity.user.id, full_name: 'Тест' });
      if (url.pathname.endsWith('/clients') && request.method() === 'GET') return reply(route, [{ bin_iin: '990140000111' }]);
      if (url.pathname.endsWith('/clients') && request.method() === 'POST') { inserted.push(...request.postDataJSON()); return reply(route, null, 201); }
      if (url.pathname.endsWith('/user_collections')) {
        const name = url.searchParams.get('name');
        return reply(route, name === 'eq.employees' ? { records: employees, revision } : { records: [], revision: 0 });
      }
      if (url.pathname.endsWith('/rpc/save_user_collection')) {
        const body = request.postDataJSON();
        assert.equal(body.p_name, 'employees');
        assert.equal(body.p_revision, revision);
        saved.push(body.p_records); employees = body.p_records;
        return reply(route, ++revision);
      }
      unexpected.push(request.method() + ' ' + url.pathname);
      return reply(route, { message: 'Unexpected test request' }, 500);
    });
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(APP_URL + '/import');
    await page.getByRole('heading', { name: 'Перенос из 1С' }).waitFor();

    // Counterparties: a title row above the header, an existing BIN, a missing BIN.
    await page.locator('input[type=file]').setInputFiles({ name: 'Контрагенты.xlsx', mimeType: xlsx, buffer: await sheet([
      ['Контрагенты', null, null],
      ['Наименование', 'ИИН/БИН', 'Юр./физ. лицо'],
      ['ТОО «Ромашка»', '010140000123', 'Юридическое лицо'],
      ['Ахметов Ержан', '900101300789', 'Физическое лицо'],
      ['ТОО Уже есть', '990140000111', 'Юридическое лицо'],
      ['Global LLC', null, 'Юридическое лицо'],
    ]) });
    await page.getByText('Будет добавлено: 2. Пропущено: 1. С ошибками: 1.', { exact: false }).waitFor();
    assert.equal(await page.getByLabel('БИН/ИИН *').inputValue(), '1');
    await page.getByRole('button', { name: 'Перенести 2' }).click();
    await page.getByText('Добавлено контрагентов: 2').waitFor();
    assert.deepEqual(inserted.map(c => [c.name, c.bin_iin, c.type, c.user_id]), [
      ['ТОО «Ромашка»', '010140000123', 'too', identity.user.id],
      ['Ахметов Ержан', '900101300789', 'private', identity.user.id],
    ]);

    // Employees: an existing person is skipped, the rest is appended to the collection.
    await page.getByRole('tab', { name: 'Сотрудники' }).click();
    await page.locator('input[type=file]').setInputFiles({ name: 'Сотрудники.xlsx', mimeType: xlsx, buffer: await sheet([
      ['Сотрудник', 'Должность', 'Дата приема', 'Оклад'],
      ['Иванов Иван', 'Бухгалтер', new Date(Date.UTC(2024, 2, 15)), 350000],
      ['Анна Смирнова', 'Маркетолог', '20.02.2023', 280000],
    ]) });
    await page.getByText('Будет добавлено: 1. Пропущено: 1. С ошибками: 0.', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'Перенести 1' }).click();
    await page.getByText('Добавлено сотрудников: 1').waitFor();
    assert.equal(saved.length, 1);
    assert.deepEqual(saved[0].map(e => [e.name, e.hireDate, e.salary]), [['Анна Смирнова', '2023-02-20', 280000], ['Иванов Иван', '2024-03-15', 350000]]);

    // An old .xls is refused with advice instead of a broken import.
    await page.locator('input[type=file]').setInputFiles({ name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) });
    await page.getByText('Лист Excel 2007', { exact: false }).first().waitFor();

    // Phone width with the column choice and the preview open: no horizontal page scroll.
    const phone = await context.newPage();
    phone.on('pageerror', error => pageErrors.push(error.message));
    await phone.setViewportSize({ width: 375, height: 800 });
    await phone.goto(APP_URL + '/import');
    await phone.locator('input[type=file]').setInputFiles({ name: 'Контрагенты с длинным названием файла из 1С.xlsx', mimeType: xlsx, buffer: await sheet([
      ['Наименование', 'ИИН/БИН'],
      ['Товарищество с ограниченной ответственностью «Очень длинное название организации из 1С»', '010140000555'],
      ['Без БИН', null],
    ]) });
    await phone.getByText('Будет добавлено: 1.', { exact: false }).waitFor();
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no horizontal scroll on a phone');
    if (process.env.SCREENSHOT_DIR) await phone.screenshot({ path: require('node:path').join(process.env.SCREENSHOT_DIR, 'import-phone.png'), fullPage: true });

    assert.deepEqual(unexpected, []);
    assert.deepEqual(blocked, []);
    assert.deepEqual(pageErrors, []);
    console.log('browser import: counterparties and employees from 1C Excel files');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
