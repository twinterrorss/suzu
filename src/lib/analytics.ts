// Product analytics: a fixed list of events sent straight to the PostHog capture API (EU region).
// There is no SDK, so nothing is collected automatically: no clicks, page addresses, form values or recordings.
// An event leaves the browser only with a project key, the visitor's consent and outside demo mode, and every
// property must be one of the values listed here, so amounts, names, IIN/BIN and typed text cannot get in.
import { demoEnabled } from './demo';

const CAPTURE_URL = 'https://eu.i.posthog.com/i/v0/e/';
const CONSENT_KEY = 'suzu-analytics-consent';
const ID_KEY = 'suzu-analytics-id';

const SECTIONS = ['dashboard', 'sales', 'expenses', 'transactions', 'invoices', 'clients', 'contracts', 'esf', 'reports', 'employees', 'payroll',
  'kazakhstan-tax', 'declarations', 'chart-of-accounts', 'categories', 'inventory', 'power-of-attorney', 'settings', 'help', 'other'] as const;
const ERROR_KINDS = ['network', 'access', 'validation', 'conflict', 'server'] as const;

/** Every event that may be sent and the only values its properties may take. */
export const EVENTS = {
  signup_completed: {},
  email_confirmed: {},
  requisites_saved: { tax_regime: ['general', 'simplified', 'mobile_app', 'farm'], entity_type: ['too', 'ao', 'ip', 'other'] },
  sale_created: {},
  expense_created: {},
  invoice_created: {},
  payroll_created: {},
  declaration_saved: { form: ['100.00', '200.00', '300.00', '910.00'] },
  esf_created: {},
  help_opened: { section: SECTIONS },
  ai_chat_question_sent: { section: SECTIONS },
  action_failed: { section: SECTIONS, kind: ERROR_KINDS },
} as const satisfies Record<string, Record<string, readonly string[]>>;

export type AnalyticsEvent = keyof typeof EVENTS;
export type Consent = 'granted' | 'denied';
export type ErrorKind = (typeof ERROR_KINDS)[number];

// Account events are real even if the tab has just shown the demo.
const ACCOUNT_EVENTS: readonly AnalyticsEvent[] = ['signup_completed', 'email_confirmed'];

let projectKey = '';

/** Accepts only a public project key; a personal key (phx_…) must never reach the browser. */
export function initAnalytics(key: string | undefined): void {
  projectKey = key && /^phc_[A-Za-z0-9]+$/.test(key) ? key : '';
}

export const analyticsEnabled = () => projectKey !== '';

const store = () => { try { return window.localStorage; } catch { return null; } };

export function analyticsConsent(): Consent | null {
  try {
    const value = store()?.getItem(CONSENT_KEY);
    return value === 'granted' || value === 'denied' ? value : null;
  } catch { return null; }
}

/** Refusing also forgets the random ID, so a later consent starts from scratch. */
export function setAnalyticsConsent(value: Consent): void {
  try {
    const storage = store();
    storage?.setItem(CONSENT_KEY, value);
    if (value === 'denied') storage?.removeItem(ID_KEY);
  } catch { /* blocked storage: there is no consent, so nothing is sent */ }
}

function visitorId(): string | null {
  const storage = store();
  if (!storage) return null;
  let id = storage.getItem(ID_KEY);
  if (!id) { id = crypto.randomUUID(); storage.setItem(ID_KEY, id); }
  return id;
}

/** First part of the address, so record IDs and query parameters are dropped. */
export function sectionOf(pathname: string): (typeof SECTIONS)[number] {
  const first = pathname.split('/')[1];
  return SECTIONS.find(section => section === first) ?? 'other';
}

export function errorKind(error: unknown): ErrorKind {
  const { code, message } = (typeof error === 'object' && error !== null ? error : {}) as { code?: unknown; message?: unknown };
  if (/failed to fetch|networkerror|load failed|нет связи/i.test(String(message ?? ''))) return 'network';
  if (code === '42501' || code === '28000' || code === 'PGRST301') return 'access';
  if (code === 'PT409' || code === '40001' || code === '23505') return 'conflict';
  if (typeof code === 'string' && /^2[23]/.test(code)) return 'validation';
  return 'server';
}

/** Never throws and never waits: analytics must not affect the action it describes. */
export function track(event: AnalyticsEvent, values: Record<string, string | null | undefined> = {}): void {
  try {
    if (!projectKey || analyticsConsent() !== 'granted') return;
    if (demoEnabled() && !ACCOUNT_EVENTS.includes(event)) return;
    const allowed: Record<string, readonly string[]> = EVENTS[event];
    const id = visitorId();
    if (!allowed || !id) return;
    const properties: Record<string, unknown> = {};
    for (const [name, options] of Object.entries(allowed)) {
      const value = values[name];
      if (typeof value === 'string' && options.includes(value)) properties[name] = value;
    }
    void fetch(CAPTURE_URL, {
      method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: projectKey, event, distinct_id: id, timestamp: new Date().toISOString(),
        // No person profile, no location lookup, and a stub instead of the sender's address.
        properties: { ...properties, $process_person_profile: false, $geoip_disable: true, $ip: '0.0.0.0' },
      }),
    }).catch(() => { /* offline or blocked: the event is lost on purpose */ });
  } catch { /* ignore */ }
}

/** Called from catch blocks, so it must not throw either. */
export function trackFailure(error: unknown): void {
  try { track('action_failed', { section: sectionOf(window.location.pathname), kind: errorKind(error) }); } catch { /* ignore */ }
}
