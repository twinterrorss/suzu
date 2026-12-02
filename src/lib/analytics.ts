// Product analytics: a fixed list of events sent to the PostHog capture API (EU region) through this site's own
// address (/relay/e/, proxied by deploy/Caddyfile, vercel.json and the dev server), so ad blockers that drop requests to
// posthog.com do not lose them and PostHog does not see the visitor's IP.
// There is no SDK, so nothing is collected automatically: no clicks, page addresses, form values or recordings.
// An event leaves the browser only with a project key, the visitor's consent and outside demo mode, and every
// property must be one of the values listed here, so amounts, names, IIN/BIN and typed text cannot get in.
import { demoEnabled } from './demo';

/** Same origin; the proxy forwards it to https://eu.i.posthog.com/i/v0/e/. */
const CAPTURE_URL = '/relay/e/';
// Version 2: the events became more detailed than the text people had agreed to. An earlier refusal still counts.
const CONSENT_KEY = 'suzu-analytics-consent-2';
const OLD_CONSENT_KEY = 'suzu-analytics-consent';
const ID_KEY = 'suzu-analytics-id';

const SECTIONS = ['dashboard', 'sales', 'expenses', 'transactions', 'invoices', 'clients', 'contracts', 'esf', 'reports', 'employees', 'payroll',
  'kazakhstan-tax', 'declarations', 'chart-of-accounts', 'categories', 'inventory', 'power-of-attorney', 'settings', 'help', 'other'] as const;
const ERROR_KINDS = ['network', 'access', 'validation', 'conflict', 'server'] as const;
const YES_NO = ['yes', 'no'] as const;
const VAT = ['16', '10', '5', '0', 'none'] as const;
/** Rough sizes instead of exact numbers. */
const COUNTS = ['1', '2-5', '6-20', '21-100', '100+'] as const;
const PLACES = ['sidebar', 'topbar', 'search', 'menu', 'list', 'related', 'next', 'chat', 'other'] as const;
const ARTICLES = ['getting-started', 'company-requisites', 'demo', 'navigation', 'dashboard', 'sales', 'expenses', 'categories', 'transactions', 'invoices',
  'clients', 'reports', 'contracts', 'esf', 'power-of-attorney', 'employees', 'payroll', 'salary-calculator', 'regime-tax', 'vat', 'declarations', 'tax-years',
  'chart-of-accounts', 'inventory', 'profile-security', 'audit', 'data-export', 'limitations', 'ai-assistant', 'help-center', 'not-found'] as const;
/** What was being done when it failed: a collection that did not save or one of the forms. */
const ACTIONS = ['contracts', 'declarations', 'employees', 'esf', 'expenses', 'inventory', 'payroll', 'powers_of_attorney', 'sales', 'tax_calculations', 'transactions',
  'invoice', 'requisites', 'ai_chat'] as const;

/** Every event that may be sent and the only values its properties may take. */
export const EVENTS = {
  signup_completed: { with_organization: YES_NO },
  email_confirmed: { method: ['link', 'code'] },
  requisites_saved: { tax_regime: ['general', 'simplified', 'mobile_app', 'farm'], entity_type: ['too', 'ao', 'ip', 'other'], vat_payer: YES_NO, first_time: YES_NO },
  sale_created: { status: ['paid', 'pending'], payment: ['bank', 'cash'], vat: VAT, with_contract: YES_NO, total: COUNTS },
  expense_created: { status: ['paid', 'pending'], vat: VAT, with_contract: YES_NO, total: COUNTS },
  invoice_created: { status: ['paid', 'pending'], vat: VAT, with_due_date: YES_NO },
  payroll_created: { employees: COUNTS, total: COUNTS },
  declaration_saved: { form: ['100.00', '200.00', '300.00', '910.00'], kind: ['initial', 'regular', 'additional', 'notice', 'liquidation'], step: ['created', 'edited', 'submitted', 'reopened'] },
  esf_created: { customer: ['legal', 'ip', 'individual', 'retail', 'nonresident'], source: ['sale', 'contract', 'manual'], total: COUNTS },
  help_opened: { article: ARTICLES, from: PLACES, section: SECTIONS },
  ai_chat_question_sent: { section: SECTIONS, source: ['typed', 'suggestion', 'help'], turn: ['first', 'follow_up'] },
  action_failed: { section: SECTIONS, kind: ERROR_KINDS, action: ACTIONS },
} as const satisfies Record<string, Record<string, readonly string[]>>;

/** Sent with every event. */
export const COMMON = { device: ['phone', 'tablet', 'desktop'] } as const;

export type AnalyticsEvent = keyof typeof EVENTS;
export type Consent = 'granted' | 'denied';
export type ErrorKind = (typeof ERROR_KINDS)[number];
export type HelpPlace = (typeof PLACES)[number];
/** State of a link to help: where it was clicked and, from outside help, in which section. */
export type HelpState = { helpFrom: HelpPlace; helpSection?: string };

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
    const value = store()?.getItem(CONSENT_KEY) ?? (store()?.getItem(OLD_CONSENT_KEY) === 'denied' ? 'denied' : null);
    return value === 'granted' || value === 'denied' ? value : null;
  } catch { return null; }
}

/** Refusing also forgets the random ID, so a later consent starts from scratch. */
export function setAnalyticsConsent(value: Consent): void {
  try {
    const storage = store();
    storage?.setItem(CONSENT_KEY, value);
    storage?.removeItem(OLD_CONSENT_KEY);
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

export const yesNo = (value: unknown) => value ? 'yes' : 'no';
export const paidOrPending = (status: unknown) => status === 'оплачено' || status === 'Оплачен' ? 'paid' : 'pending';
export const countOf = (n: number) => n <= 1 ? '1' : n <= 5 ? '2-5' : n <= 20 ? '6-20' : n <= 100 ? '21-100' : '100+';
const deviceOf = (width: number) => width < 768 ? 'phone' : width < 1024 ? 'tablet' : 'desktop';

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
    const given: Record<string, unknown> = { ...values, device: deviceOf(window.innerWidth) };
    for (const [name, options] of Object.entries({ ...allowed, ...COMMON } as Record<string, readonly string[]>)) {
      const value = given[name];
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
export function trackFailure(error: unknown, action: string): void {
  try { track('action_failed', { section: sectionOf(window.location.pathname), kind: errorKind(error), action }); } catch { /* ignore */ }
}
