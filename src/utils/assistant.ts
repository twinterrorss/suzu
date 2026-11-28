// AI assistant client: talks to GET/POST {apiUrl}/assistant on our proxy (scripts/assistant-proxy.mjs),
// which answers from the help center only. Answers stream as server-sent events. The conversation
// is kept in sessionStorage of the tab; nothing about the user's records is sent.
export type ChatRole = 'user' | 'assistant';
export interface ChatMessage { role: ChatRole; content: string }
export interface AssistantStatus { configured: boolean; limit: number; remaining: number }

export const MAX_QUESTION_CHARS = 2000;
export const HISTORY_KEY = 'suzu-assistant-v1';

export class AssistantError extends Error {
  remaining: number | null;
  constructor(message: string, remaining: number | null = null) { super(message); this.name = 'AssistantError'; this.remaining = remaining; }
}

const endpoint = (apiUrl: string) => `${apiUrl.replace(/\/$/, '')}/assistant`;

async function errorFrom(response: Response): Promise<AssistantError> {
  let body: { error?: unknown; remaining?: unknown } | null = null;
  try { body = await response.json(); } catch { /* not JSON */ }
  const remaining = typeof body?.remaining === 'number' ? body.remaining : null;
  if (typeof body?.error === 'string') return new AssistantError(body.error, remaining);
  if (response.status === 401) return new AssistantError('Сессия истекла — войдите снова.');
  if (response.status === 429) return new AssistantError('Слишком много запросов — подождите минуту.', remaining);
  return new AssistantError(`Помощник недоступен (${response.status}). Попробуйте позже.`, remaining);
}

export async function assistantStatus(input: { apiUrl: string; accessToken: string; fetchImpl?: typeof fetch }): Promise<AssistantStatus> {
  let response: Response;
  try {
    response = await (input.fetchImpl ?? fetch)(endpoint(input.apiUrl), { headers: { Authorization: `Bearer ${input.accessToken}` } });
  } catch { throw new AssistantError('Нет связи с сервером. Проверьте интернет.'); }
  if (!response.ok) throw await errorFrom(response);
  const body = await response.json() as Partial<AssistantStatus>;
  return { configured: body.configured === true, limit: Number(body.limit) || 0, remaining: Number(body.remaining) || 0 };
}

/** Sends the conversation and calls onDelta with each piece of the answer. Resolves with the remaining daily quota. */
export async function askAssistant(input: {
  apiUrl: string; accessToken: string; messages: ChatMessage[]; page: string | null;
  onDelta: (text: string) => void; signal?: AbortSignal; fetchImpl?: typeof fetch;
}): Promise<{ remaining: number | null }> {
  let response: Response;
  try {
    response = await (input.fetchImpl ?? fetch)(endpoint(input.apiUrl), {
      method: 'POST', signal: input.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${input.accessToken}` },
      body: JSON.stringify({ messages: input.messages, page: input.page }),
    });
  } catch (error) {
    if (input.signal?.aborted) throw error;
    throw new AssistantError('Нет связи с сервером. Проверьте интернет.');
  }
  if (!response.ok || !response.body) throw await errorFrom(response);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '', received = false;
  const handle = (event: string): { remaining: number | null } | null => {
    const data = event.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('');
    if (!data) return null;
    let value: { delta?: unknown; done?: unknown; error?: unknown; remaining?: unknown };
    try { value = JSON.parse(data); } catch { return null; }
    const remaining = typeof value.remaining === 'number' ? value.remaining : null;
    if (typeof value.error === 'string') throw new AssistantError(value.error, remaining);
    if (typeof value.delta === 'string') { received = true; input.onDelta(value.delta); }
    return value.done ? { remaining } : null;
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    const events = pending.split('\n\n');
    pending = events.pop() ?? '';
    for (const event of events) { const end = handle(event); if (end) return end; }
  }
  const end = handle(pending + decoder.decode());
  if (end) return end;
  if (!received) throw new AssistantError('Ответ не получен. Попробуйте ещё раз.');
  return { remaining: null };
}

export function loadHistory(storage: Pick<Storage, 'getItem'> | null): ChatMessage[] {
  try {
    const value: unknown = JSON.parse(storage?.getItem(HISTORY_KEY) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((m): m is ChatMessage => !!m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.length > 0).slice(-40);
  } catch { return []; }
}
export function saveHistory(storage: Pick<Storage, 'setItem' | 'removeItem'> | null, messages: ChatMessage[]) {
  try {
    if (!messages.length) storage?.removeItem(HISTORY_KEY);
    else storage?.setItem(HISTORY_KEY, JSON.stringify(messages.slice(-40)));
  } catch { /* private mode or full storage: the chat still works for this page */ }
}

// ---- Minimal markdown for answers: paragraphs, lists, **bold**, `code` and links. ----
export type Inline = { kind: 'text' | 'bold' | 'code'; text: string } | { kind: 'link'; text: string; href: string; internal: boolean };
export type MdBlock = { kind: 'p'; lines: Inline[][] } | { kind: 'ul' | 'ol'; items: Inline[][] };

/** Internal paths become router links, https links open in a new tab; anything else stays plain text. */
export function safeHref(href: string): { href: string; internal: boolean } | null {
  if (/^\/(?!\/)[^\s]*$/.test(href)) return { href, internal: true };
  if (/^https:\/\/[^\s]+$/i.test(href)) return { href, internal: false };
  return null;
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) out.push({ kind: 'text', text: text.slice(last, match.index) });
    if (match[1] !== undefined) out.push({ kind: 'bold', text: match[1] });
    else if (match[2] !== undefined) out.push({ kind: 'code', text: match[2] });
    else {
      const link = safeHref(match[4]);
      out.push(link ? { kind: 'link', text: match[3], ...link } : { kind: 'text', text: match[3] });
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

export function parseMarkdown(text: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  let paragraph: Inline[][] | null = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) { paragraph = null; continue; }
    const bullet = /^[-*•]\s+(.*)$/.exec(line), step = /^\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || step) {
      paragraph = null;
      const kind = bullet ? 'ul' : 'ol';
      const items = parseInline((bullet ?? step)![1]);
      const last = blocks[blocks.length - 1];
      if (last && last.kind === kind) last.items.push(items); else blocks.push({ kind, items: [items] });
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const inline = heading ? [{ kind: 'bold' as const, text: heading[1].replace(/\*\*/g, '') }] : parseInline(line);
    if (paragraph && !heading) paragraph.push(inline);
    else { paragraph = [inline]; blocks.push({ kind: 'p', lines: paragraph }); if (heading) paragraph = null; }
  }
  return blocks;
}
