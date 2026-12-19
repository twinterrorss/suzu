import { Link, useLocation } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useIsSupportAdmin, useSupportUnread } from '@/hooks/useSupport';
import { setSupportOpen, useSupportOpen } from '@/components/support/panel';

/**
 * The top bar's «Поддержка» with the number of unread messages. A user gets the chat window over the current page;
 * an administrator goes to the /support page with every conversation. On a phone only the icon is shown.
 */
export default function SupportLink({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const unread = useSupportUnread().data ?? 0;
  const adminQuery = useIsSupportAdmin();
  const admin = adminQuery.data === true;
  // Until the role is known, a plain link: /support itself opens the inbox or the window.
  const known = adminQuery.data !== undefined || adminQuery.fetchStatus === 'idle';
  const open = useSupportOpen();
  const badge = unread > 99 ? '99+' : String(unread);
  const active = admin ? pathname === '/support' : open;
  const props = {
    'aria-label': unread > 0 ? `Поддержка, непрочитанных: ${badge}` : 'Поддержка',
    title: unread > 0 ? 'Новые сообщения в поддержке' : admin ? 'Сообщения пользователей' : 'Написать администратору',
    className: cn(
      'relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium transition-colors hover:bg-gray-100 hover:text-gray-900',
      active ? 'bg-blue-50 text-blue-700' : 'text-gray-600',
      className,
    ),
  };
  const content = <>
    <MessageCircle className="h-5 w-5" />
    <span className="hidden sm:inline">Поддержка</span>
    {unread > 0 && <span className="absolute -top-0.5 left-5 min-w-4 rounded-full bg-red-500 px-1 text-center text-[10px] font-semibold leading-4 text-white">{badge}</span>}
  </>;
  return admin || !known
    ? <Link to="/support" aria-current={active ? 'page' : undefined} {...props}>{content}</Link>
    : <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setSupportOpen(!open)} {...props}>{content}</button>;
}
