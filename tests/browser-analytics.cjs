// Needs a build with VITE_POSTHOG_KEY (phc_…); without it analytics is off and the test is skipped.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { default: writeExcelFile } = require('write-excel-file/node');
const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');

(async () => {
  const browser = await chromium.launch(browserOptions);
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const identity = await seedSession(context);
    const events = [], unexpected = [], pageErrors = [];
    let employees = [], revision = 0;
    const reply = (route, data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const blocked = await installMockNetwork(context, async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.endsWith('/auth/v1/user')) return reply(route, identity.user);
      if (url.pathname.endsWith('/auth/v1/token')) return reply(route, identity.session);
      if (url.pathname.endsWith('/profiles')) return reply(route, { id: identity.user.id, full_name: 'Тест' });
      if (url.pathname.endsWith('/user_collections')) return reply(route, url.searchParams.get('name') === 'eq.employees' ? { records: employees, revision } : { records: [], revision: 0 });
      if (url.pathname.endsWith('/rpc/save_user_collection')) { employees = request.postDataJSON().p_records; return reply(route, ++revision); }
      if (url.pathname.endsWith('/clients')) return reply(route, []);
      unexpected.push(request.method() + ' ' + url.pathname);
      return reply(route, { message: 'Unexpected test request' }, 500);
    });
    // Registered after the mock network, so it wins: events are captured here and never reach PostHog.
    await context.route('**/relay/e/', route => { events.push(route.request().postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"Ok"}' }); });
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    const waitFor = async (predicate, what) => {
      for (let i = 0; i < 100 && !events.some(predicate); i++) await page.waitForTimeout(100);
      const found = events.find(predicate);
      assert.ok(found, 'event not sent: ' + what + '\nsent: ' + JSON.stringify(events.map(e => [e.event, e.properties])));
      return found;
    };

    await page.goto(APP_URL + '/dashboard');
    const allow = page.getByRole('region', { name: 'Согласие на аналитику' }).getByRole('button', { name: 'Разрешить' });
    if (!(await allow.isVisible({ timeout: 5000 }).catch(() => false))) { console.log('SKIP browser analytics: build without VITE_POSTHOG_KEY'); return; }
    assert.equal(events.length, 0, 'nothing is sent before consent');
    await allow.click();

    // A page view carries the section only.
    await page.getByRole('link', { name: 'Сотрудники' }).first().click();
    const view = await waitFor(e => e.event === '$pageview' && e.properties.section === 'employees', 'page_viewed employees');
    assert.deepEqual(Object.keys(view.properties).sort(), ['$current_url', '$geoip_disable', '$host', '$ip', '$pathname', '$process_person_profile', 'demo', 'device', 'section']);
    assert.equal(view.properties.$pathname, '/employees');
    assert.equal(view.properties.$current_url, new URL(APP_URL).origin + '/employees');
    assert.equal(view.properties.demo, 'no');

    // Section search: where and whether it found something, not the words.
    await page.getByLabel('Найти раздел').fill('Договоры');
    await page.getByRole('button', { name: 'Найти' }).click();
    await waitFor(e => e.event === 'search_used' && e.properties.found === 'yes', 'search_used');

    // Import from Excel: the import itself and the records it created, as rough counts.
    await page.goto(APP_URL + '/import');
    await page.getByRole('tab', { name: 'Сотрудники' }).click();
    const buffer = await writeExcelFile([
      [{ value: 'Сотрудник', type: String }, { value: 'Дата приема', type: String }, { value: 'Оклад', type: String }],
      [{ value: 'Секретов Секрет', type: String }, { value: '15.03.2024', type: String }, { value: 777777, type: Number }],
      [{ value: 'Тайнова Анна', type: String }, { value: '01.02.2025', type: String }, { value: 555555, type: Number }],
    ]).toBuffer();
    await page.locator('input[type=file]').setInputFiles({ name: 'staff.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
    await page.getByRole('button', { name: 'Перенести 2' }).click();
    const imported = await waitFor(e => e.event === 'import_completed', 'import_completed');
    assert.deepEqual([imported.properties.kind, imported.properties.count, imported.properties.with_errors], ['employees', '2-5', 'no']);
    const saved = await waitFor(e => e.event === 'record_saved' && e.properties.entity === 'employees', 'record_saved employees');
    assert.deepEqual([saved.properties.change, saved.properties.count], ['created', '2-5']);

    // The demo: its start and every later event are marked.
    await page.goto(APP_URL + '/sales?demo=1');
    const demo = await waitFor(e => e.event === 'demo_started', 'demo_started');
    assert.deepEqual([demo.properties.section, demo.properties.demo], ['sales', 'yes']);
    await waitFor(e => e.event === '$pageview' && e.properties.section === 'sales' && e.properties.demo === 'yes', 'page_viewed in demo');

    // Nothing typed or stored leaves the browser.
    const all = JSON.stringify(events);
    for (const secret of ['Секретов', 'Тайнова', '777777', '555555', 'Договоры', identity.user.email, identity.user.id]) assert.equal(all.includes(secret), false, secret);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(blocked, []);
    assert.deepEqual(pageErrors, []);
    console.log(`PASS browser analytics: ${events.length} events — consent first, sections, search, import, records, demo; no personal data`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
