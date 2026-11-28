// Goszakup open data (stage 7): the part of the proxy that talks to ows.goszakup.gov.kz.
// The portal API needs an access token issued by the Ministry of Finance to the app operator, and it
// sends no CORS headers, so the browser cannot call it. The token stays on the server, and the app
// cannot send arbitrary GraphQL: it names one of the fixed operations below and passes checked
// variables. Schema: https://ows.goszakup.gov.kz/help/v3/schema/ (v3 GraphQL, read-only open data).

export const GOSZAKUP_URL = 'https://ows.goszakup.gov.kz';
export const PAGE_SIZE = { contracts: 100, lots: 50 };

const CONTRACT_FIELDS = `id contractNumber contractNumberSys signDate ecEndDate contractEndDate planExecDate faktExecDate
  trdBuyId trdBuyNumberAnno trdBuyNameRu descriptionRu customerBin customerLegalAddress customerBik customerIik customerBankNameRu
  contractSum contractSumWnds faktSum faktSumWnds withNds refContractStatusId refContractTypeId parentId finYear
  Customer { nameRu fullNameRu } RefContractStatus { nameRu code } RefSubjectType { nameRu } FaktTradeMethods { nameRu }
  ContractPayment { id payDate paySum }
  Acts { id numberAct aktDate approveDate revokeDate statusNameRu isDeleted Place { amount isDeleted } }`;

const LOT_FIELDS = `id lotNumber nameRu descriptionRu amount count customerBin customerNameRu trdBuyId trdBuyNumberAnno refLotStatusId plnPointKatoList
  RefLotsStatus { nameRu } TrdBuy { numberAnno nameRu startDate endDate publishDate RefTradeMethods { nameRu } }`;

const SUBJECT_FIELDS = `pid bin iin nameRu fullNameRu typeSupplier supplier customer markSmallEmployer markPatronymicProducer markPatronymicSupplyer
  markResident regdate okedList email phone website Address { address katoCode addressType }`;

export const QUERIES = {
  contracts: `query($filter: ContractFiltersInput, $after: Int) { Contract(filter: $filter, limit: ${PAGE_SIZE.contracts}, after: $after) { ${CONTRACT_FIELDS} } }`,
  lots: `query($filter: LotsFiltersInput, $after: Int) { Lots(filter: $filter, limit: ${PAGE_SIZE.lots}, after: $after) { ${LOT_FIELDS} } }`,
  counterparty: `query($bin: SubjectFiltersInput, $iin: SubjectFiltersInput, $rnu: RnuFiltersInput) {
    byBin: Subjects(filter: $bin, limit: 1) { ${SUBJECT_FIELDS} }
    byIin: Subjects(filter: $iin, limit: 1) { ${SUBJECT_FIELDS} }
    Rnu(filter: $rnu, limit: 50) { id supplierBiin supplierNameRu startDate endDate } }`,
};
export const REFS = ['ref_lots_status', 'ref_buy_status'];
export const GOSZAKUP_OPERATIONS = ['contracts', 'lots', 'counterparty', 'ref'];

export class RequestError extends Error {}
const biin = v => { if (typeof v !== 'string' || !/^\d{12}$/.test(v)) throw new RequestError('БИН/ИИН — 12 цифр'); return v; };
const cursor = v => {
  if (v === undefined || v === null) return undefined;
  if (!Number.isSafeInteger(v) || v < 0) throw new RequestError('Неверная страница');
  return v;
};

/** Turns {op, variables} from the app into an upstream request, or throws RequestError. */
export function goszakupRequest(body) {
  if (!body || typeof body !== 'object') throw new RequestError('Неверный запрос');
  const v = body.variables && typeof body.variables === 'object' ? body.variables : {};
  switch (body.op) {
    case 'contracts':
      return { kind: 'graphql', query: QUERIES.contracts, variables: { filter: { supplierBiin: biin(v.biin) }, after: cursor(v.after) } };
    case 'lots': {
      const text = typeof v.text === 'string' ? v.text.trim() : '';
      if (text.length < 2 || text.length > 100) throw new RequestError('Запрос для поиска — от 2 до 100 символов');
      const statuses = v.statuses === undefined ? [] : v.statuses;
      if (!Array.isArray(statuses) || statuses.length > 30 || !statuses.every(s => Number.isSafeInteger(s) && s > 0)) throw new RequestError('Неверные статусы');
      const filter = { nameDescriptionRu: text, ...(statuses.length ? { refLotStatusId: statuses } : {}) };
      return { kind: 'graphql', query: QUERIES.lots, variables: { filter, after: cursor(v.after) } };
    }
    case 'counterparty': {
      const id = biin(v.biin);
      return { kind: 'graphql', query: QUERIES.counterparty, variables: { bin: { bin: id }, iin: { iin: id }, rnu: { supplierBiin: id } } };
    }
    case 'ref':
      if (!REFS.includes(v.name)) throw new RequestError('Неизвестный справочник');
      return { kind: 'ref', name: v.name };
    default:
      throw new RequestError('Операция не разрешена');
  }
}

const json = (status, value) => ({ status, body: JSON.stringify(value) });

/** Executes app requests against the portal. Returns {status, body} with a JSON body. */
export function createGoszakup(options = {}) {
  const token = options.token ?? '';
  const base = (options.url ?? GOSZAKUP_URL).replace(/\/$/, '');
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? 60_000;
  const refCache = new Map(); // name → { until, body }

  return async function run(rawBody) {
    let request;
    try { request = goszakupRequest(JSON.parse(rawBody)); } catch (error) {
      return json(400, { error: error instanceof RequestError ? error.message : 'Неверный запрос' });
    }
    if (!token) return json(503, { error: 'Доступ к API госзакупок ещё не настроен: на сервере нет токена Минфина.' });
    if (request.kind === 'ref') {
      const cached = refCache.get(request.name);
      if (cached && cached.until > now()) return { status: 200, body: cached.body };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
      const response = request.kind === 'graphql'
        ? await fetchImpl(`${base}/v3/graphql`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: request.query, variables: request.variables }), signal: controller.signal })
        : await fetchImpl(`${base}/v2/refs/${request.name}`, { headers, signal: controller.signal });
      if (response.status === 401 || response.status === 403) return json(502, { error: 'Портал госзакупок не принял токен доступа. Нужно обновить токен на сервере.' });
      if (response.status === 429) return json(429, { error: 'Портал госзакупок просит подождать: слишком много запросов. Повторите через минуту.' });
      const text = await response.text();
      let parsed = null;
      try { parsed = JSON.parse(text); } catch { /* reported below */ }
      if (response.status >= 500 || !parsed) return json(502, { error: `Портал госзакупок недоступен (${response.status}). Повторите позже.` });
      if (request.kind === 'ref' && response.status === 200) refCache.set(request.name, { until: now() + 24 * 3600_000, body: text });
      return { status: response.status, body: text };
    } catch {
      return controller.signal.aborted
        ? json(504, { error: 'Портал госзакупок не ответил вовремя. Повторите позже.' })
        : json(502, { error: 'Портал госзакупок недоступен. Повторите позже.' });
    } finally {
      clearTimeout(timer);
    }
  };
}
