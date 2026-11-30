// AI assistant: help content integrity, the proxy route (auth, limits, streaming, errors) and the browser client.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
require('./load.cjs');
const H = require('../src/content/help.ts');
const A = require('../src/utils/assistant.ts');

const ORIGIN = 'https://suzu.kz';
const root = path.join(__dirname, '..');
const help = JSON.parse(fs.readFileSync(path.join(root, 'src/content/help.json'), 'utf8'));
const proxyModule = () => import(pathToFileURL(path.join(root, 'scripts/assistant-proxy.mjs')).href);

test('help: unique ids, filled articles and routes that exist in the app', () => {
  const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  const routes = new Set([...app.matchAll(/<Route path="([^"]+)"/g)].map(m => m[1]));
  const ids = new Set();
  for (const category of help.categories) for (const article of category.articles) {
    assert.ok(/^[a-z0-9-]+$/.test(article.id), article.id);
    assert.ok(!ids.has(article.id), `duplicate ${article.id}`);
    ids.add(article.id);
    assert.ok(article.title && article.summary && article.body.length > 0, article.id);
    if (article.route) assert.ok(routes.has(article.route.split('?')[0]), `${article.id}: no route ${article.route}`);
  }
  // Every section of the side menu has an article.
  const sidebar = fs.readFileSync(path.join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');
  const routed = new Set(H.HELP_ARTICLES.map(a => a.route));
  for (const [, href] of sidebar.matchAll(/href: '([^']+)'/g)) {
    assert.ok(routed.has(href), `no help article for ${href}`);
  }
  assert.equal(H.findArticle('esf').category.id, 'documents');
  assert.equal(H.findArticle('nope'), null);
  const forSection = path => H.articlesForSection(path).map(a => a.id);
  assert.deepEqual(forSection('/sales'), ['sales']);
  assert.deepEqual(forSection('/dashboard'), ['dashboard']);
  assert.deepEqual(forSection('/reports'), ['reports']);
  assert.equal(forSection('/settings').length, 3);
  assert.deepEqual(forSection('/nope'), []);
  assert.deepEqual(forSection(null), [], 'articles without a route are not a section');
});

test('help: body blocks and search', () => {
  assert.deepEqual(H.helpBlocks(['Абзац', '- а', '- б', '1. шаг', '2. шаг', 'Ещё']), [
    {kind:'p',text:'Абзац'}, {kind:'ul',items:['а','б']}, {kind:'ol',items:['шаг','шаг']}, {kind:'p',text:'Ещё'},
  ]);
  assert.equal(H.searchHelp('ЭСФ')[0].id, 'esf');
  assert.ok(H.searchHelp('декларация 910').some(a => a.id === 'declarations'));
  assert.ok(H.searchHelp('ндс').length >= 2);
  assert.deepEqual(H.searchHelp('x'), []);
  assert.deepEqual(H.searchHelp('квантовый телепорт'), []);
});

test('assistant proxy: request validation keeps the conversation short and ending with a question', async () => {
  const {parseRequest, AssistantRequestError, LIMITS} = await proxyModule();
  const ok = parseRequest(JSON.stringify({messages:[{role:'assistant',content:'Привет'},{role:'user',content:' Как? '}], page:'/sales'}));
  assert.deepEqual(ok, {messages:[{role:'user',content:'Как?'}], page:'/sales'});
  assert.equal(parseRequest(JSON.stringify({messages:[{role:'user',content:'a'}], page:'javascript:alert(1)'})).page, null);
  for (const bad of ['nope', '{}', JSON.stringify({messages:[{role:'system',content:'x'}]}), JSON.stringify({messages:[{role:'user',content:'a'},{role:'assistant',content:'b'}]}),
    JSON.stringify({messages:[{role:'user',content:'  '}]}), JSON.stringify({messages:[{role:'user',content:'я'.repeat(LIMITS.messageChars + 1)}]})])
    assert.throws(() => parseRequest(bad), AssistantRequestError, bad.slice(0, 40));
  const long = Array.from({length:30}, (_, i) => ({role:i % 2 ? 'assistant' : 'user', content:String(i).repeat(900)}));
  long.push({role:'user', content:'последний'});
  const trimmed = parseRequest(JSON.stringify({messages:long})).messages;
  assert.ok(trimmed.length <= LIMITS.messages);
  assert.equal(trimmed[0].role, 'user');
  assert.equal(trimmed.at(-1).content, 'последний');
  assert.ok(trimmed.reduce((s, m) => s + m.content.length, 0) <= LIMITS.historyChars);
});

test('assistant proxy: system prompt carries the help center and the current page', async () => {
  const {systemPrompt} = await proxyModule();
  const prompt = systemPrompt(help, '/esf');
  assert.match(prompt, /### Электронные счета-фактуры \(ЭСФ\) \(статья помощи: \/help\/esf; раздел приложения: \/esf\)/);
  assert.match(prompt, /Пользователь сейчас на странице \/esf/);
  assert.match(prompt, /не видишь данные пользователя/);
  assert.doesNotMatch(systemPrompt(help, null), /сейчас на странице/);
});

test('assistant proxy: think blocks of reasoning models are hidden, other text passes', async () => {
  const {createThinkFilter, completionDeltas} = await proxyModule();
  const run = chunks => { const f = createThinkFilter(); return chunks.map(c => f.push(c)).join('') + f.end(); };
  assert.equal(run(['<thi', 'nk>план', ' ответа</th', 'ink>\n\n', 'Ответ']), 'Ответ');
  assert.equal(run(['Обычный ', 'ответ']), 'Обычный ответ');
  assert.equal(run(['<b>', ' не think']), '<b> не think');
  assert.equal(run(['<thi']), '<thi');
  assert.equal(run(['<think>без конца']), '');
  const enc = new TextEncoder();
  const sse = [': OPENROUTER PROCESSING\n\n', 'data: {"choices":[{"delta":{"reasoning":"скрыто"}}]}\n\ndata: {"choices":[{"delta":{"content":"При"}}]}\n', '\ndata: {"choices":[{"delta":{"content":"вет"}}]}\n\ndata: [DONE]\n\n'];
  const out = [];
  for await (const d of completionDeltas(sse.map(s => enc.encode(s)))) out.push(d);
  assert.deepEqual(out, ['При', 'вет']);
  await assert.rejects(async () => { for await (const _ of completionDeltas([enc.encode('data: {"error":{"message":"rate limited"}}\n\n')])); }, /rate limited/);
});

async function start(options = {}) {
  const {createProxy} = await import(pathToFileURL(path.join(root, 'scripts/esf-proxy.mjs')).href);
  const logs = [], upstream = [];
  let clock = Date.UTC(2026, 10, 28, 12);
  const enc = new TextEncoder();
  const fetchImpl = async (url, init = {}) => {
    if (url.endsWith('/auth/v1/user')) {
      const id = {'Bearer good':'user-1', 'Bearer other':'user-2'}[init.headers.Authorization];
      return id ? {status:200, json:async () => ({id})} : {status:401, json:async () => ({})};
    }
    upstream.push({url, auth:init.headers.Authorization, body:JSON.parse(init.body)});
    if (options.down) throw new TypeError('fetch failed');
    if (options.upstreamStatus) return {ok:false, status:options.upstreamStatus, body:null};
    const chunks = options.chunks ?? ['data: {"choices":[{"delta":{"content":"<think>x</think>Откройте "}}]}\n\n', 'data: {"choices":[{"delta":{"content":"[ЭСФ](/esf)."}}]}\n\ndata: [DONE]\n\n'];
    return {ok:true, status:200, body:chunks.map(c => enc.encode(c))};
  };
  const handle = createProxy({allowedOrigin:ORIGIN, supabaseUrl:'http://supabase', anonKey:'anon', fetch:fetchImpl, log:e => logs.push(e), now:() => clock,
    assistant:{baseUrl:'https://llm.test/v1/', apiKey:'llm-secret', model:'qwen/test:free', knowledge:help, dailyLimit:options.dailyLimit ?? 3, globalDailyLimit:options.globalDailyLimit, ...(options.assistant ?? {})}});
  const server = http.createServer((req, res) => { handle(req, res); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (body, {method = 'POST', token = 'good', origin = ORIGIN} = {}) => fetch(base + '/assistant', {method, body:method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    headers:{...(token ? {Authorization:'Bearer ' + token} : {}), ...(origin ? {Origin:origin} : {}), 'Content-Type':'application/json'}});
  const ask = (content = 'Как выписать ЭСФ?', opts) => call({messages:[{role:'user', content}], page:'/sales'}, opts);
  return {call, ask, logs, upstream, base, close:() => new Promise(r => server.close(r)), tick:ms => { clock += ms; }};
}
const events = text => text.split('\n\n').filter(Boolean).map(e => JSON.parse(e.replace(/^data: /, '')));

test('assistant route: streams the answer, hides the key and logs no text', async () => {
  const p = await start();
  try {
    const status = await p.call(undefined, {method:'GET'});
    assert.equal(status.status, 200);
    assert.equal(status.headers.get('access-control-allow-origin'), ORIGIN);
    assert.deepEqual(await status.json(), {configured:true, limit:3, remaining:3});
    const r = await p.ask();
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/event-stream/);
    assert.deepEqual(events(await r.text()), [{delta:'Откройте '}, {delta:'[ЭСФ](/esf).'}, {done:true, remaining:2}]);
    const sent = p.upstream[0];
    assert.equal(sent.url, 'https://llm.test/v1/chat/completions');
    assert.equal(sent.auth, 'Bearer llm-secret');
    assert.equal(sent.body.model, 'qwen/test:free');
    assert.equal(sent.body.stream, true);
    assert.equal(sent.body.messages[0].role, 'system');
    assert.match(sent.body.messages[0].content, /сейчас на странице \/sales/);
    assert.deepEqual(sent.body.messages.slice(1), [{role:'user', content:'Как выписать ЭСФ?'}]);
    const log = JSON.stringify(p.logs);
    assert.doesNotMatch(log, /ЭСФ|llm-secret|Откройте/);
    assert.ok(p.logs.some(l => l.service === 'assistant' && l.status === 200 && l.chars > 0));
  } finally { await p.close(); }
});

test('assistant route: auth, origin, methods and body checks', async () => {
  const p = await start();
  try {
    assert.equal((await p.ask('x', {token:null})).status, 401);
    assert.equal((await p.ask('x', {token:'bad'})).status, 401);
    assert.equal((await p.ask('x', {origin:'https://evil.test'})).status, 403);
    assert.equal((await p.call(undefined, {method:'DELETE'})).status, 405);
    const bad = await p.call('{"messages":[]}');
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /Неверный запрос/);
    assert.equal((await p.call('x'.repeat(70 * 1024))).status, 413);
    const pre = await fetch(p.base + '/assistant', {method:'OPTIONS', headers:{Origin:ORIGIN}});
    assert.equal(pre.status, 204);
    assert.match(pre.headers.get('access-control-allow-methods'), /GET/);
    assert.equal(p.upstream.length, 0);
  } finally { await p.close(); }
});

test('assistant route: daily limit per user resets at Almaty midnight; failures are not counted', async () => {
  const p = await start({dailyLimit:2});
  try {
    assert.equal((await p.ask()).status, 200); await p.ask();
    const over = await p.ask();
    assert.equal(over.status, 429);
    assert.deepEqual(await over.json(), {error:'Дневной лимит — 2 сообщений. Помощник снова будет доступен завтра.', remaining:0});
    assert.equal((await p.ask('a', {token:'other'})).status, 200); // another user has their own limit
    p.tick(7 * 3600_000); // 12:00 UTC + 7h = 00:00 next day in Almaty
    assert.equal((await p.ask()).status, 200);
  } finally { await p.close(); }
  const down = await start({dailyLimit:1, down:true});
  try {
    const r = await down.ask();
    assert.equal(r.status, 502);
    assert.match((await r.json()).error, /не отвечает/);
    assert.deepEqual(await (await down.call(undefined, {method:'GET'})).json(), {configured:true, limit:1, remaining:1});
  } finally { await down.close(); }
});

test('assistant route: whole-app limit, provider errors and not configured', async () => {
  const p = await start({globalDailyLimit:1});
  try {
    assert.equal((await p.ask()).status, 200);
    const r = await p.ask('b', {token:'other'});
    assert.equal(r.status, 429);
    assert.match((await r.json()).error, /перегружен/);
  } finally { await p.close(); }
  const busy = await start({upstreamStatus:429});
  try { const r = await busy.ask(); assert.equal(r.status, 503); assert.match((await r.json()).error, /перегружен/); } finally { await busy.close(); }
  const broken = await start({upstreamStatus:401});
  try { const r = await broken.ask(); assert.equal(r.status, 502); assert.doesNotMatch(await r.text(), /401|ключ/); } finally { await broken.close(); }
  const empty = await start({chunks:['data: {"choices":[{"delta":{"content":"<think>только мысли</think>"}}]}\n\n'], dailyLimit:1});
  try {
    assert.deepEqual(events(await (await empty.ask()).text()), [{error:'ИИ-сервис вернул пустой ответ. Попробуйте переформулировать вопрос.', remaining:1}]);
  } finally { await empty.close(); }
  const off = await start({assistant:{baseUrl:'', model:''}});
  try {
    assert.deepEqual(await (await off.call(undefined, {method:'GET'})).json(), {configured:false, limit:3, remaining:3});
    const r = await off.ask();
    assert.equal(r.status, 503);
    assert.equal(off.upstream.length, 0);
  } finally { await off.close(); }
});

test('assistant route: knowledge file from the build is read and reloaded when it changes', async () => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'assistant-'));
  const file = path.join(dir, 'help-knowledge.json');
  const p = await start({assistant:{knowledge:undefined, knowledgeFile:file}});
  try {
    assert.equal((await p.ask()).status, 503); // no file yet
    fs.writeFileSync(file, JSON.stringify({updated:'1', categories:[{id:'c', title:'Кат', articles:[{id:'one', title:'Первая', route:null, summary:'s', body:['b']}]}]}));
    await (await p.ask()).text();
    assert.match(p.upstream.at(-1).body.messages[0].content, /Первая/);
    fs.writeFileSync(file, JSON.stringify({updated:'2', categories:[{id:'c', title:'Кат', articles:[{id:'two', title:'Вторая', route:null, summary:'s', body:['b']}]}]}));
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
    await (await p.ask()).text();
    assert.match(p.upstream.at(-1).body.messages[0].content, /Вторая/);
  } finally { await p.close(); fs.rmSync(dir, {recursive:true, force:true}); }
});

test('assistant route: knowledge by URL is cached, and the last good copy survives an outage', async () => {
  const {createAssistant} = await proxyModule();
  let clock = 0, served = help, fetches = 0;
  const enc = new TextEncoder();
  const fetchImpl = async (url, init = {}) => {
    if (url === 'https://suzu.test/help-knowledge.json') {
      fetches++;
      if (served === 'down') throw new TypeError('fetch failed');
      return {status:200, text:async () => JSON.stringify(served)};
    }
    return {ok:true, status:200, body:[enc.encode('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n')], prompt:JSON.parse(init.body).messages[0].content};
  };
  const prompts = [];
  const handle = createAssistant({baseUrl:'https://llm.test', model:'m', knowledgeUrl:'https://suzu.test/help-knowledge.json', now:() => clock,
    fetch:async (url, init) => { const r = await fetchImpl(url, init); if (r.prompt) prompts.push(r.prompt); return r; }});
  const ask = async () => {
    const chunks = []; let status;
    const res = {headersSent:false, writeHead(s) { status = s; this.headersSent = true; }, write(c) { chunks.push(c); }, end(c) { if (c) chunks.push(c); }};
    await handle({method:'POST', body:JSON.stringify({messages:[{role:'user', content:'?'}]}), userId:'u', res, headers:{}});
    return status;
  };
  assert.equal(await ask(), 200); await ask();
  assert.equal(fetches, 1, 'cached between questions');
  served = 'down'; clock += 11 * 60_000;
  assert.equal(await ask(), 200, 'the last good copy is used while the site is down');
  assert.match(prompts.at(-1), /Электронные счета-фактуры/);
  served = {updated:'x', categories:[{id:'c', title:'К', articles:[{id:'new', title:'Новая статья', route:null, summary:'s', body:['b']}]}]};
  clock += 30_000; await ask();
  assert.doesNotMatch(prompts.at(-1), /Новая статья/, 'retries no sooner than a minute after a failure');
  clock += 61_000; await ask();
  assert.match(prompts.at(-1), /Новая статья/);
  const cold = createAssistant({baseUrl:'https://llm.test', model:'m', knowledgeUrl:'https://suzu.test/help-knowledge.json', fetch:async () => { throw new TypeError('down'); }});
  const res = {headersSent:false, body:'', writeHead(s) { this.status = s; this.headersSent = true; }, write() {}, end(c) { this.body = c; }};
  await cold({method:'POST', body:JSON.stringify({messages:[{role:'user', content:'?'}]}), userId:'u', res, headers:{}});
  assert.equal(res.status, 503);
});

test('assistant client: streams deltas, reports errors and quota', async () => {
  const enc = new TextEncoder();
  const streamOf = parts => new ReadableStream({start(c) { for (const p of parts) c.enqueue(enc.encode(p)); c.close(); }});
  const reply = (status, parts, type = 'text/event-stream') => async () => new Response(streamOf(parts), {status, headers:{'Content-Type':type}});
  const got = [];
  const ok = await A.askAssistant({apiUrl:'https://api.test/', accessToken:'t', messages:[{role:'user', content:'?'}], page:'/x', onDelta:d => got.push(d),
    fetchImpl:reply(200, ['data: {"delta":"Пр', 'и"}\n\ndata: {"delta":"вет"}\n\n', 'data: {"done":true,"remaining":7}\n\n'])});
  assert.deepEqual(got, ['При', 'вет']);
  assert.deepEqual(ok, {remaining:7});
  await assert.rejects(A.askAssistant({apiUrl:'a', accessToken:'t', messages:[], page:null, onDelta:() => {}, fetchImpl:reply(200, ['data: {"error":"Ответ прервался.","remaining":3}\n\n'])}),
    e => e instanceof A.AssistantError && e.message === 'Ответ прервался.' && e.remaining === 3);
  await assert.rejects(A.askAssistant({apiUrl:'a', accessToken:'t', messages:[], page:null, onDelta:() => {}, fetchImpl:reply(429, ['{"error":"Дневной лимит","remaining":0}'], 'application/json')}),
    e => e.message === 'Дневной лимит' && e.remaining === 0);
  await assert.rejects(A.askAssistant({apiUrl:'a', accessToken:'t', messages:[], page:null, onDelta:() => {}, fetchImpl:async () => { throw new TypeError('offline'); }}), /Нет связи/);
  await assert.rejects(A.askAssistant({apiUrl:'a', accessToken:'t', messages:[], page:null, onDelta:() => {}, fetchImpl:reply(200, [])}), /Ответ не получен/);
  let seen;
  const status = await A.assistantStatus({apiUrl:'https://api.test', accessToken:'tok', fetchImpl:async (url, init) => { seen = [url, init.headers.Authorization]; return Response.json({configured:true, limit:30, remaining:29}); }});
  assert.deepEqual(seen, ['https://api.test/assistant', 'Bearer tok']);
  assert.deepEqual(status, {configured:true, limit:30, remaining:29});
});

test('assistant client: history storage tolerates junk and failures', () => {
  const store = new Map();
  const storage = {getItem:k => store.get(k) ?? null, setItem:(k, v) => store.set(k, v), removeItem:k => store.delete(k)};
  A.saveHistory(storage, [{role:'user', content:'a'}, {role:'assistant', content:'b'}]);
  assert.deepEqual(A.loadHistory(storage), [{role:'user', content:'a'}, {role:'assistant', content:'b'}]);
  store.set(A.HISTORY_KEY, JSON.stringify([{role:'system', content:'x'}, {role:'user', content:''}, 5, {role:'user', content:'ok'}]));
  assert.deepEqual(A.loadHistory(storage), [{role:'user', content:'ok'}]);
  store.set(A.HISTORY_KEY, '{broken');
  assert.deepEqual(A.loadHistory(storage), []);
  A.saveHistory(storage, []);
  assert.equal(store.has(A.HISTORY_KEY), false);
  assert.doesNotThrow(() => A.saveHistory({setItem:() => { throw new Error('quota'); }, removeItem:() => {}}, [{role:'user', content:'a'}]));
  assert.deepEqual(A.loadHistory(null), []);
});

test('assistant markdown: lists, bold, code and only safe links', () => {
  const blocks = A.parseMarkdown('### Как\nОткройте [Продажи](/sales) и **меню**.\nВторая строка\n\n1. Шаг `один`\n2) Шаг два\n- пункт [зло](javascript:alert(1))\n* [КГД](https://kgd.gov.kz) и [x](//evil.test)');
  assert.deepEqual(blocks[0], {kind:'p', lines:[[{kind:'bold', text:'Как'}]]});
  assert.deepEqual(blocks[1].lines[0], [{kind:'text', text:'Откройте '}, {kind:'link', text:'Продажи', href:'/sales', internal:true}, {kind:'text', text:' и '}, {kind:'bold', text:'меню'}, {kind:'text', text:'.'}]);
  assert.equal(blocks[1].lines.length, 2);
  assert.equal(blocks[2].kind, 'ol');
  assert.deepEqual(blocks[2].items[0], [{kind:'text', text:'Шаг '}, {kind:'code', text:'один'}]);
  assert.equal(blocks[3].kind, 'ul');
  assert.deepEqual(blocks[3].items[0], [{kind:'text', text:'пункт '}, {kind:'text', text:'зло'}, {kind:'text', text:')'}]);
  assert.deepEqual(blocks[3].items[1][0], {kind:'link', text:'КГД', href:'https://kgd.gov.kz', internal:false});
  assert.deepEqual(blocks[3].items[1][2], {kind:'text', text:'x'});
});
