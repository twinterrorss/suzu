// Messages between users and the administrators («Поддержка»). The server side is
// supabase/migrations/20261210000000_support_messages.sql; this file holds what the page needs without the network.
export const MAX_MESSAGE_CHARS = 4000;
/** How often an open conversation and the unread badge ask the server: there is no realtime server. */
export const OPEN_POLL_MS = 15_000;
export const BADGE_POLL_MS = 60_000;

export interface SupportMessage {
  id: number; user_id: string; from_admin: boolean; author_id: string | null;
  body: string; created_at: string; read_at: string | null;
}
export interface SupportConversation {
  user_id: string; email: string | null; full_name: string | null; organization_name: string | null;
  last_body: string; last_from_admin: boolean; last_at: string; unread: number;
}
export interface SupportUser { user_id: string; email: string | null; full_name: string | null; organization_name: string | null }

const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

/** Consecutive messages of the same calendar day, for the date separators. */
export function groupByDay(messages: SupportMessage[]): { day: string; messages: SupportMessage[] }[] {
  const days: { day: string; messages: SupportMessage[] }[] = [];
  for (const message of messages) {
    const last = days[days.length - 1];
    if (last && dayKey(last.messages[0].created_at) === dayKey(message.created_at)) last.messages.push(message);
    else days.push({ day: message.created_at, messages: [message] });
  }
  return days;
}

export const dayLabel = (iso: string) => {
  const date = new Date(iso), today = new Date(), yesterday = new Date(today.getTime() - 86_400_000);
  if (dayKey(iso) === dayKey(today.toISOString())) return 'Сегодня';
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return 'Вчера';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
};

export const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** Who the conversation is with, for an administrator: name and organization, else the e-mail. */
export function conversationName(user: Pick<SupportUser, 'email' | 'full_name' | 'organization_name'>): string {
  const parts = [user.full_name, user.organization_name].map(part => part?.trim()).filter(Boolean);
  return parts.length ? parts.join(' · ') : user.email || 'Удалённый пользователь';
}
