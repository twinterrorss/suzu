import { Link } from 'react-router-dom';
import AnalyticsPrivacy from '@/components/analytics/AnalyticsPrivacy';
import Logo from '@/components/layout/Logo';
import PageContainer from '@/components/layout/PageContainer';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';

const TITLE = <h1 className="text-3xl font-bold tracking-tight">Аналитика в Suzu</h1>;

/** Inside the app (signed in or in the demo) the page keeps the sidebar; visitors from the landing see it on its own. */
export default function Privacy() {
  const { user, loading } = useAuth();
  const { isDemo } = useDemoMode();
  if (loading && !isDemo) return <div className="min-h-screen bg-gray-50" />;
  if (isDemo || user?.email_confirmed_at) return <PageContainer>
    <div className="max-w-3xl space-y-6">{TITLE}<AnalyticsPrivacy /></div>
  </PageContainer>;
  return <div className="min-h-screen bg-gray-50">
    <header className="border-b bg-background">
      <div className="mx-auto flex h-16 max-w-3xl items-center px-4"><Link to="/" className="flex items-center gap-2 text-xl font-semibold"><Logo />Suzu</Link></div>
    </header>
    <main className="mx-auto max-w-3xl space-y-6 p-4 sm:p-8">{TITLE}<AnalyticsPrivacy /></main>
  </div>;
}
