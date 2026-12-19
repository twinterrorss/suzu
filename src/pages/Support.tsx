import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Search } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import SupportConversation from '@/components/support/SupportConversation';
import { openSupport } from '@/components/support/panel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { useIsSupportAdmin, useSupportConversations, useSupportUserSearch } from '@/hooks/useSupport';
import { conversationName, dayLabel, timeLabel, type SupportUser } from '@/utils/support';

const isToday = (iso: string) => dayLabel(iso) === 'Сегодня';

/** Administrators: every conversation, and a search to write to someone first. */
function AdminInbox() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('user');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  // Somebody found through the search who has not written yet is not in the list of conversations.
  const [picked, setPicked] = useState<SupportUser | null>(null);
  const conversations = useSupportConversations(true);
  const users = useSupportUserSearch(debounced, true);
  useEffect(() => { const timer = setTimeout(() => setDebounced(query), 300); return () => clearTimeout(timer); }, [query]);

  const open = (user: SupportUser) => { setPicked(user); setQuery(''); setParams({ user: user.user_id }); };
  const list = conversations.data ?? [];
  const current = list.find(c => c.user_id === selected) ?? (picked?.user_id === selected ? picked : null);
  const searching = query.trim().length >= 2;

  return <div className="flex h-[calc(100dvh-13rem)] min-h-[420px] overflow-hidden rounded-xl border bg-background">
    <aside className={cn('flex w-full flex-col border-r md:w-80 md:shrink-0', selected && 'hidden md:flex')}>
      <div className="border-b p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Найти пользователя: e-mail, имя, компания"
            aria-label="Найти пользователя" className="pl-8" />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        {searching ? <>
          {users.isFetching && <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Поиск…</p>}
          {users.error && <p role="alert" className="p-3 text-sm text-red-700">{errorMessage(users.error)}</p>}
          {users.isSuccess && users.data.length === 0 && <p className="p-3 text-sm text-muted-foreground">Никого не нашли.</p>}
          {users.data?.map(user => <button key={user.user_id} type="button" onClick={() => open(user)}
            className="block w-full border-b px-3 py-2 text-left hover:bg-muted">
            <p className="truncate text-sm font-medium">{conversationName(user)}</p>
            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
          </button>)}
        </> : <>
          {conversations.isLoading && <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Загрузка…</p>}
          {conversations.error && <p role="alert" className="p-3 text-sm text-red-700">{errorMessage(conversations.error)}</p>}
          {conversations.isSuccess && list.length === 0 && <p className="p-3 text-sm text-muted-foreground">Пока никто не писал. Чтобы написать первым, найдите пользователя через поиск.</p>}
          {list.map(c => <button key={c.user_id} type="button" onClick={() => setParams({ user: c.user_id })}
            aria-current={c.user_id === selected ? 'true' : undefined}
            className={cn('block w-full border-b px-3 py-2 text-left hover:bg-muted', c.user_id === selected && 'bg-blue-50')}>
            <div className="flex items-center gap-2">
              <p className={cn('min-w-0 flex-1 truncate text-sm', c.unread ? 'font-semibold' : 'font-medium')}>{conversationName(c)}</p>
              <span className="shrink-0 text-[11px] text-muted-foreground">{isToday(c.last_at) ? timeLabel(c.last_at) : dayLabel(c.last_at)}</span>
            </div>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{c.last_from_admin ? 'Вы: ' : ''}{c.last_body}</p>
              {c.unread > 0 && <span className="shrink-0 rounded-full bg-blue-600 px-1.5 text-[11px] font-medium text-white" aria-label={`Непрочитанных: ${c.unread}`}>{c.unread}</span>}
            </div>
          </button>)}
        </>}
      </div>
    </aside>
    <section className={cn('min-w-0 flex-1 flex-col', selected ? 'flex' : 'hidden md:flex')}>
      {selected ? <>
        <header className="flex items-center gap-2 border-b px-3 py-2">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setParams({})} aria-label="К списку диалогов"><ArrowLeft className="h-4 w-4" /></Button>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{current ? conversationName(current) : 'Пользователь'}</h2>
            {current?.email && conversationName(current) !== current.email && <p className="truncate text-xs text-muted-foreground">{current.email}</p>}
          </div>
        </header>
        <SupportConversation key={selected} conversation={selected} asAdmin className="flex-1" emptyText="Сообщений ещё нет. Напишите первым." />
      </> : <p className="m-auto p-6 text-sm text-muted-foreground">Выберите диалог слева.</p>}
    </section>
  </div>;
}

/**
 * The page is the administrators' inbox. Everybody else talks to support in the window over the page,
 * so a link here (search, help, the AI chat) opens that window and returns to where the user came from.
 */
function OpenSupportWindow() {
  const navigate = useNavigate();
  const done = useRef(false);
  useEffect(() => {
    // Development runs effects twice: going back twice would leave the app.
    if (done.current) return;
    done.current = true;
    openSupport();
    const fromApp = typeof window.history.state?.idx === 'number' && window.history.state.idx > 0;
    if (fromApp) navigate(-1); else navigate('/dashboard', { replace: true });
  }, [navigate]);
  return null;
}

export default function Support() {
  const { user } = useAuth();
  const { isDemo } = useDemoMode();
  const admin = useIsSupportAdmin();
  if (isDemo || !user || admin.data === false || admin.isError) return <OpenSupportWindow />;
  return <PageContainer>
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Поддержка</h1>
        <p className="mt-1 text-muted-foreground">Сообщения пользователей. Вы видите все диалоги и можете написать пользователю первым.</p>
      </div>
      {admin.isLoading ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Загрузка…</p> : <AdminInbox />}
    </div>
  </PageContainer>;
}
