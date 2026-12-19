import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bot, Loader2, RotateCcw, Send, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { sectionOf, track, trackFailure, type HelpState } from '@/lib/analytics';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { supabase } from '@/integrations/supabase/client';
import { useIsSupportAdmin } from '@/hooks/useSupport';
import { isSupportOpen, setSupportOpen, subscribeSupport } from '@/components/support/panel';
import AssistantMarkdown from './AssistantMarkdown';
import { OPEN_ASSISTANT_EVENT } from './events';
import {
  AssistantError, MAX_QUESTION_CHARS, askAssistant, assistantStatus, loadHistory, saveHistory,
  type AssistantStatus, type ChatMessage,
} from '@/utils/assistant';


const SUGGESTIONS = [
  'Как выписать ЭСФ по продаже?',
  'Какую декларацию сдаёт ИП на упрощёнке?',
  'Как рассчитать зарплату сотрудника?',
  'Как распечатать договор на казахском?',
];

const sessionStore = () => { try { return window.sessionStorage; } catch { return null; } };
const apiUrl = () => import.meta.env.VITE_SUPABASE_URL as string;

async function accessToken() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new AssistantError('Сессия истекла — войдите снова.');
  return data.session.access_token;
}

export default function AssistantChat() {
  const { user } = useAuth();
  const { isDemo } = useDemoMode();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadHistory(sessionStore()));
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const discardRef = useRef(false);
  const fromHelpRef = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const canChat = !!user && !isDemo;
  const supportAdmin = useIsSupportAdmin().data === true;

  // The support window takes the same corner: only one of the two is open.
  useEffect(() => subscribeSupport(() => { if (isSupportOpen()) setOpen(false); }), []);
  useEffect(() => { if (open) setSupportOpen(false); }, [open]);

  useEffect(() => { if (!busy) saveHistory(sessionStore(), messages); }, [messages, busy]);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [messages, error, open]);

  useEffect(() => {
    if (!open || !canChat || status) return;
    let cancelled = false;
    accessToken()
      .then(token => assistantStatus({ apiUrl: apiUrl(), accessToken: token }))
      .then(value => { if (!cancelled) { setStatus(value); setStatusError(null); } })
      .catch(e => { if (!cancelled) setStatusError(e instanceof Error ? e.message : 'ИИ чат недоступен'); });
    return () => { cancelled = true; };
  }, [open, canChat, status]);

  const send = useCallback(async (text: string, suggested = false) => {
    const question = text.trim();
    if (!question || busy || !canChat) return;
    if (question.length > MAX_QUESTION_CHARS) { setError(`Сообщение длиннее ${MAX_QUESTION_CHARS} символов — сократите его.`); return; }
    const history: ChatMessage[] = [...messages, { role: 'user', content: question }];
    setMessages([...history, { role: 'assistant', content: '' }]);
    setDraft(''); setError(null); setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    discardRef.current = false;
    let answer = '';
    const show = () => setMessages([...history, { role: 'assistant', content: answer }]);
    try {
      const result = await askAssistant({
        apiUrl: apiUrl(), accessToken: await accessToken(), messages: history, page: location.pathname,
        signal: controller.signal, onDelta: delta => { answer += delta; show(); },
      });
      track('ai_chat_question_sent', { section: sectionOf(location.pathname), source: suggested ? 'suggestion' : fromHelpRef.current ? 'help' : 'typed', turn: messages.length ? 'follow_up' : 'first' });
      fromHelpRef.current = false;
      if (result.remaining !== null) setStatus(s => s && { ...s, remaining: result.remaining! });
    } catch (e) {
      if (!controller.signal.aborted) {
        trackFailure(e, 'ai_chat');
        setError(e instanceof Error ? e.message : 'ИИ чат недоступен');
        if (e instanceof AssistantError && e.remaining !== null) setStatus(s => s && { ...s, remaining: e.remaining! });
      }
    } finally {
      answer = answer.trim();
      // A question without an answer stays in the box so it can be sent again.
      if (discardRef.current) setMessages([]);
      else if (answer) show(); else { setMessages(messages); setDraft(question); }
      setBusy(false);
      abortRef.current = null;
    }
  }, [busy, canChat, messages, location.pathname]);

  useEffect(() => {
    const onOpen = (event: Event) => {
      setOpen(true);
      const question = (event as CustomEvent<unknown>).detail;
      if (typeof question === 'string' && question.trim()) { setDraft(question); fromHelpRef.current = true; }
      setTimeout(() => inputRef.current?.focus(), 50);
    };
    window.addEventListener(OPEN_ASSISTANT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_ASSISTANT_EVENT, onOpen);
  }, []);

  const reset = () => { discardRef.current = true; abortRef.current?.abort(); setMessages([]); setError(null); };
  const unavailable = status && !status.configured;
  const exhausted = status?.configured && status.remaining <= 0;

  return <>
    {!open && <Button onClick={() => { setOpen(true); setTimeout(() => inputRef.current?.focus(), 50); }}
      className="fixed bottom-4 right-4 z-40 h-12 gap-2 rounded-full px-4 shadow-lg print:hidden" aria-label="Открыть ИИ чат">
      <Bot className="h-5 w-5" /><span className="hidden sm:inline">ИИ чат</span>
    </Button>}
    {open && <section role="dialog" aria-label="ИИ чат"
      className="fixed inset-x-2 bottom-2 z-50 flex h-[min(600px,calc(100dvh-1rem))] flex-col overflow-hidden rounded-xl border bg-background shadow-2xl sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[400px] print:hidden">
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <Bot className="h-5 w-5 text-primary" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">ИИ чат</h2>
          <p className="truncate text-xs text-muted-foreground">
            {status?.configured ? `Осталось сегодня: ${status.remaining} из ${status.limit}` : 'Отвечает по центру помощи'}
          </p>
        </div>
        {messages.length > 0 && <Button variant="ghost" size="icon" onClick={reset} aria-label="Новый разговор" title="Новый разговор"><RotateCcw className="h-4 w-4" /></Button>}
        <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Закрыть ИИ чат"><X className="h-4 w-4" /></Button>
      </header>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm leading-relaxed" aria-live="polite">
        {!canChat ? <div className="space-y-3 text-muted-foreground">
          <p>{isDemo ? 'В демо-режиме ИИ чат недоступен.' : 'ИИ чат доступен после входа в аккаунт.'}</p>
          <p>Ответы на большинство вопросов есть в <Link to="/help" state={{ helpFrom: 'chat', helpSection: sectionOf(location.pathname) } satisfies HelpState} onClick={() => setOpen(false)} className="text-primary underline">центре помощи</Link>.</p>
          {!isDemo && <div className="flex gap-2"><Button asChild size="sm"><Link to="/signin">Войти</Link></Button><Button asChild size="sm" variant="outline"><Link to="/signup">Создать аккаунт</Link></Button></div>}
        </div> : <>
          {messages.length === 0 && <div className="space-y-3">
            <p className="text-muted-foreground">Спросите, как сделать что-нибудь в Suzu или где найти нужный раздел. ИИ чат знает центр помощи, но не видит ваши данные.</p>
            <p className="text-muted-foreground">Нужен живой человек? {supportAdmin
              ? <Link to="/support" onClick={() => setOpen(false)} className="text-primary underline">Напишите администратору</Link>
              : <button type="button" onClick={() => setSupportOpen(true)} className="text-primary underline">Напишите администратору</button>}.</p>
            <div className="flex flex-wrap gap-2">{SUGGESTIONS.map(question =>
              <button key={question} type="button" disabled={busy || !!unavailable || !!exhausted} onClick={() => void send(question, true)}
                className="rounded-full border px-3 py-1 text-left text-xs hover:bg-muted disabled:opacity-50">{question}</button>)}</div>
          </div>}
          {messages.map((message, index) => <div key={index} className={cn('flex', message.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={cn('max-w-[88%] rounded-2xl px-3 py-2', message.role === 'user' ? 'whitespace-pre-wrap bg-primary text-primary-foreground' : 'bg-muted')}>
              {message.role === 'user' ? message.content
                : message.content ? <AssistantMarkdown text={message.content} onNavigate={() => { if (window.innerWidth < 640) setOpen(false); }} />
                : <span className="inline-flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Думаю…</span>}
            </div>
          </div>)}
          {unavailable && <p className="rounded-md bg-amber-50 p-3 text-amber-900">ИИ чат ещё не настроен. Пока воспользуйтесь <Link to="/help" state={{ helpFrom: 'chat', helpSection: sectionOf(location.pathname) } satisfies HelpState} className="underline">центром помощи</Link>.</p>}
          {statusError && !status && <p className="rounded-md bg-amber-50 p-3 text-amber-900">{statusError}</p>}
          {exhausted && <p className="rounded-md bg-amber-50 p-3 text-amber-900">Дневной лимит сообщений исчерпан. ИИ чат снова будет доступен завтра.</p>}
          {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-red-800">{error}</p>}
        </>}
      </div>

      {canChat && <form className="border-t p-3" onSubmit={event => { event.preventDefault(); void send(draft); }}>
        <div className="flex items-end gap-2">
          <Textarea ref={inputRef} value={draft} onChange={event => setDraft(event.target.value)} rows={2} maxLength={MAX_QUESTION_CHARS}
            placeholder="Ваш вопрос…" aria-label="Вопрос в ИИ чат" className="min-h-[44px] resize-none"
            disabled={!!unavailable || !!exhausted}
            onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(draft); } }} />
          {busy
            ? <Button type="button" size="icon" variant="outline" onClick={() => abortRef.current?.abort()} aria-label="Остановить ответ"><Square className="h-4 w-4" /></Button>
            : <Button type="submit" size="icon" disabled={!draft.trim() || !!unavailable || !!exhausted} aria-label="Отправить"><Send className="h-4 w-4" /></Button>}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">ИИ может ошибаться. Не отправляйте пароли и персональные данные. Важные налоговые решения проверяйте с бухгалтером.</p>
      </form>}
    </section>}
  </>;
}
