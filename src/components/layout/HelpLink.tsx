import { Link, useLocation } from 'react-router-dom';
import { CircleHelp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sectionOf, type HelpState } from '@/lib/analytics';

/**
 * Opens help for the current section; from inside help it leads to the help center.
 * The section is resolved by the Help page, so the layout does not have to bundle the articles.
 * iconOnly hides the label on desktop (collapsed sidebar), compact hides it always.
 */
export default function HelpLink({ iconOnly = false, compact = false, className, onClick }: { iconOnly?: boolean; compact?: boolean; className?: string; onClick?: () => void }) {
  const { pathname } = useLocation();
  const isHelp = pathname === '/help' || pathname.startsWith('/help/');
  return (
    <Link
      to={isHelp ? '/help' : `/help?for=/${pathname.split('/')[1]}`}
      state={{ helpFrom: compact ? 'topbar' : 'sidebar', helpSection: sectionOf(pathname) } satisfies HelpState}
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
      <CircleHelp className={compact ? 'h-5 w-5' : 'h-4 w-4'} />
      <span className={cn(iconOnly && 'md:hidden', compact && 'hidden')}>Помощь</span>
    </Link>
  );
}
