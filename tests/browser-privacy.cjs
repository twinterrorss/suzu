const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');

(async () => {
  const browser = await chromium.launch(browserOptions);
  try {
    const pageErrors = [];
    const reply = (route, data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const sidebar = page => page.getByRole('link', { name: 'Настройки', exact: true });

    // A visitor from the landing: the page stands on its own, without the app's sidebar.
    const visitor = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await installMockNetwork(visitor, route => reply(route, { message: 'signed out' }, 401));
    const open = await visitor.newPage();
    open.on('pageerror', error => pageErrors.push(error.message));
    await open.goto(APP_URL + '/privacy');
    await open.getByRole('heading', { name: 'Аналитика в Suzu' }).waitFor();
    assert.equal(await sidebar(open).count(), 0, 'no sidebar for a signed-out visitor');

    // Signed in: the same page inside the app, with the sidebar and the top bar.
    const member = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const identity = await seedSession(member);
    await installMockNetwork(member, route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/auth/v1/user')) return reply(route, identity.user);
      if (url.pathname.endsWith('/profiles')) return reply(route, { id: identity.user.id, full_name: 'Тест' });
      return reply(route, []);
    });
    const page = await member.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(APP_URL + '/privacy');
    await page.getByRole('heading', { name: 'Аналитика в Suzu' }).waitFor();
    await sidebar(page).first().waitFor();
    assert.equal(await page.getByLabel('Найти раздел').count(), 1, 'top bar is there');
    await page.getByRole('heading', { name: 'Что отправляется' }).waitFor();
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: require('node:path').join(process.env.SCREENSHOT_DIR, 'privacy-in-app.png') });

    // Settings → Конфиденциальность shows the same text in place instead of sending the user away.
    await page.goto(APP_URL + '/settings?tab=privacy');
    await page.getByRole('heading', { name: 'Что отправляется' }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/settings');

    // The demo is inside the app as well.
    await page.goto(APP_URL + '/privacy?demo=1');
    await sidebar(page).first().waitFor();

    assert.deepEqual(pageErrors, []);
    console.log('PASS privacy: standalone for visitors, inside the app with the sidebar for members and the demo, in place in settings');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
