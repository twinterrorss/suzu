import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DemoModeContext } from './demo';
import { DEMO_STORAGE_KEY, demoEnabled, resetDemoMode } from '@/lib/demo';
import { sectionOf, track } from '@/lib/analytics';
const exitDemo = () => { track('demo_exited'); resetDemoMode(); };

export function DemoModeProvider({ children }: { children: ReactNode }) {
  const [isDemo, setIsDemo] = useState(demoEnabled);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const reset = () => setIsDemo(false);
    window.addEventListener('accounting-app:demo-reset', reset);
    return () => window.removeEventListener('accounting-app:demo-reset', reset);
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('demo') === '1') {
      sessionStorage.setItem(DEMO_STORAGE_KEY, '1'); setIsDemo(true); params.delete('demo');
      track('demo_started', { section: sectionOf(location.pathname) });
      // A <Navigate> redirect (/taxes, /tmz) runs its effect before this one and has already moved on;
      // replacing with this stale path would send the router back to the redirect and leave a blank page.
      if (window.location.pathname === location.pathname && window.location.search === location.search) {
        navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
      }
    }
  }, [location.pathname, location.search, navigate]);
  return <DemoModeContext.Provider value={{ isDemo, clearDemoMode: exitDemo }}>{children}</DemoModeContext.Provider>;
}
