import { Link, useLocation } from 'react-router-dom';
import { CircleHelp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sectionOf, type HelpState } from '@/lib/analytics';

/**
 * The top bar's help button: opens help for the current section; from inside help it leads to the help center.
 * The section is resolved by the Help page, so the layout does not have to bundle the articles.
 * On a phone only the icon is shown.
 */
export default function HelpLink({ className, onClick }: { className?: string; onClick?: () => void }) {
  const { pathname } = useLocation();
  const isHelp = pathname === '/help' || pathname.startsWith('/help/');
  return (
    <Link
      to={isHelp ? '/help' : `/help?for=/${pathname.split('/')[1]}`}
      state={{ helpFrom: 'topbar', helpSection: sectionOf(pathname) } satisfies HelpState}
      onClick={onClick}
      aria-label="Помощь"
      aria-current={isHelp ? 'page' : undefined}
      title={isHelp ? 'Центр помощи' : 'Помощь по этому разделу'}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium transition-colors hover:bg-gray-100 hover:text-gray-900',
        isHelp ? 'bg-blue-50 text-blue-700' : 'text-gray-600',
        className,
      )}
    >
      <CircleHelp className="h-5 w-5" />
      <span className="hidden sm:inline">Помощь</span>
    </Link>
  );
}
