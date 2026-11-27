#!/usr/bin/env node
// Proxy between the browser and the IS ESF SOAP API (stage 6.2). IS ESF sends no CORS headers,
// so the app cannot call it directly. The proxy only forwards: invoices are signed in the browser
// with NCALayer, keys and passwords never reach the server, and bodies are not logged.
//   POST /esf/{prod|test}/{Service}  — Authorization: Bearer <Supabase access token>
// Only the operations the app uses are allowed. Configuration (environment):
//   ESF_PROXY_PORT (8787), ESF_PROXY_HOST (127.0.0.1), ALLOWED_ORIGIN (https://suzu.kz),
//   SUPABASE_URL (http://127.0.0.1:8000), SUPABASE_ANON_KEY, ESF_PROD_URL, ESF_TEST_URL.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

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
  const tokenCache = new Map(); // sha256(token) → { userId, until }
  const hits = new Map(); // userId → timestamps

  async function verifyUser(token) {
    const key = createHash('sha256').update(token).digest('hex');
    const cached = tokenCache.get(key);
    if (cached && cached.until > now()) return cached.userId;
    const response = await fetchImpl(`${options.supabaseUrl ?? 'http://127.0.0.1:8000'}/auth/v1/user`, {
      headers: { apikey: options.anonKey ?? '', Authorization: `Bearer ${token}` },
    }).catch(() => null);
    if (!response || response.status !== 200) return null;
    const user = await response.json().catch(() => null);
    if (!user || typeof user.id !== 'string') return null;
    if (tokenCache.size > 10_000) tokenCache.clear();
    tokenCache.set(key, { userId: user.id, until: now() + 60_000 });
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
      'Access-Control-Allow-Origin': allowedOrigin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Max-Age': '600', Vary: 'Origin',
    } : { Vary: 'Origin' };
    const send = (status, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(status, { ...cors, 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(body);
    };
    const match = /^\/esf\/(prod|test)\/([A-Za-z]+)$/.exec((req.url ?? '').split('?')[0]);
    if (req.method === 'OPTIONS') { send(match && origin === allowedOrigin ? 204 : 403, ''); return; }
    if (!match || !(match[2] in OPERATIONS)) { send(404, 'Not found'); return; }
    if (req.method !== 'POST') { send(405, 'Method not allowed'); return; }
    if (origin !== undefined && origin !== allowedOrigin) { send(403, 'Origin not allowed'); return; }
    const [, environment, service] = match;
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const userId = token ? await verifyUser(token) : null;
    if (!userId) { send(401, 'Unauthorized'); return; }
    if (!allowed(userId)) { send(429, 'Too many requests'); return; }

    const chunks = []; let size = 0;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY) { send(413, 'Payload too large'); return; }
        chunks.push(chunk);
      }
    } catch { send(400, 'Bad request'); return; }
    const body = Buffer.concat(chunks).toString('utf8');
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
  const handle = createProxy({
    allowedOrigin: process.env.ALLOWED_ORIGIN, supabaseUrl: process.env.SUPABASE_URL, anonKey: process.env.SUPABASE_ANON_KEY,
    upstreams: { ...(process.env.ESF_PROD_URL ? { prod: process.env.ESF_PROD_URL } : {}), ...(process.env.ESF_TEST_URL ? { test: process.env.ESF_TEST_URL } : {}) },
  });
  const port = Number(process.env.ESF_PROXY_PORT ?? 8787), host = process.env.ESF_PROXY_HOST ?? '127.0.0.1';
  http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) { res.writeHead(500); res.end(); } }); })
    .listen(port, host, () => console.log(JSON.stringify({ started: `${host}:${port}` })));
}
