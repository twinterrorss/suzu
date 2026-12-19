import { lazy, Suspense } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';

const AssistantChat = lazy(() => import('./AssistantChat'));

// Pages without the assistant: the landing, the sign-in flow and the support chat, whose message box it would cover.
const HIDDEN = ['/', '/landing', '/logo-generator', '/reset-password', '/signin', '/signup', '/verify-email', '/support'];

/** One chat for the whole app, so an open conversation survives moving between sections. */
export default function AssistantMount() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { isDemo } = useDemoMode();
  if (HIDDEN.some(path => matchPath(path, pathname))) return null;
  // Signed-out visitors see it only in the public help center; other pages redirect them to sign in.
  if (!user && !isDemo && !pathname.startsWith('/help')) return null;
  return <Suspense fallback={null}><AssistantChat /></Suspense>;
}
