import { useEffect } from 'react';
import { MessageCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import SupportConversation from './SupportConversation';
import { setSupportOpen, useSupportOpen } from './panel';

const TOPICS = [
  { label: 'Сообщить об ошибке', text: 'Ошибка: ' },
  { label: 'Вопрос по работе в Suzu', text: 'Вопрос: ' },
  { label: 'Предложение', text: 'Предложение: ' },
];

/** The user's conversation with the administrators in a window over the current page, like the AI chat. */
export default function SupportPanel() {
  const open = useSupportOpen();
  const { user } = useAuth();
  const { isDemo } = useDemoMode();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setSupportOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;
  return <section role="dialog" aria-label="Поддержка"
    className="fixed inset-x-2 bottom-2 z-50 flex h-[min(600px,calc(100dvh-1rem))] flex-col overflow-hidden rounded-xl border bg-background shadow-2xl sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[400px] print:hidden">
    <header className="flex items-center gap-2 border-b px-4 py-3">
      <MessageCircle className="h-5 w-5 text-primary" />
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold">Поддержка</h2>
        <p className="truncate text-xs text-muted-foreground">Отвечает администратор Suzu, а не ИИ</p>
      </div>
      <Button variant="ghost" size="icon" onClick={() => setSupportOpen(false)} aria-label="Закрыть поддержку"><X className="h-4 w-4" /></Button>
    </header>
    {isDemo || !user
      ? <p className="m-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">В демо-режиме переписка с администратором недоступна. Создайте аккаунт, чтобы задать вопрос.</p>
      : <SupportConversation conversation={user.id} asAdmin={false} className="flex-1" compact autoFocus topics={TOPICS}
        emptyText="Напишите администратору Suzu: вопрос, ошибка или предложение. Ответ придёт сюда, а на кнопке «Поддержка» загорится счётчик." />}
  </section>;
}
