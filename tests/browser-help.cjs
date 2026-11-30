// Help center (public and inside the app) and the AI assistant chat against a test double of the proxy.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const { APP_URL, projectUrl, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');

(async () => {
  const browser = await chromium.launch(browserOptions);
  try {
    // Public: no session, help works and the assistant asks to sign in.
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const blocked = await installMockNetwork(context, route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(APP_URL + '/', { waitUntil: 'domcontentloaded' });
      await page.getByRole('link', { name: 'Помощь', exact: true }).click();
      await page.getByRole('heading', { name: 'Центр помощи', exact: true }).waitFor();
      assert.equal(await page.title(), 'Центр помощи Suzu');
      await page.getByRole('heading', { name: 'Налоги и отчётность', exact: true }).waitFor();
      await page.getByLabel('Поиск по статьям', { exact: true }).fill('ЭСФ');
      const results = page.locator('main section[aria-live]');
      await results.getByRole('link', { name: /Электронные счета-фактуры/ }).first().click();
      await page.getByRole('heading', { name: 'Электронные счета-фактуры (ЭСФ)', exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, '/help/esf');
      await page.getByText('Скачать XML для ИС ЭСФ', { exact: false }).first().waitFor();
      if (process.env.SCREENSHOTS_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOTS_DIR, 'help-article.png'), fullPage: true });
      await page.getByRole('button', { name: 'Открыть ИИ-помощника', exact: true }).click();
      await page.getByRole('dialog', { name: 'ИИ-помощник' }).getByText('ИИ-помощник доступен после входа в аккаунт.').waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(APP_URL + '/help', { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: 'Центр помощи', exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'help fits mobile width');
      assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
      await context.close();
      console.log('PASS public help: landing link, categories, search, article page, assistant asks to sign in, mobile width');
    }

    // Signed in: help inside the app, the chat streams answers through the proxy double.
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const identity = await seedSession(context);
    const blocked = await installMockNetwork(context, route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/auth/v1/user')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(identity.user) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: url.pathname.includes('/rest/v1/user_collections') ? 'null' : '[]' });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const asked = [];
    let remaining = 30, mode = 'ok';
    await page.route(projectUrl + '/assistant', async route => {
      const request = route.request();
      assert.ok((request.headers().authorization ?? '').startsWith('Bearer '), 'the proxy gets the app access token');
      if (request.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: true, limit: 30, remaining }) });
      asked.push(request.postDataJSON());
      if (mode === 'limit') return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Дневной лимит — 30 сообщений. Помощник снова будет доступен завтра.', remaining: 0 }) });
      remaining -= 1;
      const events = [{ delta: 'Откройте раздел ' }, { delta: '[ЭСФ](/esf) и нажмите **«Новый ЭСФ»**.\n\n1. Заполните получателя\n2. Скачайте XML' }, { done: true, remaining }];
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') });
    });

    await page.goto(APP_URL + '/sales', { waitUntil: 'domcontentloaded' });
    // Help opens on the article of the current section, a second click leads to the help center.
    const helpLink = page.locator('a[aria-label="Помощь"]:visible').first();
    await helpLink.click();
    await page.waitForURL(APP_URL + '/help/sales');
    await page.getByRole('navigation', { name: 'Путь', exact: true }).waitFor();
    await page.goBack();
    await page.waitForURL(APP_URL + '/sales');
    await page.goto(APP_URL + '/kazakhstan-tax', { waitUntil: 'domcontentloaded' });
    await helpLink.click();
    const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'По этому разделу', exact: true }) });
    await section.waitFor();
    assert.equal(await section.getByRole('link').count(), 4, 'tabbed page lists its articles');
    await helpLink.click();
    await page.waitForURL(APP_URL + '/help');
    await section.waitFor({ state: 'detached' });
    await page.getByRole('heading', { name: 'Центр помощи', exact: true }).waitFor();
    // On a phone help is in the top bar, without opening the menu.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(APP_URL + '/payroll', { waitUntil: 'domcontentloaded' });
    await page.locator('.sticky a[aria-label="Помощь"]').click();
    await page.waitForURL(APP_URL + '/help/payroll');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'top bar fits mobile width');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(APP_URL + '/help', { waitUntil: 'domcontentloaded' });
    assert.equal(await page.getByRole('link', { name: 'Помощь', exact: true }).getAttribute('class').then(c => c.includes('bg-blue-50')), true, 'the header help link is active');

    await page.getByRole('button', { name: 'Открыть ИИ-помощника', exact: true }).click();
    const chat = page.getByRole('dialog', { name: 'ИИ-помощник' });
    await chat.getByText('Осталось сегодня: 30 из 30').waitFor();
    await chat.getByRole('button', { name: 'Как выписать ЭСФ по продаже?', exact: true }).click();
    await chat.getByText('«Новый ЭСФ»', { exact: true }).waitFor();
    await chat.getByText('Осталось сегодня: 29 из 30').waitFor();
    assert.deepEqual(asked[0], { messages: [{ role: 'user', content: 'Как выписать ЭСФ по продаже?' }], page: '/help' });
    assert.equal(await chat.locator('ol li').count(), 2);
    if (process.env.SCREENSHOTS_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOTS_DIR, 'assistant-chat.png') });
    await chat.getByRole('link', { name: 'ЭСФ', exact: true }).click();
    await page.getByRole('heading', { name: 'Электронные счета-фактуры', exact: true }).waitFor();

    // The conversation continues with history and survives navigation within the tab.
    await chat.getByLabel('Вопрос помощнику', { exact: true }).fill('А что дальше?');
    await chat.getByLabel('Вопрос помощнику', { exact: true }).press('Enter');
    await chat.getByText('Осталось сегодня: 28 из 30').waitFor();
    assert.deepEqual(asked[1].messages.map(m => m.role), ['user', 'assistant', 'user']);
    assert.equal(asked[1].page, '/esf');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Открыть ИИ-помощника', exact: true }).click();
    await chat.getByText('А что дальше?', { exact: true }).waitFor();

    // Limit reached: the error is shown and the question stays in the box.
    mode = 'limit';
    await chat.getByLabel('Вопрос помощнику', { exact: true }).fill('Ещё вопрос');
    await chat.getByRole('button', { name: 'Отправить', exact: true }).click();
    await chat.getByRole('alert').getByText('Дневной лимит — 30 сообщений. Помощник снова будет доступен завтра.').waitFor();
    assert.equal(await chat.getByLabel('Вопрос помощнику', { exact: true }).inputValue(), 'Ещё вопрос');
    assert.equal(await chat.getByLabel('Вопрос помощнику', { exact: true }).isDisabled(), true);
    await chat.getByRole('button', { name: 'Новый разговор', exact: true }).click();
    assert.equal(await chat.getByText('А что дальше?', { exact: true }).count(), 0);
    await chat.getByRole('button', { name: 'Закрыть помощника', exact: true }).click();
    await page.getByRole('button', { name: 'Открыть ИИ-помощника', exact: true }).waitFor();

    assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
    console.log('PASS assistant chat: status, streamed markdown answer with an app link, history and page context, daily limit, reset');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
