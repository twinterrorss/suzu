// Public pages for search engines: heading and canonical address of each page, FAQ answers in the page, demo link.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { APP_URL, browserOptions, installMockNetwork } = require('./browser-support.cjs');

const PAGES = [
  ['/', 'Бесплатная бухгалтерская программа', 'https://suzu.kz/'],
  ['/alternativa-1c', 'Бесплатная альтернатива 1С для бизнеса в Казахстане', 'https://suzu.kz/alternativa-1c'],
  ['/help/import-1c', 'Перенос данных из 1С', 'https://suzu.kz/help/import-1c'],
];

(async () => {
  const browser = await chromium.launch(browserOptions);
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await installMockNetwork(context, route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const [pathname, heading, canonical] of PAGES) {
      await page.goto(APP_URL + pathname, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { level: 1, name: heading, exact: true }).waitFor();
      assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), canonical);
    }
    // FAQ answers are in the page for crawlers but hidden until opened.
    const answer = page.getByText('Suzu только читает файл выгрузки', { exact: false });
    await page.goto(APP_URL + '/alternativa-1c', { waitUntil: 'networkidle' });
    assert.equal(await answer.isVisible(), false);
    await page.getByRole('button', { name: 'Что будет с данными в 1С?' }).click();
    await answer.waitFor();
    // The landing's demo button opens the demo, not the sign-in page; leaving a public page drops its canonical.
    await page.goto(APP_URL + '/', { waitUntil: 'networkidle' });
    await page.getByRole('link', { name: 'Посмотреть демо' }).first().click();
    await page.waitForURL(url => url.pathname === '/dashboard');
    await page.getByRole('heading', { name: 'Обзор бизнеса' }).waitFor();
    assert.equal(await page.locator('link[rel="canonical"]').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS public pages: heading and canonical, FAQ, demo link from the landing');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
