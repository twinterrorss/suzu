import { cn } from '@/lib/utils';

/** Decorative: the name "Suzu" is always written next to it. */
export default function Logo({ className }: { className?: string }) {
  return <img src="/suzu-icon.svg" alt="" width={32} height={32} className={cn('h-8 w-8 shrink-0', className)} />;
}
