import { lazy, Suspense } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { useIsSupportAdmin } from '@/hooks/useSupport';
import { useSupportOpen } from './panel';

const SupportPanel = lazy(() => import('./SupportPanel'));

// Public pages have no top bar, so nothing there opens the window.
const HIDDEN = ['/', '/landing', '/logo-generator', '/reset-password', '/signin', '/signup', '/verify-email'];

/**
 * One support window for the whole app, so a conversation stays open while moving between sections.
 * Administrators answer many users at once and use the /support page instead.
 */
export default function SupportMount() {
  const open = useSupportOpen();
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { isDemo } = useDemoMode();
  const admin = useIsSupportAdmin().data === true;
  if (!open || admin || (!user && !isDemo) || HIDDEN.some(path => matchPath(path, pathname))) return null;
  return <Suspense fallback={null}><SupportPanel /></Suspense>;
}
