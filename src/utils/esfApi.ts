// SOAP client for the IS ESF API (stage 6.2). Requests go through our proxy on the API host
// (scripts/esf-proxy.mjs): IS ESF sends no CORS headers. Flow, as described by the service WSDLs:
// AuthService.createAuthTicket(iin) → the ticket is signed (XMLDSig, authentication key) →
// SessionService.createSessionSigned(tin, signedAuthTicket) → UploadInvoiceService.syncInvoice
// (invoice XML + RAW signature with the signing key + certificate) → InvoiceService
// queryInvoiceSummaryById / queryInvoiceErrorById for the status → closeSession.
// Pure functions build and parse the XML so they can be tested without the network.

export const ESF_ENVIRONMENTS = { prod: 'Рабочий сервер esf.gov.kz', test: 'Тестовый сервер test3.esf.kgd.gov.kz' } as const;
export type EsfEnvironment = keyof typeof ESF_ENVIRONMENTS;
export const ESF_SERVICES = ['AuthService', 'SessionService', 'UploadInvoiceService', 'InvoiceService'] as const;
export type EsfService = (typeof ESF_SERVICES)[number];

/** Statuses of an ESF in IS ESF (InvoiceStatus). */
export const ESF_REMOTE_STATUSES: Record<string, string> = {
  IN_QUEUE: 'В очереди', IN_PROCESSING: 'В обработке', CREATED: 'Создан', DELIVERED: 'Доставлен', CANCELED: 'Аннулирован',
  CANCELED_BY_OGD: 'Аннулирован ОГД', CANCELED_BY_SNT_DECLINE: 'Аннулирован при отклонении СНТ', CANCELED_BY_SNT_REVOKE: 'Аннулирован при отзыве СНТ',
  REVOKED: 'Отозван', IMPORTED: 'Импортирован', DRAFT: 'Черновик', FAILED: 'Ошибочный', DELETED: 'Удалён', DECLINED: 'Отклонён',
  WAIT_BIOMETRICS_VERIFICATION: 'Ожидает биометрической идентификации', FAILED_BIOMETRICS_VERIFICATION: 'Биометрия не пройдена',
  WAITING_CUSTOMER_CONFIRMATION: 'Ожидает подтверждения покупателя', WAITING_CUSTOMER_REVOKE_CONFIRMATION: 'Ожидает подтверждения отзыва',
};
/** Remote statuses after which the ESF has a registration number and counts as issued. */
export const REGISTERED_REMOTE = new Set(['CREATED', 'DELIVERED', 'WAITING_CUSTOMER_CONFIRMATION']);
/** Remote statuses that mean the ESF was not issued. */
export const FAILED_REMOTE = new Set(['FAILED', 'DECLINED', 'DELETED', 'FAILED_BIOMETRICS_VERIFICATION']);
export const PENDING_REMOTE = new Set(['IN_QUEUE', 'IN_PROCESSING', 'WAIT_BIOMETRICS_VERIFICATION']);

const escapeXml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));
const unescapeXml = (value: string) => value
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&');
const el = (name: string, value: string) => `<${name}>${escapeXml(value)}</${name}>`;

export function envelope(operation: string, inner: string): string {
  return '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:esf="esf"><soapenv:Header/><soapenv:Body>'
    + `<esf:${operation}>${inner}</esf:${operation}></soapenv:Body></soapenv:Envelope>`;
}

export const authTicketRequest = (iin: string) => envelope('createAuthTicketRequest', el('iin', iin));
export const createSessionRequest = (tin: string, signedAuthTicket: string) =>
  envelope('createSessionSignedRequest', el('tin', tin) + el('signedAuthTicket', signedAuthTicket) + el('sourceType', 'OTHER'));
export const closeSessionRequest = (sessionId: string) => envelope('closeSessionRequest', el('sessionId', sessionId));

export interface InvoiceUpload { invoiceBody: string; signature: string }
export function syncInvoiceRequest(sessionId: string, invoices: readonly InvoiceUpload[], x509Certificate: string): string {
  const list = invoices.map(i => '<invoiceUploadInfo>' + el('invoiceBody', i.invoiceBody) + el('signature', i.signature)
    + el('signatureType', 'COMPANY') + el('version', 'InvoiceV2') + '</invoiceUploadInfo>').join('');
  return envelope('syncInvoiceRequest', el('sessionId', sessionId) + `<invoiceUploadInfoList>${list}</invoiceUploadInfoList>` + el('x509Certificate', x509Certificate));
}
const idListRequest = (operation: string) => (sessionId: string, ids: readonly string[]) =>
  envelope(operation, el('sessionId', sessionId) + '<idList>' + ids.map(id => el('id', id)).join('') + '</idList>');
export const invoiceSummaryRequest = idListRequest('queryInvoiceSummaryByIdRequest');
export const invoiceErrorRequest = idListRequest('queryInvoiceErrorByIdRequest');

// ---------------------------------------------------------------- parsing

/** Contents of every element with this local name (any prefix), in order; nested same-name elements are not supported. */
function all(xml: string, name: string): string[] {
  const re = new RegExp(`<(?:[A-Za-z0-9_]+:)?${name}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</(?:[A-Za-z0-9_]+:)?${name}>)`, 'g');
  return [...xml.matchAll(re)].map(m => m[1] ?? '');
}
const first = (xml: string, name: string) => all(xml, name)[0];
const text = (xml: string, name: string) => { const v = first(xml, name); return v === undefined ? undefined : unescapeXml(v.trim()); };

export class EsfApiError extends Error {
  constructor(message: string, readonly code?: string) { super(message); this.name = 'EsfApiError'; }
}

const FAULT_HINTS: Record<string, string> = {
  AccessDeniedFault: 'Нет прав на эту операцию в ИС ЭСФ',
  SessionClosedFault: 'Сессия ИС ЭСФ закрыта или истекла — повторите отправку',
  BusinessFault: 'Ошибка ИС ЭСФ',
};
/** Throws EsfApiError for a SOAP fault; returns the body otherwise. */
export function checkFault(xml: string): string {
  const fault = first(xml, 'Fault');
  if (fault === undefined) return xml;
  const kind = Object.keys(FAULT_HINTS).find(k => fault.includes(k));
  const description = text(fault, 'description') ?? text(fault, 'faultstring') ?? '';
  throw new EsfApiError([kind ? FAULT_HINTS[kind] : 'Ошибка ИС ЭСФ', description].filter(Boolean).join(': '), kind);
}

export function parseAuthTicket(xml: string): string {
  const ticket = text(checkFault(xml), 'authTicketXml');
  if (!ticket) throw new EsfApiError('ИС ЭСФ не выдала тикет аутентификации');
  return ticket;
}
export function parseSessionId(xml: string): string {
  const id = text(checkFault(xml), 'sessionId');
  if (!id) throw new EsfApiError('ИС ЭСФ не открыла сессию');
  return id;
}

export interface UploadResult { num: string; date: string; id?: string; errors: string[] }
const errorTexts = (xml: string) => all(xml, 'error').map(e => {
  const property = text(e, 'property'), code = text(e, 'errorCode'), message = text(e, 'text');
  return [message || code || 'Ошибка', property ? `(поле ${property})` : ''].filter(Boolean).join(' ');
});
/** Accepted ESF get an id in IS ESF; declined ones carry format-check errors. */
export function parseSyncInvoice(xml: string): { accepted: UploadResult[]; declined: UploadResult[] } {
  const body = checkFault(xml);
  const read = (set: string | undefined) => (set === undefined ? [] : all(set, 'standardResponse')).map(r => ({
    num: text(r, 'num') ?? '', date: text(r, 'date') ?? '', id: text(r, 'id'), errors: errorTexts(r),
  }));
  return { accepted: read(first(body, 'acceptedSet')), declined: read(first(body, 'declinedSet')) };
}

export interface InvoiceSummary { id: string; num: string; status: string; registrationNumber: string; cancelReason: string }
export function parseInvoiceSummaries(xml: string): InvoiceSummary[] {
  return all(checkFault(xml), 'invoiceSummary').map(s => ({
    id: text(s, 'invoiceId') ?? '', num: text(s, 'num') ?? '', status: text(s, 'invoiceStatus') ?? '',
    registrationNumber: text(s, 'registrationNumber') ?? '', cancelReason: text(s, 'cancelReason') ?? '',
  }));
}
export function parseInvoiceErrors(xml: string): Map<string, string[]> {
  return new Map(all(checkFault(xml), 'invoiceError').map(e => [text(e, 'invoiceId') ?? '', errorTexts(e)]));
}

/** Certificate from an XMLDSig document as one base64 line (the form IS ESF expects in x509Certificate). */
export function certificateFromXmlDsig(signedXml: string): string {
  const cert = text(signedXml, 'X509Certificate');
  if (!cert) throw new EsfApiError('В подписи нет сертификата');
  return cert.replace(/\s+/g, '');
}

// ---------------------------------------------------------------- transport

export type SoapTransport = (service: EsfService, body: string) => Promise<string>;

/** Transport through our proxy: POST {apiUrl}/esf/{environment}/{service} with the user's access token. */
export function proxyTransport(input: { apiUrl: string; environment: EsfEnvironment; accessToken: string; fetchImpl?: typeof fetch }): SoapTransport {
  const fetchImpl = input.fetchImpl ?? fetch;
  return async (service, body) => {
    let response: Response;
    try {
      response = await fetchImpl(`${input.apiUrl.replace(/\/$/, '')}/esf/${input.environment}/${service}`, {
        method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8', Authorization: `Bearer ${input.accessToken}` }, body,
      });
    } catch { throw new EsfApiError('Нет связи с сервером. Проверьте интернет и повторите.'); }
    const reply = await response.text();
    if (response.status === 401) throw new EsfApiError('Сессия приложения истекла — войдите снова.');
    if (response.status === 429) throw new EsfApiError('Слишком много запросов к ИС ЭСФ — подождите минуту.');
    if (response.status === 502 || response.status === 504) throw new EsfApiError('ИС ЭСФ не отвечает. Попробуйте позже.');
    // SOAP faults come with status 500 and are parsed by the caller.
    if (!response.ok && !/Fault/.test(reply)) throw new EsfApiError(`Ошибка обмена с ИС ЭСФ (${response.status})`);
    return reply;
  };
}

/** Signing operations provided by NCALayer (src/utils/ncalayer.ts) or a test double. */
export interface EsfSigner {
  /** IIN of the authentication key owner. */
  iin: string;
  /** XMLDSig of the auth ticket with the authentication key. */
  signAuthTicket: (ticketXml: string) => Promise<string>;
  /** RAW signature (base64) of the invoice XML with the signing key. */
  signInvoice: (invoiceXml: string) => Promise<string>;
  /** Signing certificate, base64 DER. */
  certificate: () => Promise<string>;
}

async function withSession<T>(input: { transport: SoapTransport; signer: EsfSigner; tin: string }, fn: (sessionId: string) => Promise<T>): Promise<T> {
  const { transport, signer } = input;
  const ticket = parseAuthTicket(await transport('AuthService', authTicketRequest(signer.iin)));
  const sessionId = parseSessionId(await transport('SessionService', createSessionRequest(input.tin, await signer.signAuthTicket(ticket))));
  try { return await fn(sessionId); } finally { await transport('SessionService', closeSessionRequest(sessionId)).catch(() => undefined); }
}

export interface InvoiceOutcome {
  /** Index in the uploaded list. */
  index: number;
  num: string;
  /** IS ESF id when the invoice was accepted into the queue. */
  id: string;
  /** Remote status (InvoiceStatus), empty when declined at upload. */
  status: string;
  registrationNumber: string;
  errors: string[];
}

async function summaries(transport: SoapTransport, sessionId: string, ids: readonly string[]) {
  const list = parseInvoiceSummaries(await transport('InvoiceService', invoiceSummaryRequest(sessionId, ids)));
  const failed = list.filter(s => FAILED_REMOTE.has(s.status)).map(s => s.id);
  const errors = failed.length ? parseInvoiceErrors(await transport('InvoiceService', invoiceErrorRequest(sessionId, failed))) : new Map<string, string[]>();
  return list.map(s => ({ ...s, errors: [...errors.get(s.id) ?? [], ...(s.cancelReason ? [s.cancelReason] : [])] }));
}

/**
 * Uploads signed invoices in one session and waits briefly for IS ESF to process the queue.
 * Results follow the order of `invoices`; matching is by the ESF number, unique in our account.
 */
export async function sendInvoices(input: {
  transport: SoapTransport; signer: EsfSigner; tin: string; invoices: readonly { num: string; xml: string }[];
  poll?: { attempts: number; delayMs: number }; sleep?: (ms: number) => Promise<void>;
}): Promise<InvoiceOutcome[]> {
  const poll = input.poll ?? { attempts: 5, delayMs: 2000 };
  const sleep = input.sleep ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  return withSession(input, async sessionId => {
    const uploads: InvoiceUpload[] = [];
    for (const invoice of input.invoices) uploads.push({ invoiceBody: invoice.xml, signature: await input.signer.signInvoice(invoice.xml) });
    const { accepted, declined } = parseSyncInvoice(await input.transport('UploadInvoiceService', syncInvoiceRequest(sessionId, uploads, await input.signer.certificate())));
    const outcomes: InvoiceOutcome[] = input.invoices.map((invoice, index) => {
      const ok = accepted.find(a => a.num === invoice.num);
      const bad = declined.find(d => d.num === invoice.num);
      return { index, num: invoice.num, id: ok?.id ?? '', status: ok ? 'IN_QUEUE' : '', registrationNumber: '',
        errors: ok ? ok.errors : bad ? (bad.errors.length ? bad.errors : ['ИС ЭСФ отклонила ЭСФ']) : ['ИС ЭСФ не вернула результат по этому ЭСФ'] };
    });
    for (let attempt = 0; attempt < poll.attempts && outcomes.some(o => o.id && PENDING_REMOTE.has(o.status)); attempt++) {
      await sleep(poll.delayMs);
      const pending = outcomes.filter(o => o.id && PENDING_REMOTE.has(o.status));
      for (const s of await summaries(input.transport, sessionId, pending.map(o => o.id))) {
        const o = pending.find(p => p.id === s.id);
        if (o) Object.assign(o, { status: s.status, registrationNumber: s.registrationNumber, errors: s.errors });
      }
    }
    return outcomes;
  });
}

/** Current status of invoices uploaded earlier. */
export function refreshInvoices(input: { transport: SoapTransport; signer: EsfSigner; tin: string; ids: readonly string[] }) {
  return withSession(input, sessionId => summaries(input.transport, sessionId, input.ids));
}
