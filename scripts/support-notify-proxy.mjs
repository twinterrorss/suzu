// Telegram notifications about new messages to the administrators («Поддержка»), for scripts/esf-proxy.mjs.
// After a user sends a message, the browser calls POST /support/notify {id}. The proxy does not trust the
// browser with the text: it reads the message from Supabase with the user's own token (row level security
// shows only their conversation), checks that it is the user's own, fresh and not yet announced, and sends it
// to the operator's Telegram chat. The bot token stays on the server.
// Configuration: SUPPORT_TELEGRAM_BOT_TOKEN (from @BotFather), SUPPORT_TELEGRAM_CHAT_ID (the chat that gets
// the notifications), SUPPORT_APP_URL (https://suzu.kz, for the link to the conversation).
export const MAX_TEXT = 3000;
const MAX_AGE_MS = 10 * 60_000;
const TIMEOUT_MS = 15_000;

export function supportNotificationText({ message, email, profile, appUrl }) {
  const who = [profile?.full_name, profile?.organization_name].map(part => part?.trim()).filter(Boolean).join(' · ');
  const from = who ? `${who}${email ? ` (${email})` : ''}` : email || message.user_id;
  const body = message.body.length > MAX_TEXT ? message.body.slice(0, MAX_TEXT) + '…' : message.body;
  return `Новое сообщение в поддержке Suzu\nОт: ${from}\n\n${body}\n\nОтветить: ${appUrl.replace(/\/$/, '')}/support?user=${message.user_id}`;
}

export function createSupportNotifier(options = {}) {
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? (() => Date.now());
  const supabaseUrl = options.supabaseUrl ?? 'http://127.0.0.1:8000';
  const telegramUrl = (options.telegramUrl ?? 'https://api.telegram.org').replace(/\/$/, '');
  const appUrl = options.appUrl || 'https://suzu.kz';
  const configured = Boolean(options.botToken && options.chatId);
  const announced = new Set(); // message ids already sent to Telegram

  async function get(path, token) {
    const response = await fetchImpl(`${supabaseUrl}/rest/v1/${path}`, {
      headers: { apikey: options.anonKey ?? '', Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status !== 200) throw new Error('supabase ' + response.status);
    const rows = await response.json();
    return Array.isArray(rows) ? rows[0] ?? null : null;
  }

  /** Returns the HTTP status for the browser and a short result for the log (never the text). */
  return async function notify({ body, token, userId, email }) {
    if (!configured) return { status: 204, result: 'not_configured' };
    let id;
    try { id = JSON.parse(body).id; } catch { /* checked below */ }
    if (!Number.isSafeInteger(id) || id <= 0) return { status: 400, result: 'bad_request' };
    if (announced.has(id)) return { status: 204, result: 'duplicate' };
    let message, profile = null;
    try {
      message = await get(`support_messages?select=id,user_id,from_admin,body,created_at&id=eq.${id}`, token);
      if (!message || message.user_id !== userId || message.from_admin) return { status: 404, result: 'not_found' };
      const created = Date.parse(message.created_at);
      if (!Number.isFinite(created) || now() - created > MAX_AGE_MS) return { status: 410, result: 'stale' };
      profile = await get(`profiles?select=full_name,organization_name&id=eq.${userId}`, token).catch(() => null);
    } catch { return { status: 502, result: 'supabase_failed' }; }
    // Marked before sending, so two quick calls do not send it twice; a failure frees it for a retry.
    announced.add(id);
    if (announced.size > 50_000) announced.clear();
    try {
      const response = await fetchImpl(`${telegramUrl}/bot${options.botToken}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: options.chatId, text: supportNotificationText({ message, email, profile, appUrl }), disable_web_page_preview: true }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error('telegram ' + response.status);
      return { status: 204, result: 'sent' };
    } catch {
      announced.delete(id);
      return { status: 502, result: 'telegram_failed' };
    }
  };
}
