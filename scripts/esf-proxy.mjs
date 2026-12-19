#!/usr/bin/env node
// Proxy between the browser and government APIs that send no CORS headers, so the app cannot call
// them directly:
//   POST /esf/{prod|test}/{Service} — IS ESF SOAP API (stage 6.2). The proxy only forwards: invoices
//     are signed in the browser with NCALayer, keys and passwords never reach the server.
//   POST /goszakup {op, variables} — goszakup open data (stage 7, scripts/goszakup-proxy.mjs): fixed
//     read-only queries with the operator's Ministry of Finance token, which stays on the server.
//   GET/POST /assistant — AI assistant over the help center (scripts/assistant-proxy.mjs): any
//     OpenAI-compatible model chosen by the operator, key on the server, daily limits per user.
//   POST /support/notify {id} — Telegram notice to the operator about a user's new message in «Поддержка»
//     (scripts/support-notify-proxy.mjs): the text is read from Supabase with the user's token.
// All need Authorization: Bearer <Supabase access token>; bodies are not logged.
// Configuration (environment): ESF_PROXY_PORT (8787), ESF_PROXY_HOST (127.0.0.1),
//   ALLOWED_ORIGIN (https://suzu.kz), SUPABASE_URL (http://127.0.0.1:8000), SUPABASE_ANON_KEY,
//   ESF_PROD_URL, ESF_TEST_URL, GOSZAKUP_TOKEN, GOSZAKUP_URL, ASSISTANT_BASE_URL, ASSISTANT_API_KEY,
//   ASSISTANT_MODEL, ASSISTANT_DAILY_LIMIT (30), ASSISTANT_GLOBAL_DAILY_LIMIT (1000),
//   ASSISTANT_MAX_TOKENS (1200), ASSISTANT_KNOWLEDGE_URL (https://suzu.kz/help-knowledge.json) or
//   ASSISTANT_KNOWLEDGE_FILE (/srv/accounting-app/dist/help-knowledge.json), SUPPORT_TELEGRAM_BOT_TOKEN,
//   SUPPORT_TELEGRAM_CHAT_ID, SUPPORT_APP_URL (https://suzu.kz).
import http from 'node:http';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createGoszakup, GOSZAKUP_OPERATIONS } from './goszakup-proxy.mjs';
import { createAssistant } from './assistant-proxy.mjs';
import { createSupportNotifier } from './support-notify-proxy.mjs';

export const OPERATIONS = {
  AuthService: ['createAuthTicketRequest'],
  SessionService: ['createSessionSignedRequest', 'closeSessionRequest', 'currentSessionStatusRequest'],
  UploadInvoiceService: ['syncInvoiceRequest'],
  InvoiceService: ['queryInvoiceSummaryByIdRequest', 'queryInvoiceErrorByIdRequest'],
};
export const DEFAULT_UPSTREAMS = {
  prod: 'https://esf.gov.kz:8443/esf-web/ws/api1/',
  test: 'https://test3.esf.kgd.gov.kz:8443/esf-web/ws/api1/',
};
const MAX_BODY = 5 * 1024 * 1024;

/** The first element inside soap Body, without a prefix. */
export function soapOperation(xml) {
  const m = /<(?:[A-Za-z0-9_]+:)?Body(?:\s[^>]*)?>\s*<(?:[A-Za-z0-9_]+:)?([A-Za-z0-9_]+)[\s/>]/.exec(xml);
  return m ? m[1] : null;
}

export function createProxy(options = {}) {
  const allowedOrigin = options.allowedOrigin ?? 'https://suzu.kz';
  const upstreams = { ...DEFAULT_UPSTREAMS, ...options.upstreams };
  const fetchImpl = options.fetch ?? fetch;
  const log = options.log ?? (entry => console.log(JSON.stringify(entry)));
  const now = options.now ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? 90_000;
  const limit = options.rateLimit ?? { requests: 120, windowMs: 10 * 60_000 };
  const goszakup = createGoszakup({ token: options.goszakupToken, url: options.goszakupUrl, fetch: fetchImpl, now, timeoutMs: Math.min(timeoutMs, 60_000) });
  const assistant = createAssistant({ ...options.assistant, fetch: fetchImpl, now });
  const supportNotify = createSupportNotifier({ ...options.support, supabaseUrl: options.supabaseUrl, anonKey: options.anonKey, fetch: fetchImpl, now });
  const tokenCache = new Map(); // sha256(token) → { userId, email, until }
  const emails = new Map(); // userId → e-mail, for the support notice
  const hits = new Map(); // userId → timestamps

  async function verifyUser(token) {
    const key = createHash('sha256').update(token).digest('hex');
    const cached = tokenCache.get(key);
    if (cached && cached.until > now()) { emails.set(cached.userId, cached.email); return cached.userId; }
    const response = await fetchImpl(`${options.supabaseUrl ?? 'http://127.0.0.1:8000'}/auth/v1/user`, {
      headers: { apikey: options.anonKey ?? '', Authorization: `Bearer ${token}` },
    }).catch(() => null);
    if (!response || response.status !== 200) return null;
    const user = await response.json().catch(() => null);
    if (!user || typeof user.id !== 'string') return null;
    if (tokenCache.size > 10_000) tokenCache.clear();
    if (emails.size > 10_000) emails.clear();
    const email = typeof user.email === 'string' ? user.email : null;
    tokenCache.set(key, { userId: user.id, email, until: now() + 60_000 });
    emails.set(user.id, email);
    return user.id;
  }
  function allowed(userId) {
    const since = now() - limit.windowMs;
    const list = (hits.get(userId) ?? []).filter(t => t > since);
    if (list.length >= limit.requests) { hits.set(userId, list); return false; }
    list.push(now()); hits.set(userId, list);
    return true;
  }

  return async function handle(req, res) {
    const started = now();
    const origin = req.headers.origin;
    const cors = origin === allowedOrigin ? {
      'Access-Control-Allow-Origin': allowedOrigin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Max-Age': '600', Vary: 'Origin',
    } : { Vary: 'Origin' };
    const send = (status, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(status, { ...cors, 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(body);
    };
    const path = (req.url ?? '').split('?')[0];
    const isGoszakup = path === '/goszakup';
    const isAssistant = path === '/assistant';
    const isSupport = path === '/support/notify';
    const match = /^\/esf\/(prod|test)\/([A-Za-z]+)$/.exec(path);
    if (req.method === 'OPTIONS') { send((match || isGoszakup || isAssistant || isSupport) && origin === allowedOrigin ? 204 : 403, ''); return; }
    if (!isGoszakup && !isAssistant && !isSupport && (!match || !(match[2] in OPERATIONS))) { send(404, 'Not found'); return; }
    if (req.method !== 'POST' && !(isAssistant && req.method === 'GET')) { send(405, 'Method not allowed'); return; }
    if (origin !== undefined && origin !== allowedOrigin) { send(403, 'Origin not allowed'); return; }
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const userId = token ? await verifyUser(token) : null;
    if (!userId) { send(401, 'Unauthorized'); return; }
    if (!allowed(userId)) { send(429, 'Too many requests'); return; }

    const maxBody = isSupport ? 1024 : isGoszakup ? 16 * 1024 : isAssistant ? 64 * 1024 : MAX_BODY;
    const chunks = []; let size = 0;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBody) { send(413, 'Payload too large'); return; }
        chunks.push(chunk);
      }
    } catch { send(400, 'Bad request'); return; }
    const body = Buffer.concat(chunks).toString('utf8');
    if (isAssistant) {
      // The browser may close the chat mid-answer: stop paying for tokens nobody reads.
      const closed = new AbortController();
      res.on('close', () => { if (!res.writableFinished) closed.abort(); });
      const result = await assistant({ method: req.method, body, userId, res, headers: cors, signal: closed.signal });
      log({ time: new Date(started).toISOString(), user: userId, service: 'assistant', method: req.method, ...result, ms: now() - started });
      return;
    }
    if (isSupport) {
      const result = await supportNotify({ body, token, userId, email: emails.get(userId) ?? null });
      send(result.status, '');
      log({ time: new Date(started).toISOString(), user: userId, service: 'support', ...result, ms: now() - started });
      return;
    }
    if (isGoszakup) {
      const result = await goszakup(body);
      send(result.status, result.body, 'application/json; charset=utf-8');
      let op = 'invalid';
      try { const name = JSON.parse(body).op; if (GOSZAKUP_OPERATIONS.includes(name)) op = name; } catch { /* invalid body, already answered */ }
      log({ time: new Date(started).toISOString(), user: userId, service: 'goszakup', operation: op, status: result.status, ms: now() - started });
      return;
    }
    const [, environment, service] = match;
    const operation = soapOperation(body);
    if (!operation || !OPERATIONS[service].includes(operation)) { send(400, 'Operation not allowed'); return; }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let status = 502;
    try {
      const upstream = await fetchImpl(upstreams[environment] + service, {
        method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '""' }, body, signal: controller.signal,
      });
      status = upstream.status;
      send(status, await upstream.text(), 'text/xml; charset=utf-8');
    } catch (error) {
      status = controller.signal.aborted ? 504 : 502;
      send(status, status === 504 ? 'IS ESF timeout' : 'IS ESF unavailable');
    } finally {
      clearTimeout(timer);
      log({ time: new Date(started).toISOString(), user: userId, environment, service, operation, status, ms: now() - started });
    }
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const positive = value => { const n = Number(value); return value && Number.isSafeInteger(n) && n > 0 ? n : undefined; };
  const handle = createProxy({
    allowedOrigin: process.env.ALLOWED_ORIGIN, supabaseUrl: process.env.SUPABASE_URL, anonKey: process.env.SUPABASE_ANON_KEY,
    goszakupToken: process.env.GOSZAKUP_TOKEN, goszakupUrl: process.env.GOSZAKUP_URL,
    assistant: {
      baseUrl: process.env.ASSISTANT_BASE_URL, apiKey: process.env.ASSISTANT_API_KEY, model: process.env.ASSISTANT_MODEL,
      dailyLimit: positive(process.env.ASSISTANT_DAILY_LIMIT), globalDailyLimit: positive(process.env.ASSISTANT_GLOBAL_DAILY_LIMIT),
      maxTokens: positive(process.env.ASSISTANT_MAX_TOKENS), knowledgeFile: process.env.ASSISTANT_KNOWLEDGE_FILE || undefined,
      knowledgeUrl: process.env.ASSISTANT_KNOWLEDGE_URL || undefined,
    },
    support: { botToken: process.env.SUPPORT_TELEGRAM_BOT_TOKEN, chatId: process.env.SUPPORT_TELEGRAM_CHAT_ID, appUrl: process.env.SUPPORT_APP_URL },
    upstreams: { ...(process.env.ESF_PROD_URL ? { prod: process.env.ESF_PROD_URL } : {}), ...(process.env.ESF_TEST_URL ? { test: process.env.ESF_TEST_URL } : {}) },
  });
  const port = Number(process.env.ESF_PROXY_PORT ?? 8787), host = process.env.ESF_PROXY_HOST ?? '127.0.0.1';
  http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) { res.writeHead(500); res.end(); } }); })
    .listen(port, host, () => console.log(JSON.stringify({ started: `${host}:${port}` })));
}
