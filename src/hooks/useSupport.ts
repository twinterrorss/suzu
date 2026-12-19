import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { BADGE_POLL_MS, OPEN_POLL_MS, type SupportConversation, type SupportMessage, type SupportUser } from '@/utils/support';

/**
 * Asks the proxy to tell the administrators in Telegram (scripts/support-notify-proxy.mjs). Only the id is sent:
 * the proxy reads the text itself. A failed notice does not matter to the user: the message is already saved.
 */
async function notifyAdmins(id: number) {
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    await fetch(`${(import.meta.env.VITE_SUPABASE_URL as string).replace(/\/$/, '')}/support/notify`, {
      method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }), keepalive: true,
    });
  } catch { /* the administrators still see it in the app */ }
}

/** How many latest messages a conversation shows. */
const PAGE = 300;

const keys = {
  all: (owner: string | undefined) => ['support', owner ?? 'anonymous'] as const,
  admin: (owner: string | undefined) => ['support', owner ?? 'anonymous', 'admin'] as const,
  unread: (owner: string | undefined) => ['support', owner ?? 'anonymous', 'unread'] as const,
  conversations: (owner: string | undefined) => ['support', owner ?? 'anonymous', 'conversations'] as const,
  messages: (owner: string | undefined, conversation: string | null) => ['support', owner ?? 'anonymous', 'messages', conversation] as const,
  users: (owner: string | undefined, query: string) => ['support', owner ?? 'anonymous', 'users', query] as const,
};

/** Support needs a real account: nothing is sent from the demo. */
function useSupportOwner() {
  const { user } = useAuth();
  const { isDemo } = useDemoMode();
  return { owner: user?.id, enabled: Boolean(user) && !isDemo };
}

export function useIsSupportAdmin() {
  const { owner, enabled } = useSupportOwner();
  return useQuery({
    queryKey: keys.admin(owner), enabled, staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('is_app_admin');
      if (error) throw error;
      return data === true;
    },
  });
}

export function useSupportUnread() {
  const { owner, enabled } = useSupportOwner();
  return useQuery({
    queryKey: keys.unread(owner), enabled, refetchInterval: BADGE_POLL_MS, retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('support_unread_count');
      if (error) throw error;
      return typeof data === 'number' ? data : 0;
    },
  });
}

/** A conversation: the user's own (conversation = own id) or, for an administrator, any user's. */
export function useSupportMessages(conversation: string | null) {
  const { owner, enabled } = useSupportOwner();
  return useQuery({
    queryKey: keys.messages(owner, conversation), enabled: enabled && Boolean(conversation), refetchInterval: OPEN_POLL_MS,
    queryFn: async ({ signal }): Promise<SupportMessage[]> => {
      const { data, error } = await supabase.from('support_messages').select('*').eq('user_id', conversation!)
        .order('id', { ascending: false }).limit(PAGE).abortSignal(signal);
      if (error) throw error;
      return (data ?? []).reverse();
    },
  });
}

export function useSupportConversations(enabled: boolean) {
  const { owner, enabled: signedIn } = useSupportOwner();
  return useQuery({
    queryKey: keys.conversations(owner), enabled: signedIn && enabled, refetchInterval: OPEN_POLL_MS,
    queryFn: async (): Promise<SupportConversation[]> => {
      const { data, error } = await supabase.rpc('admin_support_conversations');
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useSupportUserSearch(query: string, enabled: boolean) {
  const { owner, enabled: signedIn } = useSupportOwner();
  const trimmed = query.trim();
  return useQuery({
    queryKey: keys.users(owner, trimmed), enabled: signedIn && enabled && trimmed.length >= 2, staleTime: 30_000,
    queryFn: async (): Promise<SupportUser[]> => {
      const { data, error } = await supabase.rpc('admin_find_users', { p_query: trimmed });
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * Sending and reading. `asAdmin` writes to the conversation of `conversation` as an administrator;
 * otherwise the caller writes into their own conversation.
 */
export function useSupportActions(conversation: string | null, asAdmin: boolean) {
  const { owner } = useSupportOwner();
  const queryClient = useQueryClient();
  const target = asAdmin && conversation ? { p_user_id: conversation } : {};
  const refreshBadges = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.unread(owner) }),
    queryClient.invalidateQueries({ queryKey: keys.conversations(owner) }),
  ]);
  const send = useMutation({
    mutationFn: async (body: string) => {
      const { data, error } = await supabase.rpc('send_support_message', { p_body: body, ...target });
      if (error) throw error;
      return data as SupportMessage;
    },
    onSuccess: message => {
      if (!asAdmin) void notifyAdmins(message.id);
      queryClient.setQueryData<SupportMessage[]>(keys.messages(owner, conversation),
        messages => messages && !messages.some(m => m.id === message.id) ? [...messages, message] : messages);
      void queryClient.invalidateQueries({ queryKey: keys.messages(owner, conversation) });
      void refreshBadges();
    },
  });
  const markRead = async () => {
    const { data, error } = await supabase.rpc('mark_support_read', target);
    if (error) throw error;
    if (data) {
      await refreshBadges();
      void queryClient.invalidateQueries({ queryKey: keys.messages(owner, conversation) });
    }
  };
  return { send, markRead };
}
