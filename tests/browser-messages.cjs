// «Поддержка»: a user writes to the administrators and sees the reply and the badge; an administrator sees
// the conversations, answers and writes first to someone found through the search.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');

const USER = '00000000-0000-4000-8000-000000000001', OTHER = '00000000-0000-4000-8000-000000000002';

(async () => {
  const browser = await chromium.launch(browserOptions);
  try {
    const pageErrors = [];
    const reply = (route, data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    // The server, in memory: the same rules as the migration.
    const messages = [];
    let nextId = 1;
    const add = (user_id, from_admin, body) => { const m = { id: nextId++, user_id, from_admin, author_id: null, body, created_at: new Date().toISOString(), read_at: null }; messages.push(m); return m; };
    const server = (identity, isAdmin) => async route => {
      const request = route.request();
      const url = new URL(request.url());
      const args = request.method() === 'POST' ? JSON.parse(request.postData() || '{}') : {};
      const me = identity.user.id;
      if (url.pathname.endsWith('/auth/v1/user')) return reply(route, identity.user);
      if (url.pathname.endsWith('/profiles')) return reply(route, { id: me, full_name: isAdmin ? 'Админ' : 'Айгерим' });
      if (url.pathname.endsWith('/rpc/is_app_admin')) return reply(route, isAdmin);
      if (url.pathname.endsWith('/assistant') && request.method() === 'GET') return reply(route, { configured: true, remaining: 30, limit: 30 });
      if (url.pathname.endsWith('/rpc/support_unread_count')) {
        return reply(route, messages.filter(m => !m.read_at && (isAdmin ? !m.from_admin && m.user_id !== me : m.from_admin && m.user_id === me)).length);
      }
      if (url.pathname.endsWith('/rpc/send_support_message')) {
        if (args.p_user_id && !isAdmin) return reply(route, { code: '42501', message: 'Недостаточно прав' }, 403);
        return reply(route, args.p_user_id ? add(args.p_user_id, true, args.p_body.trim()) : add(me, false, args.p_body.trim()));
      }
      if (url.pathname.endsWith('/rpc/mark_support_read')) {
        let n = 0;
        for (const m of messages) if (!m.read_at && (args.p_user_id ? m.user_id === args.p_user_id && !m.from_admin : m.user_id === me && m.from_admin)) { m.read_at = new Date().toISOString(); n++; }
        return reply(route, n);
      }
      if (url.pathname.endsWith('/rpc/admin_support_conversations')) {
        const users = [...new Set(messages.map(m => m.user_id))];
        return reply(route, users.map(user_id => {
          const own = messages.filter(m => m.user_id === user_id), last = own[own.length - 1];
          return { user_id, email: user_id === USER ? 'aigerim@example.test' : 'other@example.test', full_name: user_id === USER ? 'Айгерим' : null, organization_name: user_id === USER ? 'ТОО «Альфа»' : null,
            last_body: last.body, last_from_admin: last.from_admin, last_at: last.created_at, unread: own.filter(m => !m.from_admin && !m.read_at).length };
        }).sort((a, b) => b.last_at.localeCompare(a.last_at)));
      }
      if (url.pathname.endsWith('/rpc/admin_find_users')) {
        return reply(route, args.p_query.toLowerCase().includes('other') ? [{ user_id: OTHER, email: 'other@example.test', full_name: null, organization_name: null }] : []);
      }
      if (url.pathname.endsWith('/support_messages')) {
        const owner = url.searchParams.get('user_id')?.replace(/^eq\./, '');
        if (!isAdmin && owner !== me) return reply(route, []);
        return reply(route, messages.filter(m => m.user_id === owner).sort((a, b) => b.id - a.id));
      }
      return reply(route, []);
    };

    // A user writes.
    const userContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const user = await seedSession(userContext, { id: USER, email: 'aigerim@example.test' });
    await installMockNetwork(userContext, server(user, false), { support: true });
    const page = await userContext.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    // The window opens over the current page, like the AI chat, and the two never share the corner.
    await page.goto(APP_URL + '/sales');
    await page.getByRole('button', { name: 'Открыть ИИ чат' }).click();
    await page.getByRole('dialog', { name: 'ИИ чат' }).waitFor();
    await page.getByRole('button', { name: 'Поддержка', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'Поддержка' });
    await panel.getByText('Напишите администратору Suzu').waitFor();
    assert.equal(await page.getByRole('dialog', { name: 'ИИ чат' }).count(), 0, 'opening support closes the AI chat');
    assert.equal(new URL(page.url()).pathname, '/sales', 'the page under the window stays');
    await panel.getByRole('button', { name: 'Сообщить об ошибке' }).click();
    assert.equal(await page.getByLabel('Текст сообщения').inputValue(), 'Ошибка: ');
    await page.keyboard.type('Не сохраняется ЭСФ');
    await page.keyboard.press('Enter');
    await page.getByTestId('support-message').filter({ hasText: 'Не сохраняется ЭСФ' }).waitFor();
    assert.equal(await page.getByLabel('Текст сообщения').inputValue(), '', 'the box is cleared after sending');
    assert.deepEqual(messages.map(m => [m.user_id, m.from_admin, m.body]), [[USER, false, 'Ошибка: Не сохраняется ЭСФ']]);
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    // A link to /support (search, help) opens the window and goes back to the page the user was on.
    await page.goto(APP_URL + '/expenses');
    await page.getByLabel('Найти раздел').fill('Поддержка');
    await page.getByRole('button', { name: 'Найти' }).click();
    await panel.waitFor();
    await page.waitForURL(url => new URL(url).pathname === '/expenses');
    await page.getByRole('button', { name: 'Закрыть поддержку' }).click();
    // A link straight to /support from outside the app lands on the dashboard.
    await page.goto(APP_URL + '/support');
    await panel.waitFor();
    await page.waitForURL(url => new URL(url).pathname === '/dashboard');

    // The administrator sees it, answers and writes first to another user.
    const adminContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const admin = await seedSession(adminContext, { id: '00000000-0000-4000-8000-0000000000aa', email: 'admin@example.test' });
    await installMockNetwork(adminContext, server(admin, true), { support: true });
    const adminPage = await adminContext.newPage();
    adminPage.on('pageerror', error => pageErrors.push(error.message));
    await adminPage.goto(APP_URL + '/dashboard');
    await adminPage.getByRole('link', { name: 'Поддержка, непрочитанных: 1' }).click();
    const conversation = adminPage.getByRole('button', { name: /Айгерим · ТОО «Альфа»/ });
    await conversation.waitFor();
    await conversation.click();
    await adminPage.getByTestId('support-message').filter({ hasText: 'Не сохраняется ЭСФ' }).waitFor();
    await adminPage.waitForFunction(() => !document.querySelector('[aria-label^="Поддержка, непрочитанных"]'));
    assert.ok(messages[0].read_at, 'opening the conversation marks it read');
    await adminPage.getByLabel('Текст сообщения').fill('Проверьте дату оборота');
    await adminPage.getByRole('button', { name: 'Отправить сообщение' }).click();
    await adminPage.getByTestId('support-message').filter({ hasText: 'Проверьте дату оборота' }).waitFor();
    await adminPage.getByLabel('Найти пользователя').fill('other');
    await adminPage.getByRole('button', { name: /other@example\.test/ }).click();
    await adminPage.getByText('Сообщений ещё нет. Напишите первым.').waitFor();
    await adminPage.getByLabel('Текст сообщения').fill('Здравствуйте! Как вам Suzu?');
    await adminPage.keyboard.press('Enter');
    await adminPage.getByTestId('support-message').filter({ hasText: 'Как вам Suzu?' }).waitFor();
    assert.deepEqual(messages.slice(1).map(m => [m.user_id, m.from_admin]), [[USER, true], [OTHER, true]]);
    if (process.env.SCREENSHOT_DIR) await adminPage.screenshot({ path: require('node:path').join(process.env.SCREENSHOT_DIR, 'support-admin.png') });

    // The user gets the badge and the reply; the double tick shows the administrator read the message.
    await page.goto(APP_URL + '/dashboard');
    await page.getByRole('button', { name: 'Поддержка, непрочитанных: 1' }).click();
    await page.getByTestId('support-message').filter({ hasText: 'Проверьте дату оборота' }).getByText('Администратор').waitFor();
    await page.getByLabel('Прочитано').first().waitFor();
    await page.waitForFunction(() => !document.querySelector('[aria-label^="Поддержка, непрочитанных"]'));
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: require('node:path').join(process.env.SCREENSHOT_DIR, 'support-user.png') });

    // The demo does not write anywhere.
    await page.goto(APP_URL + '/dashboard?demo=1');
    await page.getByRole('button', { name: 'Поддержка', exact: true }).click();
    await panel.getByText('В демо-режиме переписка с администратором недоступна').waitFor();

    assert.deepEqual(pageErrors, []);
    console.log('PASS support: user writes, administrator answers and writes first, badges and read marks');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
