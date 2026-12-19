import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, CheckCheck, Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/errors';
import { trackFailure } from '@/lib/analytics';
import { useSupportActions, useSupportMessages } from '@/hooks/useSupport';
import { MAX_MESSAGE_CHARS, dayLabel, groupByDay, timeLabel } from '@/utils/support';

interface Props {
  /** Whose conversation: the user's own id, or the user an administrator talks to. */
  conversation: string;
  asAdmin: boolean;
  /** Shown when there are no messages yet. */
  emptyText: string;
  /** Ready starts for the first message: a click puts the text into the box. */
  topics?: { label: string; text: string }[];
  /** A narrow window: a shorter hint under the box. */
  compact?: boolean;
  autoFocus?: boolean;
  className?: string;
}

export default function SupportConversation({ conversation, asAdmin, emptyText, topics, compact, autoFocus, className }: Props) {
  const messages = useSupportMessages(conversation);
  const { send, markRead } = useSupportActions(conversation, asAdmin);
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const list = messages.data ?? [];
  const mine = (fromAdmin: boolean) => fromAdmin === asAdmin;
  const unreadFromOther = list.some(message => !mine(message.from_admin) && !message.read_at);
  const lastId = list[list.length - 1]?.id;

  useEffect(() => { setDraft(''); }, [conversation]);
  useEffect(() => { if (autoFocus) inputRef.current?.focus(); }, [autoFocus]);
  // A topic puts its text into the box: the cursor goes after it before the next key press.
  const caretToEnd = useRef(false);
  useLayoutEffect(() => {
    const box = inputRef.current;
    if (!caretToEnd.current || !box) return;
    caretToEnd.current = false;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }, [draft]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [lastId, conversation]);
  // Opening the conversation in a visible tab means the other side's messages were read.
  useEffect(() => {
    if (!unreadFromOther) return;
    const read = () => { if (document.visibilityState === 'visible') markRead().catch(() => { /* the next poll retries */ }); };
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- markRead is recreated every render
  }, [unreadFromOther, conversation, lastId]);

  const submit = () => {
    const body = draft.trim();
    if (!body || send.isPending) return;
    send.mutate(body, {
      onSuccess: () => { setDraft(''); inputRef.current?.focus(); },
      onError: error => { trackFailure(error, 'support'); toast.error(`Сообщение не отправлено: ${errorMessage(error)}`); },
    });
  };

  return <div className={cn('flex min-h-0 flex-col', className)}>
    <div ref={listRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite" aria-label="Сообщения">
      {messages.isLoading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Загрузка…</p>}
      {messages.error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">Не удалось загрузить сообщения: {errorMessage(messages.error)}</p>}
      {messages.isSuccess && list.length === 0 && <div className="space-y-3">
        <p className="text-sm text-muted-foreground">{emptyText}</p>
        {topics?.length ? <div className="flex flex-wrap gap-2">{topics.map(topic =>
          <button key={topic.label} type="button" onClick={() => { caretToEnd.current = true; setDraft(topic.text); }}
            className="rounded-full border px-3 py-1 text-left text-xs hover:bg-muted">{topic.label}</button>)}</div> : null}
      </div>}
      {groupByDay(list).map(group => <div key={group.day} className="space-y-2">
        <p className="text-center text-xs text-muted-foreground">{dayLabel(group.day)}</p>
        {group.messages.map(message => {
          const own = mine(message.from_admin);
          return <div key={message.id} className={cn('flex', own ? 'justify-end' : 'justify-start')}>
            <div className={cn('max-w-[85%] rounded-2xl px-3 py-2 text-sm', own ? 'bg-primary text-primary-foreground' : 'bg-muted')}
              data-testid="support-message">
              {!own && <p className="mb-0.5 text-xs font-medium opacity-70">{message.from_admin ? 'Администратор' : 'Пользователь'}</p>}
              <p className="whitespace-pre-wrap break-words">{message.body}</p>
              <p className={cn('mt-1 flex items-center justify-end gap-1 text-[11px]', own ? 'text-primary-foreground/70' : 'text-muted-foreground')}>
                {timeLabel(message.created_at)}
                {own && (message.read_at
                  ? <CheckCheck className="h-3.5 w-3.5" aria-label="Прочитано" />
                  : <Check className="h-3.5 w-3.5" aria-label="Отправлено" />)}
              </p>
            </div>
          </div>;
        })}
      </div>)}
    </div>
    <form className="border-t p-3" onSubmit={event => { event.preventDefault(); submit(); }}>
      <div className="flex items-end gap-2">
        <Textarea ref={inputRef} value={draft} onChange={event => setDraft(event.target.value)} rows={2} maxLength={MAX_MESSAGE_CHARS}
          placeholder="Сообщение…" aria-label="Текст сообщения" className="min-h-[44px] resize-none"
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }} />
        <Button type="submit" size="icon" disabled={!draft.trim() || send.isPending} aria-label="Отправить сообщение">
          {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">{compact ? 'Не отправляйте пароли и данные ЭЦП.' : 'Enter — отправить, Shift+Enter — новая строка. Не отправляйте пароли и данные ЭЦП.'}</p>
    </form>
  </div>;
}
