const { test } = require('node:test');
const assert = require('node:assert/strict');
require('./load.cjs');
const A = require('../src/lib/analytics.ts');
const { TAX_REGIMES, ENTITY_TYPES } = require('../src/lib/companyRequisites.ts');
const { FORMS } = require('../src/utils/declarations/common.ts');
const { DECLARATION_KINDS } = require('../src/utils/declarations/form910.ts');
const { VAT_RATES } = require('../src/utils/vat.ts');
const { CUSTOMER_KINDS } = require('../src/utils/esf.ts');
const HELP = require('../src/content/help.json');
const fs = require('node:fs');
const flow = require('../src/lib/authFlow.ts');

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), size: () => m.size }; };
const KEY = 'phc_test123';

/** Runs fn with a fake browser and returns what was sent to the network. */
function browser({ key = KEY, consent = 'granted', demo = false, pathname = '/sales', localStorage = memory(), fetchImpl } = {}, fn) {
  const saved = { window: globalThis.window, sessionStorage: globalThis.sessionStorage, fetch: globalThis.fetch };
  const sent = [];
  const session = memory();
  if (demo) session.setItem('demoModeEnabled', '1');
  globalThis.window = { localStorage, location: { search: '', pathname, origin: 'https://suzu.test' } };
  globalThis.sessionStorage = session;
  globalThis.fetch = fetchImpl ?? ((url, options) => { sent.push({ url, options, body: JSON.parse(options.body) }); return Promise.resolve({}); });
  try {
    A.initAnalytics(key);
    if (consent) A.setAnalyticsConsent(consent);
    fn(localStorage);
  } finally { A.initAnalytics(undefined); for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; } }
  return sent;
}

test('analytics: nothing is sent without a key, without consent or after a refusal; the demo is marked', () => {
  const send = () => A.track('sale_created');
  assert.equal(browser({ key: '' }, send).length, 0);
  assert.equal(browser({ key: 'phx_personalkey' }, send).length, 0, 'a personal key is refused');
  assert.equal(browser({ consent: null }, send).length, 0);
  assert.equal(browser({ consent: 'denied' }, send).length, 0);
  assert.equal(browser({}, send)[0].body.properties.demo, 'no');
  assert.equal(browser({ demo: true }, () => A.track('$pageview', { section: 'sales' }))[0].body.properties.demo, 'yes');
  assert.equal(browser({ demo: true }, () => A.track('signup_completed'))[0].body.properties.demo, 'no', 'registration is real even after the demo');
  assert.equal(browser({ demo: true }, () => A.track('signed_in'))[0].body.properties.demo, 'no');
});

test('analytics: no ID exists before consent and refusing removes it', () => {
  const storage = memory();
  browser({ consent: null, localStorage: storage }, () => A.track('sale_created'));
  assert.equal(storage.size(), 0);
  const [first] = browser({ localStorage: storage }, () => A.track('sale_created'));
  const [second] = browser({ localStorage: storage }, () => A.track('sale_created'));
  assert.match(first.body.distinct_id, /^[0-9a-f-]{36}$/);
  assert.equal(second.body.distinct_id, first.body.distinct_id);
  browser({ localStorage: storage, consent: 'denied' }, () => {});
  const [third] = browser({ localStorage: storage }, () => A.track('sale_created'));
  assert.notEqual(third.body.distinct_id, first.body.distinct_id);
});

test('analytics: only listed values leave the browser', () => {
  const secrets = { amount: '1500000', email: 'person@example.test', iin: '990101300123', name: 'Иванов', section: '/contracts/8c1f', form: '910.00 ТОО Секрет', kind: 'Duplicate key 990101300123', tax_regime: 'Секрет', entity_type: '990101300123', $set: 'x' };
  for (const event of Object.keys(A.EVENTS)) {
    const [{ url, options, body }] = browser({}, () => A.track(event, secrets));
    assert.equal(url, '/relay/e/', 'same origin, so ad blockers do not drop it');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.deepEqual(Object.keys(body).sort(), ['api_key', 'distinct_id', 'event', 'properties', 'timestamp']);
    assert.deepEqual(body.properties, { device: 'desktop', demo: 'no', $current_url: 'https://suzu.test/sales', $pathname: '/sales', $host: 'suzu.test', $process_person_profile: false, $geoip_disable: true, $ip: '0.0.0.0' }, event);
    for (const value of Object.values(secrets)) if (value !== 'x') assert.equal(options.body.includes(value), false, `${event}: ${value}`);
  }
  // Every declared value passes and nothing else does: the list is the contract.
  for (const [event, rules] of Object.entries(A.EVENTS)) for (const [name, options] of Object.entries(rules)) for (const option of options) {
    assert.match(option, /^[a-z0-9_.+-]{1,20}$/i, `${event}.${name}`);
    const [{ body }] = browser({}, () => A.track(event, { [name]: option }));
    assert.equal(body.properties[name], option);
    const [bad] = browser({}, () => A.track(event, { [name]: option + ' Секрет' }));
    assert.equal(bad.body.properties[name], undefined);
  }
  const [{ body }] = browser({}, () => A.track('requisites_saved', { tax_regime: 'simplified', entity_type: 'ip' }));
  assert.equal(body.properties.tax_regime, 'simplified');
  assert.equal(body.properties.entity_type, 'ip');
  assert.equal(browser({}, () => A.track('not_listed')).length, 0);
});

test('analytics: the agreed list of events and the values match the app', () => {
  assert.deepEqual(Object.keys(A.EVENTS), ['signup_completed', 'email_confirmed', 'requisites_saved', 'sale_created', 'expense_created', 'invoice_created',
    'payroll_created', 'declaration_saved', 'esf_created', 'help_opened', 'ai_chat_question_sent', 'action_failed',
    '$pageview', 'record_saved', 'file_exported', 'esf_sent', 'import_completed', 'search_used', 'signed_in', 'signed_out',
    'password_reset_requested', 'password_changed', 'profile_saved', 'demo_started', 'demo_exited']);
  assert.deepEqual([...A.EVENTS.requisites_saved.tax_regime].sort(), Object.keys(TAX_REGIMES).sort());
  assert.deepEqual([...A.EVENTS.requisites_saved.entity_type].sort(), Object.keys(ENTITY_TYPES).sort());
  assert.deepEqual([...A.EVENTS.declaration_saved.form].sort(), Object.keys(FORMS).sort());
  assert.deepEqual([...A.EVENTS.declaration_saved.kind].sort(), Object.keys(DECLARATION_KINDS).sort());
  assert.deepEqual([...A.EVENTS.sale_created.vat].sort(), [...VAT_RATES].sort());
  assert.deepEqual([...A.EVENTS.esf_created.customer].sort(), Object.keys(CUSTOMER_KINDS).sort());
  const articles = HELP.categories.flatMap(category => category.articles.map(article => article.id));
  assert.deepEqual([...A.EVENTS.help_opened.article].sort(), [...articles, 'help-center', 'not-found'].sort());
  const source = fs.readdirSync('src', { recursive: true }).filter(file => /\.tsx?$/.test(file)).map(file => fs.readFileSync('src/' + file, 'utf8')).join('\n');
  const collections = [...source.matchAll(/useCollection<[^(]*>\('([a-z_]+)'/g)].map(match => match[1]);
  for (const name of new Set(collections)) assert.ok(A.EVENTS.action_failed.action.includes(name), name);
});

test('analytics: exact numbers become rough sizes', () => {
  assert.deepEqual([0, 1, 2, 5, 6, 20, 21, 100, 101, 5000].map(A.countOf), ['1', '1', '2-5', '2-5', '6-20', '6-20', '21-100', '21-100', '100+', '100+']);
  assert.deepEqual(['оплачено', 'Оплачен', 'ожидание', 'Не оплачен'].map(A.paidOrPending), ['paid', 'paid', 'pending', 'pending']);
});

test('analytics: consent to a shorter list does not cover the current one, an old refusal does', () => {
  for (const key of ['suzu-analytics-consent', 'suzu-analytics-consent-2']) {
    const old = value => { const storage = memory(); storage.setItem(key, value); return storage; };
    assert.equal(browser({ consent: null, localStorage: old('granted') }, () => { A.track('sale_created'); assert.equal(A.analyticsConsent(), null); }).length, 0, key);
    assert.equal(browser({ consent: null, localStorage: old('denied') }, () => { A.track('sale_created'); assert.equal(A.analyticsConsent(), 'denied'); }).length, 0, key);
    const storage = old('denied');
    assert.equal(browser({ localStorage: storage }, () => A.track('sale_created')).length, 1, 'a new answer replaces the old one');
    assert.equal(storage.getItem(key), null, 'the old answer is removed');
  }
});

test('analytics: changes to a collection are counted by record id, without contents', () => {
  const before = [{ id: 'a', amount: 1 }, { id: 'b', amount: 2 }, { id: 'c', amount: 3 }];
  const after = [{ id: 'a', amount: 1 }, { id: 'b', amount: 20 }, { id: 'd', amount: 990101300123 }, { id: 'e', amount: 5 }];
  const sent = browser({}, () => A.trackRecordChanges('sales', before, after));
  assert.deepEqual(sent.map(s => [s.body.event, s.body.properties.entity, s.body.properties.change, s.body.properties.count]),
    [['record_saved', 'sales', 'created', '2-5'], ['record_saved', 'sales', 'updated', '1'], ['record_saved', 'sales', 'deleted', '1']]);
  assert.equal(sent.some(s => s.options.body.includes('990101300123')), false);
  assert.equal(browser({}, () => A.trackRecordChanges('sales', before, before)).length, 0, 'saving without changes sends nothing');
  assert.equal(browser({}, () => A.trackRecordChanges('secret_collection', [], [{ id: 'x' }])).length, 0, 'unknown entities are not sent');
  const [exported] = browser({ pathname: '/contracts/8c1f' }, () => A.trackExport('print'));
  assert.deepEqual([exported.body.properties.$current_url, exported.body.properties.$pathname], ['https://suzu.test/contracts', '/contracts'], 'the record ID is not in the address');
  assert.equal(browser({ pathname: '/' }, () => A.track('signed_in'))[0].body.properties.$pathname, '/');
  assert.equal(browser({ pathname: '/secret/990101300123' }, () => A.track('signed_in'))[0].body.properties.$pathname, '/other');
  assert.deepEqual([exported.body.event, exported.body.properties.section, exported.body.properties.format], ['file_exported', 'contracts', 'print']);
});

test('analytics: section and error kind carry no details', () => {
  assert.equal(A.sectionOf('/contracts/8c1f-record'), 'contracts');
  assert.equal(A.sectionOf('/esf/new'), 'esf');
  assert.equal(A.sectionOf('/unknown/990101300123'), 'other');
  assert.equal(A.sectionOf('/'), 'landing');
  assert.equal(A.sectionOf('/reset-password'), 'reset-password');
  assert.equal(A.errorKind(new TypeError('Failed to fetch')), 'network');
  assert.equal(A.errorKind({ code: '42501', message: 'secret' }), 'access');
  assert.equal(A.errorKind({ code: '23514', message: 'Запись 990101300123' }), 'validation');
  assert.equal(A.errorKind({ code: '40001' }), 'conflict');
  assert.equal(A.errorKind({ code: 'PT409' }), 'conflict');
  assert.equal(A.errorKind(null), 'server');
  const [{ body, options }] = browser({ pathname: '/payroll' }, () => A.trackFailure({ code: '23514', message: 'Запись 990101300123' }, 'payroll'));
  assert.equal(body.properties.section, 'payroll');
  assert.equal(body.properties.kind, 'validation');
  assert.equal(body.properties.action, 'payroll');
  assert.equal(options.body.includes('990101300123'), false);
});

test('analytics: failures never reach the app', async () => {
  browser({ fetchImpl: () => { throw new Error('blocked'); } }, () => A.track('sale_created'));
  browser({ fetchImpl: () => Promise.reject(new Error('offline')) }, () => A.track('sale_created'));
  await new Promise(resolve => setTimeout(resolve, 10));
  A.track('sale_created');
  A.trackFailure(new Error('no window'), 'sales');
});

test('analytics: only the confirmation link of a new account counts as confirmed', () => {
  const base = 'https://suzu.test/verify-email';
  assert.equal(flow.isSignupCallback(`${base}#access_token=a&type=signup`), true);
  assert.equal(flow.isSignupCallback(`${base}#access_token=a&type=recovery`), false);
  assert.equal(flow.isSignupCallback(`${base}#error=access_denied&type=signup`), false);
  assert.equal(flow.isSignupCallback(base), false);
});
