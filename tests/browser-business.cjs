// Browser -> mocked HTTP transport -> real PostgreSQL-compatible SQL/migrations.
// Supabase Auth itself is simulated. This does not certify the deployed Auth/API stack.
const { chromium } = require('playwright-core');
const { PGlite } = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { APP_URL, projectUrl, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';

(async () => {
  const db = new PGlite();
  let browser;
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_user_meta_data jsonb DEFAULT '{}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;`);
    const migrations = path.join(__dirname, '../supabase/migrations');
    for (const file of fs.readdirSync(migrations).filter(file => file.endsWith('.sql')).sort()) await db.exec(fs.readFileSync(path.join(migrations, file), 'utf8'));
    await db.query('INSERT INTO auth.users(id) VALUES ($1),($2)', [A, B]);
    browser = await chromium.launch(browserOptions);
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const identity = await seedSession(context);
    let failCollection = '', saves = 0;
    const errors = [], unexpected = [];
    let serial = Promise.resolve();
    const response = (route, value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    async function routeApi(route) {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      const auth = request.headers().authorization?.split(' ')[1];
      let owner = A;
      try { owner = JSON.parse(Buffer.from(auth.split('.')[1], 'base64url')).sub; } catch { return response(route, {message:'Missing test identity'}, 401); }
      const user = owner === B ? { ...identity.user, id: B, email: 'second@example.test' } : identity.user;
      if (url.pathname.endsWith('/auth/v1/user')) return response(route, user);
      if (url.pathname.endsWith('/auth/v1/token')) return response(route, {...identity.session, user});
      const task = async () => {
        await db.exec('RESET ROLE');
        await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [owner]);
        await db.exec('SET ROLE authenticated');
        const table = url.pathname.split('/').at(-1);
        const body = ['POST','PATCH'].includes(method) ? request.postDataJSON() : null;
        try {
          if (table === 'save_user_collection' && method === 'POST') {
            if (failCollection === body.p_name) return response(route, { message: 'Тест: сохранение временно недоступно', code: '42501' }, 403);
            const result = await db.query('SELECT public.save_user_collection($1,$2,$3::jsonb,$4) AS revision', [body.p_user_id, body.p_name, JSON.stringify(body.p_records), body.p_revision]);
            saves++;
            return response(route, result.rows[0].revision);
          }
          if (table === 'user_collections' && method === 'GET') {
            const result = await db.query('SELECT records,revision FROM public.user_collections WHERE user_id=$1 AND name=$2', [url.searchParams.get('user_id')?.replace(/^eq\./,''), url.searchParams.get('name')?.replace(/^eq\./,'')]);
            return response(route, result.rows[0] ?? null);
          }
          if (['profiles', 'clients', 'expense_categories', 'invoices'].includes(table) && method === 'GET') {
            const result = await db.query('SELECT * FROM public.' + table);
            return response(route, result.rows);
          }
          if (table === 'invoices' && method === 'POST') {
            await db.query('INSERT INTO public.invoices(user_id,number,client,date,due_date,amount,status,vat_rate,vat_amount) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [body.user_id, body.number, body.client, body.date, body.due_date, body.amount, body.status, body.vat_rate ?? null, body.vat_amount ?? null]);
            return response(route, null, 201);
          }
          if (table === 'invoices' && method === 'PATCH') {
            const result = await db.query('UPDATE public.invoices SET status=$1 WHERE id=$2 AND user_id=$3 RETURNING id', [body.status, url.searchParams.get('id')?.replace(/^eq\./,''), url.searchParams.get('user_id')?.replace(/^eq\./,'')]);
            return response(route, result.rows[0]);
          }
          unexpected.push(method + ' ' + url.pathname);
          return response(route, {message:'Unexpected test route'}, 500);
        } catch (error) { return response(route, { message: error.message, code: error.code }, error.code === 'PT409' ? 409 : 400); }
      };
      const next = serial.then(task); serial = next.catch(() => {}); return next;
    }
    const blocked = await installMockNetwork(context, routeApi);
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    const dialog = page.getByRole('dialog').filter({has:page.getByRole('heading')});
    const open = async route => { await page.goto(APP_URL + route); await page.locator('main').waitFor(); };
    const records = async name => (await db.query('SELECT records FROM public.user_collections WHERE name=$1', [name])).rows[0]?.records ?? [];
    const expectSalesSummary = async (target, total, invoiceNumber) => {
      const summary = target.getByRole('region', {name:'Сводка продаж', exact:true});
      const recent = target.getByRole('region', {name:'Последние продажи', exact:true});
      await summary.waitFor();
      assert.equal((await summary.getByLabel('Общая сумма продаж', {exact:true}).innerText()).replace(/\s/g, ' '), total);
      if (invoiceNumber) {
        await recent.getByText(invoiceNumber, {exact:true}).waitFor();
        assert.equal((await recent.getByText(total, {exact:true}).innerText()).replace(/\s/g, ' '), total);
      } else {
        await recent.getByText('За выбранный период нет продаж.', {exact:true}).waitFor();
      }
    };

    await open('/sales');
    await expectSalesSummary(page, '0 ₸');
    assert.doesNotMatch(await page.locator('main').innerText(), /ИНВ-2023-|Технологические Решения|Глобальные Инновации|Акме Корпорация/);
    console.log('PASS empty authenticated sales summary has zero total and no mock sales');
    await page.getByRole('button', {name:'Добавить продажу', exact:true}).click();
    await dialog.getByLabel('Номер счета *', {exact:true}).fill('TEST-001');
    await dialog.getByLabel('Клиент', {exact:false}).fill('Тестовый клиент');
    await dialog.getByLabel('Сумма (₸) *', {exact:true}).fill('12500');
    await dialog.getByLabel('Дата *', {exact:true}).fill('31.10.2026');
    failCollection = 'sales';
    await dialog.getByRole('button', {name:'Добавить', exact:true}).click();
    await page.getByText(/Изменения не сохранены: Тест:/).waitFor();
    assert.equal(await dialog.isVisible(), true); assert.equal((await records('sales')).length, 0);
    failCollection = '';
    await page.waitForTimeout(300);
    await dialog.getByRole('button', {name:'Добавить', exact:true}).dblclick();
    await dialog.waitFor({state:'hidden'});
    assert.equal((await records('sales')).length, 1, 'double click creates one sale');
    await expectSalesSummary(page, '12 500 ₸', 'TEST-001');
    await page.reload(); await page.getByRole('cell', {name:'TEST-001', exact:true}).waitFor();
    await expectSalesSummary(page, '12 500 ₸', 'TEST-001');
    console.log('PASS sales: failed save retains draft, retry, double-click, reload through SQL');

    await page.getByRole('cell', {name:'TEST-001', exact:true}).click();
    await dialog.getByRole('heading', {name:'Детали продажи', exact:true}).waitFor();
    await dialog.getByRole('button', {name:'Close', exact:true}).click();
    const saleRow = page.getByRole('row').filter({hasText:'TEST-001'});
    await saleRow.hover(); await saleRow.getByRole('button', {name:'Действия', exact:true}).click();
    await page.getByRole('menuitem', {name:'Редактировать', exact:true}).click();
    await dialog.getByRole('heading', {name:'Редактировать продажу', exact:true}).waitFor();
    assert.equal(await page.locator('[role="dialog"]').count(), 1, 'Editing must not also open the sale details');
    await dialog.getByLabel('Сумма (₸) *', {exact:true}).fill('23456.78');
    await dialog.getByRole('button', {name:'Сохранить изменения', exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    await expectSalesSummary(page, '23 456,78 ₸', 'TEST-001');
    await page.reload(); await saleRow.getByText('23456.78 ₸', {exact:true}).waitFor();
    await expectSalesSummary(page, '23 456,78 ₸', 'TEST-001');
    assert.equal((await records('sales'))[0].amount, 23456.78);
    console.log('PASS sale row opens details; edit menu opens only editor and persists through SQL/reload');

    await open('/expenses'); await page.getByRole('button', {name:'Добавить расход', exact:true}).click();
    await dialog.getByLabel('Название', {exact:true}).fill('Тестовый расход');
    await dialog.getByRole('button', {name:'Выберите или создайте категорию'}).click();
    await page.getByPlaceholder('Начните вводить для поиска...').fill('Аренда');
    await page.keyboard.press('Escape');
    await dialog.getByLabel('Сумма (₸)', {exact:true}).fill('5000');
    await dialog.getByRole('button', {name:'Сохранить', exact:true}).click(); await dialog.waitFor({state:'hidden'});
    await page.reload(); await page.getByRole('cell', {name:'Тестовый расход',exact:true}).waitFor();
    assert.equal((await records('expenses'))[0].amount, 5000);
    console.log('PASS expenses: create and reload through SQL');

    await open('/invoices'); await page.getByRole('button', {name:/Создать сч[её]т/}).click();
    await dialog.getByLabel('Номер счета', {exact:true}).fill('INVOICE-001');
    await dialog.getByLabel('Клиент', {exact:false}).fill('Тестовый клиент');
    await dialog.getByLabel('Сумма (₸)', {exact:true}).fill('15000');
    await dialog.getByLabel('Дата', {exact:true}).fill('2026-10-31');
    await dialog.getByRole('button', {name:'Создать', exact:true}).click(); await dialog.waitFor({state:'hidden'});
    await page.reload(); await page.getByText('INVOICE-001', {exact:true}).waitFor();
    console.log('PASS invoices: create and reload through SQL');

    const invoiceRow = page.getByRole('row').filter({hasText:'INVOICE-001'});
    await invoiceRow.getByRole('button', {name:'Не оплачен', exact:true}).click();
    await page.getByRole('menuitem', {name:'Оплачен', exact:true}).waitFor();
    assert.equal(await page.locator('[role="dialog"]').count(), 0, 'Opening the status menu must not open invoice preview');
    await page.getByRole('menuitem', {name:'Оплачен', exact:true}).click();
    await invoiceRow.getByRole('button', {name:'Оплачен', exact:true}).waitFor();
    assert.equal(await page.locator('[role="dialog"]').count(), 0, 'Changing status must not open invoice preview');
    await page.reload(); await invoiceRow.getByRole('button', {name:'Оплачен', exact:true}).waitFor();
    assert.equal((await db.query("SELECT status FROM public.invoices WHERE number='INVOICE-001'")).rows[0].status, 'Оплачен');
    await invoiceRow.getByRole('cell', {name:'INVOICE-001', exact:true}).click();
    await dialog.getByRole('heading', {name:'Счет № INVOICE-001', exact:true}).waitFor();
    await dialog.getByRole('button', {name:'Закрыть', exact:true}).click();
    await invoiceRow.getByRole('button', {name:'Оплачен', exact:true}).press('Enter');
    await page.getByRole('menuitem', {name:'Не оплачен', exact:true}).press('Enter');
    await invoiceRow.getByRole('button', {name:'Не оплачен', exact:true}).waitFor();
    assert.equal(await page.locator('[role="dialog"]').count(), 0, 'Keyboard status selection must not open preview');
    assert.equal((await db.query("SELECT status FROM public.invoices WHERE number='INVOICE-001'")).rows[0].status, 'Не оплачен');
    console.log('PASS invoice status mouse/keyboard selection, SQL persistence and ordinary row preview');

    // VAT: a non-payer cannot charge VAT; after registration sales, expenses and invoices carry it.
    assert.equal((await records('sales'))[0].vatRate, 'none');
    assert.equal((await db.query("SELECT vat_rate FROM public.invoices WHERE number='INVOICE-001'")).rows[0].vat_rate, 'none');
    await open('/kazakhstan-tax');
    await page.getByText('Компания не стоит на учёте по НДС', {exact:false}).waitFor();
    await db.query("UPDATE public.profiles SET entity_type='too', tax_regime='general', vat_payer=true, vat_registration_date='2026-01-01' WHERE id=$1", [A]);
    await open('/sales'); await page.getByRole('button', {name:'Добавить продажу', exact:true}).click();
    await dialog.getByLabel('Номер счета *', {exact:true}).fill('VAT-001');
    await dialog.getByLabel('Клиент', {exact:false}).fill('Тестовый клиент');
    await dialog.getByLabel('Сумма (₸) *', {exact:true}).fill('11600');
    await dialog.getByLabel('Дата *', {exact:true}).fill('15.11.2026');
    assert.equal((await dialog.getByTestId('saleVatRate-amount').innerText()).replace(/\s/g, ' '), 'Сумма включает НДС: 1 600,00 ₸');
    await dialog.getByRole('button', {name:'Добавить', exact:true}).click(); await dialog.waitFor({state:'hidden'});
    const vatSale = (await records('sales')).find(sale => sale.invoiceNumber === 'VAT-001');
    assert.deepEqual([vatSale.vatRate, vatSale.vatAmount], ['16', 1600]);
    await page.getByRole('row').filter({hasText:'VAT-001'}).getByText('1600 ₸ (16%)', {exact:true}).waitFor();
    await open('/expenses'); await page.getByRole('button', {name:'Добавить расход', exact:true}).click();
    await dialog.getByLabel('Название', {exact:true}).fill('Аренда с НДС');
    await dialog.getByRole('button', {name:'Выберите или создайте категорию'}).click();
    await page.getByPlaceholder('Начните вводить для поиска...').fill('Аренда');
    await page.keyboard.press('Escape');
    await dialog.getByLabel('Сумма (₸)', {exact:true}).fill('5800');
    await dialog.getByText('В зачёт идёт НДС по ЭСФ', {exact:false}).waitFor();
    await dialog.getByRole('button', {name:'Сохранить', exact:true}).click(); await dialog.waitFor({state:'hidden'});
    assert.equal((await records('expenses')).find(e => e.title === 'Аренда с НДС').vatAmount, 800);
    await open('/invoices'); await page.getByRole('button', {name:/Создать сч[её]т/}).click();
    await dialog.getByLabel('Номер счета', {exact:true}).fill('INVOICE-VAT');
    await dialog.getByLabel('Клиент', {exact:false}).fill('Тестовый клиент');
    await dialog.getByLabel('Сумма (₸)', {exact:true}).fill('1100');
    await dialog.getByLabel('Дата', {exact:true}).fill('2026-11-20');
    await dialog.getByLabel('НДС', {exact:true}).click(); await page.getByRole('option', {name:/^НДС 10%/}).click();
    await dialog.getByRole('button', {name:'Создать', exact:true}).click(); await dialog.waitFor({state:'hidden'});
    assert.deepEqual((await db.query("SELECT vat_rate, vat_amount::float AS vat FROM public.invoices WHERE number='INVOICE-VAT'")).rows[0], {vat_rate:'10', vat:100});
    await page.getByRole('cell', {name:'INVOICE-VAT', exact:true}).click();
    await dialog.getByText('В том числе НДС 10%:', {exact:true}).waitFor();
    await dialog.getByRole('button', {name:'Закрыть', exact:true}).click();
    await open('/kazakhstan-tax');
    await page.getByLabel('Год', {exact:true}).last().click(); await page.getByRole('option', {name:'2026', exact:true}).click();
    await page.getByLabel('Квартал', {exact:true}).click(); await page.getByRole('option', {name:'IV квартал 2026', exact:true}).click();
    await page.getByLabel('НДС в зачёт, ₸', {exact:true}).fill('400');
    assert.equal((await page.getByTestId('vat-total').innerText()).replace(/\s/g, ' '), '1 200,00 ₸'); // 1 600 − 400
    await page.getByText('до 15.02.2027').first().waitFor();
    console.log('PASS VAT: non-payer locked to «without VAT», payer sale/expense/invoice VAT through SQL, quarterly VAT card');

    // Declaration 300.00 for the VAT payer from the same sales.
    await db.query("UPDATE public.profiles SET bin_iin='971240001315', organization_name='ТОО «Тест»' WHERE id=$1", [A]);
    await open('/declarations');
    await page.getByText('Деклараций пока нет.').waitFor();
    await page.getByRole('button', {name:'Новая декларация', exact:true}).click();
    assert.match(await dialog.getByLabel('Форма', {exact:true}).innerText(), /300\.00/, 'a VAT payer starts from 300.00');
    await dialog.getByLabel('Год', {exact:true}).click(); await page.getByRole('option', {name:'2026', exact:true}).click();
    await dialog.getByLabel('Квартал', {exact:true}).click(); await page.getByRole('option', {name:'IV квартал', exact:true}).click();
    await dialog.getByRole('button', {name:'Создать', exact:true}).click();
    await page.getByRole('heading', {name:'Форма 300.00 — IV квартал 2026', exact:true}).waitFor();
    const cellText = async id => (await page.getByTestId(id).innerText()).replace(/\s/g, ' ');
    assert.equal(await cellText('line-300.00.001-0'), '10 000');
    assert.equal(await cellText('line-300.00.001-1'), '1 600');
    assert.equal(await cellText('line-300.00.005-0'), '23 457'); // sale without VAT, rounded to tenge
    await page.getByTestId('declaration-errors').getByText(/органа государственных доходов/).waitFor();
    await page.getByLabel('Код ОГД по месту нахождения', {exact:true}).fill('6205');
    await page.getByLabel('ФИО руководителя', {exact:true}).fill('Петров П.');
    await page.getByLabel('НДС в зачёт по счетам-фактурам (300.00.013 I B), ₸', {exact:true}).fill('600');
    // Proportional method: 600 × 29,89% = 179; payable 1 600 − 179.
    assert.equal(await cellText('line-300.00.007-1'), '29,89%');
    assert.equal(await cellText('line-300.00.030 I-1'), '1 421');
    await page.getByTestId('declaration-errors').getByText(/свидетельства/).waitFor();
    assert.equal(await page.getByTestId('isna-download').isDisabled(), true, 'no ISNA file while the declaration has errors');
    await page.getByLabel('Свидетельство по НДС: серия', {exact:true}).fill('60001');
    await page.getByLabel('Свидетельство по НДС: номер', {exact:true}).fill('0012345');
    assert.equal(await page.getByTestId('declaration-errors').count(), 0);
    // ISNA file: UTF-8 with a byte order mark, the 1C structure, values from the form.
    const [vatDownload] = await Promise.all([page.waitForEvent('download'), page.getByTestId('isna-download').click()]);
    assert.match(vatDownload.suggestedFilename(), /^300\.00_2026_4_\d{12}\.json$/);
    const vatText = require('node:fs').readFileSync(await vatDownload.path(), 'utf8');
    assert.equal(vatText.charCodeAt(0), 0xFEFF);
    const vatJson = JSON.parse(vatText.slice(1));
    assert.deepEqual([vatJson.fnoContent.type, vatJson.periodValue, vatJson.fnoContent.commonInfo._10A, vatJson.fnoContent.VATCalculations._030.I.value], ['fno300', 4, '60001', 1421]);
    await page.getByRole('button', {name:'Сохранить', exact:true}).click();
    await page.getByRole('status').filter({hasText:'Есть несохранённые изменения'}).waitFor({state:'hidden'});
    await page.getByRole('button', {name:'Отметить как сданную', exact:true}).click();
    await page.getByRole('button', {name:'Вернуть в черновик', exact:true}).waitFor();
    const [vatReturn] = await records('declarations');
    assert.deepEqual([vatReturn.form, vatReturn.period, vatReturn.status, vatReturn.data.inputVat, vatReturn.data.ogdLocation], ['300.00', 4, 'submitted', 600, '6205']);
    console.log('PASS declaration 300.00: turnover by rate, exempt sales, proportional offset, VAT certificate, ISNA file, save, submitted');

    // Contracts: validation, a contract with a buyer, a sale linked to it, execution, delete guard, print.
    await context.addInitScript(() => { window.print = () => { window.top.__prints = (window.top.__prints || 0) + 1; }; });
    await open('/contracts');
    await page.getByText('Договоров пока нет.').waitFor();
    await page.getByRole('button', {name:'Новый договор', exact:true}).click();
    await page.getByRole('heading', {name:'Новый договор', exact:true}).waitFor();
    await page.getByRole('button', {name:'Создать договор', exact:true}).click();
    await page.getByText('Исправьте отмеченные поля.').waitFor();
    await page.getByText('Укажите контрагента').waitFor();
    assert.equal((await records('contracts')).length, 0);
    await page.getByLabel('Наименование или ФИО', {exact:true}).fill('Тестовый клиент');
    await page.getByLabel('БИН', {exact:true}).fill('971240001316');
    await page.getByLabel('ФИО подписанта', {exact:true}).first().fill('Серикова Айгерим Болатовна');
    assert.equal(await page.getByTestId('counterparty-representative').innerText(), 'В договоре: «в лице директора Сериковой Айгерим Болатовны» · изменить');
    await page.getByLabel('ФИО подписанта', {exact:true}).nth(1).fill('Петров Пётр Петрович');
    await page.getByLabel('Предмет договора', {exact:true}).fill('Разработка сайта');
    await page.getByLabel('Сумма договора с НДС, ₸', {exact:true}).fill('23200');
    await page.getByLabel('Начало действия', {exact:true}).fill('2026-11-01');
    await page.getByLabel('Окончание действия', {exact:true}).fill('2027-12-31');
    await page.getByLabel('Статус', {exact:true}).click(); await page.getByRole('option', {name:'Действует', exact:true}).click();
    assert.equal((await page.getByTestId('contract-vatRate-amount').innerText()).replace(/\s/g, ' '), 'Сумма включает НДС: 3 200,00 ₸');
    await page.getByRole('button', {name:'Создать договор', exact:true}).click();
    await page.getByText('БИН/ИИН — 12 цифр с верной контрольной цифрой').waitFor();
    await page.getByLabel('БИН', {exact:true}).fill('971240001315');
    await page.getByRole('button', {name:'Создать договор', exact:true}).click();
    await page.getByRole('heading', {name:/^Договор № 1\/\d{4}$/}).waitFor();
    const [storedContract] = await records('contracts');
    assert.deepEqual([storedContract.direction, storedContract.status, storedContract.amount, storedContract.vatRate, storedContract.vatAmount, storedContract.startDate, storedContract.endDate],
      ['sale', 'active', 23200, '16', 3200, '2026-11-01', '2027-12-31']);
    assert.ok(page.url().endsWith('/contracts/' + storedContract.id));
    await page.getByText('Пока нет привязанных операций', {exact:false}).waitFor();

    await open('/sales');
    const vatRow = page.getByRole('row').filter({hasText:'VAT-001'});
    await vatRow.hover(); await vatRow.getByRole('button', {name:'Действия', exact:true}).click();
    await page.getByRole('menuitem', {name:'Редактировать', exact:true}).click();
    await dialog.getByLabel('Договор', {exact:true}).click();
    await page.getByRole('option', {name:/^№ 1\/\d{4} от \d{2}\.\d{2}\.\d{4} — Тестовый клиент$/}).click();
    await dialog.getByRole('button', {name:'Сохранить изменения', exact:true}).click(); await dialog.waitFor({state:'hidden'});
    assert.equal((await records('sales')).find(sale => sale.invoiceNumber === 'VAT-001').contractId, storedContract.id);

    await open('/contracts');
    const contractRow = page.getByRole('row').filter({hasText:'Тестовый клиент'});
    await contractRow.getByText('50%', {exact:true}).waitFor();
    assert.equal((await page.getByTestId('contracts-Осталось исполнить покупателям').innerText()).replace(/\s/g, ' '), '11 600 ₸');
    await contractRow.getByRole('link').click();
    assert.equal((await page.getByTestId('execution-Исполнено').innerText()).replace(/\s/g, ' '), '11 600,00 ₸ · 50%');
    await page.getByRole('cell', {name:'Продажа VAT-001 · Тестовый клиент', exact:true}).waitFor();
    await page.getByRole('button', {name:'Удалить', exact:true}).click();
    await dialog.getByText('Удалить его нельзя', {exact:false}).waitFor();
    assert.equal(await dialog.getByRole('button', {name:'Удалить', exact:true}).isDisabled(), true);
    await dialog.getByRole('button', {name:'Отмена', exact:true}).click();
    await page.getByRole('button', {name:'Печать', exact:true}).click();
    const printed = page.locator('iframe[title^="Договор № 1/"]');
    await printed.waitFor({state:'attached'});
    const text = await printed.contentFrame().locator('body').innerText();
    assert.match(text, /ДОГОВОР ВОЗМЕЗДНОГО ОКАЗАНИЯ УСЛУГ № 1\/\d{4}/);
    assert.match(text, /ТОО «Тест», именуемое в дальнейшем «Исполнитель», в лице директора Петрова Петра Петровича/);
    assert.match(text, /в лице директора Сериковой Айгерим Болатовны/);
    assert.match(text, /23\s200,00 тенге \(Двадцать три тысячи двести тенге 00 тиын\), в том числе НДС 16% — 3\s200,00 тенге/);
    await page.waitForFunction(() => window.__prints === 1);
    // Bilingual: the Kazakh subject is required, then Kazakh and Russian print side by side.
    await page.getByLabel('Язык договора', {exact:true}).click(); await page.getByRole('option', {name:/двуязычный/}).click();
    await page.getByRole('button', {name:'Сохранить', exact:true}).click();
    await page.getByText('Опишите предмет договора на казахском языке').waitFor();
    await page.getByLabel('Предмет договора на казахском', {exact:true}).fill('Сайтты әзірлеу');
    await page.getByRole('button', {name:'Сохранить', exact:true}).click();
    await page.getByText('Договор сохранён').waitFor();
    assert.deepEqual([(await records('contracts'))[0].language, (await records('contracts'))[0].subjectKk], ['both', 'Сайтты әзірлеу']);
    await page.getByRole('button', {name:'Печать', exact:true}).click();
    await page.waitForFunction(() => window.__prints === 2);
    const bilingual = await page.locator('iframe[title^="Договор № 1/"]').last().contentFrame().locator('body').innerText();
    assert.match(bilingual, /АҚЫЛЫ ҚЫЗМЕТ КӨРСЕТУ ШАРТЫ[\s\S]*ДОГОВОР ВОЗМЕЗДНОГО ОКАЗАНИЯ УСЛУГ/);
    assert.match(bilingual, /директор Петров Пётр Петрович атынан «Тест» ЖШС/);
    console.log('PASS contracts: validation, signers in genitive, link a sale, execution 50%, delete guard, Russian and bilingual print');
    // ESF from the sale VAT-001 linked to the contract: prefill, company check, lines, XML, registration.
    const esfFromSale = async () => {
      await open('/sales');
      const row = page.getByRole('row').filter({hasText:'VAT-001'});
      await row.hover(); await row.getByRole('button', {name:'Действия', exact:true}).click();
      await page.getByRole('menuitem', {name:'Выписать ЭСФ', exact:true}).click();
    };
    await esfFromSale();
    await page.getByRole('heading', {name:'Новый ЭСФ', exact:true}).waitFor();
    assert.match(await page.getByLabel('Номер договора (27.3)', {exact:true}).inputValue(), /^1\/\d{4}$/);
    assert.equal(await page.getByLabel('ИИН/БИН (16)', {exact:true}).inputValue(), '971240001315');
    assert.equal((await page.getByTestId('esf-total').innerText()).replace(/\s/g, ' '), '11 600,00 ₸');
    assert.equal((await page.getByTestId('esf-total-vat').innerText()).replace(/\s/g, ' '), '1 600,00 ₸');
    await page.getByTestId('esf-download').click();
    await page.getByText(/Заполните в реквизитах компании: ФИО руководителя/).waitFor();
    assert.equal((await records('esf')).length, 0);
    await db.query("UPDATE public.profiles SET director_name='Петров Пётр Петрович' WHERE id=$1", [A]);
    await esfFromSale(); await page.reload();
    await page.getByRole('heading', {name:'Новый ЭСФ', exact:true}).waitFor();
    // A second line typed with a decimal comma, then removed.
    await page.getByRole('button', {name:'Добавить строку', exact:true}).click();
    await page.getByLabel('Наименование, строка 2', {exact:true}).fill('Хостинг');
    await page.getByLabel('Количество, строка 2', {exact:true}).fill('2,5');
    await page.getByLabel('Цена без НДС, строка 2', {exact:true}).fill('100');
    assert.equal((await page.getByTestId('esf-line-1').innerText()).replace(/\s/g, ' '), '290,00 ₸');
    assert.equal((await page.getByTestId('esf-total').innerText()).replace(/\s/g, ' '), '11 890,00 ₸');
    await page.getByRole('button', {name:'Удалить строку 2', exact:true}).click();
    const [esfDownload] = await Promise.all([page.waitForEvent('download'), page.getByTestId('esf-download').click()]);
    assert.match(esfDownload.suggestedFilename(), /^ESF_1_\d{2}\.\d{2}\.\d{4}\.xml$/);
    const esfXml = fs.readFileSync(await esfDownload.path(), 'utf8');
    assert.match(esfXml, /<esf:invoiceContainer xmlns:esf="esf"><invoiceSet><v2:invoice /);
    assert.match(esfXml, /<operatorFullname>Петров Пётр Петрович<\/operatorFullname>/);
    assert.match(esfXml, /<contractNum>1\/\d{4}<\/contractNum><hasContract>true<\/hasContract><paymentForm>NON_CASH<\/paymentForm>/);
    assert.match(esfXml, /<ndsAmount>1600.00<\/ndsAmount><ndsRate>16<\/ndsRate><priceWithTax>11600.00<\/priceWithTax><priceWithoutTax>10000.00<\/priceWithoutTax>/);
    assert.match(esfXml, /<name>ТОО «Тест»<\/name><ndsRegistrationDate>01.01.2026<\/ndsRegistrationDate><tin>971240001315<\/tin><\/seller>/);
    await page.waitForURL(/\/esf\/[0-9a-f-]{36}$/);
    let [storedEsf] = await records('esf');
    assert.deepEqual([storedEsf.num, storedEsf.status, storedEsf.saleId, storedEsf.items.length], ['1', 'exported', vatSale.id, 1]);
    await page.getByLabel('Статус', {exact:true}).click(); await page.getByRole('option', {name:'Зарегистрирован', exact:true}).click();
    await page.getByRole('button', {name:'Сохранить', exact:true}).click();
    await page.getByText('Укажите регистрационный номер из ИС ЭСФ').waitFor();
    await page.getByLabel('Регистрационный номер в ИС ЭСФ', {exact:true}).fill('ESF-TEST-1');
    await page.getByRole('button', {name:'Сохранить', exact:true}).click();
    await page.getByText('ЭСФ сохранён').waitFor();
    [storedEsf] = await records('esf');
    assert.deepEqual([storedEsf.status, storedEsf.registrationNumber], ['registered', 'ESF-TEST-1']);
    await open('/esf');
    await page.getByRole('row').filter({hasText:'ESF-TEST-1'}).getByText('Зарегистрирован', {exact:true}).waitFor();
    assert.equal(await page.getByTestId('esf-Зарегистрированы').innerText(), '1');
    await esfFromSale();
    await page.getByText('По этой продаже уже есть', {exact:false}).waitFor();
    console.log('PASS ESF: from a linked sale, company check, decimal lines, XML import file, registration number, one ESF per sale');
    // Sending to IS ESF: NCALayer and the proxy are replaced by test doubles at the network level.
    const ncaCalls = [];
    await page.routeWebSocket('wss://127.0.0.1:13579', ws => {
      ws.onMessage(raw => {
        const {method, args} = JSON.parse(String(raw)); ncaCalls.push([method, args]);
        const result = {browseKeyStore: args[1] === 'P12' ? '/home/test/key.p12' : '', getKeys: (args[3] === 'AUTH' ? 'ГОСТ|ИВАНОВ ИВАН|1|auth-alias' : 'ГОСТ|ИВАНОВ ИВАН|2|sign-alias'),
          getSubjectDN: 'CN=ИВАНОВ ИВАН,SERIALNUMBER=IIN123456789011,OU=BIN971240001315', signXml: '<signed><X509Certificate>Q0VSVA==</X509Certificate></signed>', signPlainData: 'UkFXLVNJRw=='}[method];
        ws.send(JSON.stringify({code: '200', errorCode: 'NONE', result}));
      });
    });
    const esfRequests = [];
    await page.route(projectUrl + '/esf/**', async route => {
      const body = route.request().postData() ?? '';
      const op = /<esf:([A-Za-z]+)>/.exec(body)?.[1];
      esfRequests.push([new URL(route.request().url()).pathname, op, route.request().headers().authorization ?? '', body]);
      const soap = inner => `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${inner}</soap:Body></soap:Envelope>`;
      const replies = {
        createAuthTicketRequest: soap('<ns2:r xmlns:ns2="esf"><authTicketXml>&lt;authSign&gt;&lt;iin&gt;123456789011&lt;/iin&gt;&lt;/authSign&gt;</authTicketXml></ns2:r>'),
        createSessionSignedRequest: soap('<ns2:r xmlns:ns2="esf"><sessionId>S-1</sessionId></ns2:r>'),
        syncInvoiceRequest: soap('<ns2:r xmlns:ns2="esf"><acceptedSet><standardResponse><id>777</id><num>2</num><date>x</date></standardResponse></acceptedSet><declinedSet/></ns2:r>'),
        queryInvoiceSummaryByIdRequest: soap('<ns2:r xmlns:ns2="esf"><invoiceSummaryList><invoiceSummary><invoiceId>777</invoiceId><invoiceStatus>CREATED</invoiceStatus><registrationNumber>ESF-TEST-2</registrationNumber></invoiceSummary></invoiceSummaryList></ns2:r>'),
        closeSessionRequest: soap('<ns2:r xmlns:ns2="esf"><status>CLOSED</status></ns2:r>'),
      };
      await route.fulfill({status: 200, contentType: 'text/xml', body: replies[op] ?? soap('<x/>')});
    });
    await open('/esf/new');
    await page.getByRole('heading', {name:'Новый ЭСФ', exact:true}).waitFor();
    assert.equal(await page.getByTestId('esf-send').count(), 0, 'a new ESF is saved before sending');
    await page.getByLabel('Наименование получателя (17)', {exact:true}).fill('ТОО «Покупатель 2»');
    await page.getByLabel('ИИН/БИН (16)', {exact:true}).fill('900101300017');
    await page.getByLabel('Наименование, строка 1', {exact:true}).fill('Консультации');
    await page.getByLabel('Цена без НДС, строка 1', {exact:true}).fill('5000');
    await page.getByRole('button', {name:'Сохранить', exact:true}).click();
    await page.waitForURL(/\/esf\/[0-9a-f-]{36}$/);
    await page.getByTestId('esf-send').click();
    const sendDialog = page.getByRole('dialog');
    await sendDialog.getByLabel('Сервер ИС ЭСФ', {exact:true}).click(); await page.getByRole('option', {name:/Тестовый сервер/}).click();
    await sendDialog.getByRole('button', {name:'Подключить', exact:true}).click();
    await sendDialog.getByTestId('esf-ncalayer').getByText('подключён', {exact:true}).waitFor();
    await sendDialog.getByRole('button', {name:'Выбрать', exact:true}).first().click();
    await sendDialog.getByTestId('esf-key-AUTH').getByText('ИВАНОВ ИВАН', {exact:true}).waitFor();
    await sendDialog.getByRole('button', {name:'Выбрать', exact:true}).click();
    await sendDialog.getByTestId('esf-key-SIGN').getByText('ИВАНОВ ИВАН', {exact:true}).waitFor();
    await sendDialog.getByRole('button', {name:'Подписать и отправить', exact:true}).click();
    await page.getByText('ЭСФ № 2 зарегистрирован в ИС ЭСФ, рег. № ESF-TEST-2').waitFor();
    const sent = (await records('esf')).find(e => e.num === '2');
    assert.deepEqual([sent.status, sent.esfId, sent.remoteStatus, sent.registrationNumber], ['registered', '777', 'CREATED', 'ESF-TEST-2']);
    assert.deepEqual(esfRequests.map(r => r.slice(0, 2)), [['/esf/test/AuthService', 'createAuthTicketRequest'], ['/esf/test/SessionService', 'createSessionSignedRequest'],
      ['/esf/test/UploadInvoiceService', 'syncInvoiceRequest'], ['/esf/test/InvoiceService', 'queryInvoiceSummaryByIdRequest'], ['/esf/test/SessionService', 'closeSessionRequest']]);
    assert.ok(esfRequests.every(r => r[2].startsWith('Bearer ')), 'the proxy gets the app access token');
    assert.match(esfRequests[0][3], /<iin>123456789011<\/iin>/);
    assert.match(esfRequests[1][3], /<tin>971240001315<\/tin><signedAuthTicket>&lt;signed&gt;/);
    assert.match(esfRequests[2][3], /<invoiceBody>&lt;v2:invoice [^<]*&lt;num&gt;2&lt;\/num&gt;[\s\S]*<signature>UkFXLVNJRw==<\/signature><signatureType>COMPANY<\/signatureType><version>InvoiceV2<\/version>[\s\S]*<x509Certificate>Q0VSVA==<\/x509Certificate>/);
    assert.deepEqual(ncaCalls.map(c => c[0]), ['browseKeyStore', 'getKeys', 'browseKeyStore', 'getKeys', 'getSubjectDN', 'signXml', 'signPlainData', 'signXml']);
    assert.deepEqual(ncaCalls[6][1].slice(0, 3), ['PKCS12', '/home/test/key.p12', 'sign-alias']);
    // A registered ESF is read-only; its status can be refreshed.
    await page.getByTestId('esf-registration').getByText('ESF-TEST-2', {exact:true}).waitFor();
    assert.equal(await page.getByRole('button', {name:'Сохранить', exact:true}).count(), 0);
    assert.equal(await page.getByLabel('Наименование, строка 1', {exact:true}).isDisabled(), true);
    await page.getByTestId('esf-refresh').waitFor();
    console.log('PASS ESF sending: NCALayer keys, RAW signature, session through the proxy, registration number, read-only after');

    // Goszakup: the proxy is a test double; the page loads contracts by the company BIN, imports one
    // into contracts through the editor, searches open lots and checks a counterparty.
    const gzRequests = [];
    const gzContract = {id: 57113, contractNumber: 'ГЗ-7', contractNumberSys: '000140001536/260089/00', signDate: '2026-03-15 11:20:00', ecEndDate: '2026-12-31 00:00:00',
      trdBuyId: 413120, trdBuyNumberAnno: '413120-1', trdBuyNameRu: 'Услуги по уборке помещений', customerBin: '201040000013', customerLegalAddress: 'г. Астана, пр. Женис, 11',
      contractSum: 1000000, contractSumWnds: 1160000, faktSum: 500000, faktSumWnds: 580000, withNds: 1, refContractTypeId: 1,
      Customer: {nameRu: 'ГУ «Министерство финансов»'}, RefContractStatus: {nameRu: 'Действует'}, RefSubjectType: {nameRu: 'Услуга'}, FaktTradeMethods: {nameRu: 'Запрос ценовых предложений'},
      ContractPayment: [{id: 1, payDate: '2026-05-02', paySum: 580000}],
      Acts: [{id: 7, numberAct: '1', aktDate: '2026-04-30', approveDate: '2026-05-01', isDeleted: 0, Place: [{amount: 580000, isDeleted: 0}]}]};
    await page.route(projectUrl + '/goszakup', async route => {
      const {op, variables} = JSON.parse(route.request().postData() ?? '{}');
      gzRequests.push([op, variables, route.request().headers().authorization ?? '']);
      const replies = {
        contracts: {data: {Contract: [gzContract, {...gzContract, id: 57114, refContractTypeId: 2, parentId: 57113}]}},
        ref: {items: [{id: 220, name_ru: 'Опубликован (прием заявок)'}, {id: 360, name_ru: 'Победитель'}]},
        lots: variables.after ? {data: {Lots: [{id: 3, nameRu: 'Бумага А3', amount: 900}]}} : {data: {Lots: [
          {id: 1, nameRu: 'Бумага офисная А4', descriptionRu: 'Бумага для принтера', amount: 125000, customerNameRu: 'КГУ «Школа № 5»', trdBuyId: 900, trdBuyNumberAnno: '900-1', plnPointKatoList: ['751110000'],
            RefLotsStatus: {nameRu: 'Опубликован (прием заявок)'}, TrdBuy: {endDate: '2026-12-05 18:00:00', RefTradeMethods: {nameRu: 'Запрос ценовых предложений'}}},
          {id: 2, nameRu: 'Бумага для заметок', amount: 3000}]}, extensions: {pageInfo: {hasNextPage: true, lastId: 2}}},
        counterparty: {data: {byBin: [{pid: 8097, bin: '201040000013', nameRu: 'ГУ «Министерство финансов»', typeSupplier: 1, supplier: 1, customer: 1, regdate: '2018-01-03 09:06:17', Address: [{address: 'г. Астана, пр. Женис, 11'}]}], byIin: [],
          Rnu: [{id: 4, supplierBiin: '201040000013', startDate: '2026-01-10', endDate: '2028-01-10'}]}},
      };
      await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(replies[op] ?? {error: 'unknown'})});
    });
    await open('/goszakup');
    const gzTable = page.getByTestId('gz-contracts');
    await gzTable.getByText('ГУ «Министерство финансов»', {exact: true}).waitFor();
    assert.deepEqual(gzRequests[0].slice(0, 2), ['contracts', {biin: '971240001315'}]);
    assert.ok(gzRequests[0][2].startsWith('Bearer '), 'the proxy gets the app access token');
    assert.equal(await gzTable.getByRole('row').count(), 2, 'additional agreements are not listed as contracts');
    assert.equal((await page.getByTestId('gz-Осталось получить').innerText()).replace(/\s/g, ' '), '580 000 ₸');
    await gzTable.getByText('Акты (1), платежи (1), доп. соглашения (1)', {exact: true}).click();
    await gzTable.getByText('№ 1 от 30.04.2026 · 580 000 ₸ · утверждён 01.05.2026', {exact: true}).waitFor();
    if (process.env.SCREENSHOTS_DIR) await page.screenshot({path: path.join(process.env.SCREENSHOTS_DIR, 'goszakup-contracts.png'), fullPage: true});
    await page.getByTestId('gz-import-57113').click();
    await page.getByRole('heading', {name: 'Новый договор', exact: true}).waitFor();
    assert.equal(await page.getByLabel('Предмет договора', {exact: true}).inputValue(), 'Услуги по уборке помещений');
    await page.locator('#contract-counterpartySigner').fill('Сериков Арман Болатович');
    await page.getByRole('button', {name: 'Создать договор', exact: true}).click();
    await page.getByRole('heading', {name: 'Договор № ГЗ-7', exact: true}).waitFor();
    const imported = (await records('contracts')).find(c => c.number === 'ГЗ-7');
    assert.deepEqual([imported.direction, imported.status, imported.type, imported.counterpartyBinIin, imported.amount, imported.vatRate, imported.vatAmount, imported.date, imported.endDate],
      ['sale', 'active', 'services', '201040000013', 1160000, '16', 160000, '2026-03-15', '2026-12-31']);
    assert.match(imported.notes, /системный № 000140001536\/260089\/00/);
    await open('/goszakup');
    await gzTable.getByRole('link', {name: 'Открыть в договорах', exact: true}).waitFor();
    assert.equal(await page.getByTestId('gz-import-57113').count(), 0, 'an imported contract is not offered again');

    await page.getByRole('tab', {name: 'Поиск закупок', exact: true}).click();
    await page.getByLabel('Что ищем', {exact: true}).fill('бумага');
    await page.getByTestId('gz-search').click();
    const lots = page.getByTestId('gz-lots');
    await lots.getByText('Бумага офисная А4', {exact: true}).waitFor();
    await lots.getByText('Приём заявок до 05.12.2026 18:00', {exact: true}).waitFor();
    await lots.getByText('Алматы', {exact: true}).waitFor();
    assert.equal(await lots.getByRole('link', {name: /Объявление № 900-1/}).getAttribute('href'), 'https://goszakup.gov.kz/ru/announce/index/900');
    await page.getByTestId('gz-more').click();
    await lots.getByText('Бумага А3', {exact: true}).waitFor();
    if (process.env.SCREENSHOTS_DIR) await page.screenshot({path: path.join(process.env.SCREENSHOTS_DIR, 'goszakup-lots.png'), fullPage: true});
    assert.deepEqual(gzRequests.filter(r => r[0] === 'lots').map(r => r[1]), [{text: 'бумага', statuses: [220]}, {text: 'бумага', statuses: [220], after: 2}]);
    assert.equal(await page.getByTestId('gz-more').count(), 0);

    await page.getByRole('tab', {name: 'Проверка контрагента', exact: true}).click();
    await page.getByLabel('БИН/ИИН контрагента', {exact: true}).fill('201040000014');
    await page.getByText('Неверная контрольная цифра БИН/ИИН').waitFor();
    assert.equal(await page.getByTestId('gz-check').isDisabled(), true);
    await page.getByLabel('БИН/ИИН контрагента', {exact: true}).fill('201040000013');
    await page.getByTestId('gz-check').click();
    await page.getByTestId('gz-check-result').getByText('ГУ «Министерство финансов»', {exact: true}).waitFor();
    await page.getByTestId('gz-rnu').getByText('Включён в реестр недобросовестных поставщиков').waitFor();
    await page.getByTestId('gz-rnu').getByText('с 10.01.2026 по 10.01.2028', {exact: true}).waitFor();
    if (process.env.SCREENSHOTS_DIR) await page.screenshot({path: path.join(process.env.SCREENSHOTS_DIR, 'goszakup-check.png'), fullPage: true});
    console.log('PASS goszakup: contracts by company BIN through the proxy, import into contracts, open lot search with paging, counterparty and RNU check');

    await open('/employees'); await page.getByRole('button', {name:'Добавить сотрудника', exact:true}).click();
    await dialog.getByLabel('ФИО', {exact:true}).fill('Тестовый Сотрудник');
    await dialog.getByLabel('Должность', {exact:true}).fill('Бухгалтер');
    await dialog.getByLabel('Зарплата (тенге)', {exact:true}).fill('350000');
    await dialog.getByLabel('Дата приема на работу', {exact:true}).fill('2026-01-01');
    await dialog.getByRole('button', {name:'Добавить сотрудника', exact:true}).click(); await dialog.waitFor({state:'hidden'});
    await page.reload(); await page.getByRole('row').filter({hasText:'Тестовый Сотрудник'}).waitFor();
    assert.equal((await records('employees')).length, 1);

    await open('/payroll'); await page.getByRole('button', {name:'Создать ведомость', exact:true}).click();
    await dialog.getByLabel('Месяц', {exact:true}).selectOption('9');
    await dialog.getByRole('button', {name:'Создать',exact:true}).click(); await dialog.waitFor({state:'hidden'});
    await page.reload(); await page.getByRole('row').filter({hasText:'Октябрь 2026'}).getByRole('button', {name:'Просмотр'}).click();
    await dialog.getByLabel('Начислено: Тестовый Сотрудник', {exact:true}).fill('400000');
    assert.equal(await dialog.getByRole('button', {name:'Выплачено',exact:true}).isDisabled(), true, 'Cannot pay stale saved amounts while form is dirty');
    assert.equal(await dialog.getByRole('button', {name:'Отменено',exact:true}).isDisabled(), true);
    await dialog.getByRole('status').filter({hasText:'Есть несохранённые изменения'}).waitFor();
    await dialog.getByRole('button', {name:'Сохранить начисления',exact:true}).click(); await dialog.waitFor({state:'hidden'});
    assert.equal((await records('payroll'))[0].totalSalary, 400000);
    await page.getByRole('row').filter({hasText:'Октябрь 2026'}).getByRole('button', {name:'Просмотр'}).click();
    await dialog.getByRole('button', {name:'Выплачено', exact:true}).click(); await dialog.waitFor({state:'hidden'});
    assert.equal((await records('payroll'))[0].status, 'Выплачено');
    console.log('PASS employees -> payroll: create, edit, mark paid, SQL calculation validation');

    // January 2027: own year-to-date income and 2027 indicators, accepted by the SQL validator.
    await page.getByRole('button', {name:'Создать ведомость', exact:true}).click();
    await dialog.getByLabel('Год', {exact:true}).selectOption('2027');
    await dialog.getByRole('note').filter({hasText:'проект закона о республиканском бюджете'}).waitFor();
    await dialog.getByLabel('Месяц', {exact:true}).selectOption('0');
    await dialog.getByRole('button', {name:'Создать',exact:true}).click(); await dialog.waitFor({state:'hidden'});
    await page.getByRole('row').filter({hasText:'Январь 2027'}).waitFor();
    const january = (await records('payroll')).find(row => row.period === 'Январь 2027');
    assert.equal(january.taxes, 58721, '350 000 ₸ with MRP 4 693: ОПВ 35 000 + ВОСМС 7 000 + ИПН 16 721');
    await page.getByLabel('Месяц расчёта', {exact:true}).fill('2027-01');
    await page.getByLabel('Начисленная зарплата, ₸', {exact:true}).fill('350000');
    await page.getByRole('button', {name:'Рассчитать', exact:true}).click();
    await page.getByRole('button', {name:'Сохранить расчёт', exact:true}).click();
    await page.getByText('Налоговый расчёт сохранён').waitFor();
    const [saved] = await records('tax_calculations');
    assert.equal(saved.calculation_period, '2027-01-01'); assert.equal(saved.year, 2027); assert.equal(saved.employerPension, 15750);
    console.log('PASS payroll and salary calculator for 2027 with draft-indicator warning');

    // Form 910.00 for an entrepreneur on the simplified regime, from the sales already entered.
    await db.query("UPDATE public.profiles SET entity_type='ip', tax_regime='simplified', vat_payer=false, vat_registration_date=NULL, bin_iin='900101300017', organization_name='Иванов Иван', director_name='Иванов И.', oked='62010' WHERE id=$1", [A]);
    await open('/declarations');
    await page.getByRole('button', {name:'Новая декларация', exact:true}).click();
    assert.match(await dialog.getByLabel('Форма', {exact:true}).innerText(), /910\.00/, 'the simplified regime starts from 910.00');
    await dialog.getByLabel('Полугодие', {exact:true}).click(); await page.getByRole('option', {name:'II полугодие', exact:true}).click();
    await dialog.getByRole('button', {name:'Создать', exact:true}).click();
    await page.getByRole('heading', {name:'Форма 910.00 — II полугодие 2026', exact:true}).waitFor();
    const lineValue = async code => (await page.getByTestId('line-' + code).innerText()).replace(/\s/g, ' ');
    // Sales of the half-year net of VAT: 23 456,78 + (11 600 − 1 600) = 33 456,78 → 33 457; 4% → 1 338.
    assert.equal(await lineValue('910.00.001'), '33 457');
    assert.equal(await lineValue('910.00.004'), '1 338');
    assert.equal(await lineValue('910.00.010'), '35 700'); // ВОСМС 5 950 × 6
    await page.getByTestId('declaration-errors').getByText(/код УГД/).waitFor();
    assert.equal(await page.getByRole('button', {name:'Отметить как сданную', exact:true}).isDisabled(), true);
    await page.getByLabel('B. Код УГД', {exact:true}).fill('6205');
    await page.getByLabel('C. Город (село, посёлок)', {exact:true}).fill('Алматы');
    await page.getByLabel('D. Улица', {exact:true}).fill('Абая');
    await page.getByLabel('E. Дом', {exact:true}).fill('1');
    await page.getByLabel('Код ОГД по месту нахождения', {exact:true}).fill('6205');
    await page.getByLabel('G. Ставка, %', {exact:true}).fill('3');
    assert.equal(await lineValue('910.00.004'), '1 004'); // 33 457 × 3% = 1 003,71
    assert.equal(await page.getByTestId('declaration-errors').count(), 0);
    const [simplifiedDownload] = await Promise.all([page.waitForEvent('download'), page.getByTestId('isna-download').click()]);
    const simplifiedJson = JSON.parse(require('node:fs').readFileSync(await simplifiedDownload.path(), 'utf8').slice(1));
    // Row "000001" of 910.01 is ИТОГО, as in 1C; the place of activity follows.
    const appendixRows = simplifiedJson.fnoContent.application_01.table;
    assert.deepEqual([simplifiedJson.periodType, simplifiedJson.fnoContent.calculatedTax._004, appendixRows[0].A, appendixRows[1].A, appendixRows[1].G], ['HALF_YEAR', 1004, '000001', '000002', 3]);
    await page.getByRole('button', {name:'Сохранить', exact:true}).click();
    await page.getByRole('status').filter({hasText:'Есть несохранённые изменения'}).waitFor({state:'hidden'});
    await page.reload(); await page.getByRole('heading', {name:'Форма 910.00 — II полугодие 2026', exact:true}).waitFor();
    assert.equal(await page.getByLabel('B. Код УГД', {exact:true}).inputValue(), '6205');
    await page.getByRole('button', {name:'Отметить как сданную', exact:true}).click();
    await page.getByRole('button', {name:'Вернуть в черновик', exact:true}).waitFor();
    assert.equal(await page.getByLabel('B. Код УГД', {exact:true}).isDisabled(), true, 'a submitted declaration is read-only');
    const [stored] = await records('declarations');
    assert.deepEqual([stored.form, stored.year, stored.period, stored.status, stored.data.places[0].rate, stored.data.places[0].income], ['910.00', 2026, 2, 'submitted', 3, null]);
    await page.getByRole('link', {name:'← Все декларации', exact:true}).click();
    await page.getByRole('cell', {name:'Сдана', exact:true}).first().waitFor();
    assert.equal(await page.getByRole('cell', {name:'Сдана', exact:true}).count(), 2);
    console.log('PASS declaration 910.00: ledger income, 4%/3% tax, IP social payments, validation, ISNA file, save, reload, submitted lock');

    await open('/employees'); await page.getByRole('button', {name:'Удалить: Тестовый Сотрудник',exact:true}).click();
    failCollection = 'employees';
    await dialog.getByRole('button', {name:'Удалить',exact:true}).click();
    await page.getByText(/Изменения не сохранены: Тест:/).waitFor();
    assert.equal(await dialog.isVisible(), true); assert.equal((await records('employees')).length, 1);
    failCollection = ''; await page.waitForTimeout(300);
    await dialog.getByRole('button', {name:'Удалить',exact:true}).click(); await dialog.waitFor({state:'hidden'});
    assert.equal((await records('employees')).length, 0);

    const second = await browser.newContext();
    await seedSession(second, {id:B, email:'second@example.test'});
    await installMockNetwork(second, routeApi);
    const other = await second.newPage(); await other.goto(APP_URL + '/sales'); await other.locator('main').waitFor();
    await expectSalesSummary(other, '0 ₸');
    assert.equal(await other.getByText('TEST-001', {exact:true}).count(), 0);
    const denied = await other.evaluate(async ({projectUrl, owner}) => {
      const key = Object.keys(localStorage).find(key => key.startsWith('sb-') && key.endsWith('-auth-token'));
      const session = JSON.parse(localStorage.getItem(key));
      const result = await fetch(projectUrl + '/rest/v1/rpc/save_user_collection', {method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({p_user_id:owner,p_name:'sales',p_records:[],p_revision:1})});
      return result.status;
    }, {projectUrl, owner:A});
    assert.equal(denied, 400, 'SQL denies forged owner from second browser');

    await open('/sales'); await saleRow.waitFor();
    await saleRow.getByRole('button', {name:'Действия', exact:true}).press('Enter');
    await page.getByRole('menuitem', {name:'Удалить', exact:true}).press('Enter');
    await page.getByRole('cell', {name:'TEST-001', exact:true}).waitFor({state:'hidden'});
    assert.equal(await page.locator('[role="dialog"]').count(), 0, 'Deleting from the keyboard menu must not open sale details');
    assert.deepEqual((await records('sales')).map(sale => sale.invoiceNumber), ['VAT-001']);
    await expectSalesSummary(page, '11 600 ₸', 'VAT-001');
    await page.reload(); await expectSalesSummary(page, '11 600 ₸', 'VAT-001');
    console.log('PASS sale keyboard menu deletion persists without opening details; summary resets after reload');
    assert.ok(saves >= 7);
    assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); assert.deepEqual(blocked, []);
    console.log('PASS two browser accounts: other company invisible and forged write denied');
  } finally { await browser?.close(); await db.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
